from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.core.enums import ReviewStatus
from app.models.transaction_review_queue import TransactionReviewQueue
from app.schemas.review_queue import ReviewQueueResponse

router = APIRouter(prefix="/reviews", tags=["Review Queue"])


@router.get("", response_model=List[ReviewQueueResponse], summary="List review items")
def list_reviews(
    status: Optional[ReviewStatus] = Query(None, description="Filter by review status"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    from app.models.bank_transaction import BankTransaction
    query = select(TransactionReviewQueue)
    if status is not None:
        query = query.where(TransactionReviewQueue.status == status)
    if statement_import_id is not None:
        query = query.join(BankTransaction, BankTransaction.id == TransactionReviewQueue.bank_transaction_id).where(
            BankTransaction.statement_import_id == statement_import_id
        )
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=ReviewQueueResponse, summary="Get review item by ID (Placeholder)")
def get_review(
    id: int,
    db: Session = Depends(get_db),
):
    item = db.get(TransactionReviewQueue, id)
    if not item:
        raise EntityNotFoundException("TransactionReviewQueue", id)
    return item
