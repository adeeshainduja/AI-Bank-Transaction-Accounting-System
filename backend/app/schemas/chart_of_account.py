from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import AccountType, COAStatus


class ChartOfAccountBase(BaseModel):
    company_id: int
    account_code: str = Field(..., max_length=50, description="Unique account identifier (e.g. 1000, 4010)")
    account_name: str = Field(..., max_length=255)
    account_type: AccountType
    account_subtype: Optional[str] = Field(None, max_length=100)
    parent_account_id: Optional[int] = None
    description: Optional[str] = Field(None, max_length=500)
    normal_balance: str = Field("DEBIT", pattern="^(DEBIT|CREDIT)$")
    is_system_account: bool = False
    is_active: bool = True
    status: COAStatus = COAStatus.ACTIVE


class ChartOfAccountCreate(ChartOfAccountBase):
    pass


class ChartOfAccountUpdate(BaseModel):
    account_name: Optional[str] = Field(None, max_length=255)
    account_type: Optional[AccountType] = None
    account_subtype: Optional[str] = Field(None, max_length=100)
    parent_account_id: Optional[int] = None
    description: Optional[str] = Field(None, max_length=500)
    normal_balance: Optional[str] = Field(None, pattern="^(DEBIT|CREDIT)$")
    status: Optional[COAStatus] = None
    is_active: Optional[bool] = None


class ChartOfAccountResponse(ChartOfAccountBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    created_by_ai: bool
    ai_confidence: Optional[Decimal] = None
    requires_review: bool
    created_at: datetime
    updated_at: datetime
