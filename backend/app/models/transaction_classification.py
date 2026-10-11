from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING
from sqlalchemy import String, Integer, Boolean, ForeignKey, Numeric, DateTime, Enum as SQLEnum, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import ContactType, ClassificationSource
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.bank_transaction import BankTransaction
    from app.models.chart_of_account import ChartOfAccount
    from app.models.contact import Contact
    from app.models.transaction_rule import TransactionRule


class TransactionClassification(Base, TimestampMixin):
    __tablename__ = "transaction_classifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    bank_transaction_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("bank_transactions.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
        index=True,
    )
    company_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    normalized_description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    merchant_name: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    transaction_purpose: Mapped[str | None] = mapped_column(String(255), nullable=True)
    classification_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    suggested_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    counterparty_type: Mapped[ContactType | None] = mapped_column(SQLEnum(ContactType), nullable=True)
    counterparty_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("contacts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    ai_confidence: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)
    classification_source: Mapped[ClassificationSource] = mapped_column(
        SQLEnum(ClassificationSource),
        default=ClassificationSource.AI,
        nullable=False,
        index=True,
    )
    requires_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    user_confirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    confirmed_by: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ai_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    service_period: Mapped[str | None] = mapped_column(String(100), nullable=True)
    related_bank_transaction_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("bank_transactions.id", ondelete="SET NULL"),
        nullable=True,
    )
    matched_rule_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("transaction_rules.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Relationships
    bank_transaction: Mapped["BankTransaction"] = relationship(
        "BankTransaction",
        foreign_keys=[bank_transaction_id],
        back_populates="classification",
    )
    suggested_account: Mapped["ChartOfAccount | None"] = relationship(
        "ChartOfAccount",
        foreign_keys=[suggested_account_id],
    )
    counterparty: Mapped["Contact | None"] = relationship(
        "Contact",
        foreign_keys=[counterparty_id],
    )
    matched_rule: Mapped["TransactionRule | None"] = relationship(
        "TransactionRule",
        foreign_keys=[matched_rule_id],
    )
