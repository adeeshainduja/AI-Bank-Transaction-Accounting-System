from typing import List, TYPE_CHECKING
from sqlalchemy import String, Integer, Boolean
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.bank_account import BankAccount
    from app.models.bank_statement_import import BankStatementImport
    from app.models.bank_transaction import BankTransaction
    from app.models.chart_of_account import ChartOfAccount
    from app.models.contact import Contact
    from app.models.transaction_rule import TransactionRule
    from app.models.company_module_access import CompanyModuleAccess


class Company(Base, TimestampMixin):
    __tablename__ = "companies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    registration_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    tax_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    country: Mapped[str] = mapped_column(String(2), default="US", nullable=False)
    base_currency: Mapped[str] = mapped_column(String(3), default="USD", nullable=False)
    financial_year_start_month: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    financial_year_start_day: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    timezone: Mapped[str] = mapped_column(String(50), default="UTC", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Relationships
    users: Mapped[List["User"]] = relationship("User", back_populates="company")
    bank_accounts: Mapped[List["BankAccount"]] = relationship("BankAccount", back_populates="company")
    bank_statement_imports: Mapped[List["BankStatementImport"]] = relationship("BankStatementImport", back_populates="company")
    bank_transactions: Mapped[List["BankTransaction"]] = relationship("BankTransaction", back_populates="company")
    chart_of_accounts: Mapped[List["ChartOfAccount"]] = relationship("ChartOfAccount", back_populates="company")
    contacts: Mapped[List["Contact"]] = relationship("Contact", back_populates="company")
    rules: Mapped[List["TransactionRule"]] = relationship("TransactionRule", back_populates="company")
    module_accesses: Mapped[List["CompanyModuleAccess"]] = relationship("CompanyModuleAccess", back_populates="company", cascade="all, delete-orphan")
