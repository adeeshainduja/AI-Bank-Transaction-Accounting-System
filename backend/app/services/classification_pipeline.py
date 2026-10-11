import logging
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional, Dict, Any, List
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums import (
    TransactionStatus,
    ClassificationSource,
    ReviewStatus,
    COAStatus,
    DuplicateStatus,
)
from app.models.bank_transaction import BankTransaction
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.models.contact import Contact
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.services.audit_service import AuditService
from app.services.duplicate_detector import DuplicateDetector
from app.services.rule_engine import RuleEngine
from app.services.similarity_engine import SimilarityEngine
from app.services.ai_classifier import AIClassifier, is_risky_or_ambiguous
from app.services.transaction_normalizer import TransactionNormalizer
from app.services.classification_memory_service import ClassificationMemoryService

logger = logging.getLogger(__name__)


class ClassificationPipeline:
    """
    Standard Accounting Classification Pipeline.
    Strictly adheres to the 10-step hierarchy:
      1. Duplicate Check
      2. Deterministic Bank Rules
      3. User-Confirmed Company Rules
      4. Confirmed Historical Mappings
      5. Merchant Mapping
      6. Recurring Pattern
      7. Similarity Matching
      8. Gemini AI Fallback (Runs ONLY if steps 2-7 cannot confidently classify)
      9. Confidence Evaluation
      10. Review Queue Escalation

    The accounting backend remains authoritative. Gemini suggests transaction meaning
    but never alters raw bank data, confirms records as the user, or creates journal entries.
    """

    @classmethod
    def classify_transaction(
        cls,
        db: Session,
        transaction: BankTransaction,
        force_reclassify: bool = False,
    ) -> Dict[str, Any]:
        """Classify a single BankTransaction following the 10-step hierarchy."""
        # Safeguard: Never overwrite human-confirmed classifications
        if transaction.processing_status == TransactionStatus.CONFIRMED and not force_reclassify:
            logger.info(f"Transaction #{transaction.id} is already user-confirmed. Skipping.")
            return {"status": "SKIPPED", "reason": "Already confirmed by user"}

        # Rate / Cost Protection: Check for existing AI classification to prevent duplicate Gemini calls
        existing_clf = db.scalar(
            select(TransactionClassification).where(
                TransactionClassification.bank_transaction_id == transaction.id
            )
        )
        if existing_clf and existing_clf.user_confirmed and not force_reclassify:
            return {"status": "SKIPPED", "reason": "Existing user-confirmed classification preserved"}

        # Step 1: Duplicate Check
        is_duplicate = transaction.duplicate_status in (
            DuplicateStatus.POSSIBLE_DUPLICATE,
            DuplicateStatus.CONFIRMED_DUPLICATE,
        )

        matched_source: ClassificationSource = ClassificationSource.AI
        suggested_account_id: Optional[int] = None
        merchant_name: Optional[str] = None
        classification_type: Optional[str] = None
        confidence_decimal: Decimal = Decimal("0.0000")
        requires_review: bool = True
        reason: str = ""
        deterministic_matched = False

        # Step 2 & 3: Deterministic Bank Rules & Company Rules
        rule = RuleEngine.match_rule(db, transaction)
        if rule:
            deterministic_matched = True
            matched_source = ClassificationSource.RULE
            suggested_account_id = rule.account_id
            merchant_name = rule.merchant_name
            classification_type = rule.classification_type
            confidence_decimal = rule.confidence
            requires_review = not rule.auto_apply or (confidence_decimal < Decimal("0.90"))
            reason = f"Deterministic Rule: {rule.rule_name}"
            
            # Idempotent rule usage tracking: only increment if this transaction wasn't already classified by this rule
            already_applied_by_rule = (
                existing_clf is not None
                and existing_clf.classification_source == ClassificationSource.RULE
                and existing_clf.ai_reason == reason
            )
            if not already_applied_by_rule:
                rule.times_used = (rule.times_used or 0) + 1
                rule.last_used_at = datetime.now(timezone.utc)

        # Step 4: Confirmed Historical Mappings & Learned Company Memory
        if not deterministic_matched:
            # Check learned historical memory mappings first
            learned_map = ClassificationMemoryService.find_mapping_match(db, transaction)
            if learned_map:
                deterministic_matched = True
                matched_source = ClassificationSource.HISTORY
                suggested_account_id = learned_map.account_id
                merchant_name = learned_map.normalized_merchant
                confidence_decimal = learned_map.confidence or Decimal("0.9000")
                # Auto-apply if verified user-confirmed with 2+ confirmations or confidence >= 92%
                requires_review = (learned_map.times_used < 2) or (confidence_decimal < Decimal("0.9000"))
                reason = f"Learned Historical Memory: matched pattern '{learned_map.transaction_pattern}' (confirmed {learned_map.times_used}x)"
            else:
                hist = RuleEngine.find_historical_match(db, transaction)
                if hist:
                    deterministic_matched = True
                    matched_source = ClassificationSource.HISTORY
                    suggested_account_id = hist.suggested_account_id
                    merchant_name = hist.merchant_name
                    classification_type = hist.classification_type
                    confidence_decimal = Decimal("0.9200")
                    requires_review = False
                    reason = f"Historical Mapping: matched confirmed transaction #{hist.bank_transaction_id}"

        # Step 5: Merchant Mapping
        if not deterministic_matched:
            contact = RuleEngine.find_merchant_match(db, transaction)
            if contact and contact.default_account_id:
                deterministic_matched = True
                matched_source = ClassificationSource.MERCHANT_MAPPING
                suggested_account_id = contact.default_account_id
                merchant_name = contact.name
                ctype_str = contact.type.value.upper() if (hasattr(contact, "type") and contact.type) else "VENDOR"
                classification_type = f"{ctype_str}_PAYMENT" if transaction.direction.value == "OUT" else f"{ctype_str}_RECEIPT"
                confidence_decimal = Decimal("0.9200")
                requires_review = False
                reason = f"Merchant Contact Mapping: recognized contact '{contact.name}'"

        # Step 6: Recurring Pattern
        if not deterministic_matched:
            rec = RuleEngine.find_recurring_match(db, transaction)
            if rec and rec.suggested_account_id:
                deterministic_matched = True
                matched_source = ClassificationSource.RECURRING
                suggested_account_id = rec.suggested_account_id
                merchant_name = rec.merchant_name
                classification_type = rec.classification_type
                confidence_decimal = Decimal("0.9000")
                requires_review = False
                reason = f"Recurring Pattern: matched recurring ledger #{rec.bank_transaction_id}"

        # Step 7: Similarity Matching
        if not deterministic_matched:
            sim = SimilarityEngine.find_most_similar(db, transaction)
            if sim and sim[1] >= 0.92:
                deterministic_matched = True
                matched_source = ClassificationSource.SIMILARITY
                suggested_account_id = sim[0]
                confidence_decimal = Decimal(str(round(sim[1], 4)))
                requires_review = False
                reason = f"Similarity Engine: high similarity match ({sim[1]:.2%})"

        # Step 8: Gemini AI Fallback (Runs ONLY if steps 2-7 cannot classify)
        if not deterministic_matched:
            # Audit log: AI classification requested
            AuditService.log_event(
                db=db,
                company_id=transaction.company_id,
                entity_type="BankTransaction",
                entity_id=transaction.id,
                action="AI_CLASSIFICATION_REQUESTED",
                new_value={
                    "model": settings.gemini_model,
                    "direction": transaction.direction.value,
                    "amount": str(transaction.amount),
                },
                ai_or_user="AI",
            )

            # Fetch active Chart of Accounts for this company
            active_coas = list(
                db.scalars(
                    select(ChartOfAccount).where(
                        ChartOfAccount.company_id == transaction.company_id,
                        ChartOfAccount.is_active.is_(True),
                        ChartOfAccount.status == COAStatus.ACTIVE,
                    )
                ).all()
            )
            allowed_coa_data = [
                {
                    "code": acc.account_code,
                    "name": acc.account_name,
                    "type": acc.account_type.value,
                }
                for acc in active_coas
            ]

            bank_account = db.get(BankAccount, transaction.bank_account_id)
            bank_name = bank_account.bank_name if bank_account else "Bank"

            payload = AIClassifier.prepare_input(
                transaction_date=str(transaction.transaction_date),
                direction=transaction.direction.value,
                amount=str(transaction.amount),
                currency=transaction.currency,
                description=transaction.original_description,
                transaction_type=transaction.transaction_type,
                bank_name=bank_name,
                allowed_coa=allowed_coa_data,
            )

            gemini_res = AIClassifier.classify_payload(payload)

            if gemini_res:
                matched_source = ClassificationSource.AI
                merchant_name = gemini_res.normalized_merchant
                classification_type = gemini_res.classification
                confidence_int = max(0, min(100, gemini_res.confidence))
                confidence_decimal = Decimal(str(confidence_int)) / Decimal("100.0")
                requires_review = gemini_res.requires_review
                reason = f"[{settings.gemini_model}] {gemini_res.reason}"

                # Match suggested COA code to an active COA ID in this company
                if gemini_res.suggested_coa_code:
                    matched_coa = db.scalar(
                        select(ChartOfAccount).where(
                            ChartOfAccount.company_id == transaction.company_id,
                            ChartOfAccount.account_code == gemini_res.suggested_coa_code,
                            ChartOfAccount.is_active.is_(True),
                            ChartOfAccount.status == COAStatus.ACTIVE,
                        )
                    )
                    if matched_coa:
                        suggested_account_id = matched_coa.id

                # Audit log: AI classification created
                AuditService.log_event(
                    db=db,
                    company_id=transaction.company_id,
                    entity_type="BankTransaction",
                    entity_id=transaction.id,
                    action="AI_CLASSIFICATION_CREATED",
                    new_value={
                        "model": settings.gemini_model,
                        "classification": classification_type,
                        "confidence": confidence_int,
                        "suggested_coa_code": gemini_res.suggested_coa_code,
                        "requires_review": requires_review,
                    },
                    ai_or_user="AI",
                )
            else:
                # Fallback failure handling
                matched_source = ClassificationSource.AI
                classification_type = "UNCLASSIFIED"
                confidence_decimal = Decimal("0.2000")
                requires_review = True
                reason = "AI fallback could not classify or was unavailable. Escalated to manual review."

                AuditService.log_event(
                    db=db,
                    company_id=transaction.company_id,
                    entity_type="BankTransaction",
                    entity_id=transaction.id,
                    action="AI_CLASSIFICATION_FAILED",
                    new_value={"reason": reason},
                    ai_or_user="AI",
                )

        # Step 9: Confidence Evaluation & Safety Checks
        # High confidence safety: Risky or ambiguous categories must NEVER auto-classify solely based on AI
        if matched_source == ClassificationSource.AI:
            if is_risky_or_ambiguous(classification_type or "", reason):
                requires_review = True

            if confidence_decimal < Decimal("0.9000"):
                requires_review = True

            if suggested_account_id is None:
                requires_review = True

        if is_duplicate:
            requires_review = True
            reason = f"[Duplicate Flag] {reason}"

        # Step 10: Persist Classification & Review Queue Escalation
        norm_desc = TransactionNormalizer.clean_pattern(transaction.original_description or "")
        rule_fk_id = rule.id if (deterministic_matched and matched_source == ClassificationSource.RULE and rule) else None

        if not existing_clf:
            clf = TransactionClassification(
                bank_transaction_id=transaction.id,
                company_id=transaction.company_id,
                normalized_description=norm_desc[:500] if norm_desc else None,
                merchant_name=merchant_name,
                classification_type=classification_type,
                transaction_purpose=classification_type,
                suggested_account_id=suggested_account_id,
                ai_confidence=confidence_decimal,
                classification_source=matched_source,
                requires_review=requires_review,
                user_confirmed=False,
                ai_reason=reason,
                matched_rule_id=rule_fk_id,
            )
            db.add(clf)
        else:
            clf = existing_clf
            clf.normalized_description = norm_desc[:500] if norm_desc else None
            clf.merchant_name = merchant_name
            clf.classification_type = classification_type
            clf.transaction_purpose = classification_type
            clf.suggested_account_id = suggested_account_id
            clf.ai_confidence = confidence_decimal
            clf.classification_source = matched_source
            clf.requires_review = requires_review
            clf.ai_reason = reason
            if rule_fk_id:
                clf.matched_rule_id = rule_fk_id

        # Determine BankTransaction status (NEVER mark CONFIRMED by AI)
        if requires_review:
            transaction.processing_status = TransactionStatus.NEEDS_REVIEW
            # Ensure TransactionReviewQueue entry exists
            rv = db.scalar(
                select(TransactionReviewQueue).where(
                    TransactionReviewQueue.bank_transaction_id == transaction.id
                )
            )
            if not rv:
                rv = TransactionReviewQueue(
                    bank_transaction_id=transaction.id,
                    suggested_account_id=suggested_account_id,
                    suggested_classification=classification_type,
                    confidence=confidence_decimal,
                    question=f"Review required for {transaction.direction.value} {transaction.amount}: {reason}",
                    status=ReviewStatus.PENDING,
                )
                db.add(rv)
            else:
                rv.suggested_account_id = suggested_account_id
                rv.suggested_classification = classification_type
                rv.confidence = confidence_decimal
                rv.question = f"Review required for {transaction.direction.value} {transaction.amount}: {reason}"
                rv.status = ReviewStatus.PENDING
        else:
            transaction.processing_status = TransactionStatus.AUTO_CLASSIFIED

        db.commit()
        db.refresh(transaction)
        if clf in db:
            db.refresh(clf)

        return {
            "transaction_id": transaction.id,
            "status": transaction.processing_status.value,
            "source": matched_source.value,
            "classification": classification_type,
            "merchant_name": merchant_name,
            "suggested_account_id": suggested_account_id,
            "confidence": float(confidence_decimal),
            "requires_review": requires_review,
            "reason": reason,
        }

    @classmethod
    def classify_import_transactions(
        cls,
        db: Session,
        statement_import_id: int,
    ) -> Dict[str, Any]:
        """Classify all unclassified transactions for a statement import."""
        stmt = (
            select(BankTransaction)
            .where(
                BankTransaction.statement_import_id == statement_import_id,
                BankTransaction.processing_status.in_(
                    [TransactionStatus.NEW, TransactionStatus.EXTRACTED]
                ),
            )
            .order_by(BankTransaction.id.asc())
        )
        transactions = list(db.scalars(stmt).all())

        results = []
        auto_count = 0
        review_count = 0

        for tx in transactions:
            res = cls.classify_transaction(db, tx)
            results.append(res)
            if res.get("status") == TransactionStatus.AUTO_CLASSIFIED.value:
                auto_count += 1
            else:
                review_count += 1

        return {
            "statement_import_id": statement_import_id,
            "total_processed": len(transactions),
            "auto_classified": auto_count,
            "needs_review": review_count,
            "results": results,
        }
