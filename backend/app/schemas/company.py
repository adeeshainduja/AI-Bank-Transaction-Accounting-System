from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class CompanyBase(BaseModel):
    name: str = Field(..., max_length=255, description="Official registered company name")
    display_name: Optional[str] = Field(None, max_length=255, description="Display name / trading name")
    registration_number: Optional[str] = Field(None, max_length=100)
    tax_number: Optional[str] = Field(None, max_length=100)
    country: str = Field("US", min_length=2, max_length=2, description="Two-letter ISO country code")
    base_currency: str = Field("USD", min_length=3, max_length=3, description="Three-letter ISO currency code")
    financial_year_start_month: int = Field(1, ge=1, le=12)
    financial_year_start_day: int = Field(1, ge=1, le=31)
    timezone: str = Field("UTC", max_length=50)


from pydantic import EmailStr


class CompanyCreate(CompanyBase):
    enabled_modules: Optional[list[str]] = Field(
        None,
        description="List of module keys enabled for this company by the System Admin",
    )
    admin_email: Optional[EmailStr] = Field(
        None,
        description="Optional initial company administrator email",
    )
    admin_name: Optional[str] = Field(
        None,
        max_length=255,
        description="Optional initial company administrator name",
    )
    admin_password: Optional[str] = Field(
        None,
        min_length=8,
        description="Optional initial company administrator password",
    )
    admin_phone: Optional[str] = Field(
        None,
        max_length=50,
    )


class CompanyUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    display_name: Optional[str] = Field(None, max_length=255)
    registration_number: Optional[str] = Field(None, max_length=100)
    tax_number: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, min_length=2, max_length=2)
    base_currency: Optional[str] = Field(None, min_length=3, max_length=3)
    financial_year_start_month: Optional[int] = Field(None, ge=1, le=12)
    financial_year_start_day: Optional[int] = Field(None, ge=1, le=31)
    timezone: Optional[str] = Field(None, max_length=50)
    is_active: Optional[bool] = None


class CompanyModuleItem(BaseModel):
    key: str
    name: str
    description: Optional[str] = None
    category: Optional[str] = None
    enabled: bool
    updated_at: Optional[datetime] = None
    updated_by: Optional[str] = None


class CompanyModulesUpdateRequest(BaseModel):
    modules: list[str] = Field(..., description="List of module keys to be enabled for this company")


class CompanyAssignAdminRequest(BaseModel):
    user_id: Optional[int] = Field(None, description="Assign existing user as Company Admin")
    email: Optional[EmailStr] = Field(None, description="Create or find user by email")
    name: Optional[str] = Field(None, max_length=255)
    password: Optional[str] = Field(None, min_length=8)
    phone: Optional[str] = Field(None, max_length=50)


class CompanyResponse(CompanyBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime
    enabled_modules: Optional[list[str]] = None

