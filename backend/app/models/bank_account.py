from typing import List, TYPE_CHECKING
from decimal import Decimal
from sqlalchemy import String, Integer, Boolean, ForeignKey, Numeric
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.chart_of_account import ChartOfAccount
    from app.models.bank_statement_import import BankStatementImport
    from app.models.bank_transaction import BankTransaction


class BankAccount(Base, TimestampMixin):
    __tablename__ = "bank_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    bank_name: Mapped[str] = mapped_column(String(255), nullable=False)
    branch_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    account_number: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    account_name: Mapped[str] = mapped_column(String(255), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="USD", nullable=False)
    chart_account_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True, index=True)
    opening_balance: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0.00"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)

    # Relationships
    company: Mapped["Company"] = relationship("Company", back_populates="bank_accounts")
    chart_account: Mapped["ChartOfAccount | None"] = relationship("ChartOfAccount", back_populates="bank_accounts")
    statement_imports: Mapped[List["BankStatementImport"]] = relationship("BankStatementImport", back_populates="bank_account")
    transactions: Mapped[List["BankTransaction"]] = relationship("BankTransaction", back_populates="bank_account")
