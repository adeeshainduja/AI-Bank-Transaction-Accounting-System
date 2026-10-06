from decimal import Decimal
from fastapi.testclient import TestClient


def test_company_isolation_bank_accounts(client: TestClient):
    """Verify Company A cannot access Company B bank accounts."""
    # 1. Create Company A and Bank Account A
    comp_a = client.post("/api/v1/companies", json={"name": "Company Alpha", "country": "LK", "base_currency": "LKR"}).json()
    comp_b = client.post("/api/v1/companies", json={"name": "Company Beta", "country": "LK", "base_currency": "LKR"}).json()

    ba_res = client.post("/api/v1/bank-accounts", json={
        "company_id": comp_a["id"],
        "bank_name": "Alpha Bank",
        "account_name": "Alpha Operational Account",
        "account_number": "1111222233",
        "currency": "LKR",
    })
    assert ba_res.status_code == 201
    ba_a = ba_res.json()

    # 2. Company B lists bank accounts -> Must not see Account A
    res_b = client.get(f"/api/v1/bank-accounts?company_id={comp_b['id']}")
    assert res_b.status_code == 200
    accounts_b = res_b.json()
    assert all(a["id"] != ba_a["id"] for a in accounts_b)

    # 3. Create COA in Company A
    coa_a = client.post("/api/v1/chart-of-accounts", json={
        "company_id": comp_a["id"],
        "account_code": "1105",
        "account_name": "Alpha Cash Asset",
        "account_type": "ASSET",
        "normal_balance": "DEBIT",
    }).json()

    # 4. Attempt to create Bank Account for Company B referencing Company A's COA -> Rejected
    bad_res = client.post("/api/v1/bank-accounts", json={
        "company_id": comp_b["id"],
        "bank_name": "Beta Bank",
        "account_name": "Beta Operational Account",
        "account_number": "9999888877",
        "currency": "LKR",
        "chart_account_id": coa_a["id"],
    })
    assert bad_res.status_code in [400, 403, 422]
    assert "does not belong to company" in bad_res.json()["message"]


def test_company_isolation_contacts(client: TestClient):
    """Verify Counterparty Contacts cannot be associated across companies."""
    comp_a = client.post("/api/v1/companies", json={"name": "Entity A", "country": "LK", "base_currency": "LKR"}).json()
    comp_b = client.post("/api/v1/companies", json={"name": "Entity B", "country": "LK", "base_currency": "LKR"}).json()

    # Create COA in Company A
    coa_a = client.post("/api/v1/chart-of-accounts", json={
        "company_id": comp_a["id"],
        "account_code": "6700",
        "account_name": "Cloud Hosting",
        "account_type": "EXPENSE",
        "normal_balance": "DEBIT",
    }).json()

    # Try creating Contact in Company B pointing to Company A COA -> Cross Company Violation 403/400
    res = client.post("/api/v1/contacts", json={
        "company_id": comp_b["id"],
        "name": "Cross Boundary Supplier",
        "type": "SUPPLIER",
        "default_account_id": coa_a["id"],
    })
    assert res.status_code in [400, 403, 422]
