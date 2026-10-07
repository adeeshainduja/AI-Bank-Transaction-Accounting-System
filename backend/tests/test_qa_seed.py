import pytest
from decimal import Decimal
from sqlalchemy import select, func
from app.core.database import SessionLocal
from app.models.company import Company
from app.models.user import User
from app.models.bank_account import BankAccount
from app.models.chart_of_account import ChartOfAccount
from app.models.contact import Contact
from app.models.transaction_rule import TransactionRule
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.company_module_access import CompanyModuleAccess
from app.models.user_permission_override import UserPermissionOverride
from app.models.permission import Permission
from app.models.role import Role
from app.services.permission_service import PermissionService


@pytest.fixture(scope="module")
def mysql_session():
    """Provides a session connected to the active MySQL QA database."""
    session = SessionLocal()
    yield session
    session.close()


def test_qa_companies_created(mysql_session):
    """Verify the 3 QA companies exist with expected active states."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    beta = mysql_session.scalar(select(Company).where(Company.name == "QA Beta Services Pvt Ltd"))
    suspended = mysql_session.scalar(select(Company).where(Company.name == "QA Suspended Company"))

    assert alpha is not None, "QA Alpha must exist"
    assert alpha.is_active is True
    assert alpha.base_currency == "LKR"

    assert beta is not None, "QA Beta must exist"
    assert beta.is_active is True

    assert suspended is not None, "QA Suspended must exist"
    assert suspended.is_active is False


def test_super_admin_preserved(mysql_session):
    """Verify the original Super Admin account was preserved and untouched."""
    admin = mysql_session.scalar(select(User).where(User.email == "admin@1234.com"))
    assert admin is not None
    assert admin.is_super_admin is True


def test_company_module_entitlements(mysql_session):
    """Verify Company Module Access controls between Alpha and Beta."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    beta = mysql_session.scalar(select(Company).where(Company.name == "QA Beta Services Pvt Ltd"))

    alpha_modules = mysql_session.scalars(
        select(CompanyModuleAccess).where(CompanyModuleAccess.company_id == alpha.id, CompanyModuleAccess.enabled == True)
    ).all()
    alpha_keys = {m.module_key for m in alpha_modules}
    assert len(alpha_keys) == 13
    assert "classification_rules" in alpha_keys
    assert "chart_of_accounts" in alpha_keys
    assert "audit_log" in alpha_keys
    assert "settings" in alpha_keys

    beta_modules = mysql_session.scalars(
        select(CompanyModuleAccess).where(CompanyModuleAccess.company_id == beta.id, CompanyModuleAccess.enabled == True)
    ).all()
    beta_keys = {m.module_key for m in beta_modules}
    assert beta_keys == {"dashboard", "bank_accounts", "statement_imports", "transactions", "review_queue"}

    # Disabled modules in Beta
    disabled_beta = mysql_session.scalars(
        select(CompanyModuleAccess).where(CompanyModuleAccess.company_id == beta.id, CompanyModuleAccess.enabled == False)
    ).all()
    disabled_beta_keys = {m.module_key for m in disabled_beta}
    assert "classification_rules" in disabled_beta_keys
    assert "chart_of_accounts" in disabled_beta_keys
    assert "settings" in disabled_beta_keys



def test_qa_users_and_permission_overrides(mysql_session):
    """Verify 7 QA users, their roles, and explicit permission overrides."""
    users = mysql_session.scalars(select(User).where(User.email.like("%@example.test"))).all()
    assert len(users) == 7

    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))

    # Test Reviewer overrides
    reviewer = mysql_session.scalar(select(User).where(User.email == "qa.reviewer.alpha@example.test"))
    assert reviewer is not None
    effective_rev = PermissionService.get_effective_permissions(mysql_session, reviewer, alpha.id)
    assert "reviews.view" in effective_rev
    assert "reviews.resolve" in effective_rev
    assert "transactions.export" not in effective_rev
    assert "rules.update" not in effective_rev
    assert "coa.update" not in effective_rev
    assert "users.manage" not in effective_rev

    # Test Accountant overrides
    accountant = mysql_session.scalar(select(User).where(User.email == "qa.accountant.alpha@example.test"))
    assert accountant is not None
    effective_acc = PermissionService.get_effective_permissions(mysql_session, accountant, alpha.id)
    assert "transactions.view" in effective_acc
    assert "transactions.confirm_classification" in effective_acc
    assert "coa.view" in effective_acc
    assert "coa.update" in effective_acc
    assert "journals.create_draft" in effective_acc
    assert "journals.post" not in effective_acc

    # Test Read Only
    readonly = mysql_session.scalar(select(User).where(User.email == "qa.readonly.alpha@example.test"))
    assert readonly is not None
    effective_ro = PermissionService.get_effective_permissions(mysql_session, readonly, alpha.id)
    for perm in effective_ro:
        assert not perm.endswith(".create")
        assert not perm.endswith(".update")
        assert not perm.endswith(".delete")
        assert not perm.endswith(".resolve")


