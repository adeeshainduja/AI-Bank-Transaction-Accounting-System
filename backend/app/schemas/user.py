from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserBase(BaseModel):
    company_id: Optional[int] = None
    name: str = Field(..., max_length=255)
    email: EmailStr
    role: str = Field("accountant", max_length=50)


class UserCreate(UserBase):
    password: str = Field(..., min_length=6, max_length=100)
    phone: Optional[str] = None
    role_id: Optional[int] = None


class UserUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    role: Optional[str] = Field(None, max_length=50)
    role_id: Optional[int] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = Field(None, min_length=6, max_length=100)


class UserResponse(UserBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    phone: Optional[str] = None
    status: Optional[str] = "ACTIVE"
    is_active: bool
    is_super_admin: Optional[bool] = False
    scope: Optional[str] = "COMPANY"
    company: Optional[str] = None
    company_name: Optional[str] = None
    mfa_required: Optional[bool] = False
    failed_login_attempts: Optional[int] = 0
    locked_until: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class UserListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    phone: Optional[str] = None
    role: str
    status: Optional[str] = "ACTIVE"
    is_active: bool
    is_super_admin: bool = False
    scope: str = "COMPANY"
    company_id: Optional[int] = None
    company: Optional[str] = None
    company_name: Optional[str] = None
    mfa_required: Optional[bool] = False
    failed_login_attempts: Optional[int] = 0
    locked_until: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class UserListResponse(BaseModel):
    items: List[UserListItem]
    total: int
