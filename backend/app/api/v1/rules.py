import csv
import io
from decimal import Decimal
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, status, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session
from sqlalchemy import select, func, distinct, or_
from app.core.database import get_db
from app.core.enums import ClassificationSource, Direction, RuleMatchType
from app.core.exceptions import EntityNotFoundException, CrossCompanyViolationException
from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_rule import TransactionRule
from app.models.user import User
from app.services.classification_memory_service import ClassificationMemoryService
from app.services.audit_service import AuditService
from app.schemas.transaction_rule import (
    TransactionRuleCreate,
    TransactionRuleUpdate,
    TransactionRuleResponse,
    TransactionRuleSummaryResponse,
    SuggestedRuleResponse,
    SuggestedRuleAcceptRequest,
)

from app.api.deps import require_company_module, get_current_user, verify_company_access

router = APIRouter(
    prefix="/rules",
    tags=["Classification Rules"],
    dependencies=[Depends(require_company_module("classification_rules"))],
)


def enrich_rule_response(
    rule: TransactionRule,
    coa_dict: Dict[int, ChartOfAccount],
    source_map: Dict[int, str],
) -> TransactionRuleResponse:
    coa = coa_dict.get(rule.account_id) if rule.account_id else None
    coa_code = coa.account_code if coa else None
    coa_name = coa.account_name if coa else None
    coa_display = f"{coa.account_code} · {coa.account_name}" if coa else (f"Account #{rule.account_id}" if rule.account_id else "Unassigned")
    is_coa_valid = bool(coa and coa.is_active)

    has_issue = False
    issue_reason = None
    if not rule.match_pattern or not rule.match_pattern.strip():
        has_issue = True
        issue_reason = "Missing match pattern"
    elif not rule.account_id or not coa:
        has_issue = True
        issue_reason = "Missing or invalid target COA"
    elif not is_coa_valid:
        has_issue = True
        issue_reason = "Target COA is inactive"

    rule_source = source_map.get(rule.id)
    if not rule_source:
        if rule.confidence and rule.confidence < Decimal("1.0000"):
            rule_source = "AUTO_GENERATED"
        elif "Learned:" in (rule.rule_name or "") or "Suggestion:" in (rule.rule_name or ""):
            rule_source = "AUTO_GENERATED"
        elif "Review:" in (rule.rule_name or ""):
            rule_source = "REVIEW_CONFIRMED"
        elif rule.user_confirmed and rule.priority < 100:
            rule_source = "AUTO_GENERATED"
        else:
            rule_source = "MANUAL"

    if has_issue:
        rule_status = "NEEDS_ATTENTION"
    elif rule.is_active:
        rule_status = "ACTIVE"
    else:
        rule_status = "INACTIVE"

    return TransactionRuleResponse(
        id=rule.id,
        company_id=rule.company_id,
        rule_name=rule.rule_name,
        match_type=rule.match_type,
        match_pattern=rule.match_pattern,
        direction=rule.direction,
        merchant_name=rule.merchant_name,
        classification_type=rule.classification_type,
        account_id=rule.account_id,
        counterparty_id=rule.counterparty_id,
        minimum_amount=rule.minimum_amount,
        maximum_amount=rule.maximum_amount,
        priority=rule.priority,
        confidence=rule.confidence,
        user_confirmed=rule.user_confirmed,
        auto_apply=rule.auto_apply if not has_issue else False,
        source=rule_source,
        status=rule_status,
        target_coa_code=coa_code,
        target_coa_name=coa_name,
        target_coa_display=coa_display,
        is_coa_valid=is_coa_valid,
        has_issue=has_issue,
        issue_reason=issue_reason,
        times_used=rule.times_used,
        last_used_at=rule.last_used_at,
        is_active=rule.is_active,
        created_at=rule.created_at,
        updated_at=rule.updated_at,
    )


