from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import Direction, RuleMatchType


class TransactionRuleBase(BaseModel):
    company_id: int
    rule_name: str = Field(..., max_length=255)
    match_type: RuleMatchType
    match_pattern: str = Field(..., max_length=500)
    direction: Optional[Direction] = None
    merchant_name: Optional[str] = Field(None, max_length=255)
    classification_type: Optional[str] = Field(None, max_length=100)
    account_id: int
    counterparty_id: Optional[int] = None
    minimum_amount: Optional[Decimal] = None
    maximum_amount: Optional[Decimal] = None
    priority: int = 100
    confidence: Decimal = Field(default=Decimal("1.0000"))
    user_confirmed: bool = True
    auto_apply: bool = True


class TransactionRuleCreate(TransactionRuleBase):
    pass


class TransactionRuleUpdate(BaseModel):
    rule_name: Optional[str] = Field(None, max_length=255)
    match_type: Optional[RuleMatchType] = None
    match_pattern: Optional[str] = Field(None, max_length=500)
    direction: Optional[Direction] = None
    merchant_name: Optional[str] = Field(None, max_length=255)
    classification_type: Optional[str] = Field(None, max_length=100)
    account_id: Optional[int] = None
    counterparty_id: Optional[int] = None
    minimum_amount: Optional[Decimal] = None
    maximum_amount: Optional[Decimal] = None
    priority: Optional[int] = None
    confidence: Optional[Decimal] = None
    user_confirmed: Optional[bool] = None
    auto_apply: Optional[bool] = None
    is_active: Optional[bool] = None


class TransactionRuleResponse(TransactionRuleBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    times_used: int
    last_used_at: Optional[datetime] = None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class TransactionRuleSummaryResponse(BaseModel):
    active_rules: int = 0
    auto_apply: int = 0
    user_confirmed: int = 0
    transactions_matched: int = 0
    review_only: int = 0
    needs_attention: int = 0
