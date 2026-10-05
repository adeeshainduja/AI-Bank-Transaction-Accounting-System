from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.transaction_rule import TransactionRule
from app.schemas.transaction_rule import TransactionRuleResponse

router = APIRouter(prefix="/rules", tags=["Rules"])


@router.get("", response_model=List[TransactionRuleResponse], summary="List transaction rules (Placeholder)")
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
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=TransactionRuleResponse, summary="Get transaction rule by ID (Placeholder)")
def get_rule(
    id: int,
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)
    return rule
