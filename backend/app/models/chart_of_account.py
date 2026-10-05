from typing import List, TYPE_CHECKING
from decimal import Decimal
from sqlalchemy import String, Integer, Boolean, ForeignKey, Numeric, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import AccountType, COAStatus
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.bank_account import BankAccount


class ChartOfAccount(Base, TimestampMixin):
    __tablename__ = "chart_of_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    account_code: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    account_name: Mapped[str] = mapped_column(String(255), nullable=False)
    account_type: Mapped[AccountType] = mapped_column(SQLEnum(AccountType), nullable=False, index=True)
    account_subtype: Mapped[str | None] = mapped_column(String(100), nullable=True)
    parent_account_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True, index=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    normal_balance: Mapped[str] = mapped_column(String(10), default="DEBIT", nullable=False)  # DEBIT or CREDIT
    is_system_account: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)
    status: Mapped[COAStatus] = mapped_column(SQLEnum(COAStatus), default=COAStatus.ACTIVE, nullable=False, index=True)
    created_by_ai: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ai_confidence: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)
    requires_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    __table_args__ = (
        UniqueConstraint("company_id", "account_code", name="uq_company_account_code"),
    )

    # Relationships
    company: Mapped["Company"] = relationship("Company", back_populates="chart_of_accounts")
    parent_account: Mapped["ChartOfAccount | None"] = relationship(
        "ChartOfAccount",
        remote_side=[id],
        back_populates="sub_accounts",
    )
    sub_accounts: Mapped[List["ChartOfAccount"]] = relationship(
        "ChartOfAccount",
        back_populates="parent_account",
    )
    bank_accounts: Mapped[List["BankAccount"]] = relationship(
        "BankAccount",
        back_populates="chart_account",
    )
