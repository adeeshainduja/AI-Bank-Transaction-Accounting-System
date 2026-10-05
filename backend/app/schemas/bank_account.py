from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class BankAccountBase(BaseModel):
    company_id: int
    bank_name: str = Field(..., max_length=255)
    branch_name: Optional[str] = Field(None, max_length=255)
    account_number: str = Field(..., max_length=100)
    account_name: str = Field(..., max_length=255)
    currency: str = Field("USD", min_length=3, max_length=3)
    chart_account_id: Optional[int] = None
    opening_balance: Decimal = Field(default=Decimal("0.00"))


class BankAccountCreate(BankAccountBase):
    pass


class BankAccountUpdate(BaseModel):
    bank_name: Optional[str] = Field(None, max_length=255)
    branch_name: Optional[str] = Field(None, max_length=255)
    account_number: Optional[str] = Field(None, max_length=100)
    account_name: Optional[str] = Field(None, max_length=255)
    currency: Optional[str] = Field(None, min_length=3, max_length=3)
    chart_account_id: Optional[int] = None
    opening_balance: Optional[Decimal] = None
    is_active: Optional[bool] = None


class BankAccountResponse(BankAccountBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime
