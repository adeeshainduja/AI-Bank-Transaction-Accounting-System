import pytest
from datetime import date
from decimal import Decimal
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.chart_of_account import ChartOfAccount
from app.models.contact import Contact
from app.core.enums import Direction, TransactionStatus, DuplicateStatus, AccountType, ContactType, ReviewStatus, ClassificationSource


@pytest.fixture
def transaction_test_data(db_session: Session):
    # Create company
    comp = Company(name="Test Transactions Corp", base_currency="LKR")
    db_session.add(comp)
    db_session.flush()

    # Create bank account
    bank = BankAccount(
        company_id=comp.id,
        bank_name="Test Commercial Bank",
        account_number="009210006580",
        account_name="Operations Account",
        currency="LKR",
        opening_balance=Decimal("10000.00"),
    )
    db_session.add(bank)
    db_session.flush()

    # Create chart of accounts
    coa = ChartOfAccount(
        company_id=comp.id,
        account_code="6010",
        account_name="Cloud Hosting",
        account_type=AccountType.EXPENSE,
    )
    db_session.add(coa)

    coa2 = ChartOfAccount(
        company_id=comp.id,
        account_code="4000",
        account_name="Gateway Settlement",
        account_type=AccountType.INCOME,
    )
    db_session.add(coa2)
    db_session.flush()

    # Create contact
    contact = Contact(
        company_id=comp.id,
        name="Amazon Web Services",
        type=ContactType.SUPPLIER,
    )
    db_session.add(contact)
    db_session.flush()

    # Create 3 transactions
    # Tx 1: Auto classified, OUT
    tx1 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 5),
        original_description="AWS EMEA 937291 cloud bill",
        transaction_reference="937291",
        debit_amount=Decimal("12500.00"),
        credit_amount=Decimal("0.00"),
        amount=Decimal("12500.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.AUTO_CLASSIFIED,
    )
    db_session.add(tx1)
    db_session.flush()

    clf1 = TransactionClassification(
        bank_transaction_id=tx1.id,
        company_id=comp.id,
        merchant_name="Amazon Web Services",
        transaction_purpose="Cloud Hosting",
        classification_type="Cloud Hosting",
        suggested_account_id=coa.id,
        counterparty_id=contact.id,
        counterparty_type=ContactType.SUPPLIER,
        ai_confidence=Decimal("0.9700"),
        classification_source=ClassificationSource.AI,
        requires_review=False,
        user_confirmed=False,
    )
    db_session.add(clf1)

    # Tx 2: Needs review, IN
    tx2 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 4),
        original_description="ERM1279007695 WIRE INWARD",
        transaction_reference="ERM12790076",
        debit_amount=Decimal("0.00"),
        credit_amount=Decimal("91512.72"),
        amount=Decimal("91512.72"),
        direction=Direction.IN,
        currency="LKR",
        processing_status=TransactionStatus.NEEDS_REVIEW,
    )
    db_session.add(tx2)
    db_session.flush()

    rv2 = TransactionReviewQueue(
        bank_transaction_id=tx2.id,
        suggested_classification="Unclassified",
        confidence=Decimal("0.2200"),
        question="Review required for incoming wire source.",
        status=ReviewStatus.PENDING,
    )
    db_session.add(rv2)

    # Tx 3: Confirmed, OUT
    tx3 = BankTransaction(
        company_id=comp.id,
        bank_account_id=bank.id,
        transaction_date=date(2026, 10, 1),
        original_description="Reshanthi salary march",
        transaction_reference="0024726117",
        debit_amount=Decimal("98450.00"),
        credit_amount=Decimal("0.00"),
        amount=Decimal("98450.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.CONFIRMED,
    )
    db_session.add(tx3)
    db_session.flush()

    clf3 = TransactionClassification(
        bank_transaction_id=tx3.id,
        company_id=comp.id,
        merchant_name="Reshanthi Silva",
        transaction_purpose="Payroll / Salary",
        classification_type="Payroll / Salary",
        ai_confidence=Decimal("0.9800"),
        classification_source=ClassificationSource.USER,
        user_confirmed=True,
    )
    db_session.add(clf3)
    db_session.commit()

    return {
        "company": comp,
        "bank": bank,
        "coa": coa,
        "contact": contact,
        "tx1": tx1,
        "tx2": tx2,
        "tx3": tx3,
    }


def test_transactions_summary_endpoint(client: TestClient, transaction_test_data):
    company_id = transaction_test_data["company"].id
    res = client.get(f"/api/v1/transactions/summary?company_id={company_id}")
    assert res.status_code == 200
    data = res.json()
    assert data["total_transactions"] == 3
    assert data["auto_classified"] == 1
    assert data["needs_review"] == 1
    assert data["user_confirmed"] == 1
    assert Decimal(data["total_inflow"]) == Decimal("91512.72")
    assert Decimal(data["total_outflow"]) == Decimal("110950.00")


def test_transactions_list_and_filter(client: TestClient, transaction_test_data):
    company_id = transaction_test_data["company"].id

    # List all
    res = client.get(f"/api/v1/transactions?company_id={company_id}")
    assert res.status_code == 200
    data = res.json()
    assert data["total"] == 3
    assert len(data["items"]) == 3

    # Filter direction IN
    res_in = client.get(f"/api/v1/transactions?company_id={company_id}&direction=IN")
    assert res_in.status_code == 200
    assert res_in.json()["total"] == 1
    assert res_in.json()["items"][0]["flow"] == "IN"

    # Filter status review
    res_rev = client.get(f"/api/v1/transactions?company_id={company_id}&status=review")
    assert res_rev.status_code == 200
    assert res_rev.json()["total"] == 1
    assert res_rev.json()["items"][0]["id"] == transaction_test_data["tx2"].id

    # Search term
    res_search = client.get(f"/api/v1/transactions?company_id={company_id}&search=AWS")
    assert res_search.status_code == 200
    assert res_search.json()["total"] == 1
    assert "AWS" in res_search.json()["items"][0]["original_description"]


def test_transaction_detail_and_confirm_classification(client: TestClient, transaction_test_data):
    tx2_id = transaction_test_data["tx2"].id
    company_id = transaction_test_data["company"].id
    coa_id = transaction_test_data["coa"].id
    contact_id = transaction_test_data["contact"].id

    # 1. Get detail
    res_det = client.get(f"/api/v1/transactions/{tx2_id}/detail")
    assert res_det.status_code == 200
    det = res_det.json()
    assert det["id"] == tx2_id
    assert det["flow"] == "IN"
    assert det["confidence"] == 22.0

    # 2. Confirm classification
    payload = {
        "contact_id": contact_id,
        "suggested_account_id": coa_id,
        "classification_type": "Cloud Hosting",
        "audit_memo": "Wire identified for cloud infrastructure credit",
    }
    res_conf = client.post(f"/api/v1/transactions/{tx2_id}/confirm-classification", json=payload)
    assert res_conf.status_code == 200
    conf_data = res_conf.json()
    assert conf_data["user_confirmed"] is True
    assert conf_data["classification"] == "Cloud Hosting"
    assert conf_data["normalized_entity"] == "Amazon Web Services"

    # Verify summary updated
    res_sum = client.get(f"/api/v1/transactions/summary?company_id={company_id}")
    assert res_sum.status_code == 200
    sum_data = res_sum.json()
    assert sum_data["needs_review"] == 0
    assert sum_data["user_confirmed"] == 2


def test_transactions_export_csv(client: TestClient, transaction_test_data):
    company_id = transaction_test_data["company"].id
    res = client.get(f"/api/v1/transactions/export?company_id={company_id}")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    csv_text = res.text
    assert "Raw Bank Narrative" in csv_text
    assert "AWS EMEA 937291" in csv_text
