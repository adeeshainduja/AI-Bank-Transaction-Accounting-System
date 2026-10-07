from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select, func, and_
from datetime import datetime, timezone

from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.core.enums import ReviewStatus, TransactionStatus
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.bank_transaction import BankTransaction
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.schemas.review_queue import ReviewQueueResponse, ReviewQueueResolve

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/reviews",
    tags=["Review Queue"],
    dependencies=[Depends(require_company_module("review_queue"))],
)


@router.get("", response_model=List[dict], summary="List review items with transaction details")
def list_reviews(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    status: Optional[ReviewStatus] = Query(None, description="Filter by review status"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = (
        select(TransactionReviewQueue, BankTransaction, BankAccount, ChartOfAccount)
        .join(BankTransaction, BankTransaction.id == TransactionReviewQueue.bank_transaction_id)
        .join(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
        .outerjoin(ChartOfAccount, ChartOfAccount.id == TransactionReviewQueue.suggested_account_id)
    )

    if company_id is not None:
        query = query.where(BankAccount.company_id == company_id)
    if status is not None:
        query = query.where(TransactionReviewQueue.status == status)
    if statement_import_id is not None:
        query = query.where(BankTransaction.statement_import_id == statement_import_id)

    query = query.order_by(TransactionReviewQueue.id.desc()).offset(skip).limit(limit)
    rows = db.execute(query).all()

    results = []
    for rq, tx, ba, coa in rows:
        conf_pct = int(float(rq.confidence or 0) * 100) if float(rq.confidence or 0) <= 1.0 else int(float(rq.confidence or 0))
        results.append({
            "id": rq.id,
            "bank_transaction_id": rq.bank_transaction_id,
            "txId": rq.bank_transaction_id,
            "question": rq.question,
            "status": rq.status.value,
            "confidence": conf_pct,
            "suggested_classification": rq.suggested_classification or "Unclassified",
            "suggestion": rq.suggested_classification or "Unclassified",
            "suggested_account_id": rq.suggested_account_id,
            "suggested_account_name": coa.account_name if coa else None,
            "date": tx.transaction_date.strftime("%d %b %Y") if tx.transaction_date else "—",
            "narrative": tx.description_clean or tx.description_raw,
            "flow": tx.direction.value,
            "direction": tx.direction.value,
            "amount": float(tx.amount),
            "account": f"{ba.bank_name} •••• {ba.masked_account_number or ba.account_number[-4:]}",
            "bank_account_id": ba.id,
            "priority": "high" if conf_pct < 40 else ("medium" if conf_pct < 70 else "low"),
            "priorityLabel": "High" if conf_pct < 40 else ("Medium" if conf_pct < 70 else "Low"),
            "category": rq.suggested_classification or "unclassified",
            "counterparty": tx.merchant_name or "Unknown",
            "created_at": rq.created_at.isoformat() if rq.created_at else None,
        })

    return results


@router.get("/summary", summary="Get review queue summary counts")
def get_reviews_summary(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    db: Session = Depends(get_db),
):
    query = (
        select(TransactionReviewQueue.status, TransactionReviewQueue.confidence)
        .join(BankTransaction, BankTransaction.id == TransactionReviewQueue.bank_transaction_id)
        .join(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
    )
    if company_id is not None:
        query = query.where(BankAccount.company_id == company_id)

    rows = db.execute(query).all()
    total_pending = 0
    low_conf = 0
    med_conf = 0
    unclassified = 0
    resolved_today = 0

    now_date = datetime.now(timezone.utc).date()

    for st, conf in rows:
        c = float(conf or 0)
        c_pct = c * 100 if c <= 1.0 else c
        if st == ReviewStatus.PENDING:
            total_pending += 1
            if c_pct < 50:
                low_conf += 1
            elif c_pct < 70:
                med_conf += 1
            if c_pct == 0:
                unclassified += 1

    return {
        "pending": total_pending,
        "low_confidence": low_conf,
        "medium_confidence": med_conf,
        "unclassified": unclassified,
        "resolved_today": resolved_today,
    }


@router.get("/{id}", summary="Get review item by ID with full transaction context")
def get_review(
    id: int,
    db: Session = Depends(get_db),
):
    rq = db.get(TransactionReviewQueue, id)
    if not rq:
        raise EntityNotFoundException("TransactionReviewQueue", id)

    tx = db.get(BankTransaction, rq.bank_transaction_id)
    ba = db.get(BankAccount, tx.bank_account_id) if tx else None
    coa = db.get(ChartOfAccount, rq.suggested_account_id) if rq.suggested_account_id else None

    conf_pct = int(float(rq.confidence or 0) * 100) if float(rq.confidence or 0) <= 1.0 else int(float(rq.confidence or 0))

    return {
        "id": rq.id,
        "bank_transaction_id": rq.bank_transaction_id,
        "question": rq.question,
        "status": rq.status.value,
        "confidence": conf_pct,
        "suggested_classification": rq.suggested_classification,
        "suggested_account_id": rq.suggested_account_id,
        "suggested_account_name": coa.account_name if coa else None,
        "user_answer": rq.user_answer,
        "resolved_at": rq.resolved_at.isoformat() if rq.resolved_at else None,
        "transaction": {
            "id": tx.id if tx else None,
            "date": tx.transaction_date.strftime("%d %b %Y") if (tx and tx.transaction_date) else None,
            "raw_description": tx.description_raw if tx else None,
            "clean_description": tx.description_clean if tx else None,
            "reference": tx.reference_number if tx else None,
            "flow": tx.direction.value if tx else None,
            "amount": float(tx.amount) if tx else 0.0,
            "bank_name": ba.bank_name if ba else None,
            "account_number": ba.masked_account_number or (ba.account_number[-4:] if ba else None),
            "currency": ba.currency if ba else "LKR",
        } if tx else None
    }


@router.post("/{id}/resolve", summary="Resolve a review item")
def resolve_review(
    id: int,
    res_in: ReviewQueueResolve,
    db: Session = Depends(get_db),
):
    rq = db.get(TransactionReviewQueue, id)
    if not rq:
        raise EntityNotFoundException("TransactionReviewQueue", id)

    rq.user_answer = res_in.user_answer
    rq.status = ReviewStatus.RESOLVED
    rq.resolved_at = datetime.now(timezone.utc).replace(tzinfo=None)

    # Update associated bank transaction status
    tx = db.get(BankTransaction, rq.bank_transaction_id)
    if tx:
        tx.status = TransactionStatus.CONFIRMED

    db.commit()
    return {"message": "Review item resolved successfully", "id": rq.id}
