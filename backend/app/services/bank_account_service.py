from datetime import date
from decimal import Decimal
from typing import List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import select, func, and_, desc, case

from app.core.enums import TransactionStatus, ReviewStatus
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
    DuplicateResourceException,
)
from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_transaction import BankTransaction
from app.models.bank_statement_import import BankStatementImport
from app.models.transaction_review_queue import TransactionReviewQueue
from app.schemas.bank_account import (
    BankAccountCreate,
    BankAccountUpdate,
    BankAccountEnrichedResponse,
    LinkedChartAccount,
    BankAccountsSummaryMetrics,
    BankAccountDetailResponse,
    BankAccountDetailStatistics,
    BankAccountRecentImport,
)
from app.services.audit_service import AuditService


class BankAccountService:
    @staticmethod
    def _mask_account_number(account_number: Optional[str]) -> str:
        if not account_number:
            return ""
        return f"•••• {account_number[-4:]}" if len(account_number) >= 4 else account_number

    @classmethod
    def get_enriched_account(cls, db: Session, account: BankAccount) -> BankAccountEnrichedResponse:
        # Latest running balance
        latest_tx = db.scalar(
            select(BankTransaction.balance)
            .where(BankTransaction.bank_account_id == account.id)
            .order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
            .limit(1)
        )
        curr_balance = latest_tx if latest_tx is not None else account.opening_balance

        # Total transactions count
        tx_count = db.scalar(
            select(func.count(BankTransaction.id)).where(BankTransaction.bank_account_id == account.id)
        ) or 0

        # Last statement
        last_imp = db.scalar(
            select(BankStatementImport)
            .where(BankStatementImport.bank_account_id == account.id)
            .order_by(BankStatementImport.uploaded_at.desc())
            .limit(1)
        )
        last_stmt_period = None
        last_stmt_date = None
        if last_imp:
            last_stmt_date = last_imp.statement_end_date or last_imp.statement_start_date
            if last_imp.statement_start_date:
                last_stmt_period = last_imp.statement_start_date.strftime("%b %Y")
            else:
                last_stmt_period = last_imp.file_name

        # Linked Chart Account
        chart_account = None
        if account.chart_account:
            chart_account = LinkedChartAccount(
                id=account.chart_account.id,
                account_code=account.chart_account.account_code,
                account_name=account.chart_account.account_name,
            )

        return BankAccountEnrichedResponse(
            id=account.id,
            company_id=account.company_id,
            bank_name=account.bank_name,
            branch_name=account.branch_name,
            account_name=account.account_name,
            account_number=account.account_number,
            masked_account_number=cls._mask_account_number(account.account_number),
            currency=account.currency,
            opening_balance=f"{account.opening_balance:.2f}",
            current_balance=f"{curr_balance:.2f}",
            transaction_count=tx_count,
            last_statement_period=last_stmt_period,
            last_statement_date=last_stmt_date,
            chart_account=chart_account,
            is_active=account.is_active,
            created_at=account.created_at,
            updated_at=account.updated_at,
        )

    @classmethod
    def list_accounts(
        cls,
        db: Session,
        company_id: int,
        is_active: Optional[bool] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[BankAccountEnrichedResponse]:
        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        query = select(BankAccount).where(BankAccount.company_id == company_id)
        if is_active is not None:
            query = query.where(BankAccount.is_active == is_active)
        query = query.order_by(BankAccount.id.asc()).offset(skip).limit(limit)

        accounts = list(db.scalars(query).all())
        return [cls.get_enriched_account(db, acc) for acc in accounts]

    @classmethod
    def get_summary_metrics(cls, db: Session, company_id: int) -> BankAccountsSummaryMetrics:
        company = db.get(Company, company_id)
        if not company:
            raise EntityNotFoundException("Company", company_id)

        # 1. Accounts list for this company
        accounts = list(
            db.scalars(select(BankAccount).where(BankAccount.company_id == company_id)).all()
        )
        total_accounts = len(accounts)
        active_accounts = sum(1 for a in accounts if a.is_active)

        # 2. Combined Balance of active accounts
        combined_balance = Decimal("0.00")
        for acc in accounts:
            if acc.is_active:
                latest_tx = db.scalar(
                    select(BankTransaction.balance)
                    .where(BankTransaction.bank_account_id == acc.id)
                    .order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
                    .limit(1)
                )
                curr_balance = latest_tx if latest_tx is not None else acc.opening_balance
                combined_balance += curr_balance

        # 3. Statements this month
        today = date.today()
        first_of_month = date(today.year, today.month, 1)
        stmts_this_month = db.scalar(
            select(func.count(BankStatementImport.id)).where(
                and_(
                    BankStatementImport.company_id == company_id,
                    BankStatementImport.uploaded_at >= first_of_month,
                )
            )
        ) or 0

        # 4. Needs review transactions count
        needs_review_count = db.scalar(
            select(func.count(BankTransaction.id)).where(
                and_(
                    BankTransaction.company_id == company_id,
                    BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW,
                )
            )
        ) or 0

        return BankAccountsSummaryMetrics(
            combined_balance=f"{combined_balance:.2f}",
            total_accounts=total_accounts,
            active_accounts=active_accounts,
            statements_this_month=stmts_this_month,
            needs_review=needs_review_count,
        )

    @classmethod
    def get_account_detail(cls, db: Session, account_id: int) -> BankAccountDetailResponse:
        account = db.get(BankAccount, account_id)
        if not account:
            raise EntityNotFoundException("BankAccount", account_id)

        enriched = cls.get_enriched_account(db, account)

        # Processing stats
        stmts_imported = db.scalar(
            select(func.count(BankStatementImport.id)).where(BankStatementImport.bank_account_id == account_id)
        ) or 0

        tx_processed = db.scalar(
            select(func.count(BankTransaction.id)).where(BankTransaction.bank_account_id == account_id)
        ) or 0

        auto_classified = db.scalar(
            select(func.count(BankTransaction.id)).where(
                and_(
                    BankTransaction.bank_account_id == account_id,
                    BankTransaction.processing_status == TransactionStatus.AUTO_CLASSIFIED,
                )
            )
        ) or 0

        requires_review = db.scalar(
            select(func.count(BankTransaction.id)).where(
                and_(
                    BankTransaction.bank_account_id == account_id,
                    BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW,
                )
            )
        ) or 0

        # Recent statement imports
        imp_query = (
            select(BankStatementImport)
            .where(BankStatementImport.bank_account_id == account_id)
            .order_by(BankStatementImport.uploaded_at.desc())
            .limit(5)
        )
        imp_list = list(db.scalars(imp_query).all())
        recent_imports: List[BankAccountRecentImport] = []

        for imp in imp_list:
            period_str = imp.statement_start_date.strftime("%B %Y") if imp.statement_start_date else imp.file_name
            nr = db.scalar(
                select(func.count(BankTransaction.id)).where(
                    and_(
                        BankTransaction.statement_import_id == imp.id,
                        BankTransaction.processing_status == TransactionStatus.NEEDS_REVIEW,
                    )
                )
            ) or 0
            recent_imports.append(
                BankAccountRecentImport(
                    id=imp.id,
                    period=period_str,
                    transaction_count=imp.transaction_count,
                    status=imp.import_status.value,
                    needs_review=nr,
                )
            )

        return BankAccountDetailResponse(
            account=enriched,
            chart_account=enriched.chart_account,
            statistics=BankAccountDetailStatistics(
                statements_imported=stmts_imported,
                transactions_processed=tx_processed,
                auto_classified=auto_classified,
                requires_review=requires_review,
            ),
            recent_imports=recent_imports,
        )

    @classmethod
    def create_account(cls, db: Session, bank_account_in: BankAccountCreate) -> BankAccountEnrichedResponse:
        company = db.get(Company, bank_account_in.company_id)
        if not company:
            raise EntityNotFoundException("Company", bank_account_in.company_id)

        # Check for duplicate account number in same company
        existing = db.scalar(
            select(BankAccount).where(
                and_(
                    BankAccount.company_id == bank_account_in.company_id,
                    BankAccount.account_number == bank_account_in.account_number,
                )
            )
        )
        if existing:
            raise DuplicateResourceException("This bank account number already exists for this company.")

        # Validate COA
        if bank_account_in.chart_account_id is not None:
            coa = db.get(ChartOfAccount, bank_account_in.chart_account_id)
            if not coa:
                raise EntityNotFoundException("ChartOfAccount", bank_account_in.chart_account_id)
            if coa.company_id != bank_account_in.company_id:
                raise CrossCompanyViolationException(
                    f"Chart of Account {bank_account_in.chart_account_id} does not belong to company {bank_account_in.company_id}"
                )

        bank_account = BankAccount(**bank_account_in.model_dump())
        db.add(bank_account)
        db.commit()
        db.refresh(bank_account)

        AuditService.log_event(
            db=db,
            company_id=bank_account.company_id,
            entity_type="BANK_ACCOUNT",
            entity_id=bank_account.id,
            action="BANK_ACCOUNT_CREATED",
            new_value={
                "bank_name": bank_account.bank_name,
                "account_name": bank_account.account_name,
                "masked_account_number": cls._mask_account_number(bank_account.account_number),
                "currency": bank_account.currency,
                "chart_account_id": bank_account.chart_account_id,
            },
        )
        return cls.get_enriched_account(db, bank_account)

    @classmethod
    def update_account(cls, db: Session, account_id: int, update_in: BankAccountUpdate) -> BankAccountEnrichedResponse:
        account = db.get(BankAccount, account_id)
        if not account:
            raise EntityNotFoundException("BankAccount", account_id)

        update_data = update_in.model_dump(exclude_unset=True)

        # Check duplicate account number if changing
        if "account_number" in update_data and update_data["account_number"] != account.account_number:
            existing = db.scalar(
                select(BankAccount).where(
                    and_(
                        BankAccount.company_id == account.company_id,
                        BankAccount.account_number == update_data["account_number"],
                        BankAccount.id != account.id,
                    )
                )
            )
            if existing:
                raise DuplicateResourceException("This bank account number already exists for this company.")

        # Check COA if changing
        coa_changed = False
        if "chart_account_id" in update_data and update_data["chart_account_id"] != account.chart_account_id:
            if update_data["chart_account_id"] is not None:
                coa = db.get(ChartOfAccount, update_data["chart_account_id"])
                if not coa:
                    raise EntityNotFoundException("ChartOfAccount", update_data["chart_account_id"])
                if coa.company_id != account.company_id:
                    raise CrossCompanyViolationException("Chart of Account must belong to the same company.")
            coa_changed = True

        for k, v in update_data.items():
            setattr(account, k, v)

        db.add(account)
        db.commit()
        db.refresh(account)

        action = "COA_MAPPING_CHANGED" if coa_changed else "BANK_ACCOUNT_UPDATED"
        AuditService.log_event(
            db=db,
            company_id=account.company_id,
            entity_type="BANK_ACCOUNT",
            entity_id=account.id,
            action=action,
            new_value={
                "bank_name": account.bank_name,
                "masked_account_number": cls._mask_account_number(account.account_number),
                "chart_account_id": account.chart_account_id,
                "is_active": account.is_active,
            },
        )
        return cls.get_enriched_account(db, account)

    @classmethod
    def deactivate_account(cls, db: Session, account_id: int) -> BankAccountEnrichedResponse:
        account = db.get(BankAccount, account_id)
        if not account:
            raise EntityNotFoundException("BankAccount", account_id)

        account.is_active = False
        db.add(account)
        db.commit()
        db.refresh(account)

        AuditService.log_event(
            db=db,
            company_id=account.company_id,
            entity_type="BANK_ACCOUNT",
            entity_id=account.id,
            action="BANK_ACCOUNT_DEACTIVATED",
            new_value={"is_active": False},
        )
        return cls.get_enriched_account(db, account)
