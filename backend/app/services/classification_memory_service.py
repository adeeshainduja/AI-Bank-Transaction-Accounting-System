import logging
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional, Dict, Any, List
from sqlalchemy import select, and_, or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums import Direction, RuleMatchType
from app.models.audit_log import AuditLog
from app.models.bank_transaction import BankTransaction
from app.models.chart_of_account import ChartOfAccount
from app.models.transaction_account_mapping import TransactionAccountMapping
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_rule import TransactionRule
from app.services.audit_service import AuditService
from app.services.transaction_normalizer import TransactionNormalizer

logger = logging.getLogger(__name__)


class ClassificationMemoryService:
    """
    Service responsible for company-specific classification memory and rule learning:
    1. Storing and strengthening user-confirmed classifications.
    2. Preventing double-counting and duplicate learning.
    3. Detecting conflicting user decisions on the same pattern + direction.
    4. Promoting repeatedly confirmed mappings into canonical reusable Company Rules.
    5. Company isolation enforcement across all operations.
    """

    @classmethod
    def record_user_confirmation(
        cls,
        db: Session,
        bank_transaction_id: int,
        confirmed_account_id: int,
        classification_type: Optional[str] = None,
        merchant_name: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Optional[TransactionAccountMapping]:
        """
        Record or strengthen user-confirmed historical mapping and evaluate promotion
        to a deterministic Company Rule.
        User corrections always override previous suggestions.
        """
        tx = db.get(BankTransaction, bank_transaction_id)
        if not tx:
            logger.warning(f"Cannot record confirmation: transaction #{bank_transaction_id} not found.")
            return None

        # Safety: Do not learn from transactions flagged as duplicate
        if tx.duplicate_status and tx.duplicate_status.value != "UNIQUE":
            logger.info(f"Skipping learning for duplicate transaction #{tx.id}")
            return None

        # Verify target COA exists, belongs to company, and is active
        coa = db.get(ChartOfAccount, confirmed_account_id)
        if not coa or coa.company_id != tx.company_id or not coa.is_active:
            logger.warning(f"Target COA #{confirmed_account_id} is invalid or inactive for company #{tx.company_id}.")
            return None

        # Extract stable normalized pattern
        raw_text = tx.original_description or ""
        normalized_pattern = TransactionNormalizer.clean_pattern(raw_text)
        if not normalized_pattern or len(normalized_pattern) < 3:
            normalized_pattern = raw_text.strip().upper()[:255]

        clean_merchant = (merchant_name or "").strip().upper()
        if not clean_merchant:
            clean_merchant = normalized_pattern.split()[0] if normalized_pattern else "UNKNOWN"

        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

        # 1. Check for existing mapping for this company, normalized pattern, and direction
        stmt = (
            select(TransactionAccountMapping)
            .where(
                TransactionAccountMapping.company_id == tx.company_id,
                TransactionAccountMapping.direction == tx.direction,
                or_(
                    TransactionAccountMapping.transaction_pattern == normalized_pattern,
                    TransactionAccountMapping.normalized_merchant == clean_merchant,
                ),
            )
        )
        existing_mappings = list(db.scalars(stmt).all())

        target_mapping: Optional[TransactionAccountMapping] = None
        has_conflict = False

        for m in existing_mappings:
            if m.transaction_pattern == normalized_pattern:
                target_mapping = m
                # Check for conflicting target COA
                if m.account_id != confirmed_account_id:
                    has_conflict = True
                break

        if has_conflict and target_mapping:
            # Conflict detected: user corrected a previously learned pattern to a different account
            logger.warning(
                f"[Conflict] Company #{tx.company_id}: Pattern '{normalized_pattern}' previously mapped to "
                f"COA #{target_mapping.account_id}, now confirmed to COA #{confirmed_account_id}."
            )
            AuditService.log_event(
                db=db,
                company_id=tx.company_id,
                entity_type="TransactionAccountMapping",
                entity_id=target_mapping.id,
                action="RULE_CONFLICT_DETECTED",
                old_value={"account_id": target_mapping.account_id},
                new_value={"account_id": confirmed_account_id, "pattern": normalized_pattern},
                user_id=user_id,
                ai_or_user="USER",
            )
            # User decision overrides previous prediction: update to new confirmed COA and reset count to 1
            target_mapping.account_id = confirmed_account_id
            target_mapping.user_confirmed = True
            target_mapping.confidence = Decimal("0.8500")
            target_mapping.times_used = 1
            db.commit()
            db.refresh(target_mapping)
            return target_mapping

        if target_mapping:
            # Strengthen existing mapping
            target_mapping.user_confirmed = True
            target_mapping.times_used += 1
            # Strengthen confidence as confirmations increase: 1 -> 85%, 2 -> 92%, 3+ -> 98%
            if target_mapping.times_used == 2:
                target_mapping.confidence = Decimal("0.9200")
            elif target_mapping.times_used >= 3:
                target_mapping.confidence = Decimal("0.9800")

            AuditService.log_event(
                db=db,
                company_id=tx.company_id,
                entity_type="TransactionAccountMapping",
                entity_id=target_mapping.id,
                action="HISTORICAL_MAPPING_STRENGTHENED",
                new_value={
                    "pattern": normalized_pattern,
                    "times_used": target_mapping.times_used,
                    "confidence": str(target_mapping.confidence),
                },
                user_id=user_id,
                ai_or_user="USER",
            )
        else:
            # Create new historical mapping
            target_mapping = TransactionAccountMapping(
                company_id=tx.company_id,
                normalized_merchant=clean_merchant[:255],
                transaction_pattern=normalized_pattern[:255],
                direction=tx.direction,
                account_id=confirmed_account_id,
                user_confirmed=True,
                confidence=Decimal("0.8500"),
                times_used=1,
            )
            db.add(target_mapping)
            db.flush()

            AuditService.log_event(
                db=db,
                company_id=tx.company_id,
                entity_type="TransactionAccountMapping",
                entity_id=target_mapping.id,
                action="HISTORICAL_MAPPING_CREATED",
                new_value={
                    "pattern": normalized_pattern,
                    "account_id": confirmed_account_id,
                    "direction": tx.direction.value,
                },
                user_id=user_id,
                ai_or_user="USER",
            )

        db.commit()
        db.refresh(target_mapping)

        # 2. Check rule promotion eligibility
        # Requirement 7: Repeated confirmations reaching threshold create/mark a Suggested Rule candidate
        # NOT automatically activate a permanent rule. User must approve it in Classification Rules.
        promotion_threshold = getattr(settings, "confirmed_mapping_promotion_count", 3)
        if target_mapping.times_used >= promotion_threshold and target_mapping.user_confirmed:
            logger.info(
                f"[Suggestion Candidate] Company #{tx.company_id}: Pattern '{normalized_pattern}' "
                f"reached confirmation threshold ({target_mapping.times_used}/{promotion_threshold}). "
                f"Eligible as Suggested Rule candidate pending user approval."
            )
            AuditService.log_event(
                db=db,
                company_id=tx.company_id,
                entity_type="TransactionAccountMapping",
                entity_id=target_mapping.id,
                action="SUGGESTED_RULE_CANDIDATE_READY",
                new_value={
                    "pattern": normalized_pattern,
                    "times_used": target_mapping.times_used,
                    "account_id": confirmed_account_id,
                    "direction": tx.direction.value if tx.direction else None,
                },
                user_id=user_id,
                ai_or_user="SYSTEM",
            )

        return target_mapping

    @classmethod
    def promote_to_company_rule(
        cls,
        db: Session,
        company_id: int,
        pattern: str,
        direction: Direction,
        account_id: int,
        classification_type: Optional[str] = None,
        merchant_name: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Optional[TransactionRule]:
        """
        Promote a repeatedly user-confirmed mapping into a canonical reusable Company Rule.
        Prevents duplicate rules if an equivalent active rule already exists for the company.
        """
        clean_pat = pattern.strip().upper()
        if not clean_pat:
            return None

        # Verify active target COA
        coa = db.get(ChartOfAccount, account_id)
        if not coa or coa.company_id != company_id or not coa.is_active:
            logger.warning(f"Cannot promote rule: target COA #{account_id} is missing or inactive.")
            return None

        # Check if equivalent rule already exists for this company
        existing_rule_stmt = (
            select(TransactionRule)
            .where(
                TransactionRule.company_id == company_id,
                TransactionRule.direction == direction,
                TransactionRule.match_pattern == clean_pat,
                TransactionRule.account_id == account_id,
            )
        )
        existing_rule = db.scalar(existing_rule_stmt)

        if existing_rule:
            # Rule already exists: keep canonical rule active and ensure high confidence
            if not existing_rule.is_active:
                existing_rule.is_active = True
            existing_rule.user_confirmed = True
            existing_rule.confidence = Decimal("1.0000")
            existing_rule.auto_apply = True
            db.commit()
            db.refresh(existing_rule)
            return existing_rule

        # Check if conflicting pattern exists with different account
        conflict_stmt = (
            select(TransactionRule)
            .where(
                TransactionRule.company_id == company_id,
                TransactionRule.direction == direction,
                TransactionRule.match_pattern == clean_pat,
                TransactionRule.account_id != account_id,
                TransactionRule.is_active.is_(True),
            )
        )
        conflicts = list(db.scalars(conflict_stmt).all())
        if conflicts:
            logger.warning(
                f"[Rule Conflict] Conflicting active rule already exists for company #{company_id} and pattern '{clean_pat}'."
            )
            AuditService.log_event(
                db=db,
                company_id=company_id,
                entity_type="TransactionRule",
                entity_id=conflicts[0].id,
                action="RULE_CONFLICT_DETECTED",
                new_value={"pattern": clean_pat, "new_account_id": account_id},
                user_id=user_id,
                ai_or_user="USER",
            )
            return None

        # Create new canonical promoted company rule
        rule_name = f"Learned: {clean_pat}"
        new_rule = TransactionRule(
            company_id=company_id,
            rule_name=rule_name[:255],
            match_type=RuleMatchType.CONTAINS,
            match_pattern=clean_pat[:500],
            direction=direction,
            merchant_name=merchant_name[:255] if merchant_name else None,
            classification_type=classification_type[:100] if classification_type else None,
            account_id=account_id,
            priority=50,  # High priority for learned company rules
            confidence=Decimal("1.0000"),
            user_confirmed=True,
            auto_apply=True,
            times_used=0,
            source="LEARNED",
            status="ACTIVE",
            is_active=True,
        )
        db.add(new_rule)
        db.commit()
        db.refresh(new_rule)

        AuditService.log_event(
            db=db,
            company_id=company_id,
            entity_type="TransactionRule",
            entity_id=new_rule.id,
            action="RULE_PROMOTED_FROM_CONFIRMED_HISTORY",
            new_value={
                "rule_name": new_rule.rule_name,
                "pattern": clean_pat,
                "account_id": account_id,
                "direction": direction.value,
            },
            user_id=user_id,
            ai_or_user="USER",
        )

        logger.info(f"Promoted reusable company rule #{new_rule.id} ('{rule_name}') for company #{company_id}.")
        return new_rule

    @classmethod
    def find_mapping_match(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[TransactionAccountMapping]:
        """
        Step 3.5: Match against user-confirmed historical mappings table for the company.
        Validates target COA before returning.
        """
        raw_text = transaction.original_description or ""
        clean_pat = TransactionNormalizer.clean_pattern(raw_text)
        if not clean_pat:
            return None

        stmt = (
            select(TransactionAccountMapping)
            .join(ChartOfAccount, ChartOfAccount.id == TransactionAccountMapping.account_id)
            .where(
                TransactionAccountMapping.company_id == transaction.company_id,
                TransactionAccountMapping.direction == transaction.direction,
                ChartOfAccount.company_id == transaction.company_id,
                ChartOfAccount.is_active.is_(True),
            )
            .order_by(TransactionAccountMapping.times_used.desc(), TransactionAccountMapping.confidence.desc())
        )
        candidates = list(db.scalars(stmt).all())

        raw_upper = raw_text.upper()
        for m in candidates:
            # Check pattern match or normalized merchant match
            if m.transaction_pattern and m.transaction_pattern in raw_upper:
                return m
            if m.normalized_merchant and m.normalized_merchant in raw_upper:
                return m

        return None

    @classmethod
    def get_suggested_rules(
        cls,
        db: Session,
        company_id: int,
        include_problematic: bool = False,
        search: Optional[str] = None,
        direction: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Retrieve suggested rules derived from strong historical confirmed memory.
        Enforces:
        - company isolation
        - promotion confirmation threshold (CONFIRMED_MAPPING_PROMOTION_COUNT)
        - exclusion of dismissed suggestions
        - exclusion if equivalent active permanent rule exists
        - conflict detection (routed to Needs Attention)
        - target COA validity
        """
        promotion_threshold = getattr(settings, "confirmed_mapping_promotion_count", 3)

        # 1. Fetch user-confirmed mappings reaching promotion threshold
        stmt = (
            select(TransactionAccountMapping)
            .where(
                TransactionAccountMapping.company_id == company_id,
                TransactionAccountMapping.user_confirmed.is_(True),
                TransactionAccountMapping.times_used >= promotion_threshold,
            )
            .order_by(TransactionAccountMapping.times_used.desc(), TransactionAccountMapping.confidence.desc())
        )
        mappings = list(db.scalars(stmt).all())

        # 2. Query dismissed mapping IDs from AuditLog
        dismissed_stmt = (
            select(AuditLog.entity_id)
            .where(
                AuditLog.company_id == company_id,
                AuditLog.entity_type == "TransactionAccountMapping",
                AuditLog.action == "SUGGESTED_RULE_DISMISSED",
            )
        )
        dismissed_ids = set(db.scalars(dismissed_stmt).all())

        # 3. Query active rules for company
        rules_stmt = (
            select(TransactionRule)
            .where(
                TransactionRule.company_id == company_id,
                TransactionRule.is_active.is_(True),
            )
        )
        active_rules = list(db.scalars(rules_stmt).all())

        # 4. Fetch target COAs for company
        target_coa_ids = {m.account_id for m in mappings if m.account_id}
        coas = list(
            db.scalars(
                select(ChartOfAccount).where(
                    ChartOfAccount.company_id == company_id,
                    ChartOfAccount.id.in_(target_coa_ids) if target_coa_ids else False,
                )
            ).all()
        )
        coa_dict = {c.id: c for c in coas}

        # 5. Check mapping pattern distribution to detect multi-account conflict across mappings
        pattern_accounts: Dict[tuple, set] = {}
        for m in mappings:
            pat = (m.transaction_pattern or "").strip().upper()
            dir_val = m.direction.value if m.direction else "OUT"
            key = (pat, dir_val)
            pattern_accounts.setdefault(key, set()).add(m.account_id)

        # 6. Fetch recent classification hints
        clf_stmt = (
            select(TransactionClassification.suggested_account_id, TransactionClassification.classification_type)
            .where(
                TransactionClassification.company_id == company_id,
                TransactionClassification.classification_type.isnot(None),
            )
            .order_by(TransactionClassification.id.desc())
        )
        clf_hints = {}
        for acc_id, clf_type in db.execute(clf_stmt).all():
            if acc_id not in clf_hints and clf_type:
                clf_hints[acc_id] = clf_type

        items = []
        for m in mappings:
            if m.id in dismissed_ids:
                continue

            pat = (m.transaction_pattern or "").strip().upper()
            dir_val = m.direction.value if m.direction else "OUT"
            clean_merchant = m.normalized_merchant or "Unknown"

            # Check if equivalent rule already exists
            equivalent_exists = False
            for r in active_rules:
                r_pat = (r.match_pattern or "").strip().upper()
                r_dir = r.direction.value if r.direction else "OUT"
                if r_pat == pat and r_dir == dir_val and r.account_id == m.account_id:
                    equivalent_exists = True
                    break
            if equivalent_exists:
                # Rule already permanently created and active
                continue

            # Check for conflict:
            has_conflict = False
            conflict_reason = None

            # Conflict case A: learned history has conflicting target COA for same pattern + direction
            if len(pattern_accounts.get((pat, dir_val), set())) > 1:
                has_conflict = True
                conflict_reason = "Conflicting confirmed classifications"

            # Conflict case B: active rule exists for same pattern + direction with DIFFERENT account
            if not has_conflict:
                for r in active_rules:
                    r_pat = (r.match_pattern or "").strip().upper()
                    r_dir = r.direction.value if r.direction else "OUT"
                    if r_pat == pat and r_dir == dir_val and r.account_id != m.account_id:
                        has_conflict = True
                        conflict_reason = "Conflicting confirmed classifications"
                        break

            # Target COA validity check
            coa = coa_dict.get(m.account_id)
            is_coa_valid = True
            if not coa or not coa.is_active:
                is_coa_valid = False
                if not conflict_reason:
                    conflict_reason = "Target COA is missing or inactive"

            if not include_problematic and (has_conflict or not is_coa_valid):
                continue
            if include_problematic and not (has_conflict or not is_coa_valid):
                continue

            # Target COA string representation
            if coa:
                suggested_coa = f"{coa.account_code} · {coa.account_name}"
            else:
                suggested_coa = f"Account #{m.account_id}"

            # Classification type
            clf_type = clf_hints.get(m.account_id)
            if not clf_type and coa:
                clf_type = coa.account_name
            if not clf_type:
                clf_type = "Income" if dir_val == "IN" else "Expense"

            # Confidence %
            conf_percent = round(float(m.confidence or Decimal("0.95")) * 100)

            # Evidence explanation (clean, user-facing)
            evidence = f"{m.times_used} consistent user confirmations"

            # Apply filters
            if direction and direction.strip().upper() not in ("ALL", ""):
                if dir_val != direction.strip().upper():
                    continue

            if search and search.strip():
                st = search.strip().lower()
                matches_search = (
                    st in pat.lower()
                    or st in clean_merchant.lower()
                    or st in clf_type.lower()
                    or st in suggested_coa.lower()
                )
                if not matches_search:
                    continue

            items.append({
                "id": m.id,
                "pattern": pat,
                "direction": dir_val,
                "merchant": clean_merchant,
                "suggested_classification": clf_type,
                "suggested_coa": suggested_coa,
                "account_id": m.account_id,
                "confirmations": m.times_used,
                "confidence": conf_percent,
                "evidence": evidence,
                "has_conflict": has_conflict,
                "conflict_reason": conflict_reason,
                "is_coa_valid": is_coa_valid,
                "created_at": m.created_at,
            })

        return items

    @classmethod
    def accept_suggested_rule(
        cls,
        db: Session,
        company_id: int,
        mapping_id: int,
        rule_data: Dict[str, Any],
        user_id: Optional[int] = None,
    ) -> TransactionRule:
        """
        User approval workflow: Accept a suggested rule and create/update a permanent TransactionRule.
        Prevents duplicate equivalent rules.
        """
        mapping = db.get(TransactionAccountMapping, mapping_id)
        if not mapping or mapping.company_id != company_id:
            raise ValueError(f"Suggested rule candidate #{mapping_id} not found for company #{company_id}.")

        account_id = rule_data.get("account_id") or mapping.account_id
        coa = db.get(ChartOfAccount, account_id)
        if not coa or coa.company_id != company_id or not coa.is_active:
            raise ValueError(f"Target COA #{account_id} is missing or inactive for company #{company_id}.")

        clean_pat = (rule_data.get("match_pattern") or mapping.transaction_pattern or "").strip().upper()
        dir_val = rule_data.get("direction") or mapping.direction
        rule_name = (rule_data.get("rule_name") or f"Learned: {clean_pat}").strip()
        match_type = rule_data.get("match_type") or RuleMatchType.CONTAINS
        if isinstance(match_type, str):
            match_type = RuleMatchType(match_type)
        if isinstance(dir_val, str):
            dir_val = Direction(dir_val)

        merchant_name = rule_data.get("merchant_name") or mapping.normalized_merchant
        classification_type = rule_data.get("classification_type")
        auto_apply = bool(rule_data.get("auto_apply", True))
        priority = int(rule_data.get("priority", 50))
        confidence = Decimal(str(rule_data.get("confidence", "1.0000")))

        # Duplicate check: check if an equivalent rule already exists
        dup_stmt = (
            select(TransactionRule)
            .where(
                TransactionRule.company_id == company_id,
                TransactionRule.direction == dir_val,
                TransactionRule.match_pattern == clean_pat,
                TransactionRule.account_id == account_id,
            )
        )
        existing_rule = db.scalar(dup_stmt)

        if existing_rule:
            # Update existing rule with user's authoritative values
            existing_rule.rule_name = rule_name[:255]
            existing_rule.match_type = match_type
            existing_rule.merchant_name = merchant_name[:255] if merchant_name else None
            existing_rule.classification_type = classification_type[:100] if classification_type else None
            existing_rule.priority = priority
            existing_rule.confidence = confidence
            existing_rule.auto_apply = auto_apply
            existing_rule.user_confirmed = True
            existing_rule.is_active = True
            rule_obj = existing_rule
            action_name = "SUGGESTED_RULE_UPDATED_ON_ACCEPT"
        else:
            rule_obj = TransactionRule(
                company_id=company_id,
                rule_name=rule_name[:255],
                match_type=match_type,
                match_pattern=clean_pat[:500],
                direction=dir_val,
                merchant_name=merchant_name[:255] if merchant_name else None,
                classification_type=classification_type[:100] if classification_type else None,
                account_id=account_id,
                priority=priority,
                confidence=confidence,
                user_confirmed=True,
                auto_apply=auto_apply,
                times_used=0,
                source="AUTO_GENERATED",
                status="ACTIVE",
                is_active=True,
            )
            db.add(rule_obj)
            action_name = "SUGGESTED_RULE_ACCEPTED"

        db.flush()

        AuditService.log_event(
            db=db,
            company_id=company_id,
            entity_type="TransactionRule",
            entity_id=rule_obj.id,
            action=action_name,
            new_value={
                "source": "AUTO_GENERATED",
                "rule_name": rule_obj.rule_name,
                "pattern": clean_pat,
                "account_id": account_id,
                "auto_apply": auto_apply,
                "source_mapping_id": mapping_id,
            },
            user_id=user_id,
            ai_or_user="USER",
        )

        db.commit()
        db.refresh(rule_obj)
        return rule_obj

    @classmethod
    def dismiss_suggested_rule(
        cls,
        db: Session,
        company_id: int,
        mapping_id: int,
        user_id: Optional[int] = None,
    ) -> bool:
        """
        Dismiss a suggested rule candidate.
        Persists dismissal in AuditLog without deleting historical confirmation memory.
        """
        mapping = db.get(TransactionAccountMapping, mapping_id)
        if not mapping or mapping.company_id != company_id:
            raise ValueError(f"Suggested rule candidate #{mapping_id} not found for company #{company_id}.")

        AuditService.log_event(
            db=db,
            company_id=company_id,
            entity_type="TransactionAccountMapping",
            entity_id=mapping_id,
            action="SUGGESTED_RULE_DISMISSED",
            old_value={
                "pattern": mapping.transaction_pattern,
                "account_id": mapping.account_id,
                "times_used": mapping.times_used,
            },
            new_value={"dismissed": True},
            user_id=user_id,
            ai_or_user="USER",
        )
        db.commit()
        return True

    @classmethod
    def get_rule_sources_map(cls, db: Session, company_id: int) -> Dict[int, str]:
        """
        Retrieve mapping of rule_id -> source ('MANUAL', 'REVIEW_CONFIRMED', 'AUTO_GENERATED', 'IMPORTED', 'SYSTEM')
        for the specified company.
        Queries AuditLog and falls back to rule characteristics.
        """
        audit_stmt = (
            select(AuditLog.entity_id, AuditLog.action, AuditLog.new_value)
            .where(
                AuditLog.company_id == company_id,
                AuditLog.entity_type == "TransactionRule",
            )
            .order_by(AuditLog.id.asc())
        )
        logs = db.execute(audit_stmt).all()
        source_map: Dict[int, str] = {}
        for entity_id, action, new_val in logs:
            if not entity_id:
                continue
            src = None
            if isinstance(new_val, dict) and new_val.get("source"):
                src = str(new_val["source"]).upper()
            elif action in ("SUGGESTED_RULE_ACCEPTED", "SUGGESTED_RULE_UPDATED_ON_ACCEPT", "AUTO_RULE_ACCEPTED"):
                src = "AUTO_GENERATED"
            elif action in ("RULE_CREATED_FROM_REVIEW", "RULE_CONFIRMED_FROM_REVIEW"):
                src = "REVIEW_CONFIRMED"
            elif action in ("RULE_IMPORTED", "IMPORT_RULES"):
                src = "IMPORTED"
            elif action == "RULE_CREATED":
                src = "MANUAL"

            if src:
                source_map[entity_id] = src

        return source_map

    @classmethod
    def create_rule_from_review(
        cls,
        db: Session,
        company_id: int,
        bank_transaction_id: int,
        account_id: int,
        classification_type: Optional[str] = None,
        merchant_name: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Optional[TransactionRule]:
        """
        Create or update a permanent TransactionRule directly from a user's confirmed transaction review.
        Sets source = REVIEW_CONFIRMED, user_confirmed = True, is_active = True.
        """
        tx = db.get(BankTransaction, bank_transaction_id)
        if not tx:
            return None

        raw_text = tx.original_description or ""
        clean_pat = TransactionNormalizer.clean_pattern(raw_text)
        if not clean_pat or len(clean_pat) < 3:
            clean_pat = raw_text.strip().upper()[:255]

        clean_merchant = (merchant_name or "").strip()
        rule_name = f"Review: {clean_merchant}" if clean_merchant else f"Review: {clean_pat[:40]}"

        # Duplicate check: check if an equivalent rule already exists
        dup_stmt = (
            select(TransactionRule)
            .where(
                TransactionRule.company_id == company_id,
                TransactionRule.direction == tx.direction,
                TransactionRule.match_pattern == clean_pat,
                TransactionRule.account_id == account_id,
            )
        )
        existing_rule = db.scalar(dup_stmt)

        if existing_rule:
            existing_rule.user_confirmed = True
            existing_rule.is_active = True
            if classification_type:
                existing_rule.classification_type = classification_type
            if clean_merchant:
                existing_rule.merchant_name = clean_merchant
            rule_obj = existing_rule
            action_name = "RULE_UPDATED_FROM_REVIEW"
        else:
            rule_obj = TransactionRule(
                company_id=company_id,
                rule_name=rule_name[:255],
                match_type=RuleMatchType.CONTAINS,
                match_pattern=clean_pat[:500],
                direction=tx.direction,
                merchant_name=clean_merchant[:255] if clean_merchant else None,
                classification_type=classification_type[:100] if classification_type else None,
                account_id=account_id,
                priority=80,
                confidence=Decimal("1.0000"),
                user_confirmed=True,
                auto_apply=True,
                times_used=1,
                source="REVIEW_CONFIRMED",
                status="ACTIVE",
                is_active=True,
            )
            db.add(rule_obj)
            action_name = "RULE_CREATED_FROM_REVIEW"

        db.flush()

        AuditService.log_event(
            db=db,
            company_id=company_id,
            entity_type="TransactionRule",
            entity_id=rule_obj.id,
            action=action_name,
            new_value={
                "source": "REVIEW_CONFIRMED",
                "rule_name": rule_obj.rule_name,
                "pattern": clean_pat,
                "account_id": account_id,
                "bank_transaction_id": bank_transaction_id,
            },
            user_id=user_id,
            ai_or_user="USER",
        )
        db.commit()
        db.refresh(rule_obj)
        return rule_obj

