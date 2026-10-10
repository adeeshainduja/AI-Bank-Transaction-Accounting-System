import logging
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional, Dict, Any, List
from sqlalchemy import select, and_, or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums import Direction, RuleMatchType
from app.models.bank_transaction import BankTransaction
from app.models.chart_of_account import ChartOfAccount
from app.models.transaction_account_mapping import TransactionAccountMapping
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
        promotion_threshold = getattr(settings, "confirmed_mapping_promotion_count", 3)
        if target_mapping.times_used >= promotion_threshold and target_mapping.user_confirmed:
            cls.promote_to_company_rule(
                db=db,
                company_id=tx.company_id,
                pattern=normalized_pattern,
                direction=tx.direction,
                account_id=confirmed_account_id,
                classification_type=classification_type,
                merchant_name=clean_merchant,
                user_id=user_id,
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
