import os
from datetime import date
from decimal import Decimal
from fastapi.testclient import TestClient

from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.core.enums import Direction
from app.services.statement_parser.parser_factory import ParserFactory
from app.services.statement_parser.banks.commercial_bank import CommercialBankPdfParser

FIXTURE_PATH = os.path.join(
    os.path.dirname(__file__), "fixtures", "statements", "Fullstatement_202610021243.pdf"
)


def test_commercial_bank_pdf_unit_parser():
    assert os.path.exists(FIXTURE_PATH), f"Fixture file not found: {FIXTURE_PATH}"

    with open(FIXTURE_PATH, "rb") as f:
        file_bytes = f.read()

    # 1. Test detector / can_parse
    assert CommercialBankPdfParser.can_parse(file_bytes) is True

    # 2. Test ParserFactory delegation
    parser = ParserFactory.get_parser("pdf")
    parsed_statement = parser.parse(file_bytes)

    # 3. Verify Metadata
    assert parsed_statement.statement_account_number == "009210006580"
    assert parsed_statement.statement_start_date == date(2025, 4, 1)
    assert parsed_statement.statement_end_date == date(2025, 4, 30)
    assert parsed_statement.opening_balance == Decimal("463214.35")
    assert parsed_statement.closing_balance == Decimal("227170.70")

    # 4. Verify Totals and Reconciliation
    assert len(parsed_statement.transactions) == 42
    assert parsed_statement.total_credit == Decimal("761583.35")
    assert parsed_statement.total_debit == Decimal("997627.00")
    diff = (parsed_statement.opening_balance + parsed_statement.total_credit - parsed_statement.total_debit) - parsed_statement.closing_balance
    assert diff == Decimal("0.00")

    # 5. Verify Specific Transactions
    txns = parsed_statement.transactions

    # Row 1 (Index 0)
    r1 = txns[0]
    assert r1.transaction_date == date(2025, 4, 1)
    assert r1.direction == Direction.OUT
    assert r1.amount == Decimal("98450.00")
    assert r1.debit_amount == Decimal("98450.00")
    assert r1.credit_amount == Decimal("0.00")
    assert r1.balance == Decimal("364764.35")
    assert "reshanti salary march" in r1.original_description

    # Row 2 (Index 1)
    r2 = txns[1]
    assert r2.transaction_date == date(2025, 4, 1)
    assert r2.direction == Direction.IN
    assert r2.amount == Decimal("91512.72")
    assert r2.debit_amount == Decimal("0.00")
    assert r2.credit_amount == Decimal("91512.72")
    assert r2.balance == Decimal("456277.07")
    assert "ERM1279007695" in r2.original_description

    # Row 3 (Index 2)
    r3 = txns[2]
    assert r3.transaction_date == date(2025, 4, 1)
    assert r3.direction == Direction.IN
    assert r3.amount == Decimal("250000.00")
    assert r3.balance == Decimal("706277.07")
    assert "VSRTFR-dilan" in r3.original_description

    # Row 4 (Index 3)
    r4 = txns[3]
    assert r4.transaction_date == date(2025, 4, 1)
    assert r4.direction == Direction.OUT
    assert r4.amount == Decimal("226880.00")
    assert r4.balance == Decimal("479397.07")
    assert "Freelancer app Dev" in r4.original_description

    # Row 42 (Index 41)
    r42 = txns[41]
    assert r42.transaction_date == date(2025, 4, 30)
    assert r42.direction == Direction.IN
    assert r42.amount == Decimal("1934.00")
    assert r42.debit_amount == Decimal("0.00")
    assert r42.credit_amount == Decimal("1934.00")
    assert r42.balance == Decimal("227170.70")
    assert "PAYHERE_FT250430193238961" in r42.original_description


def test_commercial_bank_pdf_upload_api_and_db_persistence(client: TestClient, db_session):
    assert os.path.exists(FIXTURE_PATH), f"Fixture file not found: {FIXTURE_PATH}"

    # Setup Company and Bank Account matching the statement account number
    comp = Company(name="Commercial Bank Test Corp", country="LK", base_currency="LKR")
    db_session.add(comp)
    db_session.commit()
    db_session.refresh(comp)

    bank = BankAccount(
        company_id=comp.id,
        bank_name="Commercial Bank of Ceylon",
        account_name="Primary Operating Account",
        account_number="009210006580",
        currency="LKR",
        opening_balance=Decimal("463214.35"),
        is_active=True,
    )
    db_session.add(bank)
    db_session.commit()
    db_session.refresh(bank)

    # Upload PDF via API
    with open(FIXTURE_PATH, "rb") as f:
        file_bytes = f.read()

    files = {
        "file": ("Fullstatement_202610021243.pdf", file_bytes, "application/pdf")
    }
    data = {
        "company_id": comp.id,
        "bank_account_id": bank.id,
        "check_duplicates": "true",
        "validate_running_balance": "true",
        "start_classification": "false",
    }

    res = client.post("/api/v1/statement-imports/upload", data=data, files=files)
    assert res.status_code == 201, f"Upload failed: {res.text}"
    resp_data = res.json()
    assert resp_data["success"] is True
    assert resp_data["transaction_count"] == 42
    assert Decimal(str(resp_data["total_credit"])) == Decimal("761583.35")
    assert Decimal(str(resp_data["total_debit"])) == Decimal("997627.00")

    # Verify all 42 transactions committed to DB
    import_id = resp_data["import_id"]
    saved_txns = (
        db_session.query(BankTransaction)
        .filter(BankTransaction.statement_import_id == import_id)
        .order_by(BankTransaction.source_row_number.asc())
        .all()
    )
    assert len(saved_txns) == 42

    # Check first and last transactions in DB
    first_txn = saved_txns[0]
    assert first_txn.transaction_date == date(2025, 4, 1)
    assert first_txn.amount == Decimal("98450.00")
    assert first_txn.direction == Direction.OUT
    assert "reshanti salary march" in first_txn.original_description

    last_txn = saved_txns[41]
    assert last_txn.transaction_date == date(2025, 4, 30)
    assert last_txn.amount == Decimal("1934.00")
    assert last_txn.direction == Direction.IN
    assert "PAYHERE_FT250430193238961" in last_txn.original_description
