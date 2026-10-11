from enum import Enum
from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.core.enums import Direction, RuleMatchType


class RuleSource(str, Enum):
    MANUAL = "MANUAL"
    REVIEW_CONFIRMED = "REVIEW_CONFIRMED"
    AUTO_GENERATED = "AUTO_GENERATED"
    IMPORTED = "IMPORTED"
    SYSTEM = "SYSTEM"


class RuleStatus(str, Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    SUGGESTED = "SUGGESTED"
    NEEDS_ATTENTION = "NEEDS_ATTENTION"
    ARCHIVED = "ARCHIVED"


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
    source: Optional[str] = "MANUAL"


class TransactionRuleCreate(TransactionRuleBase):
    is_active: bool = True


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
    source: Optional[str] = None
    status: Optional[str] = None


class TransactionRuleResponse(TransactionRuleBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    times_used: int
    last_used_at: Optional[datetime] = None
    is_active: bool
    source: str = "MANUAL"
    status: str = "ACTIVE"
    target_coa_code: Optional[str] = None
    target_coa_name: Optional[str] = None
    target_coa_display: Optional[str] = None
    is_coa_valid: bool = True
    has_issue: bool = False
    issue_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class TransactionRuleSummaryResponse(BaseModel):
    active_rules: int = 0
    manual_rules: int = 0
    review_confirmed_rules: int = 0
    auto_generated_rules: int = 0
    transactions_matched: int = 0
    needs_attention: int = 0
    # Backwards compatibility fields
    auto_apply: int = 0
    suggested_rules: int = 0
    user_confirmed: int = 0
    review_only: int = 0


class SuggestedRuleResponse(BaseModel):
    id: int
    pattern: str
    direction: Optional[str] = None
    merchant: str
    suggested_classification: str
    suggested_coa: str
    account_id: int
    confirmations: int
    confidence: int
    evidence: str
    has_conflict: bool = False
    conflict_reason: Optional[str] = None
    is_coa_valid: bool = True
    created_at: Optional[datetime] = None


class SuggestedRuleAcceptRequest(BaseModel):
    rule_name: str = Field(..., max_length=255)
    match_type: RuleMatchType = RuleMatchType.CONTAINS
    match_pattern: str = Field(..., max_length=500)
    direction: Optional[Direction] = None
    merchant_name: Optional[str] = Field(None, max_length=255)
    classification_type: Optional[str] = Field(None, max_length=100)
    account_id: int
    confidence: Optional[Decimal] = Field(default=Decimal("1.0000"))
    auto_apply: bool = True
    priority: int = 50

