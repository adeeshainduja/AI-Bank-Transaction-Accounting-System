from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING
from sqlalchemy import String, Integer, ForeignKey, Numeric, DateTime, Enum as SQLEnum, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import ReviewStatus
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.bank_transaction import BankTransaction
    from app.models.chart_of_account import ChartOfAccount


class TransactionReviewQueue(Base, TimestampMixin):
    __tablename__ = "transaction_review_queue"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    bank_transaction_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("bank_transactions.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
        index=True,
    )
    suggested_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    suggested_classification: Mapped[str | None] = mapped_column(String(100), nullable=True)
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ReviewStatus] = mapped_column(SQLEnum(ReviewStatus), default=ReviewStatus.PENDING, nullable=False, index=True)
    user_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Relationships
    bank_transaction: Mapped["BankTransaction"] = relationship(
        "BankTransaction",
        back_populates="review_queue_item",
    )
    suggested_account: Mapped["ChartOfAccount | None"] = relationship(
        "ChartOfAccount",
        foreign_keys=[suggested_account_id],
    )
