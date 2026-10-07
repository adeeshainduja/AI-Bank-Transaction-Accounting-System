from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.audit_log import AuditLog
from app.schemas.audit_log import AuditLogResponse

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/audit-logs",
    tags=["Audit Logs"],
    dependencies=[Depends(require_company_module("audit_log"))],
)


@router.get("", response_model=List[AuditLogResponse], summary="List audit logs (Placeholder)")
def list_audit_logs(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    entity_type: Optional[str] = Query(None, description="Filter by entity type"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(AuditLog)
    if company_id is not None:
        query = query.where(AuditLog.company_id == company_id)
    if entity_type is not None:
        query = query.where(AuditLog.entity_type == entity_type)
    query = query.order_by(AuditLog.timestamp.desc()).offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=AuditLogResponse, summary="Get audit log by ID (Placeholder)")
def get_audit_log(
    id: int,
    db: Session = Depends(get_db),
):
    log_entry = db.get(AuditLog, id)
    if not log_entry:
        raise EntityNotFoundException("AuditLog", id)
    return log_entry
