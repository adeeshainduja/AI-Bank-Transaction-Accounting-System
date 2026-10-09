import os
import re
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

ALLOWED_EXTENSIONS = {"pdf", "xlsx", "xls", "csv", "txt", "jpg", "jpeg", "png", "json"}
MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB


class StatementImportService:
    @staticmethod
    def normalize_account_number(acc: Optional[str]) -> str:
        """
        Normalize account number safely for matching:
        Removes formatting characters (spaces, hyphens, slashes, periods, underscores)
        without removing meaningful digits.
        """
        if not acc:
            return ""
        return re.sub(r"[\s\-_/.]+", "", str(acc)).strip().upper()

    @staticmethod
    def match_bank_account(
        db: Session,
        company_id: int,
        statement_account_number: Optional[str],
    ) -> Dict:
        """
        Match an extracted statement account number against registered bank accounts for the company.
        Confidence hierarchy:
        - HIGH: Exact normalized full account number match
        - MEDIUM: Unique partial/masked match (e.g. ending digits like 6580)
        - AMBIGUOUS: Multiple registered accounts match ending digits (requires manual selection)
        - UNKNOWN / NOT_FOUND: No identifier in statement or no match
        """
        if not statement_account_number:
            return {
                "matched": False,
                "confidence": "UNKNOWN",
                "matched_account": None,
                "candidates": [],
                "status": "NOT_FOUND",
                "message": "Bank account could not be detected from this statement.",
            }

        norm_stmt = StatementImportService.normalize_account_number(statement_account_number)
        if not norm_stmt:
            return {
                "matched": False,
                "confidence": "UNKNOWN",
                "matched_account": None,
                "candidates": [],
                "status": "NOT_FOUND",
                "message": "Bank account could not be detected from this statement.",
            }

        accounts = list(
            db.scalars(
                select(BankAccount).where(
                    BankAccount.company_id == company_id,
                    BankAccount.is_active == True,
                )
            ).all()
        )

        if not accounts:
            return {
                "matched": False,
                "confidence": "UNKNOWN",
                "matched_account": None,
                "candidates": [],
                "status": "NOT_FOUND",
                "message": "No active bank accounts found for this company.",
            }

        # 1. Full account number match (HIGH)
        exact_matches = []
        for acc in accounts:
            norm_acc = StatementImportService.normalize_account_number(acc.account_number)
            if norm_stmt == norm_acc:
                exact_matches.append(acc)
            elif norm_stmt.lstrip("0") and norm_stmt.lstrip("0") == norm_acc.lstrip("0"):
                exact_matches.append(acc)

        if len(exact_matches) == 1:
            acc = exact_matches[0]
            return {
                "matched": True,
                "confidence": "HIGH",
                "matched_account": acc,
                "candidates": [acc],
                "status": "MATCHED",
                "message": "Matched automatically from the account information in this statement.",
            }
        elif len(exact_matches) > 1:
            return {
                "matched": False,
                "confidence": "UNKNOWN",
                "matched_account": None,
                "candidates": exact_matches,
                "status": "AMBIGUOUS",
                "message": "Multiple bank accounts may match this statement.",
            }

        # 2. Masked / partial ending-digits match (MEDIUM)
        trailing_digits_match = re.search(r"(\d{4,})$", norm_stmt)
        if trailing_digits_match:
            last_digits = trailing_digits_match.group(1)
            partial_matches = []
            for acc in accounts:
                norm_acc = StatementImportService.normalize_account_number(acc.account_number)
                if norm_acc.endswith(last_digits):
                    partial_matches.append(acc)

            if len(partial_matches) == 1:
                acc = partial_matches[0]
                return {
                    "matched": True,
                    "confidence": "MEDIUM",
                    "matched_account": acc,
                    "candidates": [acc],
                    "status": "MATCHED",
                    "message": "Matched automatically from the account information in this statement.",
                }
            elif len(partial_matches) > 1:
                return {
                    "matched": False,
                    "confidence": "UNKNOWN",
                    "matched_account": None,
                    "candidates": partial_matches,
                    "status": "AMBIGUOUS",
                    "message": "Multiple bank accounts may match this statement.",
                }

        return {
            "matched": False,
            "confidence": "UNKNOWN",
            "matched_account": None,
            "candidates": [],
            "status": "NOT_FOUND",
            "message": "Bank account could not be detected from this statement.",
        }

    @staticmethod
    def detect_bank_account_from_statement(
        db: Session,
        company_id: int,
        file: UploadFile,
        file_password: Optional[str] = None,
    ) -> Dict:
        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        original_filename = file.filename or "statement.csv"
        ext = original_filename.rsplit(".", 1)[-1].lower() if "." in original_filename else ""
        if ext not in ALLOWED_EXTENSIONS:
            raise ValidationException(
                f"Unsupported file format: .{ext}. Allowed: PDF, XLSX, XLS, CSV, TXT, JPG, JPEG, PNG, JSON."
            )

        file_bytes = file.file.read()
        if len(file_bytes) == 0:
            raise ValidationException("Uploaded file is empty.")
        if len(file_bytes) > MAX_FILE_SIZE_BYTES:
            raise ValidationException("File size exceeds maximum permitted limit of 25 MB.")

        safe_name = os.path.basename(original_filename).replace(" ", "_")
        temp_dir = os.path.join(settings.UPLOAD_DIR, "temp")
        os.makedirs(temp_dir, exist_ok=True)
        temp_path = os.path.join(temp_dir, f"{uuid.uuid4().hex}_{safe_name}")

        with open(temp_path, "wb") as f:
            f.write(file_bytes)

        try:
            parser = ParserFactory.get_parser_for_file(temp_path, original_filename)
            parsed = parser.parse(temp_path, password=file_password)
        finally:
            if os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except Exception:
                    pass

        stmt_acc_num = parsed.statement_account_number
        match_result = StatementImportService.match_bank_account(
            db=db,
            company_id=company_id,
            statement_account_number=stmt_acc_num,
        )

        matched_acc = match_result.get("matched_account")
        matched_acc_dict = None
        if matched_acc:
            last4 = (matched_acc.account_number or "")[-4:] if matched_acc.account_number else "••••"
            coa_name = f"{matched_acc.chart_account.account_code} · {matched_acc.chart_account.account_name}" if matched_acc.chart_account else "Not mapped"
            coa_code = matched_acc.chart_account.account_code if matched_acc.chart_account else "Unlinked"
            matched_acc_dict = {
                "id": matched_acc.id,
                "bank_name": matched_acc.bank_name,
                "account_name": matched_acc.account_name,
                "masked_account_number": f"•••• {last4}",
                "currency": matched_acc.currency,
                "coa_name": coa_name,
                "coa_code": coa_code,
                "current_balance": str(matched_acc.opening_balance),
            }

        candidate_list = []
        for cand in match_result.get("candidates", []):
            last4 = (cand.account_number or "")[-4:] if cand.account_number else "••••"
            candidate_list.append({
                "id": cand.id,
                "bank_name": cand.bank_name,
                "account_name": cand.account_name,
                "masked_account_number": f"•••• {last4}",
                "currency": cand.currency,
            })

        return {
            "success": True,
            "statement_account_number": stmt_acc_num,
            "statement_start_date": parsed.statement_start_date.isoformat() if parsed.statement_start_date else None,
            "statement_end_date": parsed.statement_end_date.isoformat() if parsed.statement_end_date else None,
            "matched": match_result["matched"],
            "confidence": match_result["confidence"],
            "status": match_result["status"],
            "message": match_result["message"],
            "matched_account_id": matched_acc.id if matched_acc else None,
            "matched_account": matched_acc_dict,
            "candidates": candidate_list,
        }

    @staticmethod
    def upload_and_process_statement(
        db: Session,
        company_id: int,
        bank_account_id: Optional[int] = None,
        confirm_mismatch: bool = False,
        file: UploadFile = None,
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

        # 2. Validate Bank Account if provided upfront
        bank_account = None
        if bank_account_id is not None:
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
            raise ValidationException(
                f"Unsupported file format: .{ext}. Allowed: PDF, XLSX, XLS, CSV, TXT, JPG, JPEG, PNG, JSON."
            )

        # 4. Read File Content & Check Size
        file_bytes = file.file.read()
        if len(file_bytes) == 0:
            raise ValidationException("Uploaded file is empty.")
        if len(file_bytes) > MAX_FILE_SIZE_BYTES:
            raise ValidationException("File size exceeds maximum permitted limit of 25 MB.")

        # 5. Store File
        safe_name = os.path.basename(original_filename).replace(" ", "_")
        stored_file_name = f"{uuid.uuid4().hex}_{safe_name}"

        # If bank_account_id is not yet known, save to temp folder first to parse
        if bank_account_id is None:
            temp_dir = os.path.join(settings.UPLOAD_DIR, "temp")
            os.makedirs(temp_dir, exist_ok=True)
            saved_file_path = os.path.join(temp_dir, stored_file_name)
        else:
            folder_path = os.path.join(settings.UPLOAD_DIR, f"company_{company_id}", f"bank_{bank_account_id}")
            os.makedirs(folder_path, exist_ok=True)
            saved_file_path = os.path.join(folder_path, stored_file_name)

        with open(saved_file_path, "wb") as f:
            f.write(file_bytes)

        # 6. Parse Statement
        try:
            parser = ParserFactory.get_parser_for_file(saved_file_path, original_filename)
            parsed = parser.parse(saved_file_path, password=file_password)
        except Exception as e:
            if os.path.exists(saved_file_path):
                os.remove(saved_file_path)
            raise AppException(f"Statement parsing error: {str(e)}")

        if not parsed.transactions:
            if os.path.exists(saved_file_path):
                os.remove(saved_file_path)
            raise ValidationException("No transactions could be extracted from the statement file.")

        # 6b. Auto-detect Bank Account if not provided
        if bank_account_id is None:
            match_res = StatementImportService.match_bank_account(
                db=db,
                company_id=company_id,
                statement_account_number=parsed.statement_account_number,
            )
            if match_res["matched"] and match_res["matched_account"]:
                bank_account = match_res["matched_account"]
                bank_account_id = bank_account.id

                # Move from temp to company/bank folder
                dest_dir = os.path.join(settings.UPLOAD_DIR, f"company_{company_id}", f"bank_{bank_account_id}")
                os.makedirs(dest_dir, exist_ok=True)
                dest_file_path = os.path.join(dest_dir, stored_file_name)
                os.replace(saved_file_path, dest_file_path)
                saved_file_path = dest_file_path
            else:
                if os.path.exists(saved_file_path):
                    os.remove(saved_file_path)
                raise ValidationException(
                    f"{match_res['message']} Please select target bank account manually."
                )

        # 7. Account Number Validation (if statement contains account number)
        account_number_mismatch = False
        if parsed.statement_account_number and bank_account.account_number:
            norm_stmt = StatementImportService.normalize_account_number(parsed.statement_account_number)
            norm_bank = StatementImportService.normalize_account_number(bank_account.account_number)
            is_match = (
                norm_stmt == norm_bank
                or (norm_stmt.lstrip("0") and norm_stmt.lstrip("0") == norm_bank.lstrip("0"))
                or (len(norm_stmt) >= 4 and norm_bank.endswith(norm_stmt[-4:]))
                or (len(norm_bank) >= 4 and norm_stmt.endswith(norm_bank[-4:]))
            )
            if not is_match:
                account_number_mismatch = True
                if not confirm_mismatch:
                    if os.path.exists(saved_file_path):
                        os.remove(saved_file_path)
                    raise ValidationException(
                        "Detected account does not match the selected account. Please confirm to proceed with manual override."
                    )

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

        # 10. Duplicate Pre-check & Fingerprinting
        existing_fingerprints = set()
        if check_duplicates:
            stmt_fp = select(BankTransaction.fingerprint).where(
                BankTransaction.bank_account_id == bank_account_id,
                BankTransaction.fingerprint.isnot(None),
            )
            existing_fingerprints = set(db.scalars(stmt_fp).all())

        pre_matching_fps = 0
        for t in parsed.transactions:
            fp = compute_transaction_fingerprint(
                bank_account_id=bank_account_id,
                transaction_date=t.transaction_date.isoformat(),
                amount=t.amount,
                original_description=t.original_description,
                transaction_reference=t.transaction_reference,
                balance=t.balance,
            )
            if check_duplicates and fp in existing_fingerprints:
                pre_matching_fps += 1

        # Check for CASE 1: Exact Same Statement
        # If check_duplicates is True and all transactions already exist in the database for this bank account
        if check_duplicates and len(parsed.transactions) > 0 and pre_matching_fps == len(parsed.transactions):
            existing_stmt = db.scalars(
                select(BankStatementImport).where(
                    BankStatementImport.company_id == company_id,
                    BankStatementImport.bank_account_id == bank_account_id,
                ).order_by(BankStatementImport.id.desc())
            ).first()

            if existing_stmt:
                if os.path.exists(saved_file_path):
                    os.remove(saved_file_path)

                period_str = ""
                if existing_stmt.statement_start_date and existing_stmt.statement_end_date:
                    period_str = f"{existing_stmt.statement_start_date.strftime('%d %b %Y')} – {existing_stmt.statement_end_date.strftime('%d %b %Y')}"
                elif existing_stmt.statement_start_date:
                    period_str = existing_stmt.statement_start_date.strftime("%B %Y")
                elif existing_stmt.uploaded_at:
                    period_str = existing_stmt.uploaded_at.strftime("%B %Y")

                uploaded_at_str = ""
                if existing_stmt.uploaded_at:
                    uploaded_at_str = existing_stmt.uploaded_at.strftime("%Y-%m-%d %H:%M")

                return {
                    "success": True,
                    "is_exact_duplicate": True,
                    "duplicate_case": "EXACT_DUPLICATE",
                    "existing_import_id": existing_stmt.id,
                    "existing_batch": f"#{existing_stmt.id}",
                    "existing_period": period_str,
                    "existing_tx_count": existing_stmt.transaction_count,
                    "existing_uploaded_at": uploaded_at_str,
                    "import_id": existing_stmt.id,
                    "id": existing_stmt.id,
                    "status": existing_stmt.import_status.value,
                    "import_status": existing_stmt.import_status.value,
                    "message": "This bank statement has already been imported.",
                    "company_id": company_id,
                    "bank_account_id": bank_account_id,
                    "file_name": original_filename,
                    "file_type": ext,
                    "transaction_count": len(parsed.transactions),
                    "total_debit": parsed.total_debit,
                    "total_credit": parsed.total_credit,
                    "opening_balance": parsed.opening_balance,
                    "closing_balance": parsed.closing_balance,
                    "statement_start_date": final_start_date,
                    "statement_end_date": final_end_date,
                    "possible_duplicates_count": len(parsed.transactions),
                    "already_imported_count": len(parsed.transactions),
                    "new_transactions_count": 0,
                    "duplicate_import_warning": (
                        f"An identical statement (Batch #{existing_stmt.id}, '{existing_stmt.file_name}') "
                        f"has already been imported. All {len(parsed.transactions)} transactions in this file are duplicates of existing records."
                    ),
                    "reconciliation_passed": reconciliation_passed,
                    "reconciliation_error": reconciliation_error,
                    "start_classification": False,
                    "summary": {
                        "transaction_count": len(parsed.transactions),
                        "opening_balance": str(parsed.opening_balance) if parsed.opening_balance is not None else None,
                        "closing_balance": str(parsed.closing_balance) if parsed.closing_balance is not None else None,
                        "total_debit": str(parsed.total_debit),
                        "total_credit": str(parsed.total_credit),
                        "possible_duplicates": len(parsed.transactions),
                        "auto_classified": 0,
                        "needs_review": 0,
                    },
                }

        # 11. Initial Import Record Status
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

        # 12. Transaction Records Creation
        tx_records: List[BankTransaction] = []
        possible_duplicates_count = 0
        already_imported_count = 0

        # Query prior statement for this account to check if prior batch exists
        prior_stmt = db.scalars(
            select(BankStatementImport).where(
                BankStatementImport.company_id == company_id,
                BankStatementImport.bank_account_id == bank_account_id,
                BankStatementImport.id != statement_import.id,
            ).order_by(BankStatementImport.id.desc())
        ).first()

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
                already_imported_count += 1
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

        # Determine duplicate_case for partial / possible duplicates
        duplicate_case = None
        new_transactions_count = len(tx_records) - possible_duplicates_count
        duplicate_import_warning = None

        if check_duplicates and possible_duplicates_count > 0:
            if prior_stmt is not None:
                duplicate_case = "OVERLAPPING"
                duplicate_import_warning = (
                    f"This statement contains {possible_duplicates_count} overlapping transactions that were already imported."
                )
            else:
                duplicate_case = "POSSIBLE_DUPLICATES"
                duplicate_import_warning = (
                    f"We found {possible_duplicates_count} transactions that may already exist."
                )

        return {
            "success": True,
            "is_exact_duplicate": False,
            "duplicate_case": duplicate_case,
            "already_imported_count": already_imported_count,
            "new_transactions_count": new_transactions_count,
            "account_number_mismatch": account_number_mismatch,
            "existing_import_id": prior_stmt.id if prior_stmt else None,
            "existing_batch": f"#{prior_stmt.id}" if prior_stmt else None,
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
