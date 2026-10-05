import hashlib
from typing import Optional
from decimal import Decimal


def compute_transaction_fingerprint(
    bank_account_id: int,
    transaction_date: str,
    amount: Decimal,
    original_description: str,
    transaction_reference: Optional[str] = None,
    balance: Optional[Decimal] = None,
) -> str:
    """
    Generate SHA-256 fingerprint for a bank transaction to assist in duplicate detection.
    Immutable bank fields are combined in canonical string format.
    """
    bal_str = f"{balance:.2f}" if balance is not None else ""
    raw_key = (
        f"{bank_account_id}|{transaction_date}|{amount:.2f}|"
        f"{(original_description or '').strip().lower()}|"
        f"{(transaction_reference or '').strip().lower()}|"
        f"{bal_str}"
    )
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
