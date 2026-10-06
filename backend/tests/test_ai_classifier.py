from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock, patch
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient

from app.core.enums import Direction, TransactionStatus, DuplicateStatus, ClassificationSource, ReviewStatus, AccountType, COAStatus, RuleMatchType
from app.models.company import Company
from app.models.bank_account import BankAccount
from app.models.bank_transaction import BankTransaction
from app.models.chart_of_account import ChartOfAccount
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.transaction_rule import TransactionRule
from app.models.journal_entry import JournalEntry
from app.services.ai_classifier import AIClassifier, GeminiClassificationResult, is_risky_or_ambiguous
from app.services.classification_pipeline import ClassificationPipeline


def create_fixture_data(db_session: Session):
    """Helper to populate company, bank account, and standard COA."""
    company = Company(name="Test FinTech Ltd", country="Sri Lanka", base_currency="LKR")
    db_session.add(company)
    db_session.flush()

    bank_account = BankAccount(
        company_id=company.id,
        account_name="Corporate Checking",
        bank_name="Commercial Bank",
        account_number="1234567890",
        currency="LKR",
    )
    db_session.add(bank_account)
    db_session.flush()

    coa_ar = ChartOfAccount(
        company_id=company.id,
        account_code="1200",
        account_name="Accounts Receivable",
        account_type=AccountType.ASSET,
        status=COAStatus.ACTIVE,
        is_active=True,
    )
    coa_hosting = ChartOfAccount(
        company_id=company.id,
        account_code="6700",
        account_name="Cloud Hosting",
        account_type=AccountType.EXPENSE,
        status=COAStatus.ACTIVE,
        is_active=True,
    )
    coa_director = ChartOfAccount(
        company_id=company.id,
        account_code="3200",
        account_name="Director Current Account",
        account_type=AccountType.EQUITY,
        status=COAStatus.ACTIVE,
        is_active=True,
    )
    db_session.add_all([coa_ar, coa_hosting, coa_director])
    db_session.flush()

    return company, bank_account, coa_hosting, coa_director


def test_gemini_schema_validation():
    """Verify GeminiClassificationResult Pydantic schema validation."""
    valid_json = '''{
        "classification": "CLOUD_HOSTING",
        "normalized_merchant": "Amazon Web Services",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": "6700",
        "confidence": 95,
        "requires_review": false,
        "reason": "AWS cloud infrastructure charge."
    }'''
    res = GeminiClassificationResult.model_validate_json(valid_json)
    assert res.classification == "CLOUD_HOSTING"
    assert res.suggested_coa_code == "6700"
    assert res.confidence == 95
    assert res.requires_review is False

    # Out of range confidence should fail
    with pytest.raises(Exception):
        GeminiClassificationResult(
            classification="EXPENSE",
            confidence=150,  # ge=0, le=100
            requires_review=False,
            reason="Invalid",
        )


def test_ai_status_endpoint(client: TestClient):
    """Verify GET /api/v1/ai/status returns safe information without exposing keys."""
    response = client.get("/api/v1/ai/status")
    assert response.status_code == 200
    data = response.json()
    assert data["provider"] == "Gemini"
    assert "model" in data
    assert "configured" in data
    assert "api_key" not in data
    assert "GEMINI_API_KEY" not in data


def test_valid_high_confidence_classification(db_session: Session):
    """Test valid high-confidence AI classification automatically auto-classifies."""
    company, bank_account, coa_hosting, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 1),
        original_description="AWS EMEA Cloud Services",
        amount=Decimal("15000.00"),
        debit_amount=Decimal("15000.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "CLOUD_HOSTING",
        "normalized_merchant": "Amazon Web Services",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": "6700",
        "confidence": 95,
        "requires_review": false,
        "reason": "Description matches AWS hosting expenses."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    assert res["status"] == TransactionStatus.AUTO_CLASSIFIED.value
    assert res["source"] == ClassificationSource.AI.value
    assert res["classification"] == "CLOUD_HOSTING"
    assert res["suggested_account_id"] == coa_hosting.id
    assert res["confidence"] == 0.95
    assert res["requires_review"] is False

    # Review queue should NOT have a pending item
    rq = db_session.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id))
    assert rq is None


