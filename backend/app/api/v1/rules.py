from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select, func, distinct, or_
from app.core.database import get_db
from app.core.enums import ClassificationSource
from app.core.exceptions import EntityNotFoundException, CrossCompanyViolationException
from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_rule import TransactionRule
from app.schemas.transaction_rule import (
    TransactionRuleCreate,
    TransactionRuleUpdate,
    TransactionRuleResponse,
    TransactionRuleSummaryResponse,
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


@router.get("/summary", response_model=TransactionRuleSummaryResponse, summary="Get classification rules summary metrics")
def get_rules_summary(
    company_id: int = Query(..., description="Target Company ID"),
    db: Session = Depends(get_db),
):
    """
    Returns real database metrics for classification rules:
    - Active Rules: Count of active rules for the company
    - Auto Apply: Count of active rules with auto_apply enabled
    - User Confirmed: Count of rules created/confirmed from manual decisions (user_confirmed = True)
    - Transactions Matched: Count of current existing bank transactions classified by a deterministic Classification Rule
    - Review Only: Count of active rules where auto_apply is False
    - Needs Attention: Count of rules with invalid pattern or missing/inactive target COA
    """
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    # Fetch all rules for company
    rules = list(
        db.scalars(
            select(TransactionRule).where(TransactionRule.company_id == company_id)
        ).all()
    )

    # Fetch target COAs for validation
    target_coa_ids = {r.account_id for r in rules if r.account_id}
    coa_dict = {}
    if target_coa_ids:
        coas = list(
            db.scalars(
                select(ChartOfAccount).where(
                    ChartOfAccount.id.in_(target_coa_ids),
                    ChartOfAccount.company_id == company_id,
                )
            ).all()
        )
        coa_dict = {c.id: c for c in coas}

    active_rules = 0
    auto_apply = 0
    user_confirmed = 0
    review_only = 0
    needs_attention = 0

    for r in rules:
        # User confirmed rules
        if r.user_confirmed:
            user_confirmed += 1

        if r.is_active:
            active_rules += 1
            if r.auto_apply:
                auto_apply += 1
            else:
                review_only += 1

        # Check needs attention
        has_issue = False
        if not r.match_pattern or not r.match_pattern.strip():
            has_issue = True
        elif not r.account_id or r.account_id not in coa_dict:
            has_issue = True
        else:
            coa = coa_dict.get(r.account_id)
            if not coa.is_active:
                has_issue = True

        if has_issue:
            needs_attention += 1

    # Count current existing bank transactions whose classification was produced by a deterministic Classification Rule
    matched_tx_stmt = (
        select(func.count(distinct(BankTransaction.id)))
        .join(
            TransactionClassification,
            TransactionClassification.bank_transaction_id == BankTransaction.id,
        )
        .where(
            BankTransaction.company_id == company_id,
            TransactionClassification.company_id == company_id,
            TransactionClassification.classification_source == ClassificationSource.RULE,
        )
    )
    transactions_matched = db.scalar(matched_tx_stmt) or 0

    return TransactionRuleSummaryResponse(
        active_rules=active_rules,
        auto_apply=auto_apply,
        user_confirmed=user_confirmed,
        transactions_matched=transactions_matched,
        review_only=review_only,
        needs_attention=needs_attention,
    )


@router.get("/matched-transactions", summary="List current bank transactions matched by deterministic classification rules")
def list_matched_transactions(
    company_id: int = Query(..., description="Target Company ID"),
    search: Optional[str] = Query(None, description="Search narrative, merchant, rule name"),
    direction: Optional[str] = Query(None, description="Filter direction (IN, OUT)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    base_query = (
        select(BankTransaction, TransactionClassification, BankAccount, ChartOfAccount)
        .join(
            TransactionClassification,
            TransactionClassification.bank_transaction_id == BankTransaction.id,
        )
        .outerjoin(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
        .outerjoin(ChartOfAccount, ChartOfAccount.id == TransactionClassification.suggested_account_id)
        .where(
            BankTransaction.company_id == company_id,
            TransactionClassification.company_id == company_id,
            TransactionClassification.classification_source == ClassificationSource.RULE,
        )
    )

    count_stmt = (
        select(func.count(distinct(BankTransaction.id)))
        .join(
            TransactionClassification,
            TransactionClassification.bank_transaction_id == BankTransaction.id,
        )
        .outerjoin(BankAccount, BankAccount.id == BankTransaction.bank_account_id)
        .outerjoin(ChartOfAccount, ChartOfAccount.id == TransactionClassification.suggested_account_id)
        .where(
            BankTransaction.company_id == company_id,
            TransactionClassification.company_id == company_id,
            TransactionClassification.classification_source == ClassificationSource.RULE,
        )
    )

    if direction and direction.strip().upper() not in ("ALL", ""):
        dir_clean = direction.strip().upper()
        if dir_clean in ("IN", "OUT"):
            base_query = base_query.where(BankTransaction.direction == dir_clean)
            count_stmt = count_stmt.where(BankTransaction.direction == dir_clean)

    if search and search.strip():
        term = f"%{search.strip()}%"
        search_filter = or_(
            BankTransaction.original_description.ilike(term),
            TransactionClassification.merchant_name.ilike(term),
            TransactionClassification.ai_reason.ilike(term),
            TransactionClassification.classification_type.ilike(term),
            ChartOfAccount.account_name.ilike(term),
            ChartOfAccount.account_code.ilike(term),
        )
        base_query = base_query.where(search_filter)
        count_stmt = count_stmt.where(search_filter)

    total = db.scalar(count_stmt) or 0

    paged_query = (
        base_query
        .order_by(BankTransaction.transaction_date.desc(), BankTransaction.id.desc())
        .offset(skip)
        .limit(limit)
    )
    results = db.execute(paged_query).all()

    items = []
    for tx, clf, ba, coa in results:
        matched_rule = "Deterministic Rule"
        if clf.ai_reason:
            if clf.ai_reason.startswith("Deterministic Rule: "):
                matched_rule = clf.ai_reason.replace("Deterministic Rule: ", "").strip()
            else:
                matched_rule = clf.ai_reason.strip()

        target_coa_str = "Unassigned"
        if coa:
            target_coa_str = f"{coa.account_code} · {coa.account_name}"
        elif clf.suggested_account_id:
            target_coa_str = f"Account #{clf.suggested_account_id}"

        bank_acc_str = "—"
        if ba:
            acc_num = ba.account_number[-4:] if ba.account_number else "••••"
            bank_acc_str = f"{ba.account_name} (••{acc_num})"

        items.append({
            "id": tx.id,
            "transaction_date": tx.transaction_date.isoformat() if tx.transaction_date else "",
            "original_description": tx.original_description or "",
            "matched_rule": matched_rule,
            "direction": tx.direction.value if hasattr(tx.direction, "value") else str(tx.direction),
            "amount": float(tx.amount) if tx.amount is not None else 0.0,
            "currency": tx.currency or "LKR",
            "classification": clf.classification_type or "Expense",
            "merchant": clf.merchant_name or "—",
            "target_coa": target_coa_str,
            "confidence": round(float(clf.ai_confidence or 1.0) * 100),
            "matched_at": clf.created_at.isoformat() if clf.created_at else None,
            "bank_account": bank_acc_str,
        })

    return {
        "total": total,
        "items": items,
    }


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
