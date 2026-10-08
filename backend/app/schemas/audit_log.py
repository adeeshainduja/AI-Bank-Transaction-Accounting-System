from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class AuditLogBase(BaseModel):
    company_id: int
    user_id: Optional[int] = None
    entity_type: str = Field(..., max_length=50)
    entity_id: int
    action: str = Field(..., max_length=50)
    old_value: Optional[Any] = None
    new_value: Optional[Any] = None
    ai_or_user: str = Field("USER", max_length=10)


class AuditLogCreate(AuditLogBase):
    pass


class AuditLogResponse(AuditLogBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    timestamp: datetime
    user_name: Optional[str] = None
    user_email: Optional[str] = None
    company_name: Optional[str] = None
    severity: Optional[str] = None


class AuditLogPaginationResponse(BaseModel):
    items: List[AuditLogResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class AuditLogSummaryResponse(BaseModel):
    today: int = 0
    user: int = 0
    system: int = 0
    classification: int = 0
    security: int = 0
    errors: int = 0