@router.post("", response_model=TransactionRuleResponse, status_code=status.HTTP_201_CREATED, summary="Create classification rule")
def create_rule(
    rule_in: TransactionRuleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule_in.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this company.",
        )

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

    clean_pat = (rule_in.match_pattern or "").strip()
    if not clean_pat and rule_in.match_type != RuleMatchType.NORMALIZED_MERCHANT:
        raise HTTPException(status_code=400, detail="Match pattern cannot be empty")

    rule_source = (rule_in.source or "MANUAL").upper()

    # Duplicate check: check if an equivalent rule already exists
    dup_stmt = (
        select(TransactionRule)
        .where(
            TransactionRule.company_id == rule_in.company_id,
            TransactionRule.direction == rule_in.direction,
            TransactionRule.match_type == rule_in.match_type,
            TransactionRule.match_pattern == clean_pat,
            TransactionRule.account_id == rule_in.account_id,
        )
    )
    existing_rule = db.scalar(dup_stmt)

    if existing_rule:
        existing_rule.rule_name = rule_in.rule_name
        existing_rule.match_type = rule_in.match_type
        existing_rule.merchant_name = rule_in.merchant_name
        existing_rule.classification_type = rule_in.classification_type
        existing_rule.priority = rule_in.priority
        existing_rule.confidence = rule_in.confidence
        existing_rule.auto_apply = rule_in.auto_apply and coa.is_active
        existing_rule.user_confirmed = True
        existing_rule.is_active = rule_in.is_active
        existing_rule.source = rule_source
        existing_rule.status = "ACTIVE" if rule_in.is_active else "INACTIVE"
        rule = existing_rule
        action_name = "RULE_UPDATED"
    else:
        rule_data = rule_in.model_dump(exclude={"source"})
        rule = TransactionRule(**rule_data)
        rule.user_confirmed = True
        rule.source = rule_source
        rule.status = "ACTIVE" if rule_in.is_active else "INACTIVE"
        if not coa.is_active:
            rule.auto_apply = False
        db.add(rule)
        action_name = "RULE_CREATED"

    db.flush()

    AuditService.log_event(
        db=db,
        company_id=rule.company_id,
        entity_type="TransactionRule",
        entity_id=rule.id,
        action=action_name,
        new_value={
            "source": rule_source,
            "rule_name": rule.rule_name,
            "pattern": rule.match_pattern,
            "account_id": rule.account_id,
            "auto_apply": rule.auto_apply,
            "is_active": rule.is_active,
        },
        user_id=current_user.id,
        ai_or_user="USER",
    )
    db.commit()
    db.refresh(rule)

    source_map = {rule.id: rule_source}
    coa_dict = {coa.id: coa}
    return enrich_rule_response(rule, coa_dict, source_map)


