from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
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


class LinkedChartAccount(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    account_code: str
    account_name: str


class BankAccountEnrichedResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    company_id: int
    bank_name: str
    branch_name: Optional[str] = None
    account_name: str
    account_number: str
    masked_account_number: str
    currency: str
    opening_balance: str
    current_balance: str
    transaction_count: int
    last_statement_period: Optional[str] = None
    last_statement_date: Optional[date] = None
    chart_account: Optional[LinkedChartAccount] = None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class BankAccountsSummaryMetrics(BaseModel):
    combined_balance: str
    total_accounts: int
    active_accounts: int
    statements_this_month: int
    needs_review: int


class BankAccountRecentImport(BaseModel):
    id: int
    period: str
    transaction_count: int
    status: str
    needs_review: int


class BankAccountDetailStatistics(BaseModel):
    statements_imported: int
    transactions_processed: int
    auto_classified: int
    requires_review: int


class BankAccountDetailResponse(BaseModel):
    account: BankAccountEnrichedResponse
    chart_account: Optional[LinkedChartAccount] = None
    statistics: BankAccountDetailStatistics
    recent_imports: List[BankAccountRecentImport]
