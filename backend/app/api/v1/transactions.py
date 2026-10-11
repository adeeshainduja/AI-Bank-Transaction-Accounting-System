from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Response, status, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.bank_transaction import BankTransaction
from app.models.company import Company
from app.models.user import User
from app.schemas.bank_transaction import (
    BankTransactionResponse,
    TransactionSummaryResponse,
    TransactionConfirmClassificationRequest,
    BulkMarkReviewRequest,
)
from app.services.transaction_service import TransactionService
from app.services.permission_service import PermissionService

from app.api.deps import require_company_module, get_current_user, get_current_company_id

router = APIRouter(
    prefix="/transactions",
    tags=["Bank Transactions"],
    dependencies=[Depends(require_company_module("transactions"))],
)


@router.get("/summary", response_model=TransactionSummaryResponse, summary="Get aggregated metrics for transactions")
def get_transactions_summary(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    search: Optional[str] = Query(None, description="Search description, reference, merchant"),
    status: Optional[str] = Query(None, description="Filter by status (auto, review, confirmed, new)"),
    direction: Optional[str] = Query(None, description="Filter by direction (IN, OUT)"),
    chip: Optional[str] = Query(None, description="Quick filter chip (review, high, medium, unclassified, in, out, confirmed, duplicates)"),
    period: Optional[str] = Query(None, description="Period filter (YYYY-MM)"),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id or active_cid
    if not effective_cid and not user.is_super_admin:
        effective_cid = user.company_id

    if not effective_cid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active company context is required for transaction metrics.",
        )

    return TransactionService.get_summary(
        db=db,
        company_id=effective_cid,
        bank_account_id=bank_account_id,
        statement_import_id=statement_import_id,
        search=search,
        status=status,
        direction=direction,
        chip=chip,
        period=period,
    )


