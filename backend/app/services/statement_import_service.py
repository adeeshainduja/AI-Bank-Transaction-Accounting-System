import os
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Dict, List, Optional
from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums import Direction, DuplicateStatus, ImportStatus, TransactionStatus
from app.core.exceptions import AppException, EntityNotFoundException, ValidationException
from app.models.bank_account import BankAccount
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.company import Company
from app.services.audit_service import AuditService
from app.services.statement_parser import ParserFactory
from app.utils.helpers import compute_transaction_fingerprint

ALLOWED_EXTENSIONS = {"pdf", "xlsx", "xls", "csv", "txt"}
MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB


class StatementImportService:
    @staticmethod
    def upload_and_process_statement(
        db: Session,
        company_id: int,
        bank_account_id: int,
        file: UploadFile,
        statement_start_date: Optional[date] = None,
        statement_end_date: Optional[date] = None,
        check_duplicates: bool = True,
        validate_running_balance: bool = True,
        start_classification: bool = True,
        file_password: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict:
        # 1. Validate Company
        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        # 2. Validate Bank Account belongs to company and is active
        bank_account = db.get(BankAccount, bank_account_id)
        if not bank_account:
            raise EntityNotFoundException("BankAccount", bank_account_id)
        if bank_account.company_id != company_id:
            raise ValidationException("The selected bank account does not belong to the selected company.")
        if not bank_account.is_active:
            raise ValidationException("The selected bank account is inactive.")

        # 3. Validate File Extension
        original_filename = file.filename or "statement.csv"
        ext = original_filename.rsplit(".", 1)[-1].lower() if "." in original_filename else ""
        if ext not in ALLOWED_EXTENSIONS:
            raise ValidationException(f"Unsupported file format: .{ext}. Allowed: PDF, XLSX, XLS, CSV, TXT.")

        # 4. Read File Content & Check Size
        file_bytes = file.file.read()
        if len(file_bytes) == 0:
            raise ValidationException("Uploaded file is empty.")
        if len(file_bytes) > MAX_FILE_SIZE_BYTES:
            raise ValidationException(f"File size exceeds maximum permitted limit of 25 MB.")

        # 5. Store File securely on disk
        # Destination: uploads/company_{id}/bank_{id}/{uuid}_{sanitized_name}
        safe_name = os.path.basename(original_filename).replace(" ", "_")
        stored_file_name = f"{uuid.uuid4().hex}_{safe_name}"
        folder_path = os.path.join(settings.UPLOAD_DIR, f"company_{company_id}", f"bank_{bank_account_id}")
        os.makedirs(folder_path, exist_ok=True)
        saved_file_path = os.path.join(folder_path, stored_file_name)

        with open(saved_file_path, "wb") as f:
            f.write(file_bytes)

        # 6. Parse Statement
        parser = ParserFactory.get_parser(ext)
        try:
            parsed = parser.parse(saved_file_path, password=file_password)
        except Exception as e:
            # Clean up uploaded file if parsing fails
            if os.path.exists(saved_file_path):
                os.remove(saved_file_path)
            raise AppException(f"Statement parsing error: {str(e)}")

        if not parsed.transactions:
            if os.path.exists(saved_file_path):
                os.remove(saved_file_path)
            raise ValidationException("No transactions could be extracted from the statement file.")

        # 7. Account Number Validation (if statement contains account number)
        if parsed.statement_account_number and bank_account.account_number:
            clean_stmt_acc = parsed.statement_account_number.replace("-", "").replace(" ", "").lower()
            clean_bank_acc = bank_account.account_number.replace("-", "").replace(" ", "").lower()
            if clean_bank_acc not in clean_stmt_acc and clean_stmt_acc not in clean_bank_acc:
                if os.path.exists(saved_file_path):
                    os.remove(saved_file_path)
                raise ValidationException("The account number in the uploaded statement does not match the selected bank account.")

        # 8. Date ranges
        final_start_date = statement_start_date or parsed.statement_start_date
        final_end_date = statement_end_date or parsed.statement_end_date

        # 9. Running Balance Reconciliation check
        reconciliation_passed = True
        reconciliation_error = None

        if validate_running_balance and parsed.opening_balance is not None and parsed.closing_balance is not None:
            expected_closing = parsed.opening_balance + parsed.total_credit - parsed.total_debit
            diff = abs(expected_closing - parsed.closing_balance)
            if diff > Decimal("0.05"):
                reconciliation_passed = False
                reconciliation_error = (
                    f"Reconciliation error: Opening balance ({parsed.opening_balance}) + "
                    f"Total credits ({parsed.total_credit}) - Total debits ({parsed.total_debit}) = "
                    f"{expected_closing}, but statement closing balance is {parsed.closing_balance}."
                )

        # 10. Initial Import Record Status
        initial_status = ImportStatus.RECONCILED if reconciliation_passed and parsed.opening_balance is not None else ImportStatus.EXTRACTED
        if not reconciliation_passed:
            initial_status = ImportStatus.RECONCILIATION_ERROR

        now_utc = datetime.now(timezone.utc)

        statement_import = BankStatementImport(
            company_id=company_id,
            bank_account_id=bank_account_id,
            file_name=original_filename,
            file_type=ext,
            statement_account_number=parsed.statement_account_number,
            statement_start_date=final_start_date,
            statement_end_date=final_end_date,
            opening_balance=parsed.opening_balance,
            opening_balance_source=parsed.opening_balance_source or "parsed",
            closing_balance=parsed.closing_balance,
            total_debit=parsed.total_debit,
            total_credit=parsed.total_credit,
            transaction_count=len(parsed.transactions),
            import_status=initial_status,
            uploaded_by=user_id,
            uploaded_at=now_utc,
            processed_at=now_utc,
            reconciled_at=now_utc if reconciliation_passed and parsed.opening_balance is not None else None,
        )
        db.add(statement_import)
        db.flush()  # assign statement_import.id

        # 11. Transaction Fingerprinting & Duplicate Detection
        existing_fingerprints = set()
        if check_duplicates:
            stmt_fp = select(BankTransaction.fingerprint).where(
                BankTransaction.bank_account_id == bank_account_id,
                BankTransaction.fingerprint.isnot(None),
            )
            existing_fingerprints = set(db.scalars(stmt_fp).all())

        tx_records: List[BankTransaction] = []
        possible_duplicates_count = 0

        for t in parsed.transactions:
            fp = compute_transaction_fingerprint(
                bank_account_id=bank_account_id,
                transaction_date=t.transaction_date.isoformat(),
                amount=t.amount,
                original_description=t.original_description,
                transaction_reference=t.transaction_reference,
                balance=t.balance,
            )

            dup_status = DuplicateStatus.UNIQUE
            if check_duplicates and fp in existing_fingerprints:
                dup_status = DuplicateStatus.POSSIBLE_DUPLICATE
                possible_duplicates_count += 1
            else:
                existing_fingerprints.add(fp)

            tx_records.append(
                BankTransaction(
                    company_id=company_id,
                    bank_account_id=bank_account_id,
                    statement_import_id=statement_import.id,
                    transaction_date=t.transaction_date,
                    original_description=t.original_description,
                    transaction_reference=t.transaction_reference,
                    cheque_number=t.cheque_number,
                    transaction_type=t.transaction_type,
                    debit_amount=t.debit_amount,
                    credit_amount=t.credit_amount,
                    amount=t.amount,
                    direction=t.direction,
                    balance=t.balance,
                    currency=bank_account.currency,
                    source_row_number=t.source_row_number,
                    source_transaction_id=t.source_transaction_id,
                    fingerprint=fp,
                    duplicate_status=dup_status,
                    processing_status=TransactionStatus.EXTRACTED,
                )
            )

        db.add_all(tx_records)
        db.commit()
        db.refresh(statement_import)

        # 13. Audit Log
        AuditService.log_event(
            db=db,
            company_id=company_id,
            entity_type="BankStatementImport",
            entity_id=statement_import.id,
            action="UPLOAD_STATEMENT",
            new_value={
                "file_name": original_filename,
                "file_type": ext,
                "transaction_count": len(tx_records),
                "total_debit": str(parsed.total_debit),
                "total_credit": str(parsed.total_credit),
                "possible_duplicates": possible_duplicates_count,
                "import_status": statement_import.import_status.value,
            },
            user_id=user_id,
            ai_or_user="USER",
        )

        auto_count = 0
        needs_review_count = 0
        if start_classification:
            from app.services.classification_pipeline import ClassificationPipeline
            clf_res = ClassificationPipeline.classify_import_transactions(
                db=db,
                statement_import_id=statement_import.id,
            )
            auto_count = clf_res.get("auto_classified", 0)
            needs_review_count = clf_res.get("needs_review", 0)

        # Check if an identical statement has already been imported for same bank account
        duplicate_import_warning = None
        if check_duplicates and possible_duplicates_count == len(tx_records) and len(tx_records) > 0:
            existing_stmt = db.scalars(
                select(BankStatementImport).where(
                    BankStatementImport.company_id == company_id,
                    BankStatementImport.bank_account_id == bank_account_id,
                    BankStatementImport.id != statement_import.id,
                ).order_by(BankStatementImport.id.desc())
            ).first()
            if existing_stmt:
                duplicate_import_warning = (
                    f"An identical statement (Batch #{existing_stmt.id}, '{existing_stmt.file_name}') "
                    f"has already been imported. All {len(tx_records)} transactions in this file are duplicates of existing records."
                )

        return {
            "success": True,
            "import_id": statement_import.id,
            "id": statement_import.id,
            "status": statement_import.import_status.value,
            "import_status": statement_import.import_status.value,
            "message": "Statement uploaded and extracted successfully.",
            "company_id": statement_import.company_id,
            "bank_account_id": statement_import.bank_account_id,
            "file_name": statement_import.file_name,
            "file_type": statement_import.file_type,
            "transaction_count": statement_import.transaction_count,
            "total_debit": statement_import.total_debit,
            "total_credit": statement_import.total_credit,
            "opening_balance": statement_import.opening_balance,
            "closing_balance": statement_import.closing_balance,
            "statement_start_date": statement_import.statement_start_date,
            "statement_end_date": statement_import.statement_end_date,
            "possible_duplicates_count": possible_duplicates_count,
            "duplicate_import_warning": duplicate_import_warning,
            "reconciliation_passed": reconciliation_passed,
            "reconciliation_error": reconciliation_error,
            "start_classification": start_classification,
            "summary": {
                "transaction_count": statement_import.transaction_count,
                "opening_balance": str(statement_import.opening_balance) if statement_import.opening_balance is not None else None,
                "closing_balance": str(statement_import.closing_balance) if statement_import.closing_balance is not None else None,
                "total_debit": str(statement_import.total_debit),
                "total_credit": str(statement_import.total_credit),
                "possible_duplicates": possible_duplicates_count,
                "auto_classified": auto_count,
                "needs_review": needs_review_count,
            },
        }
