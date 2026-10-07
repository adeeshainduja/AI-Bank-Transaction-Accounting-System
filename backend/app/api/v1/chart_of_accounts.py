from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
    DuplicateResourceException,
)
from app.core.enums import AccountType, COAStatus
from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.schemas.chart_of_account import (
    ChartOfAccountCreate,
    ChartOfAccountUpdate,
    ChartOfAccountResponse,
)
from app.services.audit_service import AuditService

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/chart-of-accounts",
    tags=["Chart of Accounts"],
    dependencies=[Depends(require_company_module("chart_of_accounts"))],
)


@router.post("", response_model=ChartOfAccountResponse, status_code=status.HTTP_201_CREATED, summary="Create chart of accounts entry")
def create_chart_of_account(
    account_in: ChartOfAccountCreate,
    db: Session = Depends(get_db),
):
    # Verify company exists
    company = db.get(Company, account_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", account_in.company_id)

    # Check duplicate account_code per company
    existing = db.scalar(
        select(ChartOfAccount).where(
            ChartOfAccount.company_id == account_in.company_id,
            ChartOfAccount.account_code == account_in.account_code,
        )
    )
    if existing:
        raise DuplicateResourceException(
            f"Account code '{account_in.account_code}' already exists for company ID {account_in.company_id}"
        )

    # Validate parent_account if supplied
    if account_in.parent_account_id is not None:
        parent = db.get(ChartOfAccount, account_in.parent_account_id)
        if not parent:
            raise EntityNotFoundException("Parent ChartOfAccount", account_in.parent_account_id)
        if parent.company_id != account_in.company_id:
            raise CrossCompanyViolationException("Parent account must belong to the same company")

    account = ChartOfAccount(**account_in.model_dump())
    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="CREATE",
        new_value=account_in.model_dump(mode="json"),
    )
    return account


@router.get("", response_model=List[ChartOfAccountResponse], summary="List chart of accounts")
def list_chart_of_accounts(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    account_type: Optional[AccountType] = Query(None, description="Filter by account type"),
    status: Optional[COAStatus] = Query(None, description="Filter by status"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    query = select(ChartOfAccount)
    if company_id is not None:
        query = query.where(ChartOfAccount.company_id == company_id)
    if account_type is not None:
        query = query.where(ChartOfAccount.account_type == account_type)
    if status is not None:
        query = query.where(ChartOfAccount.status == status)
    if is_active is not None:
        query = query.where(ChartOfAccount.is_active == is_active)

    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=ChartOfAccountResponse, summary="Get chart of accounts entry by ID")
def get_chart_of_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)
    return account


@router.put("/{id}", response_model=ChartOfAccountResponse, summary="Update chart of accounts entry")
def update_chart_of_account(
    id: int,
    account_in: ChartOfAccountUpdate,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)

    update_data = account_in.model_dump(exclude_unset=True)

    # Validate parent if updated
    if "parent_account_id" in update_data and update_data["parent_account_id"] is not None:
        if update_data["parent_account_id"] == account.id:
            raise CrossCompanyViolationException("An account cannot be its own parent")
        parent = db.get(ChartOfAccount, update_data["parent_account_id"])
        if not parent:
            raise EntityNotFoundException("Parent ChartOfAccount", update_data["parent_account_id"])
        if parent.company_id != account.company_id:
            raise CrossCompanyViolationException("Parent account must belong to the same company")

    old_data = {k: getattr(account, k) for k in update_data.keys() if hasattr(account, k)}

    for key, value in update_data.items():
        setattr(account, key, value)

    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="UPDATE",
        old_value=old_data,
        new_value=update_data,
    )
    return account


@router.patch("/{id}/deactivate", response_model=ChartOfAccountResponse, summary="Deactivate chart of accounts entry")
def deactivate_chart_of_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)

    account.is_active = False
    account.status = COAStatus.INACTIVE
    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="DEACTIVATE",
        new_value={"is_active": False, "status": COAStatus.INACTIVE.value},
    )
    return account
