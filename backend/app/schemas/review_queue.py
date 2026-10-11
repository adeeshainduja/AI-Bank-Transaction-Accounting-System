from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import ReviewStatus


class ReviewQueueBase(BaseModel):
    bank_transaction_id: int
    suggested_account_id: Optional[int] = None
    suggested_classification: Optional[str] = Field(None, max_length=100)
    confidence: Optional[Decimal] = None
    question: str
    status: ReviewStatus = ReviewStatus.PENDING


class ReviewQueueCreate(ReviewQueueBase):
    pass


class ReviewQueueResolve(BaseModel):
    user_answer: str
    status: ReviewStatus = ReviewStatus.RESOLVED
    confirmed_account_id: Optional[int] = None
    confirmed_classification: Optional[str] = None
    confirmed_merchant: Optional[str] = None
    create_rule: Optional[bool] = False


class ReviewQueueResponse(ReviewQueueBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_answer: Optional[str] = None
    resolved_by: Optional[int] = None
    resolved_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
