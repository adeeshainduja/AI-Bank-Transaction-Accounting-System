from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.bank_transaction import BankTransaction
from app.schemas.bank_transaction import BankTransactionResponse

router = APIRouter(prefix="/transactions", tags=["Bank Transactions"])


@router.get("", response_model=List[BankTransactionResponse], summary="List transactions (Placeholder)")
def list_transactions(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(BankTransaction)
    if company_id is not None:
        query = query.where(BankTransaction.company_id == company_id)
    if bank_account_id is not None:
        query = query.where(BankTransaction.bank_account_id == bank_account_id)
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=BankTransactionResponse, summary="Get transaction by ID (Placeholder)")
def get_transaction(
    id: int,
    db: Session = Depends(get_db),
):
    tx = db.get(BankTransaction, id)
    if not tx:
        raise EntityNotFoundException("BankTransaction", id)
    return tx
