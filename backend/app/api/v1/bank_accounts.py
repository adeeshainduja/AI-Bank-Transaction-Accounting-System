from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
)
from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.schemas.bank_account import (
    BankAccountCreate,
    BankAccountUpdate,
    BankAccountResponse,
)
from app.services.audit_service import AuditService

router = APIRouter(prefix="/bank-accounts", tags=["Bank Accounts"])


@router.post("", response_model=BankAccountResponse, status_code=status.HTTP_201_CREATED, summary="Create bank account")
def create_bank_account(
    bank_account_in: BankAccountCreate,
    db: Session = Depends(get_db),
):
    # Verify company exists
    company = db.get(Company, bank_account_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", bank_account_in.company_id)

    # Validate chart_account_id if provided (must belong to same company)
    if bank_account_in.chart_account_id is not None:
        coa = db.get(ChartOfAccount, bank_account_in.chart_account_id)
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", bank_account_in.chart_account_id)
        if coa.company_id != bank_account_in.company_id:
            raise CrossCompanyViolationException(
                f"Chart of Account {bank_account_in.chart_account_id} does not belong to company {bank_account_in.company_id}"
            )

    bank_account = BankAccount(**bank_account_in.model_dump())
    db.add(bank_account)
    db.commit()
    db.refresh(bank_account)

    AuditService.log_event(
        db=db,
        company_id=bank_account.company_id,
        entity_type="BankAccount",
        entity_id=bank_account.id,
        action="CREATE",
        new_value=bank_account_in.model_dump(mode="json"),
    )
    return bank_account


@router.get("", response_model=List[BankAccountResponse], summary="List bank accounts")
def list_bank_accounts(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(BankAccount)
    if company_id is not None:
        query = query.where(BankAccount.company_id == company_id)
    if is_active is not None:
        query = query.where(BankAccount.is_active == is_active)

    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=BankAccountResponse, summary="Get bank account by ID")
def get_bank_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(BankAccount, id)
    if not account:
        raise EntityNotFoundException("BankAccount", id)
    return account


@router.put("/{id}", response_model=BankAccountResponse, summary="Update bank account")
def update_bank_account(
    id: int,
    bank_account_in: BankAccountUpdate,
    db: Session = Depends(get_db),
):
    account = db.get(BankAccount, id)
    if not account:
        raise EntityNotFoundException("BankAccount", id)

    update_data = bank_account_in.model_dump(exclude_unset=True)

    # Validate chart_account_id if changing
    if "chart_account_id" in update_data and update_data["chart_account_id"] is not None:
        coa = db.get(ChartOfAccount, update_data["chart_account_id"])
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", update_data["chart_account_id"])
        if coa.company_id != account.company_id:
            raise CrossCompanyViolationException(
                f"Chart of Account {update_data['chart_account_id']} does not belong to company {account.company_id}"
            )

    old_data = {k: getattr(account, k) for k in update_data.keys() if hasattr(account, k)}

    for key, value in update_data.items():
        setattr(account, key, value)

    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="BankAccount",
        entity_id=account.id,
        action="UPDATE",
        old_value=old_data,
        new_value=update_data,
    )
    return account


@router.patch("/{id}/deactivate", response_model=BankAccountResponse, summary="Deactivate bank account")
def deactivate_bank_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(BankAccount, id)
    if not account:
        raise EntityNotFoundException("BankAccount", id)

    account.is_active = False
    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="BankAccount",
        entity_id=account.id,
        action="DEACTIVATE",
        new_value={"is_active": False},
    )
    return account
