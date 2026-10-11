from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import select, func, and_, or_
from datetime import datetime, timezone

from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.core.enums import ReviewStatus, TransactionStatus, Direction
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.bank_transaction import BankTransaction
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.transaction_classification import TransactionClassification
import logging
from app.models.user import User
from app.schemas.review_queue import ReviewQueueResponse, ReviewQueueResolve
from app.services.classification_memory_service import ClassificationMemoryService

from app.api.deps import require_company_module, get_current_user_optional, get_current_user, get_current_company_id, verify_company_access

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/reviews",
    tags=["Review Queue"],
    dependencies=[Depends(require_company_module("review_queue"))],
)


@router.get("", response_model=None, summary="List review items with transaction details")
def list_reviews(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    status: Optional[str] = Query(None, description="Filter by review status (PENDING, RESOLVED, SKIPPED)"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    search: Optional[str] = Query(None, description="Search narrative, merchant, or question"),
    direction: Optional[str] = Query(None, description="Filter by direction (IN, OUT)"),
    confidence: Optional[str] = Query(None, description="Filter by confidence (low, medium, high)"),
    page: Optional[int] = Query(None, ge=1, description="Page number"),
    page_size: Optional[int] = Query(None, ge=1, le=500, description="Page size"),
    offset: Optional[int] = Query(None, ge=0, description="Offset count"),
    skip: Optional[int] = Query(None, ge=0, description="Skip count"),
    limit: int = Query(50, ge=1, le=500, description="Limit per page (max 500)"),
    user: Optional[User] = Depends(get_current_user_optional),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    try:
        effective_cid = company_id or active_cid
        if not effective_cid and user and not user.is_super_admin:
            effective_cid = user.company_id

        query = (
            select(TransactionReviewQueue, BankTransaction, BankAccount, ChartOfAccount, TransactionClassification)
            .join(BankTransaction, BankTransaction.id == TransactionReviewQueue.bank_transaction_id)
            .outerjoin(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
            .outerjoin(ChartOfAccount, ChartOfAccount.id == TransactionReviewQueue.suggested_account_id)
            .outerjoin(TransactionClassification, TransactionClassification.bank_transaction_id == BankTransaction.id)
        )

        if effective_cid is not None:
            query = query.where(
                or_(
                    BankTransaction.company_id == effective_cid,
                    BankAccount.company_id == effective_cid,
                )
            )

        if status is not None:
            clean_status = status.strip().upper()
            if clean_status and clean_status != "ALL":
                if clean_status in ReviewStatus.__members__:
                    query = query.where(TransactionReviewQueue.status == ReviewStatus[clean_status])
                elif clean_status in [s.value for s in ReviewStatus]:
                    query = query.where(TransactionReviewQueue.status == ReviewStatus(clean_status))
                else:
                    query = query.where(TransactionReviewQueue.status == clean_status)

        if statement_import_id is not None and statement_import_id > 0:
            query = query.where(BankTransaction.statement_import_id == statement_import_id)

        if bank_account_id is not None and bank_account_id > 0:
            query = query.where(BankTransaction.bank_account_id == bank_account_id)

        if direction is not None:
            clean_dir = direction.strip().upper()
            if clean_dir in ["IN", "OUT"]:
                query = query.where(BankTransaction.direction == Direction(clean_dir))

        if confidence is not None:
            c_filter = confidence.strip().lower()
            if c_filter == "low":
                query = query.where(TransactionReviewQueue.confidence < 0.70)
            elif c_filter == "medium":
                query = query.where(
                    and_(
                        TransactionReviewQueue.confidence >= 0.70,
                        TransactionReviewQueue.confidence < 0.90,
                    )
                )
            elif c_filter == "high":
                query = query.where(TransactionReviewQueue.confidence >= 0.90)

        if search is not None and search.strip():
            term = f"%{search.strip()}%"
            query = query.where(
                or_(
                    BankTransaction.original_description.ilike(term),
                    TransactionClassification.merchant_name.ilike(term),
                    TransactionReviewQueue.question.ilike(term),
                )
            )

        # Pagination: support offset, skip, page, page_size, limit
        actual_skip = 0
        if offset is not None:
            actual_skip = offset
        elif skip is not None:
            actual_skip = skip
        elif page is not None and page_size is not None:
            actual_skip = (page - 1) * page_size

        actual_limit = limit
        if page_size is not None:
            actual_limit = page_size

        query = query.order_by(TransactionReviewQueue.id.desc()).offset(actual_skip).limit(actual_limit)
        rows = db.execute(query).all()

        results = []
        for rq, tx, ba, coa, tc in rows:
            conf_val = float(rq.confidence or 0) if rq and rq.confidence is not None else 0.0
            conf_pct = int(conf_val * 100) if conf_val <= 1.0 else int(conf_val)
            account_last4 = (ba.account_number[-4:] if (ba and ba.account_number) else "")
            account_str = f"{ba.bank_name} •••• {account_last4}" if (ba and ba.bank_name) else "Unknown Account"
            merchant = (tc.merchant_name if (tc and tc.merchant_name) else None) or "Unknown"

            status_str = rq.status.value if (rq and hasattr(rq.status, "value")) else str(rq.status if rq else "PENDING")
            direction_str = tx.direction.value if (tx and hasattr(tx.direction, "value")) else (str(tx.direction) if tx and tx.direction else "OUT")
            amount_val = float(tx.amount) if (tx and tx.amount is not None) else 0.0
            date_str = tx.transaction_date.strftime("%d %b %Y") if (tx and hasattr(tx.transaction_date, "strftime")) else (str(tx.transaction_date) if tx and tx.transaction_date else "—")
            created_at_str = rq.created_at.isoformat() if (rq and hasattr(rq.created_at, "isoformat")) else None

            results.append({
                "id": rq.id if rq else 0,
                "bank_transaction_id": rq.bank_transaction_id if rq else (tx.id if tx else 0),
                "txId": rq.bank_transaction_id if rq else (tx.id if tx else 0),
                "company_id": (ba.company_id if ba else None) or (tx.company_id if tx else None),
                "question": (rq.question or "") if rq else "",
                "status": status_str,
                "confidence": conf_pct,
                "suggested_classification": (rq.suggested_classification or "Unclassified") if rq else "Unclassified",
                "suggestion": (rq.suggested_classification or "Unclassified") if rq else "Unclassified",
                "suggested_account_id": rq.suggested_account_id if rq else None,
                "suggested_account_name": coa.account_name if coa else None,
                "date": date_str,
                "narrative": (tx.original_description if tx else "") or "",
                "flow": direction_str,
                "direction": direction_str,
                "amount": amount_val,
                "account": account_str,
                "bank_account_id": ba.id if ba else (tx.bank_account_id if tx else None),
                "priority": "high" if conf_pct < 40 else ("medium" if conf_pct < 70 else "low"),
                "priorityLabel": "High" if conf_pct < 40 else ("Medium" if conf_pct < 70 else "Low"),
                "category": (rq.suggested_classification or "unclassified") if rq else "unclassified",
                "counterparty": merchant,
                "created_at": created_at_str,
            })

        return results
    except Exception as exc:
        logger.error(f"[list_reviews] Error fetching review items: {exc}", exc_info=True)
        from fastapi import HTTPException
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch review items: {str(exc)}"
        )


@router.get("/summary", summary="Get review queue summary counts")
def get_reviews_summary(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    statement_import_id: Optional[int] = Query(None, description="Filter by statement import ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    user: Optional[User] = Depends(get_current_user_optional),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id or active_cid
    if not effective_cid and user and not user.is_super_admin:
        effective_cid = user.company_id

    query = (
        select(TransactionReviewQueue.status, TransactionReviewQueue.confidence, TransactionReviewQueue.resolved_at)
        .join(BankTransaction, BankTransaction.id == TransactionReviewQueue.bank_transaction_id)
        .outerjoin(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
    )
    if effective_cid is not None:
        query = query.where(
            or_(
                BankTransaction.company_id == effective_cid,
                BankAccount.company_id == effective_cid,
            )
        )
    if statement_import_id is not None and statement_import_id > 0:
        query = query.where(BankTransaction.statement_import_id == statement_import_id)
    if bank_account_id is not None and bank_account_id > 0:
        query = query.where(BankTransaction.bank_account_id == bank_account_id)

    rows = db.execute(query).all()
    total_pending = 0
    low_conf = 0
    med_conf = 0
    unclassified = 0
    resolved_today = 0

    now_date = datetime.now(timezone.utc).date()

    for st, conf, res_at in rows:
        c = float(conf or 0)
        c_pct = c * 100 if c <= 1.0 else c
        is_pending = (st == ReviewStatus.PENDING) or (hasattr(st, "value") and st.value == "PENDING") or (str(st) == "PENDING")
        is_resolved = (st == ReviewStatus.RESOLVED) or (hasattr(st, "value") and st.value == "RESOLVED") or (str(st) == "RESOLVED")

        if is_pending:
            total_pending += 1
            if c_pct < 70:
                low_conf += 1
            elif c_pct < 90:
                med_conf += 1
            if c_pct == 0:
                unclassified += 1
        elif is_resolved:
            if res_at and hasattr(res_at, "date") and res_at.date() == now_date:
                resolved_today += 1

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
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rq = db.get(TransactionReviewQueue, id)
    if not rq:
        raise EntityNotFoundException("TransactionReviewQueue", id)

    tx = db.get(BankTransaction, rq.bank_transaction_id)
    if tx and not user.is_super_admin:
        if not verify_company_access(db, user, tx.company_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this review item.",
            )

    ba = db.get(BankAccount, tx.bank_account_id) if tx else None
    coa = db.get(ChartOfAccount, rq.suggested_account_id) if rq.suggested_account_id else None

    conf_pct = int(float(rq.confidence or 0) * 100) if float(rq.confidence or 0) <= 1.0 else int(float(rq.confidence or 0))

    status_str = rq.status.value if hasattr(rq.status, "value") else str(rq.status or "PENDING")
    direction_str = tx.direction.value if (tx and hasattr(tx.direction, "value")) else (str(tx.direction) if tx and tx.direction else "OUT")
    amount_val = float(tx.amount) if (tx and tx.amount is not None) else 0.0
    date_str = tx.transaction_date.strftime("%d %b %Y") if (tx and hasattr(tx.transaction_date, "strftime")) else (str(tx.transaction_date) if tx and tx.transaction_date else None)
    account_num = (ba.account_number[-4:] if (ba and ba.account_number) else None) if ba else None

    return {
        "id": rq.id,
        "bank_transaction_id": rq.bank_transaction_id,
        "question": rq.question,
        "status": status_str,
        "confidence": conf_pct,
        "suggested_classification": rq.suggested_classification,
        "suggested_account_id": rq.suggested_account_id,
        "suggested_account_name": coa.account_name if coa else None,
        "user_answer": rq.user_answer,
        "resolved_at": rq.resolved_at.isoformat() if rq.resolved_at else None,
        "transaction": {
            "id": tx.id if tx else None,
            "date": date_str,
            "raw_description": tx.original_description if tx else None,
            "clean_description": tx.original_description if tx else None,
            "reference": tx.transaction_reference if tx else None,
            "flow": direction_str,
            "amount": amount_val,
            "bank_name": ba.bank_name if ba else None,
            "account_number": account_num,
            "currency": ba.currency if (ba and ba.currency) else (tx.currency if tx else "LKR"),
        } if tx else None
    }


@router.post("/{id}/resolve", summary="Resolve a review item")
def resolve_review(
    id: int,
    res_in: ReviewQueueResolve,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rq = db.get(TransactionReviewQueue, id)
    if not rq:
        raise EntityNotFoundException("TransactionReviewQueue", id)

    tx = db.get(BankTransaction, rq.bank_transaction_id)
    if tx and not user.is_super_admin:
        if not verify_company_access(db, user, tx.company_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this review item.",
            )

    already_resolved = (
        (rq.status == ReviewStatus.RESOLVED)
        or (hasattr(rq.status, "value") and rq.status.value == "RESOLVED")
        or (str(rq.status) == "RESOLVED")
    )

    rq.user_answer = res_in.user_answer
    rq.status = res_in.status or ReviewStatus.RESOLVED
    rq.resolved_at = datetime.now(timezone.utc).replace(tzinfo=None)

    # Update associated bank transaction status
    if tx:
        if rq.status == ReviewStatus.RESOLVED:
            tx.processing_status = TransactionStatus.CONFIRMED

    # Update classification confirmation status and learn user-confirmed decision
    final_account_id = res_in.confirmed_account_id or rq.suggested_account_id
    final_classification = res_in.confirmed_classification or rq.suggested_classification
    final_merchant = res_in.confirmed_merchant

    tc = db.execute(
        select(TransactionClassification).where(TransactionClassification.bank_transaction_id == rq.bank_transaction_id)
    ).scalar_one_or_none()

    already_confirmed = False
    if tc:
        already_confirmed = tc.user_confirmed
        if res_in.confirmed_account_id:
            tc.suggested_account_id = res_in.confirmed_account_id
        if res_in.confirmed_classification:
            tc.classification_type = res_in.confirmed_classification
            tc.transaction_purpose = res_in.confirmed_classification
        if res_in.confirmed_merchant:
            tc.merchant_name = res_in.confirmed_merchant
        elif not final_merchant:
            final_merchant = tc.merchant_name

        if not final_account_id:
            final_account_id = tc.suggested_account_id
        if not final_classification:
            final_classification = tc.classification_type

        tc.user_confirmed = True
        tc.confirmed_by = user.id
        tc.confirmed_at = datetime.now(timezone.utc).replace(tzinfo=None)
        tc.requires_review = False

    db.commit()

    # Learn user confirmation: strengthens memory and evaluates promotion to Company Rule
    # Idempotent safeguard: only record new learning if not already confirmed/resolved
    if rq.status == ReviewStatus.RESOLVED and final_account_id and not (already_resolved and already_confirmed):
        try:
            ClassificationMemoryService.record_user_confirmation(
                db=db,
                bank_transaction_id=rq.bank_transaction_id,
                confirmed_account_id=final_account_id,
                classification_type=final_classification,
                merchant_name=final_merchant,
                user_id=user.id,
            )
            if getattr(res_in, "create_rule", False) and tc:
                ClassificationMemoryService.create_rule_from_review(
                    db=db,
                    company_id=tc.company_id,
                    bank_transaction_id=rq.bank_transaction_id,
                    account_id=final_account_id,
                    classification_type=final_classification,
                    merchant_name=final_merchant,
                    user_id=user.id,
                )
        except Exception as e:
            logger.error(f"Error recording classification memory for review #{rq.id}: {str(e)}")

    return {"message": "Review item resolved successfully", "id": rq.id}
