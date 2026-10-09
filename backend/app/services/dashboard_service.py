from datetime import date
from decimal import Decimal
from typing import Optional, List, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import select, func, and_, case, desc

from app.core.enums import Direction, TransactionStatus, ReviewStatus
from app.core.exceptions import EntityNotFoundException, ValidationException, CrossCompanyViolationException
from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.bank_statement_import import BankStatementImport
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    DashboardCompany,
    DashboardPeriod,
    DashboardOverview,
    DashboardClassification,
    DashboardCategory,
    DashboardCashFlow,
    DashboardReviewItem,
    DashboardBankAccount,
    DashboardImport,
    DashboardTransaction,
)


def _subtract_months(dt: date, months_to_subtract: int) -> date:
    """Helper to subtract months using pure standard library datetime logic."""
    year = dt.year
    month = dt.month - months_to_subtract
    while month <= 0:
        month += 12
        year -= 1
    return date(year, month, 1)


def _get_month_end(year: int, month: int) -> date:
    """Helper to get the last date of a year/month."""
    if month == 12:
        return date(year, 12, 31)
    # Day 1 of next month minus 1 day
    next_month_day1 = date(year, month + 1, 1)
    from datetime import timedelta
    return next_month_day1 - timedelta(days=1)


class DashboardService:
    @staticmethod
    def get_default_period_dates(db: Session, company_id: int) -> tuple[date, date]:
        today = date.today()
        current_month_start = date(today.year, today.month, 1)
        current_month_end = _get_month_end(today.year, today.month)

        # 1. Check if current month has actual bank transactions
        has_curr = db.scalar(
            select(func.count(BankTransaction.id)).where(
                BankTransaction.company_id == company_id,
                BankTransaction.transaction_date >= current_month_start,
                BankTransaction.transaction_date <= current_month_end,
            )
        )
        if has_curr and has_curr > 0:
            return current_month_start, current_month_end

        # 2. Find latest transaction month for this company strictly based on BankTransaction.transaction_date
        latest_tx_date = db.scalar(
            select(BankTransaction.transaction_date)
            .where(BankTransaction.company_id == company_id)
            .order_by(desc(BankTransaction.transaction_date))
            .limit(1)
        )
        if latest_tx_date:
            return date(latest_tx_date.year, latest_tx_date.month, 1), _get_month_end(latest_tx_date.year, latest_tx_date.month)

        # 3. Fallback to current calendar month if no transactions exist at all
        return current_month_start, current_month_end

    @staticmethod
    def get_available_periods(db: Session, company_id: int) -> Dict[str, Any]:
        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        today = date.today()
        current_year = today.year
        current_month = today.month
        current_month_start = date(current_year, current_month, 1)
        current_month_end = _get_month_end(current_year, current_month)

        # Check current month transactions
        curr_tx_count = db.scalar(
            select(func.count(BankTransaction.id)).where(
                BankTransaction.company_id == company_id,
                BankTransaction.transaction_date >= current_month_start,
                BankTransaction.transaction_date <= current_month_end,
            )
        ) or 0

        # Query distinct year and month of transactions for this company strictly from BankTransaction.transaction_date
        tx_periods_raw = db.execute(
            select(
                func.extract("year", BankTransaction.transaction_date).label("yr"),
                func.extract("month", BankTransaction.transaction_date).label("mo"),
                func.count(BankTransaction.id).label("cnt"),
            )
            .where(BankTransaction.company_id == company_id)
            .group_by("yr", "mo")
            .order_by(desc("yr"), desc("mo"))
        ).all()

        period_dict: Dict[str, Dict[str, Any]] = {}
        for row in tx_periods_raw:
            if row.yr and row.mo:
                y = int(row.yr)
                m = int(row.mo)
                key = f"{y:04d}-{m:02d}"
                period_dict[key] = {
                    "year": y,
                    "month": m,
                    "period_key": key,
                    "label": date(y, m, 1).strftime("%B %Y"),
                    "transaction_count": int(row.cnt or 0),
                    "start_date": date(y, m, 1).isoformat(),
                    "end_date": _get_month_end(y, m).isoformat(),
                }

        # Ensure current calendar month is always present in available periods (for selection even if 0 transactions)
        curr_key = f"{current_year:04d}-{current_month:02d}"
        if curr_key not in period_dict:
            period_dict[curr_key] = {
                "year": current_year,
                "month": current_month,
                "period_key": curr_key,
                "label": date(current_year, current_month, 1).strftime("%B %Y"),
                "transaction_count": curr_tx_count,
                "start_date": current_month_start.isoformat(),
                "end_date": current_month_end.isoformat(),
            }

        # Sort periods descending by (year, month)
        sorted_periods = sorted(
            list(period_dict.values()),
            key=lambda p: (p["year"], p["month"]),
            reverse=True,
        )

        # Determine default period strictly from BankTransaction.transaction_date
        default_start, default_end = DashboardService.get_default_period_dates(db, company_id)
        default_key = f"{default_start.year:04d}-{default_start.month:02d}"
        default_has_tx = (
            period_dict.get(default_key, {}).get("transaction_count", 0) > 0
            if default_key in period_dict
            else False
        )
        is_fallback = (default_key != curr_key) and default_has_tx

        return {
            "company_id": company_id,
            "current_period": {
                "year": current_year,
                "month": current_month,
                "period_key": curr_key,
                "label": date(current_year, current_month, 1).strftime("%B %Y"),
                "has_transactions": curr_tx_count > 0,
            },
            "default_period": {
                "year": default_start.year,
                "month": default_start.month,
                "period_key": default_key,
                "label": default_start.strftime("%B %Y"),
                "is_fallback": is_fallback,
                "start_date": default_start.isoformat(),
                "end_date": default_end.isoformat(),
            },
            "periods": sorted_periods,
        }

    @staticmethod
    def get_summary(
        db: Session,
        company_id: int,
        start_date: date,
        end_date: date,
        bank_account_id: Optional[int] = None,
    ) -> DashboardSummaryResponse:
        # 1. Validation
        if start_date > end_date:
            raise ValidationException("start_date cannot be later than end_date")

        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        if bank_account_id is not None:
            bank_account = db.get(BankAccount, bank_account_id)
            if not bank_account:
                raise EntityNotFoundException("BankAccount", bank_account_id)
            if bank_account.company_id != company_id:
                raise CrossCompanyViolationException(
                    f"Bank account {bank_account_id} does not belong to company {company_id}"
                )

        # Base filter conditions for transactions in the selected period
        base_filters = [
            BankTransaction.company_id == company_id,
            BankTransaction.transaction_date >= start_date,
            BankTransaction.transaction_date <= end_date,
        ]
        if bank_account_id is not None:
            base_filters.append(BankTransaction.bank_account_id == bank_account_id)

        # 2. Overview & Classification aggregations in a single query
        overview_query = (
            select(
                func.count(BankTransaction.id).label("total_tx"),
                func.coalesce(
                    func.sum(
                        case((BankTransaction.direction == Direction.IN, BankTransaction.amount), else_=Decimal("0.00"))
                    ),
                    Decimal("0.00"),
                ).label("money_in"),
                func.coalesce(
                    func.sum(
                        case((BankTransaction.direction == Direction.OUT, BankTransaction.amount), else_=Decimal("0.00"))
                    ),
                    Decimal("0.00"),
                ).label("money_out"),
                func.count(
                    case((BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW, 1), else_=None)
                ).label("needs_review_count"),
                func.count(
                    case((BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED, 1), else_=None)
                ).label("auto_classified_count"),
                func.count(
                    case((BankTransaction.processing_status == TransactionStatus.CONFIRMED, 1), else_=None)
                ).label("user_confirmed_count"),
            )
            .where(and_(*base_filters))
        )
        overview_res = db.execute(overview_query).one()

        total_tx = overview_res.total_tx or 0
        money_in: Decimal = overview_res.money_in
        money_out: Decimal = overview_res.money_out
        auto_classified_count = overview_res.auto_classified_count or 0
        user_confirmed_count = overview_res.user_confirmed_count or 0

        # Selected-period pending reviews count (strictly joined to BankTransaction and scoped to date range)
        period_review_filters = [
            BankTransaction.company_id == company_id,
            BankTransaction.transaction_date >= start_date,
            BankTransaction.transaction_date <= end_date,
            TransactionReviewQueue.status == ReviewStatus.PENDING,
        ]
        if bank_account_id is not None:
            period_review_filters.append(BankTransaction.bank_account_id == bank_account_id)

        period_needs_review_count = db.scalar(
            select(func.count(TransactionReviewQueue.id))
            .join(BankTransaction, TransactionReviewQueue.bank_transaction_id == BankTransaction.id)
            .where(and_(*period_review_filters))
        ) or 0

        # Global unresolved reviews count for this active company (matching sidebar badge definition)
        global_review_filters = [
            BankTransaction.company_id == company_id,
            TransactionReviewQueue.status == ReviewStatus.PENDING,
        ]
        if bank_account_id is not None:
            global_review_filters.append(BankTransaction.bank_account_id == bank_account_id)

        global_needs_review_count = db.scalar(
            select(func.count(TransactionReviewQueue.id))
            .join(BankTransaction, TransactionReviewQueue.bank_transaction_id == BankTransaction.id)
            .where(and_(*global_review_filters))
        ) or 0

        needs_review_count = period_needs_review_count

        # Classification rate: (auto_classified + user_confirmed) / total_tx * 100
        classified_count = auto_classified_count + user_confirmed_count
        classification_rate = (
            round((classified_count / total_tx) * 100.0, 1) if total_tx > 0 else 0.0
        )

        # Confidence distribution based on transaction_classifications
        conf_query = (
            select(
                func.count(
                    case((TransactionClassification.ai_confidence >= Decimal("0.9000"), 1), else_=None)
                ).label("high_conf"),
                func.count(
                    case(
                        (
                            and_(
                                TransactionClassification.ai_confidence >= Decimal("0.7000"),
                                TransactionClassification.ai_confidence < Decimal("0.9000"),
                            ),
                            1,
                        ),
                        else_=None,
                    )
                ).label("med_conf"),
                func.count(
                    case((TransactionClassification.ai_confidence < Decimal("0.7000"), 1), else_=None)
                ).label("low_conf"),
            )
            .join(BankTransaction, TransactionClassification.bank_transaction_id == BankTransaction.id)
            .where(and_(*base_filters))
        )
        conf_res = db.execute(conf_query).one()
        high_conf = conf_res.high_conf or 0
        med_conf = conf_res.med_conf or 0
        low_conf = conf_res.low_conf or 0

        # 3. Category Breakdown (Top 6 outgoing categories by amount)
        cat_query = (
            select(
                func.coalesce(TransactionClassification.classification_type, "Uncategorized").label("category_name"),
                func.sum(BankTransaction.amount).label("category_amount"),
            )
            .join(TransactionClassification, BankTransaction.id == TransactionClassification.bank_transaction_id)
            .where(
                and_(
                    *base_filters,
                    BankTransaction.direction == Direction.OUT,
                )
            )
            .group_by("category_name")
            .order_by(desc("category_amount"))
            .limit(6)
        )
        cat_rows = db.execute(cat_query).all()
        categories: List[DashboardCategory] = []
        for row in cat_rows:
            cat_amt = row.category_amount or Decimal("0.00")
            pct = round(float((cat_amt / money_out) * 100), 1) if money_out > 0 else 0.0
            categories.append(
                DashboardCategory(
                    name=str(row.category_name),
                    amount=f"{cat_amt:.2f}",
                    percentage=pct,
                )
            )

        # 4. Cash Flow (Trailing 6 months ending at end_date)
        cash_flow_months = []
        for i in range(5, -1, -1):
            m_date = _subtract_months(end_date, i)
            cash_flow_months.append(m_date.strftime("%Y-%m"))

        start_cf_date = _subtract_months(end_date, 5)
        end_cf_date = _get_month_end(end_date.year, end_date.month)

        cf_filters = [
            BankTransaction.company_id == company_id,
            BankTransaction.transaction_date >= start_cf_date,
            BankTransaction.transaction_date <= end_cf_date,
        ]
        if bank_account_id is not None:
            cf_filters.append(BankTransaction.bank_account_id == bank_account_id)

        # Use portable SQLite/MySQL month extraction
        month_expr = func.substr(func.cast(BankTransaction.transaction_date, func.VARCHAR if hasattr(func, "VARCHAR") else None), 1, 7) if False else None
        # In SQLAlchemy with MySQL/SQLite compatibility:
        # SQLite: strftime('%Y-%m', transaction_date), MySQL: date_format(transaction_date, '%Y-%m')
        # We can extract year and month portably:
        cf_query = (
            select(
                func.extract("year", BankTransaction.transaction_date).label("yr"),
                func.extract("month", BankTransaction.transaction_date).label("mo"),
                func.coalesce(
                    func.sum(case((BankTransaction.direction == Direction.IN, BankTransaction.amount), else_=Decimal("0.00"))),
                    Decimal("0.00"),
                ).label("m_in"),
                func.coalesce(
                    func.sum(case((BankTransaction.direction == Direction.OUT, BankTransaction.amount), else_=Decimal("0.00"))),
                    Decimal("0.00"),
                ).label("m_out"),
            )
            .where(and_(*cf_filters))
            .group_by("yr", "mo")
        )
        cf_rows_raw = db.execute(cf_query).all()
        cf_rows = {}
        for r in cf_rows_raw:
            period_key = f"{int(r.yr):04d}-{int(r.mo):02d}"
            cf_rows[period_key] = r

        cash_flow: List[DashboardCashFlow] = []
        for period_key in cash_flow_months:
            row_data = cf_rows.get(period_key)
            if row_data:
                cash_flow.append(
                    DashboardCashFlow(
                        period=period_key,
                        money_in=f"{row_data.m_in:.2f}",
                        money_out=f"{row_data.m_out:.2f}",
                    )
                )
            else:
                cash_flow.append(
                    DashboardCashFlow(
                        period=period_key,
                        money_in="0.00",
                        money_out="0.00",
                    )
                )

        # 5. Review items preview (Maximum 4 unresolved review items)
        rev_query = (
            select(
                TransactionReviewQueue.id.label("review_id"),
                TransactionReviewQueue.bank_transaction_id.label("tx_id"),
                TransactionReviewQueue.suggested_classification,
                TransactionReviewQueue.confidence,
                TransactionReviewQueue.question,
                BankTransaction.transaction_date,
                BankTransaction.original_description,
                BankTransaction.amount,
                BankTransaction.direction,
            )
            .join(BankTransaction, TransactionReviewQueue.bank_transaction_id == BankTransaction.id)
            .where(
                and_(
                    *base_filters,
                    TransactionReviewQueue.status == ReviewStatus.PENDING,
                )
            )
            .order_by(BankTransaction.transaction_date.asc(), TransactionReviewQueue.id.asc())
            .limit(4)
        )
        rev_rows = db.execute(rev_query).all()
        review_items: List[DashboardReviewItem] = []
        for r in rev_rows:
            conf_val = float(r.confidence * 100) if r.confidence is not None else None
            review_items.append(
                DashboardReviewItem(
                    transaction_id=r.tx_id,
                    date=r.transaction_date,
                    description=r.original_description,
                    amount=f"{r.amount:.2f}",
                    direction=r.direction.value,
                    suggested_classification=r.suggested_classification,
                    confidence=round(conf_val, 1) if conf_val is not None else None,
                    reason=r.question,
                )
            )

        # 6. Bank accounts (Top 4 active accounts for company)
        bank_accounts_query = (
            select(BankAccount)
            .where(and_(BankAccount.company_id == company_id, BankAccount.is_active == True))
            .limit(4)
        )
        bank_accounts_list = list(db.scalars(bank_accounts_query).all())
        bank_accounts: List[DashboardBankAccount] = []

        for b in bank_accounts_list:
            raw_acc = b.account_number or ""
            masked = f"•••• {raw_acc[-4:]}" if len(raw_acc) >= 4 else raw_acc

            latest_tx = db.scalar(
                select(BankTransaction.balance)
                .where(BankTransaction.bank_account_id == b.id)
                .order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
                .limit(1)
            )
            curr_balance = latest_tx if latest_tx is not None else b.opening_balance

            bank_accounts.append(
                DashboardBankAccount(
                    id=b.id,
                    bank_name=b.bank_name,
                    account_name=b.account_name,
                    masked_account_number=masked,
                    currency=b.currency,
                    balance=f"{curr_balance:.2f}",
                    is_active=b.is_active,
                )
            )

        # 7. Recent Statement Imports (Top 4 imports)
        imp_query = (
            select(
                BankStatementImport.id,
                BankStatementImport.file_name,
                BankStatementImport.statement_start_date,
                BankStatementImport.statement_end_date,
                BankStatementImport.transaction_count,
                BankStatementImport.import_status,
                BankAccount.bank_name,
                BankAccount.account_number,
            )
            .join(BankAccount, BankStatementImport.bank_account_id == BankAccount.id)
            .where(BankStatementImport.company_id == company_id)
            .order_by(BankStatementImport.uploaded_at.desc())
            .limit(4)
        )
        imp_rows = db.execute(imp_query).all()
        recent_imports: List[DashboardImport] = []

        for imp in imp_rows:
            raw_num = imp.account_number or ""
            masked = f"•••• {raw_num[-4:]}" if len(raw_num) >= 4 else raw_num

            if imp.statement_start_date:
                period_str = imp.statement_start_date.strftime("%B %Y")
            else:
                period_str = imp.file_name

            counts = db.execute(
                select(
                    func.count(
                        case((BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED, 1), else_=None)
                    ).label("auto_c"),
                    func.count(
                        case((BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW, 1), else_=None)
                    ).label("needs_r"),
                ).where(BankTransaction.statement_import_id == imp.id)
            ).one()

            recent_imports.append(
                DashboardImport(
                    id=imp.id,
                    period=period_str,
                    bank_name=imp.bank_name,
                    masked_account_number=masked,
                    transaction_count=imp.transaction_count,
                    auto_classified=counts.auto_c or 0,
                    needs_review=counts.needs_r or 0,
                    status=imp.import_status.value,
                )
            )

        # 8. Recent Transactions (Top 6)
        tx_query = (
            select(
                BankTransaction.id,
                BankTransaction.transaction_date,
                BankTransaction.original_description,
                BankTransaction.amount,
                BankTransaction.direction,
                BankTransaction.processing_status,
                BankAccount.bank_name,
                TransactionClassification.merchant_name,
                TransactionClassification.classification_type,
                TransactionClassification.ai_confidence,
            )
            .join(BankAccount, BankTransaction.bank_account_id == BankAccount.id)
            .outerjoin(TransactionClassification, BankTransaction.id == TransactionClassification.bank_transaction_id)
            .where(and_(*base_filters))
            .order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
            .limit(6)
        )
        tx_rows = db.execute(tx_query).all()
        recent_transactions: List[DashboardTransaction] = []

        for t in tx_rows:
            conf_val = float(t.ai_confidence * 100) if t.ai_confidence is not None else None
            recent_transactions.append(
                DashboardTransaction(
                    id=t.id,
                    date=t.transaction_date,
                    original_description=t.original_description,
                    merchant_name=t.merchant_name,
                    amount=f"{t.amount:.2f}",
                    direction=t.direction.value,
                    classification=t.classification_type,
                    confidence=round(conf_val, 1) if conf_val is not None else None,
                    status=t.processing_status.value,
                    bank_name=t.bank_name,
                )
            )

        return DashboardSummaryResponse(
            company=DashboardCompany(id=company.id, name=company.name),
            period=DashboardPeriod(start_date=start_date, end_date=end_date),
            overview=DashboardOverview(
                total_transactions=total_tx,
                money_in=f"{money_in:.2f}",
                money_out=f"{money_out:.2f}",
                needs_review=needs_review_count,
                total_unresolved_reviews=global_needs_review_count,
            ),
            classification=DashboardClassification(
                auto_classified=auto_classified_count,
                user_confirmed=user_confirmed_count,
                needs_review=needs_review_count,
                classification_rate=classification_rate,
                high_confidence=high_conf,
                medium_confidence=med_conf,
                low_confidence=low_conf,
                total_unresolved_reviews=global_needs_review_count,
            ),
            categories=categories,
            cash_flow=cash_flow,
            review_items=review_items,
            bank_accounts=bank_accounts,
            recent_imports=recent_imports,
            recent_transactions=recent_transactions,
        )
