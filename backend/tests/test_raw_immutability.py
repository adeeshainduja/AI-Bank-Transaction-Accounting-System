from decimal import Decimal
from fastapi.testclient import TestClient


def test_confirm_classification_does_not_mutate_raw_bank_data(client: TestClient):
    """
    CRITICAL QA PRINCIPLE:
    Confirming classification must NEVER mutate raw bank transaction description,
    amount, date, reference, debit, credit, or balance.
    """
    # 1. Create company, bank account, and test transaction via seed or setup
    comp = client.post("/api/v1/companies", json={"name": "Immutability Test Corp", "country": "LK", "base_currency": "LKR"}).json()
    ba_res = client.post("/api/v1/bank-accounts", json={
        "company_id": comp["id"],
        "bank_name": "Test Bank",
        "account_name": "Test Immutability Account",
        "account_number": "5555666677",
        "currency": "LKR",
    })
    assert ba_res.status_code == 201
    ba = ba_res.json()

    # Upload test CSV
    csv_content = (
        "Date,Description,Reference,Debit,Credit,Balance\n"
        "2026-03-01,RAW ORIGINAL BANK NARRATIVE,REF-999,12500.00,,450000.00\n"
    )
    upload_res = client.post(
        "/api/v1/statement-imports/upload",
        data={"company_id": comp["id"], "bank_account_id": ba["id"]},
        files={"file": ("stmt.csv", csv_content, "text/csv")},
    )
    assert upload_res.status_code == 201

    txs = client.get(f"/api/v1/transactions?company_id={comp['id']}").json()
    assert txs["total"] == 1
    tx_id = txs["items"][0]["id"]

    # Record exact raw values
    tx_before = client.get(f"/api/v1/transactions/{tx_id}").json()
    assert tx_before["original_description"] == "RAW ORIGINAL BANK NARRATIVE"
    assert tx_before["transaction_reference"] == "REF-999"
    assert Decimal(str(tx_before["debit_amount"])) == Decimal("12500.00")
    assert Decimal(str(tx_before["credit_amount"])) == Decimal("0.00")
    assert Decimal(str(tx_before["balance"])) == Decimal("450000.00")
    assert tx_before["direction"] == "OUT"

    # Confirm classification with different merchant, account, and audit memo
    confirm_res = client.post(
        f"/api/v1/transactions/{tx_id}/confirm-classification",
        json={
            "merchant_name": "Transformed Merchant Name",
            "classification_type": "Cloud Hosting",
            "audit_memo": "User confirmed human audit memo",
        },
    )
    assert confirm_res.status_code == 200

    # Fetch transaction again and verify raw fields are 100% UNCHANGED
    tx_after = client.get(f"/api/v1/transactions/{tx_id}").json()
    assert tx_after["original_description"] == tx_before["original_description"]
    assert tx_after["transaction_reference"] == tx_before["transaction_reference"]
    assert tx_after["debit_amount"] == tx_before["debit_amount"]
    assert tx_after["credit_amount"] == tx_before["credit_amount"]
    assert tx_after["amount"] == tx_before["amount"]
    assert tx_after["direction"] == tx_before["direction"]
    assert tx_after["balance"] == tx_before["balance"]
    assert tx_after["currency"] == tx_before["currency"]

    # Only status changes
    assert tx_after["processing_status"] == "CONFIRMED"
