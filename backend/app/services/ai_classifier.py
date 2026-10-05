from typing import Optional, Dict, Any
from sqlalchemy.orm import Session
from app.models.bank_transaction import BankTransaction


class AIClassifier:
    """
    Placeholder service for LLM-based categorization of bank transactions.
    Separated from raw transaction data and journal posting layers.
    DO NOT IMPLEMENT CLASSIFICATION ENGINE YET.
    """

    @classmethod
    def classify_transaction(
        cls, db: Session, transaction: BankTransaction
    ) -> Optional[Dict[str, Any]]:
        """
        Produce AI suggestion for Chart of Accounts mapping and merchant metadata.
        To be implemented in subsequent AI phase.
        """
        return None
