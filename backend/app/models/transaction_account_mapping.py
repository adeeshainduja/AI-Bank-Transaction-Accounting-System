from decimal import Decimal
from typing import TYPE_CHECKING
from sqlalchemy import String, Integer, Boolean, ForeignKey, Numeric, Enum as SQLEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import Direction
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.chart_of_account import ChartOfAccount


class TransactionAccountMapping(Base, TimestampMixin):
    __tablename__ = "transaction_account_mappings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    normalized_merchant: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    transaction_pattern: Mapped[str | None] = mapped_column(String(255), nullable=True)
    direction: Mapped[Direction | None] = mapped_column(SQLEnum(Direction), nullable=True)
    account_id: Mapped[int] = mapped_column(Integer, ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    secondary_account_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True)
    user_confirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    confidence: Mapped[Decimal] = mapped_column(Numeric(5, 4), default=Decimal("0.8000"), nullable=False)
    times_used: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    # Relationships
    company: Mapped["Company"] = relationship("Company")
    account: Mapped["ChartOfAccount"] = relationship("ChartOfAccount", foreign_keys=[account_id])
    secondary_account: Mapped["ChartOfAccount | None"] = relationship("ChartOfAccount", foreign_keys=[secondary_account_id])
