from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import ContactType, ClassificationSource


class TransactionClassificationBase(BaseModel):
    bank_transaction_id: int
    company_id: int
    normalized_description: Optional[str] = Field(None, max_length=500)
    merchant_name: Optional[str] = Field(None, max_length=255)
    transaction_purpose: Optional[str] = Field(None, max_length=255)
    classification_type: Optional[str] = Field(None, max_length=100)
    suggested_account_id: Optional[int] = None
    counterparty_type: Optional[ContactType] = None
    counterparty_id: Optional[int] = None
    ai_confidence: Optional[Decimal] = None
    classification_source: ClassificationSource = ClassificationSource.AI
    requires_review: bool = False
    ai_reason: Optional[str] = None
    service_period: Optional[str] = Field(None, max_length=100)
    related_bank_transaction_id: Optional[int] = None


class TransactionClassificationCreate(TransactionClassificationBase):
    pass


class TransactionClassificationResponse(TransactionClassificationBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_confirmed: bool
    confirmed_by: Optional[int] = None
    confirmed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
