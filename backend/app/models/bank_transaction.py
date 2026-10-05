from datetime import date
from decimal import Decimal
from typing import TYPE_CHECKING
from sqlalchemy import String, Integer, ForeignKey, Numeric, Date, Enum as SQLEnum, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.core.enums import Direction, TransactionStatus, DuplicateStatus
from app.models.base import TimestampMixin

if TYPE_CHECKING:
    from app.models.company import Company
    from app.models.bank_account import BankAccount
    from app.models.bank_statement_import import BankStatementImport
    from app.models.transaction_classification import TransactionClassification
    from app.models.transaction_review_queue import TransactionReviewQueue


class BankTransaction(Base, TimestampMixin):
    __tablename__ = "bank_transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True)
    bank_account_id: Mapped[int] = mapped_column(Integer, ForeignKey("bank_accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    statement_import_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("bank_statement_imports.id", ondelete="RESTRICT"), nullable=True, index=True)
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    original_description: Mapped[str] = mapped_column(Text, nullable=False)
    transaction_reference: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    cheque_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    transaction_type: Mapped[str | None] = mapped_column(String(50), nullable=True)  # POS, ACH, WIRE, DEPOSIT
    debit_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0.00"), nullable=False)
    credit_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0.00"), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)  # Absolute transaction value
    direction: Mapped[Direction] = mapped_column(SQLEnum(Direction), nullable=False, index=True)
    balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="USD", nullable=False)
    source_row_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_transaction_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    fingerprint: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    duplicate_status: Mapped[DuplicateStatus] = mapped_column(SQLEnum(DuplicateStatus), default=DuplicateStatus.UNIQUE, nullable=False, index=True)
    processing_status: Mapped[TransactionStatus] = mapped_column(SQLEnum(TransactionStatus), default=TransactionStatus.NEW, nullable=False, index=True)

    # Relationships
    company: Mapped["Company"] = relationship("Company", back_populates="bank_transactions")
    bank_account: Mapped["BankAccount"] = relationship("BankAccount", back_populates="transactions")
    statement_import: Mapped["BankStatementImport | None"] = relationship("BankStatementImport", back_populates="transactions")
    classification: Mapped["TransactionClassification | None"] = relationship(
        "TransactionClassification",
        foreign_keys="TransactionClassification.bank_transaction_id",
        back_populates="bank_transaction",
        uselist=False,
    )
    review_queue_item: Mapped["TransactionReviewQueue | None"] = relationship(
        "TransactionReviewQueue",
        back_populates="bank_transaction",
        uselist=False,
    )
