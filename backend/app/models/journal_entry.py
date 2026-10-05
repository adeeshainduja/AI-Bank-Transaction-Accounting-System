from datetime import date, datetime
from typing import List, TYPE_CHECKING
from sqlalchemy import String, Integer, ForeignKey, Date, DateTime, Enum as SQLEnum, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import JournalStatus
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.user import User
    from app.models.journal_entry_line import JournalEntryLine


class JournalEntry(Base, TimestampMixin):
    __tablename__ = "journal_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    entry_number: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_type: Mapped[str | None] = mapped_column(String(50), nullable=True)  # BANK_TRANSACTION, MANUAL, ADJUSTMENT
    source_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    status: Mapped[JournalStatus] = mapped_column(SQLEnum(JournalStatus), default=JournalStatus.DRAFT, nullable=False, index=True)
    created_by: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Relationships
    company: Mapped["Company"] = relationship("Company")
    creator: Mapped["User | None"] = relationship("User", foreign_keys=[created_by])
    lines: Mapped[List["JournalEntryLine"]] = relationship(
        "JournalEntryLine",
        back_populates="journal_entry",
        cascade="all, delete-orphan",
    )
