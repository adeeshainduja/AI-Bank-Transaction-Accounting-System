from decimal import Decimal


class ConfidenceEngine:
    """
    Placeholder service for calculating classification confidence scores and flagging
    transactions that require human review.
    """

    REVIEW_THRESHOLD: Decimal = Decimal("0.85")

    @classmethod
    def evaluate_confidence(
        cls, confidence_score: Decimal
    ) -> bool:
        """Return True if transaction requires human review queue."""
        return confidence_score < cls.REVIEW_THRESHOLD
