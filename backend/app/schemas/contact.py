from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from app.core.enums import ContactType


class ContactBase(BaseModel):
    company_id: int
    name: str = Field(..., max_length=255)
    type: ContactType = ContactType.OTHER
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=50)
    tax_number: Optional[str] = Field(None, max_length=100)
    default_account_id: Optional[int] = None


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


class ContactResponse(ContactBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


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
