import io
from datetime import date
from decimal import Decimal
from fastapi.testclient import TestClient

from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.core.enums import AccountType


def test_upload_csv_statement_success(client: TestClient, db_session):
    # 1. Create company and bank account
    comp = Company(name="Import Test Corp", country="US", base_currency="USD")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    bank = BankAccount(
        company_id=comp.id,
        bank_name="Test Chase Bank",
        account_name="Checking",
        account_number="1234567890",
        currency="USD",
        opening_balance=Decimal("1000.00"),
        is_active=True,
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # 2. Prepare sample CSV content
    # Opening: 1000, +500 (credit), -200 (debit), Closing: 1300
    csv_content = (
        "Account Number: 1234567890\n"
        "Opening Balance: 1000.00\n"
        "Date,Description,Reference,Debit,Credit,Balance\n"
        "2026-10-01,Client Wire Deposit,REF100,,500.00,1500.00\n"
        "2026-10-02,Office Supplies Store,REF101,200.00,,1300.00\n"
        "Closing Balance: 1300.00\n"
    )

    files = {
        "file": ("statement_oct2026.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")
    }
    data = {
        "company_id": comp.id,
        "bank_account_id": bank.id,
        "check_duplicates": "true",
        "validate_running_balance": "true",
        "start_classification": "true",
    }

    res = client.post("/api/v1/statement-imports/upload", data=data, files=files)
    assert res.status_code == 201
    resp_data = res.json()
    assert resp_data["success"] is True
    assert resp_data["transaction_count"] == 2
    assert float(resp_data["total_credit"]) == 500.00
    assert float(resp_data["total_debit"]) == 200.00
    assert resp_data["reconciliation_passed"] is True
    assert resp_data["status"] == "RECONCILED"
    assert resp_data["summary"]["transaction_count"] == 2
    assert resp_data["possible_duplicates_count"] == 0

    import_id = resp_data["import_id"]

    # 3. Verify get import
    get_res = client.get(f"/api/v1/statement-imports/{import_id}")
    assert get_res.status_code == 200
    assert get_res.json()["file_name"] == "statement_oct2026.csv"

    # 4. Verify duplicate detection on re-upload
    files2 = {
        "file": ("statement_oct2026_reupload.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")
    }
    res2 = client.post("/api/v1/statement-imports/upload", data=data, files=files2)
    assert res2.status_code == 201
    resp_data2 = res2.json()
    assert resp_data2["possible_duplicates_count"] == 2


def test_upload_statement_validation_errors(client: TestClient, db_session):
    comp1 = Company(name="Comp 1", country="US", base_currency="USD")
    comp2 = Company(name="Comp 2", country="US", base_currency="USD")
    db_session.add_all([comp1, comp2])
    db_session.commit()
    db_session.refresh(comp1)
    db_session.refresh(comp2)

    bank = BankAccount(
        company_id=comp1.id,
        bank_name="Comp 1 Bank",
        account_name="Checking",
        account_number="9999",
        currency="USD",
        is_active=True,
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # 1. Bank account does not belong to company
    csv_content = "Date,Description,Debit,Credit,Balance\n2026-10-01,Test,10.00,,90.00"
    files = {"file": ("test.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")}
    res = client.post(
        "/api/v1/statement-imports/upload",
        data={"company_id": comp2.id, "bank_account_id": bank.id},
        files=files,
    )
    assert res.status_code == 422
    assert "does not belong" in res.json()["message"]

    # 2. Unsupported extension
    files_bad = {"file": ("test.exe", io.BytesIO(b"binary"), "application/octet-stream")}
    res_bad = client.post(
        "/api/v1/statement-imports/upload",
        data={"company_id": comp1.id, "bank_account_id": bank.id},
        files=files_bad,
    )
    assert res_bad.status_code == 422
    assert "Unsupported file format" in res_bad.json()["message"]

    # 3. Account number mismatch
    csv_mismatch = (
        "Account Number: 8888\n"
        "Date,Description,Debit,Credit,Balance\n"
        "2026-10-01,Payment,10.00,,90.00\n"
    )
    files_mismatch = {"file": ("mismatch.csv", io.BytesIO(csv_mismatch.encode("utf-8")), "text/csv")}
    res_mismatch = client.post(
        "/api/v1/statement-imports/upload",
        data={"company_id": comp1.id, "bank_account_id": bank.id},
        files=files_mismatch,
    )
    assert res_mismatch.status_code == 422
    assert "does not match the selected bank account" in res_mismatch.json()["message"]


def test_upload_statement_reconciliation_failure_and_derived_balance(client: TestClient, db_session):
    comp = Company(name="Reconcile Test Corp", country="US", base_currency="USD")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    bank = BankAccount(
        company_id=comp.id,
        bank_name="Reconcile Bank",
        account_name="Checking",
        account_number="ACC-1111",
        currency="USD",
        opening_balance=Decimal("100.00"),
        is_active=True,
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # Statement with DERIVED opening balance and reconciliation error:
    # First row balance = 90.00 with Debit 10.00 -> Derived opening balance = 100.00
    # Closing balance printed: 95.00, but expected closing is 100 - 10 = 90.00.
    csv_unreconciled = (
        "Date,Description,Debit,Credit,Balance\n"
        "2026-10-01,Expense,10.00,,90.00\n"
        "Closing Balance: 95.00\n"
    )
    files = {"file": ("unreconciled.csv", io.BytesIO(csv_unreconciled.encode("utf-8")), "text/csv")}
    res = client.post(
        "/api/v1/statement-imports/upload",
        data={
            "company_id": comp.id,
            "bank_account_id": bank.id,
            "validate_running_balance": "true",
        },
        files=files,
    )
    assert res.status_code == 201
    resp_data = res.json()
    assert resp_data["reconciliation_passed"] is False
    assert resp_data["status"] == "RECONCILIATION_ERROR"
    assert "Reconciliation error" in resp_data["reconciliation_error"]


def test_statement_import_detail_and_ledger_endpoints(client: TestClient, db_session):
    # 1. Setup Company, COA, and BankAccount
    comp = Company(name="Detail Test Corp", country="LK", base_currency="LKR")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    coa = ChartOfAccount(
        company_id=comp.id,
        account_code="1101",
        account_name="Commercial Bank Current",
        account_type=AccountType.ASSET,
        normal_balance="DEBIT",
    )
    db_session.add(coa)
    db_session.commit()
    db_session.refresh(coa)

    bank = BankAccount(
        company_id=comp.id,
        bank_name="Commercial Bank of Ceylon PLC",
        account_name="Business Current Account",
        account_number="009210006580",
        currency="LKR",
        chart_account_id=coa.id,
        opening_balance=Decimal("463214.35"),
        is_active=True,
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # 2. Upload statement
    csv_content = (
        "Account Number: 009210006580\n"
        "Opening Balance: 463214.35\n"
        "Date,Description,Reference,Debit,Credit,Balance\n"
        "2026-10-01,Client Inflow Wire,REF-1,,50000.00,513214.35\n"
        "2026-10-02,AWS EMEA Cloud Hosting,REF-2,12500.00,,500714.35\n"
        "Closing Balance: 500714.35\n"
    )
    files = {"file": ("detail_test.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")}
    upload_res = client.post(
        "/api/v1/statement-imports/upload",
        data={
            "company_id": comp.id,
            "bank_account_id": bank.id,
            "statement_start_date": "2026-10-01",
            "statement_end_date": "2026-10-31",
            "validate_running_balance": "true",
        },
        files=files,
    )
    assert upload_res.status_code == 201
    import_id = upload_res.json()["import_id"]

    # 3. GET /statement-imports/{id}/detail
    detail_res = client.get(f"/api/v1/statement-imports/{import_id}/detail")
    assert detail_res.status_code == 200
    data = detail_res.json()

    assert data["company"]["name"] == "Detail Test Corp"
    assert data["bank_account"]["bank_name"] == "Commercial Bank of Ceylon PLC"
    assert data["bank_account"]["masked_account_number"] == "•••• 6580"
    assert data["chart_account"]["account_code"] == "1101"
    assert data["summary"]["total_transactions"] == 2
    assert data["summary"]["credit_count"] == 1
    assert data["summary"]["debit_count"] == 1
    assert data["reconciliation"]["is_reconciled"] is True
    assert data["reconciliation"]["difference"] == "0.00"
    assert data["reconciliation"]["running_balance_rows_matched"] == 2

    # 4. GET /transactions?statement_import_id={id}
    tx_res = client.get(f"/api/v1/transactions?statement_import_id={import_id}&page=1&page_size=10")
    assert tx_res.status_code == 200
    tx_data = tx_res.json()
    assert tx_data["total"] == 2
    assert len(tx_data["items"]) == 2
    assert tx_data["items"][0]["currency"] == "LKR"

    # Filter by direction
    dir_res = client.get(f"/api/v1/transactions?statement_import_id={import_id}&direction=IN")
    assert dir_res.status_code == 200
    assert dir_res.json()["total"] == 1

    # Search filter
    search_res = client.get(f"/api/v1/transactions?statement_import_id={import_id}&search=AWS")
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 1

    # 5. GET /statement-imports/{id}/file
    file_res = client.get(f"/api/v1/statement-imports/{import_id}/file")
    assert file_res.status_code == 200
    assert b"Account Number: 009210006580" in file_res.content

    # 6. GET /statement-imports/{id}/transactions/export
    export_res = client.get(f"/api/v1/statement-imports/{import_id}/transactions/export")
    assert export_res.status_code == 200
    assert b"Client Inflow Wire" in export_res.content


