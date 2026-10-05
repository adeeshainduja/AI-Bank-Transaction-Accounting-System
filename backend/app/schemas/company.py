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


class CompanyCreate(CompanyBase):
    pass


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


class CompanyResponse(CompanyBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime
