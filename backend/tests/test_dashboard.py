from datetime import date
from decimal import Decimal
from fastapi.testclient import TestClient

from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.core.enums import Direction, TransactionStatus, ReviewStatus, ClassificationSource


def test_dashboard_empty_company(client: TestClient):
    # 1. Create company
    comp = client.post("/api/v1/companies", json={"name": "Empty Holdings", "country": "US", "base_currency": "USD"}).json()
    comp_id = comp["id"]

    # 2. Query dashboard summary
    res = client.get(f"/api/v1/dashboard/summary?company_id={comp_id}&start_date=2026-10-01&end_date=2026-10-31")
    assert res.status_code == 200
    data = res.json()

    assert data["company"]["id"] == comp_id
    assert data["company"]["name"] == "Empty Holdings"
    assert data["overview"]["total_transactions"] == 0
    assert data["overview"]["money_in"] == "0.00"
    assert data["overview"]["money_out"] == "0.00"
    assert data["overview"]["needs_review"] == 0
    assert data["classification"]["classification_rate"] == 0.0
    assert data["categories"] == []
    assert len(data["cash_flow"]) == 6
    assert data["review_items"] == []
    assert data["bank_accounts"] == []
    assert data["recent_imports"] == []
    assert data["recent_transactions"] == []


def test_dashboard_totals_and_financial_precision(client: TestClient, db_session):
    # Create Company
    comp = Company(name="Precision Financials Ltd", country="US", base_currency="USD")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    # Create Bank Account
    bank = BankAccount(
        company_id=comp.id,
        bank_name="Commercial Bank",
        account_name="Current Account",
        account_number="009210006580",
        currency="LKR",
        opening_balance=Decimal("200000.00"),
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # Create 3 transactions with high decimal precision:
    # 1. Money IN: 91512.72
    tx1 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 4),
        original_description="ERM1279007695",
        amount=Decimal("91512.72"),
        debit_amount=Decimal("0.00"),
        credit_amount=Decimal("91512.72"),
        direction=Direction.IN,
        balance=Decimal("291512.72"),
        processing_status=TransactionStatus.NEEDS_REVIEW,
    )
    # 2. Money OUT: 12500.00 (Rent)
    tx2 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 5),
        original_description="AWS EMEA 937291",
        amount=Decimal("12500.00"),
        debit_amount=Decimal("12500.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        balance=Decimal("279012.72"),
        processing_status=TransactionStatus.AUTO_CLASSIFIED,
    )
    # 3. Money OUT: 5318.55 (Utilities)
    tx3 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 6),
        original_description="Dialog Axiata PLC",
        amount=Decimal("5318.55"),
        debit_amount=Decimal("5318.55"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        balance=Decimal("273694.17"),
        processing_status=TransactionStatus.CONFIRMED,
    )
    db_session.add_all([tx1, tx2, tx3])
    db_session.commit()

    # Classification for tx2 (Rent)
    cls2 = TransactionClassification(
        bank_transaction_id=tx2.id,
        company_id=comp.id,
        classification_type="Rent",
        merchant_name="Amazon Web Services",
        ai_confidence=Decimal("0.9700"),
        classification_source=ClassificationSource.AI,
    )
    # Classification for tx3 (Utilities)
    cls3 = TransactionClassification(
        bank_transaction_id=tx3.id,
        company_id=comp.id,
        classification_type="Utilities",
        merchant_name="Dialog",
        ai_confidence=Decimal("0.7500"),
        classification_source=ClassificationSource.USER,
        user_confirmed=True,
    )
    # Review queue for tx1
    rq1 = TransactionReviewQueue(
        bank_transaction_id=tx1.id,
        question="Unclassified payment source",
        confidence=Decimal("0.2200"),
        status=ReviewStatus.PENDING,
    )
    db_session.add_all([cls2, cls3, rq1])
    db_session.commit()

    # Query summary
    res = client.get(f"/api/v1/dashboard/summary?company_id={comp.id}&start_date=2026-10-01&end_date=2026-10-31")
    assert res.status_code == 200
    data = res.json()

    # Verify totals
    assert data["overview"]["total_transactions"] == 3
    assert data["overview"]["money_in"] == "91512.72"
    # Money out: 12500.00 + 5318.55 = 17818.55
    assert data["overview"]["money_out"] == "17818.55"
    assert data["overview"]["needs_review"] == 1

    # Verify classification metrics: 1 auto + 1 confirmed = 2 / 3 = 66.7%
    assert data["classification"]["auto_classified"] == 1
    assert data["classification"]["user_confirmed"] == 1
    assert data["classification"]["classification_rate"] == 66.7
    assert data["classification"]["high_confidence"] == 1
    assert data["classification"]["medium_confidence"] == 1
    assert data["classification"]["low_confidence"] == 0

    # Verify category breakdown
    assert len(data["categories"]) == 2
    assert data["categories"][0]["name"] == "Rent"
    assert data["categories"][0]["amount"] == "12500.00"
    assert data["categories"][1]["name"] == "Utilities"
    assert data["categories"][1]["amount"] == "5318.55"

    # Verify bank account masking and running balance
    assert len(data["bank_accounts"]) == 1
    assert data["bank_accounts"][0]["masked_account_number"] == "•••• 6580"
    assert data["bank_accounts"][0]["balance"] == "273694.17"

    # Verify review item
    assert len(data["review_items"]) == 1
    assert data["review_items"][0]["transaction_id"] == tx1.id
    assert data["review_items"][0]["confidence"] == 22.0
    assert data["review_items"][0]["reason"] == "Unclassified payment source"

    # Verify recent transactions order
    assert len(data["recent_transactions"]) == 3
    assert data["recent_transactions"][0]["id"] == tx3.id


