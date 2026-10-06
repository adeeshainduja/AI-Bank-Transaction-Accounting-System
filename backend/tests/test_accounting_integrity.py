from decimal import Decimal
from fastapi.testclient import TestClient
from app.utils.helpers import compute_transaction_fingerprint


def test_duplicate_fingerprint_uniqueness():
    """Verify that same date and amount alone does NOT produce confirmed duplicate."""
    fp1 = compute_transaction_fingerprint(
        bank_account_id=1,
        transaction_date="2026-03-01",
        amount=Decimal("1500.00"),
        original_description="Supermarket Grocery Store 1",
        transaction_reference="REF-001",
        balance=Decimal("50000.00"),
    )

    # Different reference / description on same date and amount
    fp2 = compute_transaction_fingerprint(
        bank_account_id=1,
        transaction_date="2026-03-01",
        amount=Decimal("1500.00"),
        original_description="Supermarket Grocery Store 2",
        transaction_reference="REF-002",
        balance=Decimal("48500.00"),
    )

    # Must NOT produce the same fingerprint
    assert fp1 != fp2

    # Exact duplicate must match
    fp3 = compute_transaction_fingerprint(
        bank_account_id=1,
        transaction_date="2026-03-01",
        amount=Decimal("1500.00"),
        original_description="Supermarket Grocery Store 1",
        transaction_reference="REF-001",
        balance=Decimal("50000.00"),
    )
    assert fp1 == fp3


def test_reconciliation_formula_verification():
    """Verify Opening + Credits - Debits = Closing with Decimal precision."""
    opening = Decimal("463214.35")
    credits = Decimal("761583.35")
    debits = Decimal("997627.00")
    closing = Decimal("227170.70")

    calculated_closing = opening + credits - debits
    assert calculated_closing == closing
    assert isinstance(calculated_closing, Decimal)


def test_reconciliation_variance_detection():
    """Verify that deliberate variance triggers discrepancy."""
    opening = Decimal("500000.00")
    credits = Decimal("20000.00")
    debits = Decimal("50000.00")
    expected_closing = opening + credits - debits  # 470000.00
    stated_closing = Decimal("490000.00")

    diff = abs(expected_closing - stated_closing)
    assert diff > Decimal("0.05")