def test_chart_of_accounts_hierarchy(mysql_session):
    """Verify Chart of Accounts hierarchy and parent-child linkages."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    accounts = mysql_session.scalars(select(ChartOfAccount).where(ChartOfAccount.company_id == alpha.id)).all()
    assert len(accounts) == 36

    code_map = {a.account_code: a for a in accounts}
    assert code_map["1101"].parent_account_id == code_map["1100"].id
    assert code_map["1102"].parent_account_id == code_map["1100"].id
    assert code_map["1103"].parent_account_id == code_map["1100"].id
    assert code_map["1100"].parent_account_id == code_map["1000"].id
    assert code_map["6410"].parent_account_id == code_map["6400"].id
    assert code_map["6400"].parent_account_id == code_map["6000"].id


def test_bank_accounts(mysql_session):
    """Verify 4 synthetic bank accounts with Decimal balances."""
    accounts = mysql_session.scalars(select(BankAccount).where(BankAccount.account_number.like("QA-%"))).all()
    assert len(accounts) == 4

    alpha_com = next(a for a in accounts if a.account_number == "QA-COM-0001")
    assert alpha_com.opening_balance == Decimal("100000.00")
    assert alpha_com.currency == "LKR"


def test_statement_reconciliation_math(mysql_session):
    """Verify mathematical precision of statement reconciliation and variance."""
    # Reconciled import: Opening + Credits - Debits == Closing
    clean_imp = mysql_session.scalar(select(BankStatementImport).where(BankStatementImport.file_name == "QA_CLEAN_OCT_2026.csv"))
    assert clean_imp is not None
    assert clean_imp.import_status == "RECONCILED"
    expected_closing = clean_imp.opening_balance + clean_imp.total_credit - clean_imp.total_debit
    assert clean_imp.closing_balance == expected_closing

    # Reconciliation error import: exact variance 100.00
    err_imp = mysql_session.scalar(select(BankStatementImport).where(BankStatementImport.file_name == "QA_RECONCILIATION_ERROR.csv"))
    assert err_imp is not None
    assert err_imp.import_status == "RECONCILIATION_ERROR"
    calculated = err_imp.opening_balance + err_imp.total_credit - err_imp.total_debit
    variance = abs(err_imp.closing_balance - calculated)
    assert variance == Decimal("100.00")


def test_review_queue_counts(mysql_session):
    """Verify deterministic Review Queue counts for QA Alpha."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    
    pending_count = mysql_session.scalar(
        select(func.count(TransactionReviewQueue.id)).where(
            TransactionReviewQueue.status == "PENDING",
            TransactionReviewQueue.bank_transaction_id.in_(
                select(BankTransaction.id).where(BankTransaction.company_id == alpha.id)
            )
        )
    )
    assert pending_count == 12

    resolved_count = mysql_session.scalar(
        select(func.count(TransactionReviewQueue.id)).where(
            TransactionReviewQueue.status == "RESOLVED",
            TransactionReviewQueue.bank_transaction_id.in_(
                select(BankTransaction.id).where(BankTransaction.company_id == alpha.id)
            )
        )
    )
    assert resolved_count == 3


def test_confidence_boundaries_and_duplicates(mysql_session):
    """Verify transactions exist across confidence boundaries and duplicate test cases."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    classifications = mysql_session.scalars(
        select(TransactionClassification).where(TransactionClassification.company_id == alpha.id)
    ).all()

    confidences = {round(float(c.ai_confidence) * 100) for c in classifications if c.ai_confidence is not None}
    for boundary in [100, 98, 97, 95, 90, 89, 85, 70, 69, 50, 25, 20]:
        assert boundary in confidences, f"Missing confidence boundary: {boundary} in {confidences}"

    # Matched internal transfer
    txs = mysql_session.scalars(select(BankTransaction).where(BankTransaction.company_id == alpha.id)).all()
    transfers = [t for t in txs if t.transaction_reference == "QA-XFER-001"]
    assert len(transfers) == 2
    out_xfer = next(t for t in transfers if t.direction == "OUT")
    in_xfer = next(t for t in transfers if t.direction == "IN")
    assert out_xfer.amount == Decimal("14500.00")
    assert in_xfer.amount == Decimal("14500.00")

    # Duplicate cases
    possible_dups = [t for t in txs if t.duplicate_status == "POSSIBLE_DUPLICATE"]
    assert len(possible_dups) >= 1

    confirmed_dups = [t for t in txs if t.duplicate_status == "CONFIRMED_DUPLICATE"]
    assert len(confirmed_dups) >= 1



def test_company_data_isolation(mysql_session):
    """Verify Alpha and Beta transactions and bank accounts do not leak across companies."""
    alpha = mysql_session.scalar(select(Company).where(Company.name == "QA Alpha Technologies Pvt Ltd"))
    beta = mysql_session.scalar(select(Company).where(Company.name == "QA Beta Services Pvt Ltd"))

    alpha_tx_ids = set(mysql_session.scalars(select(BankTransaction.id).where(BankTransaction.company_id == alpha.id)).all())
    beta_tx_ids = set(mysql_session.scalars(select(BankTransaction.id).where(BankTransaction.company_id == beta.id)).all())

    # Disjoint transaction IDs
    assert alpha_tx_ids.isdisjoint(beta_tx_ids)
    assert len(beta_tx_ids) == 10
    assert len(alpha_tx_ids) >= 80