def test_dashboard_company_isolation(client: TestClient, db_session):
    # Company A
    comp_a = Company(name="Company A", country="US", base_currency="USD")
    # Company B
    comp_b = Company(name="Company B", country="US", base_currency="USD")
    db_session.add_all([comp_a, comp_b])
    db_session.commit()

    bank_a = BankAccount(company_id=comp_a.id, bank_name="Bank A", account_name="A Acc", account_number="1111", currency="USD")
    bank_b = BankAccount(company_id=comp_b.id, bank_name="Bank B", account_name="B Acc", account_number="2222", currency="USD")
    db_session.add_all([bank_a, bank_b])
    db_session.commit()

    # TX for Company A
    tx_a = BankTransaction(
        company_id=comp_a.id,
        bank_account_id=bank_a.id,
        transaction_date=date(2026, 10, 1),
        original_description="Tx for A",
        amount=Decimal("500.00"),
        direction=Direction.IN,
    )
    # TX for Company B
    tx_b = BankTransaction(
        company_id=comp_b.id,
        bank_account_id=bank_b.id,
        transaction_date=date(2026, 10, 1),
        original_description="Tx for B",
        amount=Decimal("999.00"),
        direction=Direction.IN,
    )
    db_session.add_all([tx_a, tx_b])
    db_session.commit()

    # Query Company A dashboard
    res_a = client.get(f"/api/v1/dashboard/summary?company_id={comp_a.id}&start_date=2026-10-01&end_date=2026-10-31").json()
    assert res_a["overview"]["total_transactions"] == 1
    assert res_a["overview"]["money_in"] == "500.00"

    # Cross-company bank account rejection
    cross_res = client.get(f"/api/v1/dashboard/summary?company_id={comp_a.id}&start_date=2026-10-01&end_date=2026-10-31&bank_account_id={bank_b.id}")
    assert cross_res.status_code == 400
    assert "does not belong to company" in cross_res.json()["message"]


def test_dashboard_invalid_date_range(client: TestClient):
    comp = client.post("/api/v1/companies", json={"name": "Date Test Corp", "country": "US", "base_currency": "USD"}).json()
    res = client.get(f"/api/v1/dashboard/summary?company_id={comp['id']}&start_date=2026-10-31&end_date=2026-10-01")
    assert res.status_code == 422
    assert "start_date cannot be later than end_date" in res.json()["message"]
