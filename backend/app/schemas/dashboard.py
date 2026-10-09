from datetime import date
from typing import List, Optional
from pydantic import BaseModel, ConfigDict


class DashboardCompany(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str


class DashboardPeriod(BaseModel):
    start_date: date
    end_date: date


class DashboardOverview(BaseModel):
    total_transactions: int
    money_in: str
    money_out: str
    needs_review: int
    total_unresolved_reviews: int = 0


class DashboardClassification(BaseModel):
    auto_classified: int
    user_confirmed: int
    needs_review: int
    classification_rate: float
    high_confidence: int
    medium_confidence: int
    low_confidence: int
    total_unresolved_reviews: Optional[int] = 0


class DashboardCategory(BaseModel):
    name: str
    amount: str
    percentage: float


class DashboardCashFlow(BaseModel):
    period: str
    money_in: str
    money_out: str


class DashboardReviewItem(BaseModel):
    transaction_id: int
    date: date
    description: str
    amount: str
    direction: str
    suggested_classification: Optional[str] = None
    confidence: Optional[float] = None
    reason: Optional[str] = None


class DashboardBankAccount(BaseModel):
    id: int
    bank_name: str
    account_name: str
    masked_account_number: str
    currency: str
    balance: str
    is_active: bool


class DashboardImport(BaseModel):
    id: int
    period: str
    bank_name: str
    masked_account_number: str
    transaction_count: int
    auto_classified: int
    needs_review: int
    status: str


class DashboardTransaction(BaseModel):
    id: int
    date: date
    original_description: str
    merchant_name: Optional[str] = None
    amount: str
    direction: str
    classification: Optional[str] = None
    confidence: Optional[float] = None
    status: str
    bank_name: str


class DashboardSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    company: DashboardCompany
    period: DashboardPeriod
    overview: DashboardOverview
    classification: DashboardClassification
    categories: List[DashboardCategory]
    cash_flow: List[DashboardCashFlow]
    review_items: List[DashboardReviewItem]
    bank_accounts: List[DashboardBankAccount]
    recent_imports: List[DashboardImport]
    recent_transactions: List[DashboardTransaction]


class DashboardPeriodItem(BaseModel):
    year: int
    month: int
    period_key: str
    label: str
    transaction_count: int
    start_date: str
    end_date: str


class DashboardCurrentPeriod(BaseModel):
    year: int
    month: int
    period_key: str
    label: str
    has_transactions: bool


class DashboardDefaultPeriod(BaseModel):
    year: int
    month: int
    period_key: str
    label: str
    is_fallback: bool
    start_date: str
    end_date: str


class DashboardPeriodsResponse(BaseModel):
    company_id: int
    current_period: DashboardCurrentPeriod
    default_period: DashboardDefaultPeriod
    periods: List[DashboardPeriodItem]

