from fastapi.testclient import TestClient


def test_health_check(client: TestClient):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"] == "connected"
    assert "app" in data


def test_create_and_list_company(client: TestClient):
    # Create company
    company_payload = {
        "name": "Acme Global Financial Ltd",
        "display_name": "Acme Global",
        "registration_number": "REG-12345",
        "tax_number": "TAX-998877",
        "country": "US",
        "base_currency": "USD",
        "financial_year_start_month": 1,
        "financial_year_start_day": 1,
        "timezone": "America/New_York",
    }
    response = client.post("/api/v1/companies", json=company_payload)
    assert response.status_code == 201
    created_company = response.json()
    assert created_company["name"] == company_payload["name"]
    assert created_company["is_active"] is True
    company_id = created_company["id"]

    # List companies
    list_response = client.get("/api/v1/companies")
    assert list_response.status_code == 200
    companies = list_response.json()
    assert any(c["id"] == company_id for c in companies)

    # Deactivate company
    deact_response = client.patch(f"/api/v1/companies/{company_id}/deactivate")
    assert deact_response.status_code == 200
    assert deact_response.json()["is_active"] is False


def test_chart_of_accounts_duplicate_code_rejection(client: TestClient):
    # 1. Create company
    comp_res = client.post(
        "/api/v1/companies",
        json={"name": "COA Test Corp", "country": "US", "base_currency": "USD"},
    )
    assert comp_res.status_code == 201
    company_id = comp_res.json()["id"]

    # 2. Create primary COA
    coa_payload = {
        "company_id": company_id,
        "account_code": "1000",
        "account_name": "Operating Cash Account",
        "account_type": "ASSET",
        "normal_balance": "DEBIT",
    }
    res1 = client.post("/api/v1/chart-of-accounts", json=coa_payload)
    assert res1.status_code == 201
    coa_id = res1.json()["id"]
    assert res1.json()["account_code"] == "1000"

    # 3. Attempt duplicate account code for same company (must fail with 409)
    res_dup = client.post("/api/v1/chart-of-accounts", json=coa_payload)
    assert res_dup.status_code == 409
    assert res_dup.json()["success"] is False
    assert "already exists" in res_dup.json()["message"]

    # 4. Deactivate COA
    deact_res = client.patch(f"/api/v1/chart-of-accounts/{coa_id}/deactivate")
    assert deact_res.status_code == 200
    assert deact_res.json()["is_active"] is False
    assert deact_res.json()["status"] == "INACTIVE"


def test_bank_account_cross_company_rejection(client: TestClient):
    # Create Company A and Company B
    comp_a = client.post(
        "/api/v1/companies",
        json={"name": "Company Alpha", "country": "US", "base_currency": "USD"},
    ).json()
    comp_b = client.post(
        "/api/v1/companies",
        json={"name": "Company Beta", "country": "US", "base_currency": "USD"},
    ).json()

    # Create COA under Company B
    coa_b = client.post(
        "/api/v1/chart-of-accounts",
        json={
            "company_id": comp_b["id"],
            "account_code": "1010",
            "account_name": "Beta Bank Asset",
            "account_type": "ASSET",
            "normal_balance": "DEBIT",
        },
    ).json()

    # Attempt to create Bank Account for Company A referencing Company B's COA
    bank_payload = {
        "company_id": comp_a["id"],
        "bank_name": "JPMorgan Chase",
        "account_number": "1234567890",
        "account_name": "Alpha Main Checking",
        "currency": "USD",
        "chart_account_id": coa_b["id"],  # cross-company!
        "opening_balance": "10000.00",
    }
    bad_res = client.post("/api/v1/bank-accounts", json=bank_payload)
    assert bad_res.status_code == 400
    assert bad_res.json()["success"] is False
    assert "does not belong to company" in bad_res.json()["message"]

    # Valid: Create Bank Account referencing Company A's COA
    coa_a = client.post(
        "/api/v1/chart-of-accounts",
        json={
            "company_id": comp_a["id"],
            "account_code": "1010",
            "account_name": "Alpha Bank Asset",
            "account_type": "ASSET",
            "normal_balance": "DEBIT",
        },
    ).json()
    bank_payload["chart_account_id"] = coa_a["id"]
    valid_res = client.post("/api/v1/bank-accounts", json=bank_payload)
    assert valid_res.status_code == 201
    bank_id = valid_res.json()["id"]

    # Deactivate bank account
    deact_res = client.patch(f"/api/v1/bank-accounts/{bank_id}/deactivate")
    assert deact_res.status_code == 200
    assert deact_res.json()["is_active"] is False


def test_contact_crud_and_cross_company_validation(client: TestClient):
    # Create Company
    comp = client.post(
        "/api/v1/companies",
        json={"name": "Vendor Test Corp", "country": "US", "base_currency": "USD"},
    ).json()

    contact_payload = {
        "company_id": comp["id"],
        "name": "Stripe Payments Inc",
        "type": "SUPPLIER",
        "email": "billing@stripe.com",
        "phone": "+1-800-555-0199",
        "tax_number": "STRIPE-TAX-ID",
    }
    res = client.post("/api/v1/contacts", json=contact_payload)
    assert res.status_code == 201
    contact = res.json()
    assert contact["name"] == "Stripe Payments Inc"
    assert contact["type"] == "SUPPLIER"
    contact_id = contact["id"]

    # List contacts
    list_res = client.get(f"/api/v1/contacts?company_id={comp['id']}&type=SUPPLIER")
    assert list_res.status_code == 200
    assert len(list_res.json()) >= 1

    # Deactivate contact
    deact_res = client.patch(f"/api/v1/contacts/{contact_id}/deactivate")
    assert deact_res.status_code == 200
    assert deact_res.json()["is_active"] is False
