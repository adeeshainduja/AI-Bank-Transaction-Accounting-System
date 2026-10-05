from datetime import date, datetime
from decimal import Decimal
from typing import List, TYPE_CHECKING
from sqlalchemy import String, Integer, ForeignKey, Numeric, Date, DateTime, Enum as SQLEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import ImportStatus
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.bank_account import BankAccount
    from app.models.bank_transaction import BankTransaction


class BankStatementImport(Base, TimestampMixin):
    __tablename__ = "bank_statement_imports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    bank_account_id: Mapped[int] = mapped_column(Integer, ForeignKey("bank_accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_type: Mapped[str] = mapped_column(String(50), nullable=False)  # csv, pdf, ofx, etc.
    statement_account_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    statement_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    statement_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    opening_balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    opening_balance_source: Mapped[str | None] = mapped_column(String(50), nullable=True)  # parsed, calculated, user
    closing_balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    total_debit: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0.00"), nullable=False)
    total_credit: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0.00"), nullable=False)
    transaction_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    import_status: Mapped[ImportStatus] = mapped_column(SQLEnum(ImportStatus), default=ImportStatus.UPLOADED, nullable=False, index=True)
    uploaded_by: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reconciled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Relationships
    company: Mapped["Company"] = relationship("Company", back_populates="bank_statement_imports")
    bank_account: Mapped["BankAccount"] = relationship("BankAccount", back_populates="statement_imports")
    transactions: Mapped[List["BankTransaction"]] = relationship("BankTransaction", back_populates="statement_import")