@router.get("", summary="List transactions with filters and pagination")
def list_transactions(
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    search: Optional[str] = Query(None, description="Search narrative, merchant, or reference"),
    status: Optional[str] = Query(None, description="Filter by status (auto, review, confirmed, new)"),
    direction: Optional[str] = Query(None, description="Filter by direction (IN, OUT)"),
    chip: Optional[str] = Query(None, description="Quick filter chip"),
    period: Optional[str] = Query(None, description="Period filter (YYYY-MM)"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(50, ge=1, le=500, description="Page size"),
    skip: Optional[int] = Query(None, ge=0),
    limit: Optional[int] = Query(None, ge=1, le=500),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id or active_cid
    if not effective_cid and not user.is_super_admin:
        effective_cid = user.company_id

    if not effective_cid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active company context is required to list transactions.",
        )

    actual_page = page
    actual_size = page_size
    if skip is not None and limit is not None:
        actual_page = (skip // limit) + 1
        actual_size = limit
    elif skip is not None and page_size is not None:
        actual_page = (skip // page_size) + 1
        actual_size = page_size

    return TransactionService.list_transactions(
        db=db,
        company_id=effective_cid,
        bank_account_id=bank_account_id,
        statement_import_id=statement_import_id,
        search=search,
        status=status,
        direction=direction,
        chip=chip,
        period=period,
        page=actual_page,
        page_size=actual_size,
    )


@router.get("/export", summary="Export transactions matching filters to CSV or XLSX")
def export_transactions(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    search: Optional[str] = Query(None, description="Search narrative, merchant, or reference"),
    status: Optional[str] = Query(None, description="Filter by status"),
    direction: Optional[str] = Query(None, description="Filter by direction (IN, OUT)"),
    chip: Optional[str] = Query(None, description="Quick filter chip"),
    period: Optional[str] = Query(None, description="Period filter (YYYY-MM)"),
    format: str = Query("csv", description="Export format: csv or xlsx"),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    # Enforce company isolation
    effective_cid = company_id
    if not user.is_super_admin:
        effective_cid = active_cid or user.company_id
    elif not effective_cid:
        effective_cid = active_cid

    if not effective_cid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active company context is required to export transactions.",
        )

    # Validate permission
    has_perm = PermissionService.has_permission(
        db=db,
        user=user,
        company_id=effective_cid,
        permission_key="transactions.export",
    )
    if not has_perm:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to export transactions.",
        )

    # Sanitize company name for clean filename
    comp = db.get(Company, effective_cid)
    comp_slug = "".join(c for c in (comp.name if comp else f"company_{effective_cid}") if c.isalnum() or c in ("-", "_")).strip() or f"company_{effective_cid}"
    date_str = datetime.now().strftime("%Y-%m-%d")
    base_filename = f"transactions_{comp_slug}_{date_str}"

    if format.lower() == "xlsx":
        xlsx_bytes = TransactionService.export_xlsx(
            db=db,
            company_id=effective_cid,
            bank_account_id=bank_account_id,
            statement_import_id=statement_import_id,
            search=search,
            status=status,
            direction=direction,
            chip=chip,
            period=period,
        )
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{base_filename}.xlsx"'},
        )
    else:
        csv_data = TransactionService.export_csv(
            db=db,
            company_id=effective_cid,
            bank_account_id=bank_account_id,
            statement_import_id=statement_import_id,
            search=search,
            status=status,
            direction=direction,
            chip=chip,
            period=period,
        )
        # Prepend UTF-8 BOM for Excel compatibility on Windows
        bom_csv = ("\ufeff" + csv_data).encode("utf-8")
        return Response(
            content=bom_csv,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{base_filename}.csv"'},
        )


@router.post("/bulk/mark-review", summary="Bulk mark transactions for review")
def bulk_mark_review(
    payload: BulkMarkReviewRequest,
    db: Session = Depends(get_db),
):
    return TransactionService.bulk_mark_review(
        db=db,
        transaction_ids=payload.transaction_ids,
        question=payload.question or "Marked for review by user",
    )


@router.get("/{id}/detail", summary="Get complete transaction detail for audit drawer")
def get_transaction_detail(
    id: int,
    user: User = Depends(get_current_user),
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    tx = db.get(BankTransaction, id)
    if not tx:
        raise EntityNotFoundException("BankTransaction", id)
    effective_cid = company_id or user.company_id
    if not user.is_super_admin and effective_cid and tx.company_id != effective_cid:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this transaction.",
        )
    return TransactionService.get_transaction_detail(db=db, transaction_id=id)


@router.post("/{id}/confirm-classification", summary="Confirm classification for transaction")
def confirm_classification(
    id: int,
    payload: TransactionConfirmClassificationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tx = db.get(BankTransaction, id)
    if not tx:
        raise EntityNotFoundException("BankTransaction", id)

    if not user.is_super_admin:
        from app.api.deps import verify_company_access
        if not verify_company_access(db, user, tx.company_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this transaction.",
            )

    return TransactionService.confirm_classification(
        db=db,
        transaction_id=id,
        contact_id=payload.contact_id,
        merchant_name=payload.merchant_name,
        suggested_account_id=payload.suggested_account_id,
        classification_type=payload.classification_type,
        audit_memo=payload.audit_memo,
        user_id=payload.user_id or user.id,
    )


@router.get("/{id}", response_model=BankTransactionResponse, summary="Get raw transaction by ID")
def get_transaction(
    id: int,
    user: User = Depends(get_current_user),
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    tx = db.get(BankTransaction, id)
    if not tx:
        raise EntityNotFoundException("BankTransaction", id)

    if not user.is_super_admin:
        from app.api.deps import verify_company_access
        if not verify_company_access(db, user, tx.company_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this transaction.",
            )
    return tx


@router.post("/{id}/classify", summary="Execute classification pipeline for a single transaction")
def classify_transaction(
    id: int,
    force: bool = Query(False, description="Force re-classification even if previously classified"),
    db: Session = Depends(get_db),
):
    from app.services.classification_pipeline import ClassificationPipeline
    tx = db.get(BankTransaction, id)
    if not tx:
        raise EntityNotFoundException("BankTransaction", id)
    return ClassificationPipeline.classify_transaction(db=db, transaction=tx, force_reclassify=force)
