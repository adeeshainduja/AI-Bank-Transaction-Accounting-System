from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1)


class SwitchCompanyRequest(BaseModel):
    company_id: Optional[int] = None


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    refresh_token: Optional[str] = None
    company_id: Optional[int] = None


class UserCompanyAccessInfo(BaseModel):
    company_id: int
    company_name: str
    role_id: int
    role_name: str
    is_default: bool


class UserBasicInfo(BaseModel):
    id: int
    name: str
    email: str
    phone: Optional[str] = None
    company_id: Optional[int] = None


class RoleBasicInfo(BaseModel):
    name: str


class CompanyBasicInfo(BaseModel):
    id: int
    name: str
    timezone: Optional[str] = "UTC"


class CurrentUserResponse(BaseModel):
    id: int
    name: str
    email: str
    phone: Optional[str] = None
    is_super_admin: bool
    status: str
    company_id: Optional[int] = None
    company_name: Optional[str] = None
    company_timezone: Optional[str] = None
    role_name: Optional[str] = None
    company_modules: List[str] = Field(default_factory=list)
    permissions: List[str]
    accessible_companies: List[UserCompanyAccessInfo] = Field(default_factory=list)

    # Nested fields for exact spec compatibility
    user: Optional[UserBasicInfo] = None
    current_company: Optional[CompanyBasicInfo] = None
    role: Optional[RoleBasicInfo] = None


class RolePermissionRead(BaseModel):
    permission_id: int
    key: str
    module: str
    action: str
    description: Optional[str] = None
    allowed: bool


class RoleResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    is_system_role: bool
    is_active: bool
    company_id: Optional[int] = None
    permission_keys: List[str] = []


class RoleCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: Optional[str] = None
    company_id: Optional[int] = None
    permission_keys: List[str] = []


class RoleUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    permission_keys: Optional[List[str]] = None
    is_active: Optional[bool] = None


class PermissionResponse(BaseModel):
    id: int
    key: str
    module: str
    action: str
    description: Optional[str] = None


class UserOverrideUpdate(BaseModel):
    permission_id: int
    effect: str = Field(..., pattern="^(ALLOW|DENY|INHERIT)$")


class UserAccessAssignment(BaseModel):
    company_id: int
    role_id: int
    is_default: bool = False


class UserUpdateAdmin(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None
    memberships: Optional[List[UserAccessAssignment]] = None
    overrides: Optional[List[UserOverrideUpdate]] = None
