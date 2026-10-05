from typing import Optional, Tuple
from sqlalchemy.orm import Session
from app.models.bank_transaction import BankTransaction


class SimilarityEngine:
    """
    Placeholder service for fuzzy/embedding similarity matching against historical classifications.
    """

    @classmethod
    def find_most_similar(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[Tuple[int, float]]:
        """
        Find nearest historical matched account ID and similarity score.
        Placeholder for vector or fuzzy matching in future phases.
        """
        return None
