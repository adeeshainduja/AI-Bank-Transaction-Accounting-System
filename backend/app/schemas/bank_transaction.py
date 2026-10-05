from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import Direction, TransactionStatus, DuplicateStatus


class BankTransactionBase(BaseModel):
    company_id: int
    bank_account_id: int
    statement_import_id: Optional[int] = None
    transaction_date: date
    original_description: str
    transaction_reference: Optional[str] = Field(None, max_length=255)
    cheque_number: Optional[str] = Field(None, max_length=50)
    transaction_type: Optional[str] = Field(None, max_length=50)
    debit_amount: Decimal = Field(default=Decimal("0.00"))
    credit_amount: Decimal = Field(default=Decimal("0.00"))
    amount: Decimal
    direction: Direction
    balance: Optional[Decimal] = None
    currency: str = Field("USD", min_length=3, max_length=3)
    source_row_number: Optional[int] = None
    source_transaction_id: Optional[str] = Field(None, max_length=100)
    fingerprint: Optional[str] = Field(None, max_length=128)
    duplicate_status: DuplicateStatus = DuplicateStatus.UNIQUE
    processing_status: TransactionStatus = TransactionStatus.NEW


class BankTransactionCreate(BankTransactionBase):
    pass


class BankTransactionResponse(BankTransactionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class TransactionSummaryResponse(BaseModel):
    total_transactions: int
    total_inflow: str
    total_outflow: str
    auto_classified: int
    needs_review: int
    user_confirmed: int
    classification_rate: float
    possible_duplicates: int


class TransactionConfirmClassificationRequest(BaseModel):
    contact_id: Optional[int] = None
    merchant_name: Optional[str] = None
    suggested_account_id: Optional[int] = None
    classification_type: Optional[str] = None
    audit_memo: Optional[str] = None
    user_id: Optional[int] = None


class BulkMarkReviewRequest(BaseModel):
    transaction_ids: list[int]
    question: Optional[str] = "Marked for review by user"