@router.get("/summary", response_model=TransactionRuleSummaryResponse, summary="Get classification rules summary metrics")
def get_rules_summary(
    company_id: int = Query(..., description="Target Company ID"),
    db: Session = Depends(get_db),
):
    """
    Returns real database metrics for classification rules:
    - Active Rules: Count of all permanent active rules for the company
    - Manual Rules: Count of rules created manually through Create Rule
    - Review Confirmed: Count of rules created/promoted from review confirmations
    - Auto Generated: Count of auto-generated rules + pending candidates
    - Transactions Matched: Count of current bank transactions classified by rules
    - Needs Attention: Count of problematic rules + problematic candidates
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

    # Fetch source mapping from persistent audit logs
    source_map = ClassificationMemoryService.get_rule_sources_map(db, company_id)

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

    # Suggested rules derived from strong historical confirmed memory
    suggested_candidates = ClassificationMemoryService.get_suggested_rules(
        db=db,
        company_id=company_id,
        include_problematic=False,
    )
    suggested_rules_count = len(suggested_candidates)

    problematic_suggestions = ClassificationMemoryService.get_suggested_rules(
        db=db,
        company_id=company_id,
        include_problematic=True,
    )

    active_rules = 0
    manual_rules = 0
    review_confirmed_rules = 0
    auto_generated_rules = 0
    auto_apply = 0
    user_confirmed = 0
    review_only = 0
    needs_attention = 0

    for r in rules:
        resp = enrich_rule_response(r, coa_dict, source_map)

        if resp.is_active:
            active_rules += 1
            if resp.auto_apply:
                auto_apply += 1
            else:
                review_only += 1

        if resp.source == "MANUAL":
            manual_rules += 1
        elif resp.source == "REVIEW_CONFIRMED":
            review_confirmed_rules += 1
        elif resp.source == "AUTO_GENERATED":
            auto_generated_rules += 1

        if resp.user_confirmed:
            user_confirmed += 1

        if resp.has_issue:
            needs_attention += 1

    # Auto-Generated card represents both learned auto-generated permanent rules + ready candidates
    auto_generated_total = auto_generated_rules + suggested_rules_count
    needs_attention += len(problematic_suggestions)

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
        manual_rules=manual_rules,
        review_confirmed_rules=review_confirmed_rules,
        auto_generated_rules=auto_generated_total,
        transactions_matched=transactions_matched,
        needs_attention=needs_attention,
        auto_apply=auto_apply,
        suggested_rules=suggested_rules_count,
        user_confirmed=user_confirmed,
        review_only=review_only,
    )


@router.get("/suggested", response_model=List[SuggestedRuleResponse], summary="List suggested classification rules")
def list_suggested_rules(
    company_id: int = Query(..., description="Target Company ID"),
    search: Optional[str] = Query(None, description="Search pattern, merchant, classification, or target COA"),
    direction: Optional[str] = Query(None, description="Filter direction (IN, OUT)"),
    include_problematic: bool = Query(False, description="If true, returns suggestions needing attention (conflicts/invalid COA)"),
    db: Session = Depends(get_db),
):
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    items = ClassificationMemoryService.get_suggested_rules(
        db=db,
        company_id=company_id,
        include_problematic=include_problematic,
        search=search,
        direction=direction,
    )
    return items


@router.post("/suggested/{mapping_id}/accept", response_model=TransactionRuleResponse, status_code=status.HTTP_201_CREATED, summary="Accept and create classification rule from suggestion")
def accept_suggested_rule(
    mapping_id: int,
    company_id: int = Query(..., description="Target Company ID"),
    rule_in: SuggestedRuleAcceptRequest = ...,
    db: Session = Depends(get_db),
):
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    try:
        rule = ClassificationMemoryService.accept_suggested_rule(
            db=db,
            company_id=company_id,
            mapping_id=mapping_id,
            rule_data=rule_in.model_dump(),
        )
        coa = db.get(ChartOfAccount, rule.account_id) if rule.account_id else None
        coa_dict = {coa.id: coa} if coa else {}
        source_map = {rule.id: "AUTO_GENERATED"}
        return enrich_rule_response(rule, coa_dict, source_map)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/suggested/{mapping_id}/dismiss", summary="Dismiss suggested classification rule")
def dismiss_suggested_rule(
    mapping_id: int,
    company_id: int = Query(..., description="Target Company ID"),
    db: Session = Depends(get_db),
):
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    try:
        ClassificationMemoryService.dismiss_suggested_rule(
            db=db,
            company_id=company_id,
            mapping_id=mapping_id,
        )
        return {"message": "Suggested rule dismissed successfully", "mapping_id": mapping_id}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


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
    company_id: int = Query(..., description="Filter by company ID"),
    source: Optional[str] = Query(None, description="Filter by rule source (MANUAL, REVIEW_CONFIRMED, AUTO_GENERATED, IMPORTED, SYSTEM)"),
    status: Optional[str] = Query(None, description="Filter by status (ACTIVE, INACTIVE, NEEDS_ATTENTION)"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    needs_attention: Optional[bool] = Query(None, description="Filter rules needing attention"),
    search: Optional[str] = Query(None, description="Search pattern, name, merchant, classification, target COA"),
    direction: Optional[str] = Query(None, description="Filter direction (IN, OUT)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    query = select(TransactionRule).where(TransactionRule.company_id == company_id)
    if is_active is not None:
        query = query.where(TransactionRule.is_active == is_active)

    if direction and direction.strip().upper() not in ("ALL", ""):
        dir_clean = direction.strip().upper()
        if dir_clean in ("IN", "OUT"):
            query = query.where(TransactionRule.direction == dir_clean)

    rules = list(db.scalars(query.order_by(TransactionRule.priority.asc(), TransactionRule.id.asc())).all())

    # Fetch source mapping and COA info
    source_map = ClassificationMemoryService.get_rule_sources_map(db, company_id)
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

    # Enrich all rules
    enriched = [enrich_rule_response(r, coa_dict, source_map) for r in rules]

    # In-memory filtering for enriched source/status/attention/search
    filtered = []
    search_clean = (search or "").strip().lower()

    for item in enriched:
        if source and source.strip().upper() not in ("ALL", ""):
            if item.source.upper() != source.strip().upper():
                continue

        if status and status.strip().upper() not in ("ALL", ""):
            st = status.strip().upper()
            if st == "ACTIVE" and item.status != "ACTIVE":
                continue
            elif st == "INACTIVE" and item.status != "INACTIVE":
                continue
            elif st == "NEEDS_ATTENTION" and item.status != "NEEDS_ATTENTION":
                continue

        if needs_attention is not None:
            if item.has_issue != needs_attention:
                continue

        if search_clean:
            match_found = (
                search_clean in (item.rule_name or "").lower()
                or search_clean in (item.match_pattern or "").lower()
                or search_clean in (item.merchant_name or "").lower()
                or search_clean in (item.classification_type or "").lower()
                or search_clean in (item.target_coa_display or "").lower()
            )
            if not match_found:
                continue

        filtered.append(item)

    return filtered[skip : skip + limit]


@router.get("/{id}", response_model=TransactionRuleResponse, summary="Get transaction rule by ID")
def get_rule(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this rule.",
        )

    source_map = ClassificationMemoryService.get_rule_sources_map(db, rule.company_id)
    coa = db.get(ChartOfAccount, rule.account_id) if rule.account_id else None
    coa_dict = {coa.id: coa} if coa else {}
    return enrich_rule_response(rule, coa_dict, source_map)


@router.put("/{id}", response_model=TransactionRuleResponse, summary="Update classification rule")
def update_rule(
    id: int,
    rule_in: TransactionRuleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this rule.",
        )

    update_data = rule_in.model_dump(exclude_unset=True)
    source_val = update_data.pop("source", None)
    status_val = update_data.pop("status", None)

    if status_val:
        if status_val.upper() == "ACTIVE":
            update_data["is_active"] = True
            update_data["status"] = "ACTIVE"
        elif status_val.upper() in ("INACTIVE", "ARCHIVED"):
            update_data["is_active"] = False
            update_data["status"] = status_val.upper()

    if "account_id" in update_data and update_data["account_id"] is not None:
        coa = db.get(ChartOfAccount, update_data["account_id"])
        if not coa or coa.company_id != rule.company_id:
            raise CrossCompanyViolationException("Target Chart of Account is invalid or belongs to another company")
        if not coa.is_active:
            update_data["auto_apply"] = False

    prev_active = rule.is_active
    for key, val in update_data.items():
        setattr(rule, key, val)

    db.flush()

    action = "RULE_UPDATED"
    if "is_active" in update_data and update_data["is_active"] != prev_active:
        action = "RULE_ACTIVATED" if rule.is_active else "RULE_DEACTIVATED"

    new_val = {
        "rule_name": rule.rule_name,
        "is_active": rule.is_active,
        "auto_apply": rule.auto_apply,
    }
    if source_val:
        new_val["source"] = source_val

    AuditService.log_event(
        db=db,
        company_id=rule.company_id,
        entity_type="TransactionRule",
        entity_id=rule.id,
        action=action,
        new_value=new_val,
        user_id=current_user.id,
        ai_or_user="USER",
    )

    db.commit()
    db.refresh(rule)

    source_map = ClassificationMemoryService.get_rule_sources_map(db, rule.company_id)
    coa = db.get(ChartOfAccount, rule.account_id) if rule.account_id else None
    coa_dict = {coa.id: coa} if coa else {}
    return enrich_rule_response(rule, coa_dict, source_map)


@router.post("/{id}/activate", response_model=TransactionRuleResponse, summary="Activate classification rule")
def activate_rule(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this rule.",
        )

    coa = db.get(ChartOfAccount, rule.account_id) if rule.account_id else None
    if not coa or not coa.is_active:
        rule.auto_apply = False

    rule.is_active = True
    rule.status = "ACTIVE"
    db.flush()

    AuditService.log_event(
        db=db,
        company_id=rule.company_id,
        entity_type="TransactionRule",
        entity_id=rule.id,
        action="RULE_ACTIVATED",
        new_value={"is_active": True, "rule_name": rule.rule_name},
        user_id=current_user.id,
        ai_or_user="USER",
    )
    db.commit()
    db.refresh(rule)

    source_map = ClassificationMemoryService.get_rule_sources_map(db, rule.company_id)
    coa_dict = {coa.id: coa} if coa else {}
    return enrich_rule_response(rule, coa_dict, source_map)


@router.post("/{id}/deactivate", response_model=TransactionRuleResponse, summary="Deactivate classification rule")
def deactivate_rule(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this rule.",
        )

    rule.is_active = False
    rule.status = "INACTIVE"
    db.flush()

    AuditService.log_event(
        db=db,
        company_id=rule.company_id,
        entity_type="TransactionRule",
        entity_id=rule.id,
        action="RULE_DEACTIVATED",
        new_value={"is_active": False, "rule_name": rule.rule_name},
        user_id=current_user.id,
        ai_or_user="USER",
    )
    db.commit()
    db.refresh(rule)

    source_map = ClassificationMemoryService.get_rule_sources_map(db, rule.company_id)
    coa = db.get(ChartOfAccount, rule.account_id) if rule.account_id else None
    coa_dict = {coa.id: coa} if coa else {}
    return enrich_rule_response(rule, coa_dict, source_map)


@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete classification rule")
def delete_rule(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(TransactionRule, id)
    if not rule:
        raise EntityNotFoundException("TransactionRule", id)

    if not current_user.is_super_admin and not verify_company_access(db, current_user, rule.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this rule.",
        )

    AuditService.log_event(
        db=db,
        company_id=rule.company_id,
        entity_type="TransactionRule",
        entity_id=rule.id,
        action="RULE_DELETED",
        old_value={"rule_name": rule.rule_name, "pattern": rule.match_pattern},
        user_id=current_user.id,
        ai_or_user="USER",
    )

    # Safe delete: if rule has historical matches or usage, archive it instead of deleting
    has_matches = (rule.times_used or 0) > 0
    ref_count = db.scalar(
        select(func.count(TransactionClassification.id)).where(TransactionClassification.matched_rule_id == rule.id)
    ) or 0

    if has_matches or ref_count > 0:
        rule.is_active = False
        rule.status = "ARCHIVED"
        db.commit()
    else:
        db.delete(rule)
        db.commit()
    return None


@router.post("/import", summary="Import classification rules from CSV")
def import_rules_csv(
    company_id: int = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user.is_super_admin and not verify_company_access(db, current_user, company_id):
        raise HTTPException(status_code=403, detail="Forbidden: You do not have access to this company.")

    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    contents = file.file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")

    try:
        text = contents.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = contents.decode("latin-1")

    reader = csv.reader(io.StringIO(text))
    rows = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows or len(rows) < 2:
        raise HTTPException(status_code=400, detail="No data rows found in CSV.")

    header = [c.strip().lower().replace(" ", "_") for c in rows[0]]
    coas = db.scalars(select(ChartOfAccount).where(ChartOfAccount.company_id == company_id, ChartOfAccount.is_active.is_(True))).all()
    coa_by_code = {c.account_code.strip(): c for c in coas if c.account_code}

    imported = 0
    errors = []

    for row_idx, r in enumerate(rows[1:], start=2):
        row_dict = {header[i]: r[i].strip() for i in range(min(len(header), len(r)))}
        rule_name = row_dict.get("rule_name") or row_dict.get("name") or f"Imported Rule {row_idx}"
        match_pat = row_dict.get("match_pattern") or row_dict.get("pattern") or ""
        match_type_str = (row_dict.get("match_type") or "CONTAINS").upper()
        dir_str = (row_dict.get("direction") or "").upper()
        acc_code = row_dict.get("account_code") or row_dict.get("target_coa") or ""

        target_coa = coa_by_code.get(acc_code)
        if not target_coa:
            errors.append(f"Row {row_idx}: Account code '{acc_code}' not found or inactive.")
            continue
        if not match_pat:
            errors.append(f"Row {row_idx}: Missing match pattern.")
            continue

        match_type = RuleMatchType.CONTAINS
        if match_type_str in RuleMatchType.__members__:
            match_type = RuleMatchType[match_type_str]

        direction = None
        if dir_str in ("IN", "OUT"):
            direction = Direction(dir_str)

        new_rule = TransactionRule(
            company_id=company_id,
            rule_name=rule_name[:255],
            match_type=match_type,
            match_pattern=match_pat[:500],
            direction=direction,
            merchant_name=row_dict.get("merchant_name"),
            classification_type=row_dict.get("classification_type"),
            account_id=target_coa.id,
            priority=int(row_dict.get("priority", 100)),
            confidence=Decimal("1.0000"),
            user_confirmed=True,
            auto_apply=row_dict.get("auto_apply", "true").lower() in ("true", "1", "yes"),
            source="IMPORTED",
            status="ACTIVE",
            is_active=True,
        )
        db.add(new_rule)
        imported += 1

    db.commit()

    AuditService.log_event(
        db=db,
        company_id=company_id,
        entity_type="TransactionRule",
        entity_id=company_id,
        action="RULES_IMPORTED_CSV",
        new_value={"imported_count": imported, "error_count": len(errors)},
        user_id=current_user.id,
        ai_or_user="USER",
    )

    return {"message": f"Successfully imported {imported} rules.", "imported": imported, "errors": errors}
