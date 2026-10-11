from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING
from sqlalchemy import String, Integer, Boolean, ForeignKey, Numeric, DateTime, Enum as SQLEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import Direction, RuleMatchType
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.chart_of_account import ChartOfAccount
    from app.models.contact import Contact


class TransactionRule(Base, TimestampMixin):
    __tablename__ = "transaction_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    rule_name: Mapped[str] = mapped_column(String(255), nullable=False)
    match_type: Mapped[RuleMatchType] = mapped_column(SQLEnum(RuleMatchType), nullable=False)
    match_pattern: Mapped[str] = mapped_column(String(500), nullable=False)
    direction: Mapped[Direction | None] = mapped_column(SQLEnum(Direction), nullable=True)
    merchant_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    classification_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    account_id: Mapped[int] = mapped_column(Integer, ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    counterparty_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("contacts.id", ondelete="RESTRICT"), nullable=True, index=True)
    minimum_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    maximum_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    priority: Mapped[int] = mapped_column(Integer, default=100, nullable=False, index=True)
    confidence: Mapped[Decimal] = mapped_column(Numeric(5, 4), default=Decimal("1.0000"), nullable=False)
    user_confirmed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auto_apply: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    times_used: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[str] = mapped_column(String(50), default="MANUAL", nullable=False)
    status: Mapped[str] = mapped_column(String(50), default="ACTIVE", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)

    # Relationships
    company: Mapped["Company"] = relationship("Company", back_populates="rules")
    account: Mapped["ChartOfAccount"] = relationship("ChartOfAccount")
    counterparty: Mapped["Contact | None"] = relationship("Contact")
