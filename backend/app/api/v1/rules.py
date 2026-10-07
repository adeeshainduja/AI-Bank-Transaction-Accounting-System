from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException, CrossCompanyViolationException
from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.models.transaction_rule import TransactionRule
from app.schemas.transaction_rule import (
    TransactionRuleCreate,
    TransactionRuleUpdate,
    TransactionRuleResponse,
)

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/rules",
    tags=["Classification Rules"],
    dependencies=[Depends(require_company_module("classification_rules"))],
)


@router.post("", response_model=TransactionRuleResponse, status_code=status.HTTP_201_CREATED, summary="Create classification rule")
def create_rule(
    rule_in: TransactionRuleCreate,
    db: Session = Depends(get_db),
):
    # Verify company
    company = db.get(Company, rule_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", rule_in.company_id)

    # Verify target COA belongs to company
    coa = db.get(ChartOfAccount, rule_in.account_id)
    if not coa:
        raise EntityNotFoundException("ChartOfAccount", rule_in.account_id)
    if coa.company_id != rule_in.company_id:
        raise CrossCompanyViolationException("Target Chart of Account does not belong to specified company")

    rule = TransactionRule(**rule_in.model_dump())
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return rule


@router.get("", response_model=List[TransactionRuleResponse], summary="List transaction rules")
def list_rules(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(TransactionRule)
    if company_id is not None:
        query = query.where(TransactionRule.company_id == company_id)
    if is_active is not None:
        query = query.where(TransactionRule.is_active == is_active)
    query = query.order_by(TransactionRule.priority.desc(), TransactionRule.id.asc()).offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=TransactionRuleResponse, summary="Get transaction rule by ID")
def get_rule(
    id: int,
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)
    return rule


@router.put("/{id}", response_model=TransactionRuleResponse, summary="Update classification rule")
def update_rule(
    id: int,
    rule_in: TransactionRuleUpdate,
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    update_data = rule_in.model_dump(exclude_unset=True)
    if "account_id" in update_data and update_data["account_id"] is not None:
        coa = db.get(ChartOfAccount, update_data["account_id"])
        if not coa or coa.company_id != rule.company_id:
            raise CrossCompanyViolationException("Target Chart of Account is invalid or belongs to another company")

    for key, val in update_data.items():
        setattr(rule, key, val)

    db.commit()
    db.refresh(rule)
    return rule


@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete classification rule")
def delete_rule(
    id: int,
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)
    db.delete(rule)
    db.commit()
    return None
