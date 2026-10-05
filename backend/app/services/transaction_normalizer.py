from typing import Dict, Any


class TransactionNormalizer:
    """
    Placeholder service for normalizing merchant names and transaction descriptions.
    Cleans raw strings for classification while keeping raw bank transactions immutable.
    """

    @classmethod
    def normalize(cls, original_description: str) -> Dict[str, Any]:
        """Extract clean merchant string and reference tokens without altering raw bank data."""
        # Placeholder: to be implemented during classification pipeline development
        return {
            "normalized_description": (original_description or "").strip().upper(),
            "merchant_name": None,
            "transaction_purpose": None,
        }
