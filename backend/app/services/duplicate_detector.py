from typing import List
from sqlalchemy.orm import Session
from app.models.bank_transaction import BankTransaction
from app.core.enums import DuplicateStatus


class DuplicateDetector:
    """
    Placeholder service for identifying duplicate bank transactions.
    Real duplicate checks will compute fingerprints and query matching windows.
    """

    @classmethod
    def check_duplicate(
        cls, db: Session, transaction: BankTransaction
    ) -> DuplicateStatus:
        """Evaluate if incoming bank transaction is unique or duplicate."""
        # Placeholder: to be implemented during statement parsing phase
        return DuplicateStatus.UNIQUE

    @classmethod
    def scan_batch(
        cls, db: Session, transactions: List[BankTransaction]
    ) -> List[BankTransaction]:
        """Scan a batch of bank transactions for potential duplicates."""
        return transactions
