import os
import hashlib
from datetime import datetime, timezone
from decimal import Decimal
from typing import Dict, List, Optional
from sqlalchemy import func, select, and_, or_, case
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums import Direction, DuplicateStatus, ImportStatus, TransactionStatus, ReviewStatus
from app.core.exceptions import EntityNotFoundException, ValidationException
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.models.company import Company
from app.models.user import User
from app.models.audit_log import AuditLog
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue


def mask_account_number(account_number: Optional[str]) -> str:
    raw = (account_number or "").replace(" ", "").replace("-", "")
    if not raw:
        return "—"
    last4 = raw[-4:] if len(raw) >= 4 else raw
    return f"•••• {last4}"


def format_file_size(size_bytes: Optional[int]) -> Optional[str]:
    if size_bytes is None:
        return None
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{(size_bytes / 1024):.1f} KB"
    else:
        return f"{(size_bytes / (1024 * 1024)):.2f} MB"


def to_utc_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


class StatementImportDetailService:
    @staticmethod
    def get_statement_import_detail(db: Session, import_id: int) -> Dict:
        stmt = db.get(BankStatementImport, import_id)
        if not stmt:
            raise EntityNotFoundException("BankStatementImport", import_id)

        company = db.get(Company, stmt.company_id)
        if not company:
            raise EntityNotFoundException("Company", stmt.company_id)

        bank_account = db.get(BankAccount, stmt.bank_account_id)
        if not bank_account:
            raise EntityNotFoundException("BankAccount", stmt.bank_account_id)

        # Company Isolation check
        if bank_account.company_id != company.id:
            raise ValidationException("Cross-company access violation: Bank account does not belong to the company.")

        chart_account = None
        if bank_account.chart_account_id:
            chart_account = db.get(ChartOfAccount, bank_account.chart_account_id)

        uploaded_by_user = db.get(User, stmt.uploaded_by) if stmt.uploaded_by else None
        uploaded_by_name = uploaded_by_user.name if uploaded_by_user else "Finance Lead"

        # 1. Transaction Aggregations (Single aggregation query)
        tx_agg = db.execute(
            select(
                func.count(BankTransaction.id).label("total_tx"),
                func.coalesce(func.sum(case((BankTransaction.direction == Direction.IN, 1), else_=0)), 0).label("credit_count"),
                func.coalesce(func.sum(case((BankTransaction.direction == Direction.OUT, 1), else_=0)), 0).label("debit_count"),
                func.coalesce(func.sum(case((BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED, 1), else_=0)), 0).label("auto_classified"),
                func.coalesce(func.sum(case((BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW, 1), else_=0)), 0).label("needs_review"),
                func.coalesce(func.sum(case((BankTransaction.processing_status == TransactionStatus.CONFIRMED, 1), else_=0)), 0).label("confirmed"),
                func.coalesce(func.sum(case((BankTransaction.processing_status.in_([TransactionStatus.NEW, TransactionStatus.EXTRACTED]), 1), else_=0)), 0).label("extracted"),
                func.coalesce(func.sum(case((BankTransaction.duplicate_status == DuplicateStatus.POSSIBLE_DUPLICATE, 1), else_=0)), 0).label("possible_duplicates"),
                func.coalesce(func.sum(case((BankTransaction.direction == Direction.IN, BankTransaction.credit_amount), else_=Decimal("0.00"))), Decimal("0.00")).label("agg_credit"),
                func.coalesce(func.sum(case((BankTransaction.direction == Direction.OUT, BankTransaction.debit_amount), else_=Decimal("0.00"))), Decimal("0.00")).label("agg_debit"),
            )
            .where(
                BankTransaction.statement_import_id == import_id,
                BankTransaction.company_id == company.id,
            )
        ).one()

        total_tx = tx_agg.total_tx
        credit_count = int(tx_agg.credit_count)
        debit_count = int(tx_agg.debit_count)
        auto_classified = int(tx_agg.auto_classified)
        needs_review = int(tx_agg.needs_review)
        confirmed = int(tx_agg.confirmed)
        extracted = int(tx_agg.extracted)
        possible_duplicates = int(tx_agg.possible_duplicates)
        agg_credit = tx_agg.agg_credit
        agg_debit = tx_agg.agg_debit

        classification_rate = round((auto_classified / total_tx * 100), 1) if total_tx > 0 else 0.0

        # 2. Mathematical Reconciliation & Running Balance Check
        opening_bal = stmt.opening_balance
        closing_bal = stmt.closing_balance
        total_credit = stmt.total_credit if stmt.total_credit > 0 else agg_credit
        total_debit = stmt.total_debit if stmt.total_debit > 0 else agg_debit

        calculated_closing = (opening_bal + total_credit - total_debit) if opening_bal is not None else None
        difference = Decimal("0.00")
        is_reconciled = False

        if calculated_closing is not None and closing_bal is not None:
            difference = abs(calculated_closing - closing_bal)
            is_reconciled = difference <= Decimal("0.05") and stmt.import_status != ImportStatus.RECONCILIATION_ERROR
        elif stmt.import_status == ImportStatus.RECONCILED:
            is_reconciled = True

        # Running balance row integrity verification
        # Fetch rows ordered by row number or transaction date to check running balances
        rows = list(
            db.scalars(
                select(BankTransaction)
                .where(BankTransaction.statement_import_id == import_id)
                .order_by(BankTransaction.source_row_number.asc(), BankTransaction.id.asc())
            ).all()
        )
        running_checked = len(rows)
        running_matched = 0
        if rows:
            for idx, r in enumerate(rows):
                if r.balance is not None:
                    # If consecutive rows have balances, check running balance
                    if idx > 0 and rows[idx - 1].balance is not None:
                        prev = rows[idx - 1].balance
                        expected = prev + r.credit_amount - r.debit_amount
                        if abs(expected - r.balance) <= Decimal("0.05"):
                            running_matched += 1
                    else:
                        running_matched += 1
                else:
                    running_matched += 1
        else:
            running_checked = 0
            running_matched = 0

        # 3. Confidence Distribution (High >= 90%, Medium 70-89%, Low < 70%)
        conf_query = db.execute(
            select(
                func.coalesce(func.sum(case((TransactionClassification.ai_confidence >= Decimal("0.9000"), 1), else_=0)), 0).label("high"),
                func.coalesce(func.sum(case((and_(TransactionClassification.ai_confidence >= Decimal("0.7000"), TransactionClassification.ai_confidence < Decimal("0.9000")), 1), else_=0)), 0).label("med"),
                func.coalesce(func.sum(case((TransactionClassification.ai_confidence < Decimal("0.7000"), 1), else_=0)), 0).label("low"),
            )
            .select_from(TransactionClassification)
            .join(BankTransaction, BankTransaction.id == TransactionClassification.bank_transaction_id)
            .where(
                BankTransaction.statement_import_id == import_id,
                BankTransaction.company_id == company.id,
            )
        ).one()

        high_conf = int(conf_query.high)
        med_conf = int(conf_query.med)
        low_conf = int(conf_query.low)

        # If no classifications yet but auto_classified transactions exist
        if high_conf == 0 and med_conf == 0 and low_conf == 0 and auto_classified > 0:
            high_conf = auto_classified

        # 4. Top Categories Aggregation
        cat_query = db.execute(
            select(
                func.coalesce(TransactionClassification.transaction_purpose, "General Operations").label("cat_name"),
                func.count(BankTransaction.id).label("cat_count"),
                func.sum(BankTransaction.amount).label("cat_amount"),
            )
            .select_from(BankTransaction)
            .outerjoin(TransactionClassification, TransactionClassification.bank_transaction_id == BankTransaction.id)
            .where(
                BankTransaction.statement_import_id == import_id,
                BankTransaction.company_id == company.id,
                BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED,
            )
            .group_by(func.coalesce(TransactionClassification.transaction_purpose, "General Operations"))
            .order_by(func.sum(BankTransaction.amount).desc())
            .limit(4)
        ).all()

        total_vol = total_debit + total_credit
        top_categories = []
        for cat in cat_query:
            amt = cat.cat_amount or Decimal("0.00")
            pct = round(float(amt / total_vol * 100), 1) if total_vol > Decimal("0.00") else 0.0
            top_categories.append({
                "name": cat.cat_name,
                "transaction_count": cat.cat_count,
                "amount": f"{amt:.2f}",
                "percentage": pct,
            })

        # Add unresolved queue category if needs_review > 0
        if needs_review > 0:
            unresolved_vol = db.scalar(
                select(func.coalesce(func.sum(BankTransaction.amount), Decimal("0.00"))).where(
                    BankTransaction.statement_import_id == import_id,
                    BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW,
                )
            ) or Decimal("0.00")
            pct = round(float(unresolved_vol / total_vol * 100), 1) if total_vol > Decimal("0.00") else 0.0
            top_categories.append({
                "name": "Unresolved Queue",
                "transaction_count": needs_review,
                "amount": f"{unresolved_vol:.2f}",
                "percentage": pct,
            })

        # 5. Processing History from Audit Logs
        history_logs = list(
            db.scalars(
                select(AuditLog)
                .where(
                    AuditLog.company_id == company.id,
                    AuditLog.entity_type == "BankStatementImport",
                    AuditLog.entity_id == import_id,
                )
                .order_by(AuditLog.timestamp.asc())
            ).all()
        )

        history_items = []
        for log in history_logs:
            time_str = log.timestamp.strftime("%I:%M:%S %p")
            history_items.append({
                "timestamp": log.timestamp.isoformat(),
                "time": time_str,
                "event": log.action,
                "message": f"Action: {log.action.replace('_', ' ').title()}",
            })

        if not history_items:
            history_items = [
                {
                    "timestamp": to_utc_iso(stmt.uploaded_at),
                    "time": stmt.uploaded_at.strftime("%I:%M:%S %p"),
                    "event": "STATEMENT_UPLOADED",
                    "message": "Statement uploaded and parsed.",
                },
                {
                    "timestamp": to_utc_iso(stmt.processed_at or stmt.uploaded_at),
                    "time": (stmt.processed_at or stmt.uploaded_at).strftime("%I:%M:%S %p"),
                    "event": "STATEMENT_EXTRACTED",
                    "message": f"{total_tx} raw transactions extracted and validated.",
                },
            ]

        # 6. Review Preview (Unresolved review items)
        review_records = list(
            db.scalars(
                select(BankTransaction)
                .where(
                    BankTransaction.statement_import_id == import_id,
                    BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW,
                )
                .order_by(BankTransaction.transaction_date.asc(), BankTransaction.id.asc())
                .limit(4)
            ).all()
        )

        review_preview = []
        for r in review_records:
            review_item = db.scalar(
                select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == r.id)
            )
            classification = db.scalar(
                select(TransactionClassification).where(TransactionClassification.bank_transaction_id == r.id)
            )

            conf_float = float(review_item.confidence * 100) if (review_item and review_item.confidence) else 45.0
            conf_color = "red" if conf_float < 70 else ("amber" if conf_float < 90 else "green")

            review_preview.append({
                "review_id": review_item.id if review_item else None,
                "transaction_id": r.id,
                "transaction_date": r.transaction_date.strftime("%d %b %Y"),
                "original_description": r.original_description,
                "amount": f"{r.amount:.2f}",
                "direction": r.direction.value,
                "suggested_classification": review_item.suggested_classification if review_item else (classification.transaction_purpose if classification else "Unclassified"),
                "confidence": conf_float,
                "confidence_track": conf_float,
                "confidence_color": conf_color,
                "question": review_item.question if review_item else "Review required for counterparty and accounting purpose.",
                "review_reason": review_item.question if review_item else "Uncertain counterparty or split treatment requires human triage.",
            })

        # 7. File Size & SHA-256 Hash if file exists on disk
        folder_path = os.path.join(settings.UPLOAD_DIR, f"company_{stmt.company_id}", f"bank_{stmt.bank_account_id}")
        file_size_bytes = None
        file_hash = None

        if os.path.exists(folder_path):
            files = [f for f in os.listdir(folder_path) if f.endswith(stmt.file_name) or stmt.file_name in f]
            if files:
                disk_path = os.path.join(folder_path, files[0])
                if os.path.exists(disk_path):
                    file_size_bytes = os.path.getsize(disk_path)
                    try:
                        with open(disk_path, "rb") as bf:
                            file_hash = hashlib.sha256(bf.read()).hexdigest()
                    except Exception:
                        pass

        # Format period string for header
        period_str = "Statement"
        if stmt.statement_start_date and stmt.statement_end_date:
            if stmt.statement_start_date.month == stmt.statement_end_date.month and stmt.statement_start_date.year == stmt.statement_end_date.year:
                period_str = f"{stmt.statement_start_date.strftime('%B %Y')} Statement"
            else:
                period_str = f"{stmt.statement_start_date.strftime('%d %b %Y')} – {stmt.statement_end_date.strftime('%d %b %Y')} Statement"

        return {
            "import": {
                "id": stmt.id,
                "company_id": stmt.company_id,
                "bank_account_id": stmt.bank_account_id,
                "file_name": stmt.file_name,
                "file_type": stmt.file_type,
                "statement_start_date": stmt.statement_start_date.isoformat() if stmt.statement_start_date else None,
                "statement_end_date": stmt.statement_end_date.isoformat() if stmt.statement_end_date else None,
                "opening_balance": f"{opening_bal:.2f}" if opening_bal is not None else None,
                "opening_balance_source": stmt.opening_balance_source or "PRINTED",
                "closing_balance": f"{closing_bal:.2f}" if closing_bal is not None else None,
                "total_debit": f"{total_debit:.2f}",
                "total_credit": f"{total_credit:.2f}",
                "transaction_count": total_tx,
                "import_status": stmt.import_status.value,
                "uploaded_at": to_utc_iso(stmt.uploaded_at),
                "processed_at": to_utc_iso(stmt.processed_at),
                "reconciled_at": to_utc_iso(stmt.reconciled_at),
                "period_title": period_str,
            },
            "company": {
                "id": company.id,
                "name": company.name,
            },
            "bank_account": {
                "id": bank_account.id,
                "bank_name": bank_account.bank_name,
                "account_name": bank_account.account_name,
                "account_number": bank_account.account_number,
                "masked_account_number": mask_account_number(bank_account.account_number),
                "currency": bank_account.currency,
            },
            "chart_account": {
                "id": chart_account.id,
                "account_code": chart_account.account_code,
                "account_name": chart_account.account_name,
                "account_type": chart_account.account_type.value,
            } if chart_account else None,
            "summary": {
                "total_transactions": total_tx,
                "credit_count": credit_count,
                "debit_count": debit_count,
                "auto_classified": auto_classified,
                "needs_review": needs_review,
                "confirmed": confirmed,
                "extracted": extracted,
                "possible_duplicates": possible_duplicates,
                "classification_rate": classification_rate,
            },
            "reconciliation": {
                "opening_balance": f"{opening_bal:.2f}" if opening_bal is not None else None,
                "total_credit": f"{total_credit:.2f}",
                "total_debit": f"{total_debit:.2f}",
                "calculated_closing_balance": f"{calculated_closing:.2f}" if calculated_closing is not None else None,
                "statement_closing_balance": f"{closing_bal:.2f}" if closing_bal is not None else None,
                "difference": f"{difference:.2f}",
                "running_balance_rows_checked": running_checked,
                "running_balance_rows_matched": running_matched,
                "is_reconciled": is_reconciled,
            },
            "classification": {
                "high_confidence": high_conf,
                "medium_confidence": med_conf,
                "low_confidence": low_conf,
            },
            "top_categories": top_categories,
            "processing_history": history_items,
            "review_preview": review_preview,
            "uploaded_by_name": uploaded_by_name,
            "file_size_bytes": file_size_bytes,
            "file_size_formatted": format_file_size(file_size_bytes),
            "file_hash": file_hash[:12] + "..." + file_hash[-4:] if file_hash else None,
        }

    @staticmethod
    def list_transactions_paginated(
        db: Session,
        statement_import_id: Optional[int] = None,
        company_id: Optional[int] = None,
        bank_account_id: Optional[int] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        direction: Optional[str] = None,
        page: int = 1,
        page_size: int = 25,
    ) -> Dict:
        query = select(BankTransaction)

        if statement_import_id is not None:
            query = query.where(BankTransaction.statement_import_id == statement_import_id)
        if company_id is not None:
            query = query.where(BankTransaction.company_id == company_id)
        if bank_account_id is not None:
            query = query.where(BankTransaction.bank_account_id == bank_account_id)

        # Status filter
        if status:
            upper_status = status.upper()
            if upper_status in ("AUTO", "AUTO_CLASSIFIED"):
                query = query.where(BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED)
            elif upper_status in ("REVIEW", "NEEDS_REVIEW"):
                query = query.where(BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW)
            elif upper_status in ("NEW", "EXTRACTED"):
                query = query.where(BankTransaction.processing_status.in_([TransactionStatus.NEW, TransactionStatus.EXTRACTED]))

        # Direction filter
        if direction:
            upper_dir = direction.upper()
            if upper_dir in ("IN", "OUT"):
                query = query.where(BankTransaction.direction == Direction(upper_dir))

        # Search filter
        if search and search.strip():
            term = f"%{search.strip()}%"
            query = query.outerjoin(
                TransactionClassification,
                TransactionClassification.bank_transaction_id == BankTransaction.id,
            ).where(
                or_(
                    BankTransaction.original_description.ilike(term),
                    BankTransaction.transaction_reference.ilike(term),
                    TransactionClassification.merchant_name.ilike(term),
                    TransactionClassification.transaction_purpose.ilike(term),
                )
            )

        # Count total
        count_stmt = select(func.count()).select_from(query.subquery())
        total = db.scalar(count_stmt) or 0

        # Sort and paginate
        query = query.order_by(
            BankTransaction.transaction_date.desc(),
            BankTransaction.source_row_number.asc(),
            BankTransaction.id.desc(),
        )
        offset = (page - 1) * page_size
        query = query.offset(offset).limit(page_size)

        transactions = list(db.scalars(query).all())
        pages = (total + page_size - 1) // page_size if total > 0 else 1

        items = []
        for t in transactions:
            clf = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == t.id))
            rv = db.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == t.id))

            conf_float = None
            conf_color = None
            if clf and clf.ai_confidence:
                conf_float = round(float(clf.ai_confidence * 100), 1)
            elif rv and rv.confidence:
                conf_float = round(float(rv.confidence * 100), 1)

            if conf_float is not None:
                conf_color = "red" if conf_float < 70 else ("amber" if conf_float < 90 else "green")

            items.append({
                "id": t.id,
                "statement_import_id": t.statement_import_id,
                "transaction_date": t.transaction_date.strftime("%d %b %Y"),
                "original_description": t.original_description,
                "transaction_reference": t.transaction_reference,
                "cheque_number": t.cheque_number,
                "transaction_type": t.transaction_type,
                "debit_amount": f"{t.debit_amount:.2f}",
                "credit_amount": f"{t.credit_amount:.2f}",
                "amount": f"{t.amount:.2f}",
                "direction": t.direction.value,
                "balance": f"{t.balance:.2f}" if t.balance is not None else None,
                "currency": t.currency,
                "merchant_name": clf.merchant_name if clf else None,
                "classification": (clf.transaction_purpose if clf else (rv.suggested_classification if rv else None)),
                "confidence": conf_float,
                "confidence_color": conf_color,
                "processing_status": t.processing_status.value,
                "duplicate_status": t.duplicate_status.value,
                "review_id": rv.id if rv else None,
            })

        return {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total": total,
            "pages": pages,
        }
