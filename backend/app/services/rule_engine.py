from typing import Optional
from sqlalchemy.orm import Session
from app.models.bank_transaction import BankTransaction
from app.models.transaction_rule import TransactionRule


class RuleEngine:
    """
    Placeholder service for evaluating company-specific deterministic classification rules.
    """

    @classmethod
    def match_rule(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[TransactionRule]:
        """Evaluate active rules for the transaction's company."""
        # Placeholder: to be implemented during classification pipeline development
        return None
