from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.bank_account import (
    BankAccountCreate,
    BankAccountUpdate,
    BankAccountEnrichedResponse,
    BankAccountsSummaryMetrics,
    BankAccountDetailResponse,
)
from app.services.bank_account_service import BankAccountService

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/bank-accounts",
    tags=["Bank Accounts"],
    dependencies=[Depends(require_company_module("bank_accounts"))],
)


@router.get(
    "/summary",
    response_model=BankAccountsSummaryMetrics,
    summary="Get aggregated bank account metrics for company",
)
def get_bank_accounts_summary(
    company_id: int = Query(..., description="Target company ID"),
    db: Session = Depends(get_db),
):
    return BankAccountService.get_summary_metrics(db=db, company_id=company_id)


@router.get(
    "",
    response_model=List[BankAccountEnrichedResponse],
    summary="List bank accounts with enriched balances and statements",
)
def list_bank_accounts(
    company_id: int = Query(..., description="Target company ID"),
    is_active: Optional[bool] = Query(None, description="Filter by active status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return BankAccountService.list_accounts(
        db=db,
        company_id=company_id,
        is_active=is_active,
        skip=skip,
        limit=limit,
    )


@router.get(
    "/{id}/summary",
    response_model=BankAccountDetailResponse,
    summary="Get comprehensive bank account details and processing statistics",
)
def get_bank_account_summary(
    id: int,
    db: Session = Depends(get_db),
):
    return BankAccountService.get_account_detail(db=db, account_id=id)


@router.get(
    "/{id}",
    response_model=BankAccountEnrichedResponse,
    summary="Get bank account by ID",
)
def get_bank_account(
    id: int,
    db: Session = Depends(get_db),
):
    return BankAccountService.get_account_detail(db=db, account_id=id).account


@router.post(
    "",
    response_model=BankAccountEnrichedResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new bank account",
)
def create_bank_account(
    bank_account_in: BankAccountCreate,
    db: Session = Depends(get_db),
):
    return BankAccountService.create_account(db=db, bank_account_in=bank_account_in)


@router.put(
    "/{id}",
    response_model=BankAccountEnrichedResponse,
    summary="Update bank account details",
)
def update_bank_account(
    id: int,
    bank_account_in: BankAccountUpdate,
    db: Session = Depends(get_db),
):
    return BankAccountService.update_account(db=db, account_id=id, update_in=bank_account_in)


@router.patch(
    "/{id}",
    response_model=BankAccountEnrichedResponse,
    summary="Partial update bank account details",
)
def patch_bank_account(
    id: int,
    bank_account_in: BankAccountUpdate,
    db: Session = Depends(get_db),
):
    return BankAccountService.update_account(db=db, account_id=id, update_in=bank_account_in)


@router.patch(
    "/{id}/deactivate",
    response_model=BankAccountEnrichedResponse,
    summary="Soft-deactivate bank account without deleting financial data",
)
def deactivate_bank_account(
    id: int,
    db: Session = Depends(get_db),
):
    return BankAccountService.deactivate_account(db=db, account_id=id)
