from datetime import date
from decimal import Decimal
from fastapi.testclient import TestClient

from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.core.enums import AccountType, Direction, TransactionStatus


def test_bank_accounts_summary_and_empty(client: TestClient):
    comp = client.post("/api/v1/companies", json={"name": "Bank Summary Test Corp", "country": "US", "base_currency": "USD"}).json()
    comp_id = comp["id"]

    res = client.get(f"/api/v1/bank-accounts/summary?company_id={comp_id}")
    assert res.status_code == 200
    data = res.json()
    assert data["combined_balance"] == "0.00"
    assert data["total_accounts"] == 0
    assert data["active_accounts"] == 0
    assert data["statements_this_month"] == 0
    assert data["needs_review"] == 0


def test_bank_account_crud_and_statistics(client: TestClient, db_session):
    # 1. Company
    comp = Company(name="Commercial Hub Corp", country="LK", base_currency="LKR")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    # 2. COA
    coa = ChartOfAccount(
        company_id=comp.id,
        account_code="1101",
        account_name="Commercial Bank Current Account",
        account_type=AccountType.ASSET,
        normal_balance="DEBIT",
    )
    db_session.add(coa)
    db_session.commit()
    db_session.refresh(coa)

    # 3. Create Bank Account via API
    payload = {
        "company_id": comp.id,
        "bank_name": "Commercial Bank",
        "branch_name": "Colombo Fort",
        "account_name": "Operations Account",
        "account_number": "009210006580",
        "currency": "LKR",
        "chart_account_id": coa.id,
        "opening_balance": "500000.00",
    }
    create_res = client.post("/api/v1/bank-accounts", json=payload)
    assert create_res.status_code == 201
    created_acc = create_res.json()
    acc_id = created_acc["id"]
    assert created_acc["bank_name"] == "Commercial Bank"
    assert created_acc["current_balance"] == "500000.00"
    assert created_acc["masked_account_number"].endswith("6580")
    assert created_acc["chart_account"]["account_code"] == "1101"

    # Duplicate account number in same company rejected
    dup_res = client.post("/api/v1/bank-accounts", json=payload)
    assert dup_res.status_code == 409
    assert "already exists" in dup_res.json()["message"]

    # 4. Add a transaction to verify current_balance overrides opening_balance
    tx = BankTransaction(
        company_id=comp.id,
        bank_account_id=acc_id,
        transaction_date=date(2026, 10, 5),
        original_description="AWS Cloud Invoice",
        amount=Decimal("12500.00"),
        direction=Direction.OUT,
        balance=Decimal("487500.00"),
        processing_status=TransactionStatus.AUTO_CLASSIFIED,
    )
    db_session.add(tx)
    db_session.commit()

    # 5. List bank accounts
    list_res = client.get(f"/api/v1/bank-accounts?company_id={comp.id}")
    assert list_res.status_code == 200
    accounts = list_res.json()
    assert len(accounts) == 1
    assert accounts[0]["current_balance"] == "487500.00"
    assert accounts[0]["transaction_count"] == 1

    # 6. Detail summary endpoint
    detail_res = client.get(f"/api/v1/bank-accounts/{acc_id}/summary")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["account"]["id"] == acc_id
    assert detail["statistics"]["transactions_processed"] == 1
    assert detail["statistics"]["auto_classified"] == 1
    assert detail["statistics"]["requires_review"] == 0

    # 7. Update bank account
    update_payload = {
        "account_name": "Operations Premier Account",
        "branch_name": "Head Office",
    }
    put_res = client.put(f"/api/v1/bank-accounts/{acc_id}", json=update_payload)
    assert put_res.status_code == 200
    assert put_res.json()["account_name"] == "Operations Premier Account"
    assert put_res.json()["branch_name"] == "Head Office"

    # 8. Deactivate bank account
    deact_res = client.patch(f"/api/v1/bank-accounts/{acc_id}/deactivate")
    assert deact_res.status_code == 200
    assert deact_res.json()["is_active"] is False

    # Check summary shows 0 active accounts and 0.00 combined balance
    sum_res = client.get(f"/api/v1/bank-accounts/summary?company_id={comp.id}")
    assert sum_res.status_code == 200
    assert sum_res.json()["active_accounts"] == 0
    assert sum_res.json()["combined_balance"] == "0.00"
