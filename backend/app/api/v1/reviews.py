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


@router.get("", response_model=List[ReviewQueueResponse], summary="List review items (Placeholder)")
def list_reviews(
    status: Optional[ReviewStatus] = Query(None, description="Filter by review status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(TransactionReviewQueue)
    if status is not None:
        query = query.where(TransactionReviewQueue.status == status)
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
