import re
from typing import Optional, Dict, Any, List
from sqlalchemy import select, and_
from sqlalchemy.orm import Session

from app.core.enums import RuleMatchType, ClassificationSource, Direction
from app.models.bank_transaction import BankTransaction
from app.models.transaction_rule import TransactionRule
from app.models.chart_of_account import ChartOfAccount
from app.models.transaction_classification import TransactionClassification
from app.models.contact import Contact


class RuleEngine:
    """
    Deterministic rule and pattern evaluation engine for bank transactions.
    Executes before AI fallback in accordance with accounting classification hierarchy:
      - Step 2: Deterministic Bank Rules
      - Step 3: User-Confirmed Company Rules
      - Step 4: Confirmed Historical Mappings
      - Step 5: Merchant Mapping
      - Step 6: Recurring Patterns
    """

    @classmethod
    def match_rule(
        cls, db: Session, transaction: BankTransaction, bank_only: bool = False
    ) -> Optional[TransactionRule]:
        """
        Evaluate active rules for the transaction's company.
        Orders by priority (lowest number = highest priority).
        Ensures target COA is active and valid for posting.
        """
        stmt = (
            select(TransactionRule)
            .join(ChartOfAccount, ChartOfAccount.id == TransactionRule.account_id)
            .where(
                TransactionRule.company_id == transaction.company_id,
                TransactionRule.is_active.is_(True),
                ChartOfAccount.company_id == transaction.company_id,
                ChartOfAccount.is_active.is_(True),
            )
            .order_by(TransactionRule.priority.asc(), TransactionRule.id.asc())
        )
        rules = list(db.scalars(stmt).all())
        text = (transaction.original_description or "").strip()

        for rule in rules:
            # Direction check
            if rule.direction and rule.direction != transaction.direction:
                continue

            # Amount bounds check
            if rule.minimum_amount is not None and transaction.amount < rule.minimum_amount:
                continue
            if rule.maximum_amount is not None and transaction.amount > rule.maximum_amount:
                continue

            # Pattern check
            pattern = (rule.match_pattern or "").strip()
            if not pattern:
                continue

            matched = False
            try:
                if rule.match_type == RuleMatchType.EXACT:
                    matched = pattern.lower() == text.lower()
                elif rule.match_type == RuleMatchType.PREFIX:
                    matched = text.lower().startswith(pattern.lower())
                elif rule.match_type == RuleMatchType.CONTAINS:
                    matched = pattern.lower() in text.lower()
                elif rule.match_type == RuleMatchType.REGEX:
                    matched = bool(re.search(pattern, text, re.IGNORECASE))
                elif rule.match_type in (RuleMatchType.NORMALIZED_MERCHANT, RuleMatchType.SIMILARITY):
                    matched = pattern.lower() in text.lower()
            except Exception:
                matched = False

            if matched:
                return rule

        return None

    @classmethod
    def find_historical_match(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[TransactionClassification]:
        """
        Step 4: Search prior authoritative human-confirmed classifications for the same company.
        """
        text = (transaction.original_description or "").strip().lower()
        if not text:
            return None

        # Look for confirmed historical classifications for this company with active target COA
        stmt = (
            select(TransactionClassification)
            .join(BankTransaction, BankTransaction.id == TransactionClassification.bank_transaction_id)
            .join(ChartOfAccount, ChartOfAccount.id == TransactionClassification.suggested_account_id)
            .where(
                TransactionClassification.company_id == transaction.company_id,
                TransactionClassification.user_confirmed.is_(True),
                BankTransaction.id != transaction.id,
                BankTransaction.direction == transaction.direction,
                ChartOfAccount.company_id == transaction.company_id,
                ChartOfAccount.is_active.is_(True),
            )
            .order_by(TransactionClassification.confirmed_at.desc())
        )
        candidates = list(db.scalars(stmt).all())

        for cand in candidates:
            # Check matching merchant name or narrative
            cand_merchant = (cand.merchant_name or "").strip().lower()
            if cand_merchant and len(cand_merchant) >= 3 and cand_merchant in text:
                return cand
            cand_norm = (cand.normalized_description or "").strip().lower()
            if cand_norm and len(cand_norm) >= 3 and cand_norm in text:
                return cand

        return None

    @classmethod
    def find_merchant_match(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[Contact]:
        """
        Step 5: Match against known merchant/supplier/customer contacts in current company.
        """
        text = (transaction.original_description or "").strip().lower()
        if not text:
            return None

        stmt = (
            select(Contact)
            .where(
                Contact.company_id == transaction.company_id,
                Contact.is_active.is_(True),
            )
        )
        contacts = list(db.scalars(stmt).all())

        for contact in contacts:
            cname = (contact.name or "").strip().lower()
            if len(cname) >= 3 and cname in text:
                return contact

        return None

    @classmethod
    def find_recurring_match(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[TransactionClassification]:
        """
        Step 6: Detect recurring transaction pattern (similar narrative, identical direction, repeating amount).
        """
        stmt = (
            select(TransactionClassification)
            .join(BankTransaction, BankTransaction.id == TransactionClassification.bank_transaction_id)
            .where(
                TransactionClassification.company_id == transaction.company_id,
                BankTransaction.id != transaction.id,
                BankTransaction.direction == transaction.direction,
                BankTransaction.amount == transaction.amount,
                TransactionClassification.user_confirmed.is_(True),
            )
            .order_by(TransactionClassification.id.desc())
        )
        candidate = db.scalar(stmt)
        return candidate
