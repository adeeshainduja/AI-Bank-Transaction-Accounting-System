from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Response, status, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.audit_log import AuditLog
from app.models.company import Company
from app.models.user import User
from app.schemas.audit_log import (
    AuditLogResponse,
    AuditLogPaginationResponse,
    AuditLogSummaryResponse,
)
from app.services.audit_service import AuditService
from app.services.permission_service import PermissionService

from app.api.deps import (
    require_company_module,
    get_current_user,
    get_current_company_id,
)

router = APIRouter(
    prefix="/audit-logs",
    tags=["Audit Logs"],
    dependencies=[Depends(require_company_module("audit_log"))],
)


@router.get("/summary", response_model=AuditLogSummaryResponse, summary="Get summary metrics for audit logs")
def get_audit_summary(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id
    if not user.is_super_admin:
        effective_cid = active_cid or user.company_id
        has_perm = PermissionService.has_permission(
            db=db,
            user=user,
            company_id=effective_cid,
            permission_key="audit.view",
        )
        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Missing required permission 'audit.view'.",
            )
    elif not effective_cid:
        effective_cid = active_cid

    return AuditService.get_summary(db=db, company_id=effective_cid)


@router.get("/export", summary="Export audit logs matching filters to CSV or XLSX")
def export_audit_logs(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    actor: Optional[str] = Query(None, description="Filter by actor name or ID"),
    category: Optional[str] = Query(None, description="Filter by category"),
    entity_type: Optional[str] = Query(None, description="Filter by entity type"),
    severity: Optional[str] = Query(None, description="Filter by severity"),
    source: Optional[str] = Query(None, description="Filter by source (USER, SYSTEM, AI)"),
    search: Optional[str] = Query(None, description="Search term across audit logs"),
    chip: Optional[str] = Query(None, description="Quick filter preset"),
    date_range: Optional[str] = Query(None, description="Preset date range"),
    start_date: Optional[str] = Query(None, description="Start date ISO string"),
    end_date: Optional[str] = Query(None, description="End date ISO string"),
    format: str = Query("csv", description="Export format: csv or xlsx"),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    # Enforce company isolation
    effective_cid = company_id
    if not user.is_super_admin:
        effective_cid = active_cid or user.company_id
        if not effective_cid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Active company context is required to export audit logs.",
            )
        has_perm = PermissionService.has_permission(
            db=db,
            user=user,
            company_id=effective_cid,
            permission_key="audit.export",
        )
        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Missing required permission 'audit.export'.",
            )
    elif not effective_cid:
        effective_cid = active_cid

    export_kwargs = {
        "company_id": effective_cid,
        "actor": actor,
        "category": category,
        "entity_type": entity_type,
        "severity": severity,
        "source": source,
        "search": search,
        "chip": chip,
        "date_range": date_range,
        "start_date": start_date,
        "end_date": end_date,
    }

    # Verify matching records exist
    rows = AuditService._get_export_records(db, **export_kwargs)
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No audit events match the current filters.",
        )

    # Sanitize company name for clean filename
    comp = db.get(Company, effective_cid) if effective_cid else None
    comp_slug = "".join(c for c in (comp.name if comp else (f"company_{effective_cid}" if effective_cid else "platform")) if c.isalnum() or c in ("-", "_")).strip() or "audit"
    date_str = datetime.now().strftime("%Y-%m-%d")
    base_filename = f"audit_log_{comp_slug}_{date_str}"

    if format.lower() == "xlsx":
        xlsx_bytes = AuditService.export_xlsx(db=db, **export_kwargs)
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{base_filename}.xlsx"'},
        )
    else:
        csv_data = AuditService.export_csv(db=db, **export_kwargs)
        # Prepend UTF-8 BOM for Windows Excel compatibility
        bom_csv = ("\ufeff" + csv_data).encode("utf-8")
        return Response(
            content=bom_csv,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{base_filename}.csv"'},
        )


@router.get("", response_model=AuditLogPaginationResponse, summary="List audit logs with filters and pagination")
def list_audit_logs(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    actor: Optional[str] = Query(None, description="Filter by actor name or ID"),
    category: Optional[str] = Query(None, description="Filter by category"),
    entity_type: Optional[str] = Query(None, description="Filter by entity type"),
    severity: Optional[str] = Query(None, description="Filter by severity"),
    source: Optional[str] = Query(None, description="Filter by source (USER, SYSTEM, AI)"),
    search: Optional[str] = Query(None, description="Search term across audit logs"),
    chip: Optional[str] = Query(None, description="Quick filter preset"),
    date_range: Optional[str] = Query(None, description="Preset date range"),
    start_date: Optional[str] = Query(None, description="Start date ISO string"),
    end_date: Optional[str] = Query(None, description="End date ISO string"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(50, ge=1, le=500, description="Page size"),
    skip: Optional[int] = Query(None, ge=0),
    limit: Optional[int] = Query(None, ge=1, le=500),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id
    if not user.is_super_admin:
        effective_cid = active_cid or user.company_id
        has_perm = PermissionService.has_permission(
            db=db,
            user=user,
            company_id=effective_cid,
            permission_key="audit.view",
        )
        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Missing required permission 'audit.view'.",
            )
    elif not effective_cid:
        effective_cid = active_cid

    actual_page = page
    actual_size = page_size
    if skip is not None and limit is not None:
        actual_page = (skip // limit) + 1
        actual_size = limit

    return AuditService.list_audit_logs(
        db=db,
        company_id=effective_cid,
        actor=actor,
        category=category,
        entity_type=entity_type,
        severity=severity,
        source=source,
        search=search,
        chip=chip,
        date_range=date_range,
        start_date=start_date,
        end_date=end_date,
        page=actual_page,
        page_size=actual_size,
    )


@router.get("/{id}", response_model=AuditLogResponse, summary="Get audit log by ID")
def get_audit_log(
    id: int,
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    log_entry = db.get(AuditLog, id)
    if not log_entry:
        raise EntityNotFoundException("AuditLog", id)

    effective_cid = active_cid or user.company_id
    if not user.is_super_admin:
        if log_entry.company_id != effective_cid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot view audit log belonging to another company.",
            )
        has_perm = PermissionService.has_permission(
            db=db,
            user=user,
            company_id=effective_cid,
            permission_key="audit.view",
        )
        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Missing required permission 'audit.view'.",
            )

    u = db.get(User, log_entry.user_id) if log_entry.user_id else None
    c = db.get(Company, log_entry.company_id) if log_entry.company_id else None

    return {
        "id": log_entry.id,
        "company_id": log_entry.company_id,
        "user_id": log_entry.user_id,
        "entity_type": log_entry.entity_type,
        "entity_id": log_entry.entity_id,
        "action": log_entry.action,
        "old_value": log_entry.old_value,
        "new_value": log_entry.new_value,
        "ai_or_user": log_entry.ai_or_user,
        "timestamp": log_entry.timestamp,
        "user_name": u.name if u else ("AI Engine" if log_entry.ai_or_user == "AI" else "System"),
        "user_email": u.email if u else None,
        "company_name": c.name if c else f"Company #{log_entry.company_id}",
        "severity": AuditService.compute_severity(log_entry.action, log_entry.entity_type),
    }
