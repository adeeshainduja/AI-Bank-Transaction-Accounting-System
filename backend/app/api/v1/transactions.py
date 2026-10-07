from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Response, status, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.bank_transaction import BankTransaction
from app.models.user import User
from app.schemas.bank_transaction import (
    BankTransactionResponse,
    TransactionSummaryResponse,
    TransactionConfirmClassificationRequest,
    BulkMarkReviewRequest,
)
from app.services.transaction_service import TransactionService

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
    if not user.is_super_admin:
        company_id = active_cid or user.company_id

    return TransactionService.get_summary(
        db=db,
        company_id=company_id,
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
    if not user.is_super_admin:
        company_id = active_cid or user.company_id

    actual_page = page
    actual_size = page_size
    if skip is not None and limit is not None:
        actual_page = (skip // limit) + 1
        actual_size = limit

    return TransactionService.list_transactions(
        db=db,
        company_id=company_id,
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


@router.get("/export", summary="Export transactions matching filters to CSV")
def export_transactions_csv(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    search: Optional[str] = Query(None, description="Search narrative, merchant, or reference"),
    status: Optional[str] = Query(None, description="Filter by status"),
    direction: Optional[str] = Query(None, description="Filter by direction (IN, OUT)"),
    chip: Optional[str] = Query(None, description="Quick filter chip"),
    period: Optional[str] = Query(None, description="Period filter (YYYY-MM)"),
    db: Session = Depends(get_db),
):
    csv_data = TransactionService.export_csv(
        db=db,
        company_id=company_id,
        bank_account_id=bank_account_id,
        statement_import_id=statement_import_id,
        search=search,
        status=status,
        direction=direction,
        chip=chip,
        period=period,
    )
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=transactions_export.csv"},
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
    db: Session = Depends(get_db),
):
    return TransactionService.confirm_classification(
        db=db,
        transaction_id=id,
        contact_id=payload.contact_id,
        merchant_name=payload.merchant_name,
        suggested_account_id=payload.suggested_account_id,
        classification_type=payload.classification_type,
        audit_memo=payload.audit_memo,
        user_id=payload.user_id,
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
    effective_cid = company_id or user.company_id
    if not user.is_super_admin and effective_cid and tx.company_id != effective_cid:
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
