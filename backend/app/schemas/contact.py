from datetime import datetime
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from app.core.enums import ContactType


class ContactBase(BaseModel):
    company_id: int
    name: str = Field(..., max_length=255)
    type: ContactType = ContactType.OTHER
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=50)
    tax_number: Optional[str] = Field(None, max_length=100)
    default_account_id: Optional[int] = None

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v


class ContactCreate(ContactBase):
    pass


class ContactUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    type: Optional[ContactType] = None
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=50)
    tax_number: Optional[str] = Field(None, max_length=100)
    default_account_id: Optional[int] = None
    is_active: Optional[bool] = None

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v


class ContactResponse(ContactBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    default_account_code: Optional[str] = None
    default_account_name: Optional[str] = None
    matched_patterns: List[str] = Field(default_factory=list)
    transactions_count: int = 0
    total_inflow: Decimal = Decimal("0.00")
    total_outflow: Decimal = Decimal("0.00")
    last_seen: Optional[str] = None
    rules_count: int = 0
    created_at: datetime
    updated_at: datetime


class ContactSummaryResponse(BaseModel):
    total: int = 0
    suppliers: int = 0
    customers: int = 0
    employees: int = 0
    directors: int = 0
    unmapped: int = 0


class ContactImportError(BaseModel):
    row: int
    name: Optional[str] = None
    reason: str


class ContactImportResponse(BaseModel):
    total_rows: int
    imported: int
    skipped: int
    failed: int
    errors: list[ContactImportError] = []