def test_medium_confidence_creates_review_queue(db_session: Session):
    """Medium confidence (70-89%) must be flagged for human review."""
    company, bank_account, coa_hosting, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 2),
        original_description="AMZN WEB SVCS",
        amount=Decimal("4500.00"),
        debit_amount=Decimal("4500.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "CLOUD_HOSTING",
        "normalized_merchant": "Amazon",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": "6700",
        "confidence": 78,
        "requires_review": true,
        "reason": "Probable Amazon Web Services charge, but truncated text."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    assert res["status"] == TransactionStatus.NEEDS_REVIEW.value
    assert res["requires_review"] is True

    # Review queue record created
    rq = db_session.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id))
    assert rq is not None
    assert rq.status == ReviewStatus.PENDING


def test_low_confidence_classification(db_session: Session):
    """Low confidence (<70%) must be flagged for human review."""
    company, bank_account, _, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 3),
        original_description="MISC TXN 992831",
        amount=Decimal("2000.00"),
        debit_amount=Decimal("2000.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "UNCATEGORIZED",
        "normalized_merchant": null,
        "contact_type": null,
        "suggested_coa_code": null,
        "confidence": 30,
        "requires_review": true,
        "reason": "Description is completely ambiguous."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    assert res["status"] == TransactionStatus.NEEDS_REVIEW.value
    assert res["requires_review"] is True


def test_invalid_json_fallback_handling(db_session: Session):
    """Malformed or invalid JSON from model should not crash the pipeline."""
    company, bank_account, _, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 4),
        original_description="RAW BROKEN OUTPUT",
        amount=Decimal("1200.00"),
        debit_amount=Decimal("1200.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = "NOT JSON AT ALL"
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    assert res["status"] == TransactionStatus.NEEDS_REVIEW.value
    assert res["requires_review"] is True
    assert "UNCLASSIFIED" in res["classification"]


def test_gemini_suggests_nonexistent_coa(db_session: Session):
    """Gemini suggesting an unapproved/invented COA code must be rejected by backend."""
    company, bank_account, _, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 5),
        original_description="Unusual service fee",
        amount=Decimal("800.00"),
        debit_amount=Decimal("800.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    # Code 9999 does not exist in chart of accounts
    mock_response.text = '''{
        "classification": "INVENTED_CATEGORY",
        "normalized_merchant": "Unknown Corp",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": "9999",
        "confidence": 92,
        "requires_review": false,
        "reason": "Model hallucinated nonexistent account code 9999."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    # Because COA was discarded, suggested_account_id is None, forcing review
    assert res["suggested_account_id"] is None
    assert res["requires_review"] is True
    assert res["status"] == TransactionStatus.NEEDS_REVIEW.value


def test_ambiguous_transfer_forced_review_safety(db_session: Session):
    """High confidence on risky/ambiguous categories (e.g. DIRECTOR_FUNDS) must force review."""
    company, bank_account, _, coa_director = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 6),
        original_description="VSRTFR-dilan",
        amount=Decimal("250000.00"),
        debit_amount=Decimal("0.00"),
        credit_amount=Decimal("250000.00"),
        direction=Direction.IN,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "DIRECTOR_FUNDS",
        "normalized_merchant": null,
        "contact_type": "DIRECTOR",
        "suggested_coa_code": "3200",
        "confidence": 95,
        "requires_review": false,
        "reason": "Likely director funds injection."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    # Even though model confidence is 95, DIRECTOR_FUNDS is a risky category, forcing review!
    assert res["requires_review"] is True
    assert res["status"] == TransactionStatus.NEEDS_REVIEW.value


def test_raw_data_immutability(db_session: Session):
    """Verify that raw bank transaction attributes are completely unchanged after AI classification."""
    company, bank_account, _, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 7),
        original_description="ORIGINAL RAW UNTOUCHED NARRATIVE",
        amount=Decimal("777.50"),
        debit_amount=Decimal("777.50"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        balance=Decimal("12345.67"),
        currency="LKR",
        transaction_reference="REF-IMMUTABLE-01",
        cheque_number="CHQ-999",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "OFFICE_EXPENSE",
        "normalized_merchant": "Office Mart",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": null,
        "confidence": 92,
        "requires_review": false,
        "reason": "Office supplies."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        ClassificationPipeline.classify_transaction(db_session, tx)

    db_session.refresh(tx)
    assert tx.transaction_date == date(2026, 3, 7)
    assert tx.original_description == "ORIGINAL RAW UNTOUCHED NARRATIVE"
    assert tx.amount == Decimal("777.50")
    assert tx.debit_amount == Decimal("777.50")
    assert tx.credit_amount == Decimal("0.00")
    assert tx.direction == Direction.OUT
    assert tx.balance == Decimal("12345.67")
    assert tx.currency == "LKR"
    assert tx.transaction_reference == "REF-IMMUTABLE-01"
    assert tx.cheque_number == "CHQ-999"


def test_pipeline_hierarchy_deterministic_first(db_session: Session):
    """Deterministic rules must take precedence over AI fallback (Gemini never called)."""
    company, bank_account, coa_hosting, _ = create_fixture_data(db_session)

    # Create a deterministic rule
    rule = TransactionRule(
        company_id=company.id,
        rule_name="Google Cloud Hosting Rule",
        match_type=RuleMatchType.CONTAINS,
        match_pattern="GOOGLE CLOUD",
        direction=Direction.OUT,
        merchant_name="Google Cloud",
        classification_type="CLOUD_HOSTING",
        account_id=coa_hosting.id,
        confidence=Decimal("1.0000"),
        auto_apply=True,
        is_active=True,
        priority=10,
    )
    db_session.add(rule)
    db_session.commit()

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 8),
        original_description="GOOGLE CLOUD INFRASTRUCTURE",
        amount=Decimal("32000.00"),
        debit_amount=Decimal("32000.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        res = ClassificationPipeline.classify_transaction(db_session, tx)

    # Matched by RULE
    assert res["source"] == ClassificationSource.RULE.value
    assert res["status"] == TransactionStatus.AUTO_CLASSIFIED.value
    assert res["suggested_account_id"] == coa_hosting.id

    # Gemini client was NEVER called!
    mock_client.models.generate_content.assert_not_called()


def test_no_journal_entry_created_by_ai(db_session: Session):
    """AI classification must never create journal entries."""
    company, bank_account, coa_hosting, _ = create_fixture_data(db_session)

    tx = BankTransaction(
        company_id=company.id,
        bank_account_id=bank_account.id,
        transaction_date=date(2026, 3, 9),
        original_description="AWS EMEA",
        amount=Decimal("10000.00"),
        debit_amount=Decimal("10000.00"),
        credit_amount=Decimal("0.00"),
        direction=Direction.OUT,
        currency="LKR",
        processing_status=TransactionStatus.NEW,
    )
    db_session.add(tx)
    db_session.commit()

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = '''{
        "classification": "CLOUD_HOSTING",
        "normalized_merchant": "Amazon Web Services",
        "contact_type": "SUPPLIER",
        "suggested_coa_code": "6700",
        "confidence": 98,
        "requires_review": false,
        "reason": "AWS cloud bill."
    }'''
    mock_client.models.generate_content.return_value = mock_response

    with patch.object(AIClassifier, "get_client", return_value=mock_client):
        ClassificationPipeline.classify_transaction(db_session, tx)

    # Verify no JournalEntry created
    journals = db_session.scalars(select(JournalEntry)).all()
    assert len(journals) == 0
