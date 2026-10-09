import io
import csv
from datetime import datetime, timezone
from decimal import Decimal
from typing import Dict, List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import select, func, or_, and_, case

from app.core.enums import Direction, TransactionStatus, DuplicateStatus, ReviewStatus, ClassificationSource
from app.core.exceptions import EntityNotFoundException, CrossCompanyViolationException
from app.models.bank_transaction import BankTransaction
from app.models.bank_account import BankAccount
from app.models.bank_statement_import import BankStatementImport
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.chart_of_account import ChartOfAccount
from app.models.contact import Contact
from app.models.company import Company
from app.services.audit_service import AuditService


def mask_account_number(acc_num: str) -> str:
    if not acc_num or len(acc_num) <= 4:
        return acc_num or "••••"
    return f"•••• {acc_num[-4:]}"


class TransactionService:

    @staticmethod
    def _apply_filters(
        query,
        company_id: Optional[int] = None,
        bank_account_id: Optional[int] = None,
        statement_import_id: Optional[int] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        direction: Optional[str] = None,
        chip: Optional[str] = None,
        period: Optional[str] = None,
    ):
        if company_id is not None:
            query = query.where(BankTransaction.company_id == company_id)
        if bank_account_id is not None:
            query = query.where(BankTransaction.bank_account_id == bank_account_id)
        if statement_import_id is not None:
            query = query.where(BankTransaction.statement_import_id == statement_import_id)

        # Direction / Flow filter
        if direction and direction.strip().upper() != "ALL":
            upper_dir = direction.upper().strip()
            if upper_dir in ("IN", "OUT"):
                query = query.where(BankTransaction.direction == Direction(upper_dir))

        # Status filter
        if status and status.strip().upper() != "ALL":
            upper_st = status.upper().strip()
            if upper_st in ("AUTO", "AUTO_CLASSIFIED"):
                query = query.where(BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED)
            elif upper_st in ("REVIEW", "NEEDS_REVIEW"):
                query = query.where(BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW)
            elif upper_st in ("CONFIRMED", "USER_CONFIRMED"):
                query = query.where(BankTransaction.processing_status == TransactionStatus.CONFIRMED)
            elif upper_st in ("NEW", "EXTRACTED"):
                query = query.where(BankTransaction.processing_status.in_([TransactionStatus.NEW, TransactionStatus.EXTRACTED]))

        # Period filter (format 'YYYY-MM' or 'Month Year')
        if period and period.strip():
            p = period.strip()
            # If formatted like 2026-10
            if len(p) == 7 and p[4] == "-":
                try:
                    year, month = int(p[:4]), int(p[5:7])
                    query = query.where(
                        func.extract("year", BankTransaction.transaction_date) == year,
                        func.extract("month", BankTransaction.transaction_date) == month,
                    )
                except ValueError:
                    pass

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
                    BankTransaction.cheque_number.ilike(term),
                    TransactionClassification.merchant_name.ilike(term),
                    TransactionClassification.transaction_purpose.ilike(term),
                    TransactionClassification.classification_type.ilike(term),
                )
            )

        # Quick Chips filter
        if chip and chip.strip().lower() != "all":
            c = chip.lower().strip()
            if c == "review":
                query = query.where(BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW)
            elif c == "high":
                query = query.outerjoin(
                    TransactionClassification,
                    TransactionClassification.bank_transaction_id == BankTransaction.id,
                ).where(TransactionClassification.ai_confidence >= Decimal("0.90"))
            elif c == "medium":
                query = query.outerjoin(
                    TransactionClassification,
                    TransactionClassification.bank_transaction_id == BankTransaction.id,
                ).where(
                    and_(
                        TransactionClassification.ai_confidence >= Decimal("0.70"),
                        TransactionClassification.ai_confidence < Decimal("0.90"),
                    )
                )
            elif c == "unclassified":
                query = query.outerjoin(
                    TransactionClassification,
                    TransactionClassification.bank_transaction_id == BankTransaction.id,
                ).where(
                    or_(
                        TransactionClassification.id.is_(None),
                        TransactionClassification.classification_type.is_(None),
                        TransactionClassification.transaction_purpose.ilike("%unclassified%"),
                    )
                )
            elif c == "in":
                query = query.where(BankTransaction.direction == Direction.IN)
            elif c == "out":
                query = query.where(BankTransaction.direction == Direction.OUT)
            elif c == "confirmed":
                query = query.where(BankTransaction.processing_status == TransactionStatus.CONFIRMED)
            elif c == "duplicates":
                query = query.where(BankTransaction.duplicate_status == DuplicateStatus.POSSIBLE_DUPLICATE)

        return query

    @classmethod
    def get_summary(
        cls,
        db: Session,
        company_id: Optional[int] = None,
        bank_account_id: Optional[int] = None,
        statement_import_id: Optional[int] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        direction: Optional[str] = None,
        chip: Optional[str] = None,
        period: Optional[str] = None,
    ) -> Dict:
        base_query = select(BankTransaction.id)
        filtered_query = cls._apply_filters(
            base_query,
            company_id=company_id,
            bank_account_id=bank_account_id,
            statement_import_id=statement_import_id,
            search=search,
            status=status,
            direction=direction,
            chip=chip,
            period=period,
        )
        filtered_subq = filtered_query.subquery()

        # Aggregations
        agg_stmt = (
            select(
                func.count(BankTransaction.id).label("total_count"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.direction == Direction.IN, BankTransaction.amount),
                            else_=Decimal("0.00"),
                        )
                    ),
                    Decimal("0.00"),
                ).label("total_inflow"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.direction == Direction.OUT, BankTransaction.amount),
                            else_=Decimal("0.00"),
                        )
                    ),
                    Decimal("0.00"),
                ).label("total_outflow"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED, 1),
                            else_=0,
                        )
                    ),
                    0,
                ).label("auto_classified"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW, 1),
                            else_=0,
                        )
                    ),
                    0,
                ).label("needs_review"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.processing_status == TransactionStatus.CONFIRMED, 1),
                            else_=0,
                        )
                    ),
                    0,
                ).label("user_confirmed"),
                func.coalesce(
                    func.sum(
                        case(
                            (BankTransaction.duplicate_status == DuplicateStatus.POSSIBLE_DUPLICATE, 1),
                            else_=0,
                        )
                    ),
                    0,
                ).label("possible_duplicates"),
            )
            .select_from(BankTransaction)
            .join(filtered_subq, BankTransaction.id == filtered_subq.c.id)
        )


        row = db.execute(agg_stmt).one()

        total_count = int(row.total_count or 0)
        auto_count = int(row.auto_classified or 0)
        confirmed_count = int(row.user_confirmed or 0)
        rate = round(float((auto_count + confirmed_count) / total_count * 100), 1) if total_count > 0 else 0.0

        return {
            "total_transactions": total_count,
            "total_inflow": f"{Decimal(row.total_inflow):.2f}",
            "total_outflow": f"{Decimal(row.total_outflow):.2f}",
            "auto_classified": auto_count,
            "needs_review": int(row.needs_review or 0),
            "user_confirmed": confirmed_count,
            "classification_rate": rate,
            "possible_duplicates": int(row.possible_duplicates or 0),
        }

    @classmethod
    def list_transactions(
        cls,
        db: Session,
        company_id: Optional[int] = None,
        bank_account_id: Optional[int] = None,
        statement_import_id: Optional[int] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        direction: Optional[str] = None,
        chip: Optional[str] = None,
        period: Optional[str] = None,
        page: int = 1,
        page_size: int = 50,
    ) -> Dict:
        base_query = select(BankTransaction)
        filtered_query = cls._apply_filters(
            base_query,
            company_id=company_id,
            bank_account_id=bank_account_id,
            statement_import_id=statement_import_id,
            search=search,
            status=status,
            direction=direction,
            chip=chip,
            period=period,
        )

        # Count total
        count_stmt = select(func.count()).select_from(filtered_query.subquery())
        total = db.scalar(count_stmt) or 0

        # Sort by date desc, id desc (safe for MySQL)
        sorted_query = filtered_query.order_by(
            BankTransaction.transaction_date.desc(),
            BankTransaction.source_row_number.asc(),
            BankTransaction.id.desc(),
        )

        offset = (page - 1) * page_size
        paged_query = sorted_query.offset(offset).limit(page_size)
        transactions = list(db.scalars(paged_query).all())

        pages = (total + page_size - 1) // page_size if total > 0 else 1

        items = []
        for t in transactions:
            clf = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == t.id))
            rv = db.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == t.id))
            b_acc = db.get(BankAccount, t.bank_account_id)

            conf_float = None
            conf_color = "muted"
            if clf and clf.ai_confidence is not None:
                conf_float = round(float(clf.ai_confidence * 100), 1)
            elif rv and rv.confidence is not None:
                conf_float = round(float(rv.confidence * 100), 1)

            if conf_float is not None:
                if conf_float >= 90:
                    conf_color = "green"
                elif conf_float >= 70:
                    conf_color = "amber"
                else:
                    conf_color = "red"

            # Determine badge status
            display_status = "new"
            if t.processing_status == TransactionStatus.AUTO_CLASSIFIED:
                display_status = "auto"
            elif t.processing_status == TransactionStatus.NEEDS_REVIEW:
                display_status = "review"
            elif t.processing_status == TransactionStatus.CONFIRMED:
                display_status = "confirmed"

            items.append({
                "id": t.id,
                "statement_import_id": t.statement_import_id,
                "bank_account_id": t.bank_account_id,
                "bank_name": b_acc.bank_name if b_acc else "",
                "account_display": f"{b_acc.bank_name} {mask_account_number(b_acc.account_number)}" if b_acc else "",
                "transaction_date": t.transaction_date.strftime("%d %b %Y"),
                "original_description": t.original_description,
                "transaction_reference": t.transaction_reference or "—",
                "cheque_number": t.cheque_number or "—",
                "flow": t.direction.value,
                "direction": t.direction.value,
                "amount": f"{t.amount:.2f}",
                "debit_amount": f"{t.debit_amount:.2f}",
                "credit_amount": f"{t.credit_amount:.2f}",
                "formatted_amount": f"{'+' if t.direction == Direction.IN else '-'}{t.currency} {t.amount:,.2f}",
                "balance": f"{t.balance:.2f}" if t.balance is not None else "—",
                "currency": t.currency,
                "transaction_type": t.transaction_type,
                "normalized_entity": clf.merchant_name if (clf and clf.merchant_name) else "Unknown Counterparty",
                "merchant_name": clf.merchant_name if (clf and clf.merchant_name) else None,
                "classification": (clf.classification_type or clf.transaction_purpose) if clf else (rv.suggested_classification if rv else "Unclassified"),
                "confidence": conf_float,
                "confidence_color": conf_color,
                "status": display_status,
                "raw_status": t.processing_status.value,
                "processing_status": t.processing_status.value,
                "duplicate_status": t.duplicate_status.value,
                "requires_review": (t.processing_status == TransactionStatus.NEEDS_REVIEW),
            })

        return {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total": total,
            "pages": pages,
        }

    @classmethod
    def get_transaction_detail(cls, db: Session, transaction_id: int) -> Dict:
        tx = db.get(BankTransaction, transaction_id)
        if not tx:
            raise EntityNotFoundException("BankTransaction", transaction_id)

        bank_acc = db.get(BankAccount, tx.bank_account_id)
        clf = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == tx.id))
        rv = db.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id))
        stmt = db.get(BankStatementImport, tx.statement_import_id) if tx.statement_import_id else None

        conf_float = 0.0
        if clf and clf.ai_confidence is not None:
            conf_float = round(float(clf.ai_confidence * 100), 1)
        elif rv and rv.confidence is not None:
            conf_float = round(float(rv.confidence * 100), 1)

        tier = "High Confidence" if conf_float >= 90 else ("Medium Confidence" if conf_float >= 70 else "Low Confidence")

        suggested_account_name = None
        suggested_account_code = None
        account_id = None
        if clf and clf.suggested_account_id:
            account_id = clf.suggested_account_id
            coa = db.get(ChartOfAccount, clf.suggested_account_id)
            if coa:
                suggested_account_name = coa.account_name
                suggested_account_code = coa.account_code
        elif rv and rv.suggested_account_id:
            account_id = rv.suggested_account_id
            coa = db.get(ChartOfAccount, rv.suggested_account_id)
            if coa:
                suggested_account_name = coa.account_name
                suggested_account_code = coa.account_code

        reason_text = "Transaction classified automatically by pattern match."
        if clf and clf.ai_reason:
            reason_text = clf.ai_reason
        elif rv and rv.question:
            reason_text = rv.question

        return {
            "id": tx.id,
            "company_id": tx.company_id,
            "bank_account_id": tx.bank_account_id,
            "statement_import_id": tx.statement_import_id,
            "import_batch": f"Batch #{stmt.file_name}" if stmt else "Direct / Manual",
            "transaction_date": tx.transaction_date.strftime("%d %b %Y"),
            "original_description": tx.original_description,
            "transaction_reference": tx.transaction_reference or "—",
            "flow": tx.direction.value,
            "amount": f"{tx.amount:.2f}",
            "formatted_amount": f"{'+' if tx.direction == Direction.IN else '-'}{tx.currency} {tx.amount:,.2f}",
            "amount_color": "var(--green)" if tx.direction == Direction.IN else "var(--text)",
            "balance": f"{tx.currency} {tx.balance:,.2f}" if tx.balance is not None else "—",
            "bank_account": f"{bank_acc.bank_name} {mask_account_number(bank_acc.account_number)}" if bank_acc else "",
            "normalized_entity": clf.merchant_name if (clf and clf.merchant_name) else "Unknown Counterparty",
            "counterparty_id": clf.counterparty_id if clf else None,
            "classification": (clf.classification_type or clf.transaction_purpose) if clf else (rv.suggested_classification if rv else "Unclassified"),
            "suggested_account_id": account_id,
            "suggested_account_name": suggested_account_name,
            "suggested_account_code": suggested_account_code,
            "confidence": conf_float,
            "confidence_tier": tier,
            "reason": reason_text,
            "processing_status": tx.processing_status.value,
            "user_confirmed": clf.user_confirmed if clf else False,
            "confirmed_at": clf.confirmed_at.isoformat() if (clf and clf.confirmed_at) else None,
            "review_queue_id": rv.id if rv else None,
        }

    @classmethod
    def confirm_classification(
        cls,
        db: Session,
        transaction_id: int,
        contact_id: Optional[int] = None,
        merchant_name: Optional[str] = None,
        suggested_account_id: Optional[int] = None,
        classification_type: Optional[str] = None,
        audit_memo: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict:
        tx = db.get(BankTransaction, transaction_id)
        if not tx:
            raise EntityNotFoundException("BankTransaction", transaction_id)

        now = datetime.now(timezone.utc)

        # Validate COA if provided
        coa = None
        if suggested_account_id:
            coa = db.get(ChartOfAccount, suggested_account_id)
            if not coa:
                raise EntityNotFoundException("ChartOfAccount", suggested_account_id)
            if coa.company_id != tx.company_id:
                raise CrossCompanyViolationException("Selected Chart of Account does not belong to the transaction's company")

        # Validate Contact if provided
        contact = None
        if contact_id:
            contact = db.get(Contact, contact_id)
            if not contact:
                raise EntityNotFoundException("Contact", contact_id)
            if contact.company_id != tx.company_id:
                raise CrossCompanyViolationException("Selected Contact does not belong to the transaction's company")
            if not merchant_name:
                merchant_name = contact.name

        # Find or create TransactionClassification record (keeping raw bank tx immutable)
        clf = db.scalar(
            select(TransactionClassification).where(TransactionClassification.bank_transaction_id == tx.id)
        )

        old_clf_data = {}
        if not clf:
            clf = TransactionClassification(
                bank_transaction_id=tx.id,
                company_id=tx.company_id,
                merchant_name=merchant_name,
                classification_type=classification_type or (coa.account_name if coa else None),
                transaction_purpose=classification_type or (coa.account_name if coa else None),
                suggested_account_id=suggested_account_id,
                counterparty_id=contact_id,
                counterparty_type=contact.type if contact else None,
                classification_source=ClassificationSource.USER,
                requires_review=False,
                user_confirmed=True,
                confirmed_by=user_id,
                confirmed_at=now,
                ai_reason=audit_memo or "Manually confirmed by user",
            )
            db.add(clf)
        else:
            old_clf_data = {
                "merchant_name": clf.merchant_name,
                "suggested_account_id": clf.suggested_account_id,
                "classification_type": clf.classification_type,
                "user_confirmed": clf.user_confirmed,
            }
            if merchant_name:
                clf.merchant_name = merchant_name
            if contact_id:
                clf.counterparty_id = contact_id
                if contact:
                    clf.counterparty_type = contact.type
            if suggested_account_id:
                clf.suggested_account_id = suggested_account_id
            if classification_type:
                clf.classification_type = classification_type
                clf.transaction_purpose = classification_type
            elif coa:
                clf.classification_type = coa.account_name
                clf.transaction_purpose = coa.account_name

            clf.requires_review = False
            clf.user_confirmed = True
            clf.confirmed_by = user_id
            clf.confirmed_at = now
            clf.classification_source = ClassificationSource.USER
            if audit_memo:
                clf.ai_reason = f"Confirmed with memo: {audit_memo}"

        # Update BankTransaction processing_status only (DO NOT mutate raw amounts, dates, or narratives)
        tx.processing_status = TransactionStatus.CONFIRMED

        # Resolve any review queue item
        rv = db.scalar(
            select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id)
        )
        if rv:
            rv.status = ReviewStatus.RESOLVED
            rv.user_answer = audit_memo or f"Confirmed: {clf.classification_type} / {clf.merchant_name}"
            rv.resolved_by = user_id
            rv.resolved_at = now

        db.commit()
        db.refresh(tx)
        db.refresh(clf)

        # Audit Log
        AuditService.log_event(
            db=db,
            company_id=tx.company_id,
            entity_type="TransactionClassification",
            entity_id=clf.id,
            action="CONFIRM_CLASSIFICATION",
            old_value=old_clf_data,
            new_value={
                "bank_transaction_id": tx.id,
                "merchant_name": clf.merchant_name,
                "suggested_account_id": clf.suggested_account_id,
                "classification_type": clf.classification_type,
                "user_confirmed": True,
                "confirmed_at": now.isoformat(),
                "audit_memo": audit_memo,
            },
            user_id=user_id,
            ai_or_user="USER",
        )

        return cls.get_transaction_detail(db, tx.id)

    @classmethod
    def bulk_mark_review(cls, db: Session, transaction_ids: List[int], question: str = "Marked for review by user") -> Dict:
        now = datetime.now(timezone.utc)
        count = 0
        for tx_id in transaction_ids:
            tx = db.get(BankTransaction, tx_id)
            if not tx:
                continue

            tx.processing_status = TransactionStatus.NEEDS_REVIEW

            # Check or create review item
            rv = db.scalar(
                select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id)
            )
            if not rv:
                rv = TransactionReviewQueue(
                    bank_transaction_id=tx.id,
                    question=question,
                    status=ReviewStatus.PENDING,
                )
                db.add(rv)
            else:
                rv.status = ReviewStatus.PENDING
                rv.question = question

            count += 1

        db.commit()
        return {"success": True, "updated_count": count}

    EXPORT_HEADERS = [
        "Transaction ID",
        "Date",
        "Bank Account",
        "Bank Narrative / Raw Description",
        "Reference",
        "Flow",
        "Debit",
        "Credit",
        "Amount",
        "Currency",
        "Balance",
        "Normalized Entity",
        "Classification",
        "COA Account",
        "Confidence",
        "Classification Source",
        "Status",
        "Statement Import",
        "Created At",
    ]

    @classmethod
    def _get_export_records(
        cls,
        db: Session,
        company_id: Optional[int] = None,
        bank_account_id: Optional[int] = None,
        statement_import_id: Optional[int] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        direction: Optional[str] = None,
        chip: Optional[str] = None,
        period: Optional[str] = None,
    ) -> List[List]:
        base_query = select(BankTransaction)
        filtered_query = cls._apply_filters(
            base_query,
            company_id=company_id,
            bank_account_id=bank_account_id,
            statement_import_id=statement_import_id,
            search=search,
            status=status,
            direction=direction,
            chip=chip,
            period=period,
        ).order_by(
            BankTransaction.transaction_date.desc(),
            BankTransaction.id.desc(),
        )

        transactions = list(db.scalars(filtered_query).all())
        rows = []
        for t in transactions:
            clf = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == t.id))
            rv = db.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == t.id))
            b_acc = db.get(BankAccount, t.bank_account_id)
            stmt = db.get(BankStatementImport, t.statement_import_id) if t.statement_import_id else None

            coa = None
            if clf and clf.suggested_account_id:
                coa = db.get(ChartOfAccount, clf.suggested_account_id)
            elif rv and rv.suggested_account_id:
                coa = db.get(ChartOfAccount, rv.suggested_account_id)

            conf_str = ""
            if clf and clf.ai_confidence is not None:
                conf_str = f"{clf.ai_confidence * 100:.1f}%"
            elif rv and rv.confidence is not None:
                conf_str = f"{rv.confidence * 100:.1f}%"

            coa_str = f"{coa.account_code} - {coa.account_name}" if coa else ""
            clf_source = ""
            if clf and clf.classification_source:
                clf_source = clf.classification_source.value if hasattr(clf.classification_source, "value") else str(clf.classification_source)

            rows.append([
                t.id,
                t.transaction_date.strftime("%Y-%m-%d"),
                f"{b_acc.bank_name} {mask_account_number(b_acc.account_number)}" if b_acc else "",
                t.original_description,
                t.transaction_reference or "",
                t.direction.value,
                f"{t.debit_amount:.2f}",
                f"{t.credit_amount:.2f}",
                f"{t.amount:.2f}",
                t.currency,
                f"{t.balance:.2f}" if t.balance is not None else "",
                clf.merchant_name if (clf and clf.merchant_name) else "",
                (clf.classification_type or clf.transaction_purpose) if clf else (rv.suggested_classification if rv else ""),
                coa_str,
                conf_str,
                clf_source,
                t.processing_status.value,
                stmt.file_name if stmt else "",
                t.created_at.strftime("%Y-%m-%d %H:%M:%S") if t.created_at else "",
            ])
        return rows

    @classmethod
    def export_csv(cls, db: Session, **kwargs) -> str:
        rows = cls._get_export_records(db, **kwargs)
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(cls.EXPORT_HEADERS)
        for row in rows:
            writer.writerow(row)
        return output.getvalue()

    @classmethod
    def export_xlsx(cls, db: Session, **kwargs) -> bytes:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment
        rows = cls._get_export_records(db, **kwargs)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Transactions"

        header_font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        header_fill = PatternFill(start_color="111827", end_color="111827", fill_type="solid")
        ws.append(cls.EXPORT_HEADERS)

        for col_idx in range(1, len(cls.EXPORT_HEADERS) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")

        data_font = Font(name="Arial", size=9)
        for r_idx, row in enumerate(rows, start=2):
            ws.append(row)
            for c_idx in range(1, len(row) + 1):
                cell = ws.cell(row=r_idx, column=c_idx)
                cell.font = data_font

        for col in ws.columns:
            max_len = max(len(str(cell.value or '')) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws.column_dimensions[col_letter].width = min(max(max_len + 3, 12), 45)

        output = io.BytesIO()
        wb.save(output)
        return output.getvalue()
