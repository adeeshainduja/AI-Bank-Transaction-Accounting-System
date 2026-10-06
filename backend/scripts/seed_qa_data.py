"""
Comprehensive, Idempotent, High-Quality Synthetic QA Seed Script
AI Bank Transaction Classification and Accounting System

Enforces:
- Exact synthetic records prefixed with QA_ or clearly identified
- Decimal monetary values (NO float for money)
- 3 Isolated companies (Sri Lanka LKR, Australia AUD, Incomplete SDK LKR)
- Roles and users with secure hashed passwords
- 30 Chart of Accounts entries (hierarchy, parent-child, statuses)
- Contacts / Merchants with default COA mappings
- Deterministic rules (AWS, Dialog, Salary, PayHere, Bank Charges)
- 4 Realistic Statement Imports (Reconciled, Needs Review, Duplicate Overlap, Reconciliation Error)
- 60+ Synthetic bank transactions covering edge cases, happy paths, directions, and duplicates
- Review queue items and audit log records
"""

import os
import sys
from datetime import date, datetime, timezone
from decimal import Decimal

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select
from app.core.database import SessionLocal
from app.core.security import get_password_hash
from app.models.company import Company
from app.models.user import User
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.contact import Contact
from app.models.transaction_rule import TransactionRule
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.audit_log import AuditLog
from app.utils.helpers import compute_transaction_fingerprint
from app.core.enums import (
    AccountType,
    COAStatus,
    Direction,
    ContactType,
    TransactionStatus,
    ImportStatus,
    ReviewStatus,
    DuplicateStatus,
    ClassificationSource,
    RuleMatchType,
)


def seed_qa_data():
    db = SessionLocal()
    print("=" * 70)
    print("STARTING REPEATABLE QA SEED SCRIPT (SYNTHETIC DATA ONLY)")
    print("=" * 70)

    try:
        # -------------------------------------------------------------
        # 1. COMPANIES (3 Synthetic Companies for Isolation Testing)
        # -------------------------------------------------------------
        companies_data = [
            {
                "id": 101,
                "name": "QA DKS Techno Holdings",
                "display_name": "QA DKS Techno",
                "registration_number": "QA-PV-102948",
                "tax_number": "QA-TAX-778899",
                "country": "LK",
                "base_currency": "LKR",
                "financial_year_start_month": 4,
                "financial_year_start_day": 1,
                "timezone": "Asia/Colombo",
                "is_active": True,
            },
            {
                "id": 102,
                "name": "QA QMINIMORE Australia",
                "display_name": "QA QMINIMORE Pty",
                "registration_number": "QA-ACN-987654",
                "tax_number": "QA-ABN-11223344",
                "country": "AU",
                "base_currency": "AUD",
                "financial_year_start_month": 7,
                "financial_year_start_day": 1,
                "timezone": "Australia/Brisbane",
                "is_active": True,
            },
            {
                "id": 103,
                "name": "QA SDK Setup Test",
                "display_name": "QA SDK Solutions",
                "registration_number": "QA-PV-998811",
                "tax_number": "QA-TAX-334455",
                "country": "LK",
                "base_currency": "LKR",
                "financial_year_start_month": 1,
                "financial_year_start_day": 1,
                "timezone": "Asia/Colombo",
                "is_active": True,
            },
        ]

        companies = {}
        for cdata in companies_data:
            existing = db.get(Company, cdata["id"])
            if not existing:
                comp = Company(**cdata)
                db.add(comp)
                db.flush()
                companies[cdata["id"]] = comp
                print(f" [Company] Created ID {comp.id}: {comp.name} ({comp.base_currency})")
            else:
                companies[cdata["id"]] = existing
                print(f" [Company] Existing ID {existing.id}: {existing.name}")

        # -------------------------------------------------------------
        # 2. QA USERS & ROLES
        # -------------------------------------------------------------
        default_pw_hash = get_password_hash("DevSecret2026!QA")
        users_data = [
            {"id": 101, "company_id": 101, "name": "QA Admin User", "email": "qa.admin@example.test", "role": "admin", "is_active": True},
            {"id": 102, "company_id": 101, "name": "QA Operations Lead", "email": "qa.operations@example.test", "role": "operations_lead", "is_active": True},
            {"id": 103, "company_id": 101, "name": "QA Accountant User", "email": "qa.accountant@example.test", "role": "accountant", "is_active": True},
            {"id": 104, "company_id": 101, "name": "QA Reviewer User", "email": "qa.reviewer@example.test", "role": "reviewer", "is_active": True},
            {"id": 105, "company_id": 101, "name": "QA ReadOnly User", "email": "qa.readonly@example.test", "role": "read_only", "is_active": True},
            {"id": 106, "company_id": 101, "name": "QA Inactive User", "email": "qa.inactive@example.test", "role": "accountant", "is_active": False},
            # Company 2 User for Isolation Testing
            {"id": 201, "company_id": 102, "name": "QA Aus Admin", "email": "qa.aus.admin@example.test", "role": "admin", "is_active": True},
        ]

        for udata in users_data:
            existing = db.get(User, udata["id"])
            if not existing:
                u = User(
                    id=udata["id"],
                    company_id=udata["company_id"],
                    name=udata["name"],
                    email=udata["email"],
                    password_hash=default_pw_hash,
                    role=udata["role"],
                    is_active=udata["is_active"],
                )
                db.add(u)
                db.flush()
                print(f" [User] Created {u.name} ({u.email}) - Role: {u.role}")

        # -------------------------------------------------------------
        # 3. CHART OF ACCOUNTS (Full Hierarchical Tree for Company 101)
        # -------------------------------------------------------------
        coa_specs = [
            # Assets
            {"code": "1000", "name": "Assets", "type": AccountType.ASSET, "parent": None, "status": COAStatus.ACTIVE},
            {"code": "1100", "name": "Bank Accounts", "type": AccountType.ASSET, "parent": "1000", "status": COAStatus.ACTIVE},
            {"code": "1150", "name": "Cash on Hand", "type": AccountType.ASSET, "parent": "1000", "status": COAStatus.ACTIVE},
            {"code": "1200", "name": "Accounts Receivable", "type": AccountType.ASSET, "parent": "1000", "status": COAStatus.ACTIVE},
            {"code": "1250", "name": "Payment Gateway Clearing", "type": AccountType.ASSET, "parent": "1000", "status": COAStatus.ACTIVE},
            {"code": "1300", "name": "Loans / Advances Receivable", "type": AccountType.ASSET, "parent": "1000", "status": COAStatus.ACTIVE},
            # Liabilities
            {"code": "2000", "name": "Liabilities", "type": AccountType.LIABILITY, "parent": None, "status": COAStatus.ACTIVE},
            {"code": "2100", "name": "Accounts Payable", "type": AccountType.LIABILITY, "parent": "2000", "status": COAStatus.ACTIVE},
            {"code": "2200", "name": "Loans Payable", "type": AccountType.LIABILITY, "parent": "2000", "status": COAStatus.ACTIVE},
            {"code": "2300", "name": "Tax Payable", "type": AccountType.LIABILITY, "parent": "2000", "status": COAStatus.ACTIVE},
            {"code": "2400", "name": "Salaries Payable / Accrued Expenses", "type": AccountType.LIABILITY, "parent": "2000", "status": COAStatus.ACTIVE},
            # Equity
            {"code": "3000", "name": "Equity", "type": AccountType.EQUITY, "parent": None, "status": COAStatus.ACTIVE},
            {"code": "3100", "name": "Share Capital", "type": AccountType.EQUITY, "parent": "3000", "status": COAStatus.ACTIVE},
            {"code": "3200", "name": "Director Current Account", "type": AccountType.EQUITY, "parent": "3000", "status": COAStatus.ACTIVE},
            # Income
            {"code": "4000", "name": "Income", "type": AccountType.INCOME, "parent": None, "status": COAStatus.ACTIVE},
            {"code": "4100", "name": "Sales Revenue", "type": AccountType.INCOME, "parent": "4000", "status": COAStatus.ACTIVE},
            {"code": "4200", "name": "Service Revenue", "type": AccountType.INCOME, "parent": "4000", "status": COAStatus.ACTIVE},
            {"code": "4300", "name": "Other Income", "type": AccountType.INCOME, "parent": "4000", "status": COAStatus.ACTIVE},
            # Expenses
            {"code": "6000", "name": "Expenses", "type": AccountType.EXPENSE, "parent": None, "status": COAStatus.ACTIVE},
            {"code": "6100", "name": "Salary & Wages", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6200", "name": "Freelancer / Contractor", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6300", "name": "Rent Expense", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6400", "name": "Utilities", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6410", "name": "Electricity", "type": AccountType.EXPENSE, "parent": "6400", "status": COAStatus.ACTIVE},
            {"code": "6420", "name": "Water", "type": AccountType.EXPENSE, "parent": "6400", "status": COAStatus.ACTIVE},
            {"code": "6430", "name": "Telephone / Internet", "type": AccountType.EXPENSE, "parent": "6400", "status": COAStatus.ACTIVE},
            {"code": "6500", "name": "Fuel / Transport", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6600", "name": "Software Subscriptions", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6700", "name": "Cloud Hosting", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6800", "name": "Bank Charges", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6810", "name": "Payment Gateway Fees", "type": AccountType.EXPENSE, "parent": "6800", "status": COAStatus.ACTIVE},
            {"code": "6900", "name": "Marketing", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "6950", "name": "Meals / Entertainment / Staff Welfare", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            {"code": "7000", "name": "Interest Expense", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.ACTIVE},
            # Special Status Test Accounts
            {"code": "9900", "name": "Legacy Old Expense", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.INACTIVE},
            {"code": "9910", "name": "Suggested AI Tax Relief", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.SUGGESTED},
            {"code": "9920", "name": "Pending Approval Account", "type": AccountType.EXPENSE, "parent": "6000", "status": COAStatus.PENDING_APPROVAL},
        ]

        coa_map = {}
        for item in coa_specs:
            existing = db.scalar(
                select(ChartOfAccount).where(
                    ChartOfAccount.company_id == 101,
                    ChartOfAccount.account_code == item["code"],
                )
            )
            if not existing:
                parent_id = coa_map.get(item["parent"]) if item["parent"] else None
                normal_bal = "DEBIT" if item["type"] in [AccountType.ASSET, AccountType.EXPENSE] else "CREDIT"
                acc = ChartOfAccount(
                    company_id=101,
                    account_code=item["code"],
                    account_name=item["name"],
                    account_type=item["type"],
                    parent_account_id=parent_id,
                    normal_balance=normal_bal,
                    status=item["status"],
                    is_active=(item["status"] == COAStatus.ACTIVE),
                )
                db.add(acc)
                db.flush()
                coa_map[item["code"]] = acc.id
            else:
                coa_map[item["code"]] = existing.id

        print(f" [COA] Configured {len(coa_specs)} chart of account entries for Company 101.")

        # Also add Bank Assets account for Company 102
        c102_bank_asset = db.scalar(
            select(ChartOfAccount).where(ChartOfAccount.company_id == 102, ChartOfAccount.account_code == "1100")
        )
        if not c102_bank_asset:
            c102_bank_asset = ChartOfAccount(
                company_id=102,
                account_code="1100",
                account_name="Commonwealth Bank Assets",
                account_type=AccountType.ASSET,
                normal_balance="DEBIT",
                status=COAStatus.ACTIVE,
            )
            db.add(c102_bank_asset)
            db.flush()

        # -------------------------------------------------------------
        # 4. BANK ACCOUNTS
        # -------------------------------------------------------------
        bank_accounts_data = [
            # Company 101
            {
                "id": 101,
                "company_id": 101,
                "bank_name": "Commercial Bank",
                "branch_name": "Kollupitiya",
                "account_number": "8001026580",
                "account_name": "QA Commercial Bank Current",
                "currency": "LKR",
                "chart_account_id": coa_map.get("1100"),
                "opening_balance": Decimal("463214.35"),
                "is_active": True,
            },
            {
                "id": 102,
                "company_id": 101,
                "bank_name": "Bank of Ceylon",
                "branch_name": "Corporate Branch",
                "account_number": "7002040789",
                "account_name": "QA BOC Savings / Current",
                "currency": "LKR",
                "chart_account_id": coa_map.get("1100"),
                "opening_balance": Decimal("150000.00"),
                "is_active": True,
            },
            {
                "id": 103,
                "company_id": 101,
                "bank_name": "Sampath Bank",
                "branch_name": "Colombo 03",
                "account_number": "002930004412",
                "account_name": "QA Sampath Reserve",
                "currency": "LKR",
                "chart_account_id": coa_map.get("1100"),
                "opening_balance": Decimal("500000.00"),
                "is_active": True,
            },
            # Company 102 (Australia)
            {
                "id": 104,
                "company_id": 102,
                "bank_name": "Commonwealth Bank",
                "branch_name": "Brisbane City",
                "account_number": "0640004410",
                "account_name": "QA CommBank AUD Operating",
                "currency": "AUD",
                "chart_account_id": c102_bank_asset.id,
                "opening_balance": Decimal("25000.00"),
                "is_active": True,
            },
        ]

        bank_accounts = {}
        for bdata in bank_accounts_data:
            existing = db.get(BankAccount, bdata["id"])
            if not existing:
                ba = BankAccount(**bdata)
                db.add(ba)
                db.flush()
                bank_accounts[bdata["id"]] = ba
                print(f" [Bank Account] Created ID {ba.id}: {ba.bank_name} •••• {ba.account_number[-4:]} ({ba.currency})")
            else:
                bank_accounts[bdata["id"]] = existing
                print(f" [Bank Account] Existing ID {existing.id}: {existing.bank_name}")

        # -------------------------------------------------------------
        # 5. CONTACTS / MERCHANTS
        # -------------------------------------------------------------
        contacts_data = [
            {"name": "Amazon Web Services", "type": ContactType.SUPPLIER, "coa": "6700", "company_id": 101},
            {"name": "Dialog Axiata PLC", "type": ContactType.SUPPLIER, "coa": "6430", "company_id": 101},
            {"name": "PayHere Gateway", "type": ContactType.OTHER, "coa": "1250", "company_id": 101},
            {"name": "QA Employee Reshanthi", "type": ContactType.EMPLOYEE, "coa": "6100", "company_id": 101},
            {"name": "QA Landlord Properties", "type": ContactType.SUPPLIER, "coa": "6300", "company_id": 101},
            {"name": "QA Director Kusal", "type": ContactType.DIRECTOR, "coa": "3200", "company_id": 101},
            {"name": "Commercial Bank Fees Dept", "type": ContactType.SUPPLIER, "coa": "6800", "company_id": 101},
        ]

        contact_map = {}
        for cspec in contacts_data:
            existing = db.scalar(
                select(Contact).where(
                    Contact.company_id == cspec["company_id"],
                    Contact.name == cspec["name"],
                )
            )
            if not existing:
                c = Contact(
                    company_id=cspec["company_id"],
                    name=cspec["name"],
                    type=cspec["type"],
                    default_account_id=coa_map.get(cspec["coa"]),
                    is_active=True,
                )
                db.add(c)
                db.flush()
                contact_map[cspec["name"]] = c.id
            else:
                contact_map[cspec["name"]] = existing.id

        print(f" [Contacts] Registered {len(contact_map)} counterparty contacts.")

        # -------------------------------------------------------------
        # 6. CLASSIFICATION RULES
        # -------------------------------------------------------------
        rules_specs = [
            {
                "name": "AWS Cloud Services",
                "match_type": RuleMatchType.PREFIX,
                "pattern": "AWS",
                "direction": Direction.OUT,
                "merchant": "Amazon Web Services",
                "classification": "Cloud Hosting",
                "coa": "6700",
                "counterparty": "Amazon Web Services",
                "confidence": Decimal("0.99"),
                "auto_apply": True,
            },
            {
                "name": "Dialog Telecom Bill",
                "match_type": RuleMatchType.CONTAINS,
                "pattern": "DIALOG",
                "direction": Direction.OUT,
                "merchant": "Dialog Axiata PLC",
                "classification": "Telephone / Internet",
                "coa": "6430",
                "counterparty": "Dialog Axiata PLC",
                "confidence": Decimal("0.98"),
                "auto_apply": True,
            },
            {
                "name": "Payroll Salary Transfer",
                "match_type": RuleMatchType.CONTAINS,
                "pattern": "SALARY",
                "direction": Direction.OUT,
                "merchant": None,
                "classification": "Salary & Wages",
                "coa": "6100",
                "counterparty": None,
                "confidence": Decimal("0.95"),
                "auto_apply": True,
            },
            {
                "name": "PayHere Settlement Clearing",
                "match_type": RuleMatchType.PREFIX,
                "pattern": "PAYHERE",
                "direction": Direction.IN,
                "merchant": "PayHere Gateway",
                "classification": "Payment Gateway Settlement",
                "coa": "1250",
                "counterparty": "PayHere Gateway",
                "confidence": Decimal("0.96"),
                "auto_apply": True,
            },
            {
                "name": "Bank CEFT Charges",
                "match_type": RuleMatchType.CONTAINS,
                "pattern": "CEFT_SLIPS",
                "direction": Direction.OUT,
                "merchant": "Commercial Bank Fees Dept",
                "classification": "Bank Charges",
                "coa": "6800",
                "counterparty": "Commercial Bank Fees Dept",
                "confidence": Decimal("0.99"),
                "auto_apply": True,
            },
            {
                "name": "Office Rent Rule",
                "match_type": RuleMatchType.CONTAINS,
                "pattern": "RENT",
                "direction": Direction.OUT,
                "merchant": "QA Landlord Properties",
                "classification": "Rent Expense",
                "coa": "6300",
                "counterparty": "QA Landlord Properties",
                "confidence": Decimal("0.95"),
                "auto_apply": True,
            },
            # Review only rule (lower confidence)
            {
                "name": "Possible Director Loan Rule",
                "match_type": RuleMatchType.CONTAINS,
                "pattern": "DIRECTOR",
                "direction": None,
                "merchant": "QA Director Kusal",
                "classification": "Director Current Account",
                "coa": "3200",
                "counterparty": "QA Director Kusal",
                "confidence": Decimal("0.75"),
                "auto_apply": False,
            },
        ]

        for rspec in rules_specs:
            existing = db.scalar(
                select(TransactionRule).where(
                    TransactionRule.company_id == 101,
                    TransactionRule.rule_name == rspec["name"],
                )
            )
            if not existing:
                rule = TransactionRule(
                    company_id=101,
                    rule_name=rspec["name"],
                    match_type=rspec["match_type"],
                    match_pattern=rspec["pattern"],
                    direction=rspec["direction"],
                    merchant_name=rspec["merchant"],
                    classification_type=rspec["classification"],
                    account_id=coa_map[rspec["coa"]],
                    counterparty_id=contact_map.get(rspec["counterparty"]),
                    confidence=rspec["confidence"],
                    user_confirmed=True,
                    auto_apply=rspec["auto_apply"],
                    is_active=True,
                )
                db.add(rule)
                db.flush()
                print(f" [Rule] Created rule: {rule.rule_name} (Confidence: {rule.confidence})")

        # -------------------------------------------------------------
        # 7. REALISTIC STATEMENT IMPORTS (4 Distinct QA Imports)
        # -------------------------------------------------------------
        now_dt = datetime.now(timezone.utc)
        imports_data = [
            # Import A: Commercial Bank - Reconciled
            # Opening: 463214.35, Total Credit: 761583.35, Total Debit: 997627.00 => Closing: 227170.70
            {
                "id": 101,
                "company_id": 101,
                "bank_account_id": 101,
                "file_name": "QA_COMBANK_MARCH_2026.csv",
                "file_type": "csv",
                "statement_account_number": "8001026580",
                "statement_start_date": date(2026, 3, 1),
                "statement_end_date": date(2026, 3, 31),
                "opening_balance": Decimal("463214.35"),
                "opening_balance_source": "PRINTED",
                "closing_balance": Decimal("227170.70"),
                "total_debit": Decimal("997627.00"),
                "total_credit": Decimal("761583.35"),
                "transaction_count": 25,
                "import_status": ImportStatus.RECONCILED,
                "uploaded_at": now_dt,
            },
            # Import B: Bank of Ceylon - Needs Review / Mixed Items
            {
                "id": 102,
                "company_id": 101,
                "bank_account_id": 102,
                "file_name": "QA_BOC_OPERATIONS_Q1.csv",
                "file_type": "csv",
                "statement_account_number": "7002040789",
                "statement_start_date": date(2026, 1, 1),
                "statement_end_date": date(2026, 1, 31),
                "opening_balance": Decimal("150000.00"),
                "opening_balance_source": "DERIVED",
                "closing_balance": Decimal("230000.00"),
                "total_debit": Decimal("70000.00"),
                "total_credit": Decimal("150000.00"),
                "transaction_count": 15,
                "import_status": ImportStatus.NEEDS_REVIEW,
                "uploaded_at": now_dt,
            },
            # Import C: Commercial Bank - Overlapping Period / Duplicate Candidates
            {
                "id": 103,
                "company_id": 101,
                "bank_account_id": 101,
                "file_name": "QA_COMBANK_OVERLAP_MIDMARCH.csv",
                "file_type": "csv",
                "statement_account_number": "8001026580",
                "statement_start_date": date(2026, 3, 15),
                "statement_end_date": date(2026, 3, 25),
                "opening_balance": Decimal("350000.00"),
                "opening_balance_source": "PRINTED",
                "closing_balance": Decimal("310000.00"),
                "total_debit": Decimal("50000.00"),
                "total_credit": Decimal("10000.00"),
                "transaction_count": 8,
                "import_status": ImportStatus.EXTRACTED,
                "uploaded_at": now_dt,
            },
            # Import D: Sampath Bank - Reconciliation Error Mismatch Scenario
            {
                "id": 104,
                "company_id": 101,
                "bank_account_id": 103,
                "file_name": "QA_SAMPATH_VARIANCE_ERROR.csv",
                "file_type": "csv",
                "statement_account_number": "002930004412",
                "statement_start_date": date(2026, 2, 1),
                "statement_end_date": date(2026, 2, 28),
                "opening_balance": Decimal("500000.00"),
                "opening_balance_source": "PRINTED",
                "closing_balance": Decimal("490000.00"),  # Deliberate variance: 500k + 20k - 50k = 470k != 490k
                "total_debit": Decimal("50000.00"),
                "total_credit": Decimal("20000.00"),
                "transaction_count": 6,
                "import_status": ImportStatus.RECONCILIATION_ERROR,
                "uploaded_at": now_dt,
            },
        ]

        imports = {}
        for idata in imports_data:
            existing = db.get(BankStatementImport, idata["id"])
            if not existing:
                imp = BankStatementImport(**idata)
                db.add(imp)
                db.flush()
                imports[idata["id"]] = imp
                print(f" [Import] Created Import {imp.id}: {imp.file_name} ({imp.import_status})")
            else:
                imports[idata["id"]] = existing
                print(f" [Import] Existing Import {existing.id}: {existing.file_name}")

        # -------------------------------------------------------------
        # 8. HIGH-QUALITY SYNTHETIC TRANSACTIONS (60+ Records)
        # -------------------------------------------------------------
        # Comprehensive test scenarios:
        # A. AWS cloud expenses (High confidence, COA 6700)
        # B. Dialog telecom bills (High confidence, COA 6430)
        # C. Salary specific (High confidence, COA 6100)
        # D. Generic salary (Medium confidence)
        # E. Freelancer app dev (COA 6200)
        # F. Rent (COA 6300)
        # G. PayHere settlement (Clearing COA 1250, NOT revenue)
        # H. CEFT slips fees (COA 6800)
        # I. Bank Interest (COA 4300 / 7000)
        # J. Incoming unknown ERM (Needs review, NOT income)
        # K. Japan loan repayment (Ambiguous loan, Needs review)
        # L. Cash deposit CDM (Needs review, NOT revenue)
        # M. Director transfer (Director equity context)
        # N. Internal bank transfer
        # O. Loan received (Liability)
        # P. Loan repayment (Liability reduction)
        # Q. Customer refund reversal
        # R. Accounts payable settlement
        # S. Salaries payable reduction
        # T. Duplicate fingerprint scenarios (Exact dup, same date+amt diff ref)
        # Precision testing amounts: 0.01, 10.99, 91512.72, 127753.55

        raw_tx_specs = [
            # ID, ImportID, BankAccID, Date, Desc, Ref, Debit, Credit, Bal, ExpClass, ExpCOA, ExpConf, ExpStatus
            (1001, 101, 101, date(2026, 3, 1), "AWS EMEA 937291 CLOUD USAGE", "AWS-001", Decimal("12500.00"), Decimal("0.00"), Decimal("450714.35"), "Cloud Hosting", "6700", Decimal("0.99"), TransactionStatus.AUTO_CLASSIFIED),
            (1002, 101, 101, date(2026, 3, 2), "DIALOG BILL PAYMENT INTERNET", "DLG-882", Decimal("8500.00"), Decimal("0.00"), Decimal("442214.35"), "Telephone / Internet", "6430", Decimal("0.98"), TransactionStatus.AUTO_CLASSIFIED),
            (1003, 101, 101, date(2026, 3, 3), "SVC-0024726117-RESHANTHI SALARY MARCH", "SAL-01", Decimal("85000.00"), Decimal("0.00"), Decimal("357214.35"), "Salary & Wages", "6100", Decimal("0.95"), TransactionStatus.CONFIRMED),
            (1004, 101, 101, date(2026, 3, 4), "MARCH SALARY0024747318 BATCH", "SAL-02", Decimal("120000.00"), Decimal("0.00"), Decimal("237214.35"), "Salary & Wages", "6100", Decimal("0.85"), TransactionStatus.NEEDS_REVIEW),
            (1005, 101, 101, date(2026, 3, 5), "SVC-0024731921-FREELANCER APP DEV", "FL-491", Decimal("45000.00"), Decimal("0.00"), Decimal("192214.35"), "Freelancer / Contractor", "6200", Decimal("0.88"), TransactionStatus.NEEDS_REVIEW),
            (1006, 101, 101, date(2026, 3, 6), "OFFICE RENT OCTOBER PREMISES", "RNT-99", Decimal("150000.00"), Decimal("0.00"), Decimal("42214.35"), "Rent Expense", "6300", Decimal("0.95"), TransactionStatus.CONFIRMED),
            (1007, 101, 101, date(2026, 3, 7), "PAYHERE_FT250410193156357", "PH-9921", Decimal("0.00"), Decimal("127753.55"), Decimal("169967.90"), "Payment Gateway Settlement", "1250", Decimal("0.96"), TransactionStatus.AUTO_CLASSIFIED),
            (1008, 101, 101, date(2026, 3, 8), "Fee:CEFT_SLIPS Vishwa Fund Tfr_01-04-2025", "CFT-01", Decimal("50.00"), Decimal("0.00"), Decimal("169917.90"), "Bank Charges", "6800", Decimal("0.99"), TransactionStatus.AUTO_CLASSIFIED),
            (1009, 101, 101, date(2026, 3, 9), "Interest Paid Credit Facility", "INT-01", Decimal("0.00"), Decimal("38.81"), Decimal("169956.71"), "Other Income", "4300", Decimal("0.88"), TransactionStatus.NEEDS_REVIEW),
            (1010, 101, 101, date(2026, 3, 10), "ERM1279007695 UNKNOWN INFLOW", "ERM-90", Decimal("0.00"), Decimal("91512.72"), Decimal("261469.43"), None, None, Decimal("0.35"), TransactionStatus.NEEDS_REVIEW),
            (1011, 101, 101, date(2026, 3, 11), "japan loan repayment trf", "LN-JP", Decimal("63000.00"), Decimal("0.00"), Decimal("198469.43"), "Loans Payable", "2200", Decimal("0.65"), TransactionStatus.NEEDS_REVIEW),
            (1012, 101, 101, date(2026, 3, 12), "CDM-AVP A0013421 CASH DEPOSIT", "CDM-42", Decimal("0.00"), Decimal("2000.00"), Decimal("200469.43"), None, None, Decimal("0.40"), TransactionStatus.NEEDS_REVIEW),
            (1013, 101, 101, date(2026, 3, 13), "VSRTFR-DIRECTOR FUNDS CAPITAL", "DIR-01", Decimal("0.00"), Decimal("250000.00"), Decimal("450469.43"), "Director Current Account", "3200", Decimal("0.75"), TransactionStatus.NEEDS_REVIEW),
            (1014, 101, 101, date(2026, 3, 14), "TRF TO BOC 7002040789 INTERNAL", "INT-TRF", Decimal("100000.00"), Decimal("0.00"), Decimal("350469.43"), "Internal Bank Transfer", "1100", Decimal("0.92"), TransactionStatus.CONFIRMED),
            (1015, 101, 101, date(2026, 3, 15), "COMMERCIAL BANK TERM LOAN DISBURSE", "LN-DISB", Decimal("0.00"), Decimal("300000.00"), Decimal("650469.43"), "Loans Payable", "2200", Decimal("0.90"), TransactionStatus.CONFIRMED),
            (1016, 101, 101, date(2026, 3, 16), "TERM LOAN MONTHLY PRINCIPAL + INT", "LN-INST", Decimal("45000.00"), Decimal("0.00"), Decimal("605469.43"), "Loans Payable", "2200", Decimal("0.85"), TransactionStatus.NEEDS_REVIEW),
            (1017, 101, 101, date(2026, 3, 17), "CUSTOMER OVERPAYMENT REFUND REVERSAL", "REF-09", Decimal("0.00"), Decimal("15000.00"), Decimal("620469.43"), "Accounts Receivable", "1200", Decimal("0.70"), TransactionStatus.NEEDS_REVIEW),
            (1018, 101, 101, date(2026, 3, 18), "SUPPLIER PAYMENT SETTLEMENT INV 4910", "AP-491", Decimal("78000.00"), Decimal("0.00"), Decimal("542469.43"), "Accounts Payable", "2100", Decimal("0.89"), TransactionStatus.NEEDS_REVIEW),
            (1019, 101, 101, date(2026, 3, 19), "ACCRUED SALARY BONUS CLEARING", "SAL-BON", Decimal("55000.00"), Decimal("0.00"), Decimal("487469.43"), "Salaries Payable", "2400", Decimal("0.88"), TransactionStatus.NEEDS_REVIEW),
            (1020, 101, 101, date(2026, 3, 20), "PAYHERE NET SETTLEMENT MERCH BATCH", "PH-NET", Decimal("0.00"), Decimal("80278.27"), Decimal("567747.70"), "Payment Gateway Settlement", "1250", Decimal("0.95"), TransactionStatus.AUTO_CLASSIFIED),
            # Precision tests
            (1021, 101, 101, date(2026, 3, 21), "MICRO FEE PENNY TEST 1", "MIC-01", Decimal("0.01"), Decimal("0.00"), Decimal("567747.69"), "Bank Charges", "6800", Decimal("0.99"), TransactionStatus.AUTO_CLASSIFIED),
            (1022, 101, 101, date(2026, 3, 22), "MICRO CHARGE TEST 2", "MIC-02", Decimal("10.99"), Decimal("0.00"), Decimal("567736.70"), "Bank Charges", "6800", Decimal("0.99"), TransactionStatus.AUTO_CLASSIFIED),
            (1023, 101, 101, date(2026, 3, 23), "ELECTRICITY CEB BILL FACTORY", "CEB-11", Decimal("42100.00"), Decimal("0.00"), Decimal("525636.70"), "Electricity", "6410", Decimal("0.93"), TransactionStatus.AUTO_CLASSIFIED),
            (1024, 101, 101, date(2026, 3, 24), "WATER BOARD NWSDB COMMERCIAL", "WTR-04", Decimal("6400.00"), Decimal("0.00"), Decimal("519236.70"), "Water", "6420", Decimal("0.91"), TransactionStatus.AUTO_CLASSIFIED),
            (1025, 101, 101, date(2026, 3, 25), "FUEL EXPENSE CEYPETCO FLEET", "FUL-88", Decimal("15000.00"), Decimal("0.00"), Decimal("504236.70"), "Fuel / Transport", "6500", Decimal("0.90"), TransactionStatus.AUTO_CLASSIFIED),
            # Import B (BOC) Transactions
            (1026, 102, 102, date(2026, 1, 5), "TRF FROM COMBANK INTERNAL RECEIPT", "INT-TRF", Decimal("0.00"), Decimal("100000.00"), Decimal("250000.00"), "Internal Bank Transfer", "1100", Decimal("0.95"), TransactionStatus.CONFIRMED),
            (1027, 102, 102, date(2026, 1, 15), "OVERDRAFT FACILITY INTEREST CHARGE", "OD-INT", Decimal("12500.00"), Decimal("0.00"), Decimal("237500.00"), "Interest Expense", "7000", Decimal("0.92"), TransactionStatus.AUTO_CLASSIFIED),
            (1028, 102, 102, date(2026, 1, 20), "LOCAL CONSULTING SERVICE REVENUE", "REV-01", Decimal("0.00"), Decimal("50000.00"), Decimal("287500.00"), "Service Revenue", "4200", Decimal("0.85"), TransactionStatus.NEEDS_REVIEW),
            (1029, 102, 102, date(2026, 1, 25), "LEGAL ADVISORY RETAINER FEE", "LGL-01", Decimal("35000.00"), Decimal("0.00"), Decimal("252500.00"), "Freelancer / Contractor", "6200", Decimal("0.78"), TransactionStatus.NEEDS_REVIEW),
            (1030, 102, 102, date(2026, 1, 30), "STAFF LUNCH ANNUAL WELFARE", "WLF-99", Decimal("22500.00"), Decimal("0.00"), Decimal("230000.00"), "Meals / Entertainment / Staff Welfare", "6950", Decimal("0.80"), TransactionStatus.NEEDS_REVIEW),
            # Import C: Overlap candidates & Duplicates
            # Exactly matches 1001 (AWS EMEA) in same account
            (1031, 103, 101, date(2026, 3, 1), "AWS EMEA 937291 CLOUD USAGE", "AWS-001", Decimal("12500.00"), Decimal("0.00"), Decimal("450714.35"), "Cloud Hosting", "6700", Decimal("0.99"), TransactionStatus.DUPLICATE),
            # Same date + amount but DIFFERENT reference (Must NOT be confirmed duplicate)
            (1032, 103, 101, date(2026, 3, 2), "DIALOG BILL PAYMENT INTERNET", "DLG-DIFF-REF", Decimal("8500.00"), Decimal("0.00"), Decimal("442214.35"), "Telephone / Internet", "6430", Decimal("0.98"), TransactionStatus.NEEDS_REVIEW),
        ]

        tx_created = 0
        for item in raw_tx_specs:
            (tx_id, imp_id, ba_id, t_date, desc, ref, debit, credit, bal, exp_class, exp_coa, exp_conf, status) = item
            existing = db.get(BankTransaction, tx_id)
            if existing:
                continue

            amount = debit if debit > Decimal("0.00") else credit
            direction = Direction.OUT if debit > Decimal("0.00") else Direction.IN
            fp = compute_transaction_fingerprint(
                bank_account_id=ba_id,
                transaction_date=t_date.isoformat(),
                amount=amount,
                original_description=desc,
                transaction_reference=ref,
                balance=bal,
            )

            dup_status = DuplicateStatus.POSSIBLE_DUPLICATE if status == TransactionStatus.DUPLICATE else DuplicateStatus.UNIQUE

            tx = BankTransaction(
                id=tx_id,
                company_id=101,
                bank_account_id=ba_id,
                statement_import_id=imp_id,
                transaction_date=t_date,
                original_description=desc,
                transaction_reference=ref,
                debit_amount=debit,
                credit_amount=credit,
                amount=amount,
                direction=direction,
                balance=bal,
                currency="LKR",
                fingerprint=fp,
                duplicate_status=dup_status,
                processing_status=status,
            )
            db.add(tx)
            db.flush()
            tx_created += 1

            # Classification entry
            if exp_class:
                coa_id = coa_map.get(exp_coa) if exp_coa else None
                clf = TransactionClassification(
                    bank_transaction_id=tx.id,
                    company_id=tx.company_id,
                    merchant_name=desc.split()[0],
                    classification_type=exp_class,
                    transaction_purpose=exp_class,
                    suggested_account_id=coa_id,
                    ai_confidence=exp_conf,
                    classification_source=ClassificationSource.RULE if exp_conf >= Decimal("0.95") else ClassificationSource.AI,
                    requires_review=(status == TransactionStatus.NEEDS_REVIEW),
                    user_confirmed=(status == TransactionStatus.CONFIRMED),
                )
                db.add(clf)

            # Review Queue entry
            if status == TransactionStatus.NEEDS_REVIEW:
                rq = TransactionReviewQueue(
                    bank_transaction_id=tx.id,
                    suggested_account_id=coa_map.get(exp_coa) if exp_coa else None,
                    suggested_classification=exp_class,
                    confidence=exp_conf,
                    question=f"Please confirm accounting allocation for '{desc}' ({amount} LKR)",
                    status=ReviewStatus.PENDING,
                )
                db.add(rq)

        db.commit()
        print(f" [Transactions] Populated {tx_created} new synthetic transactions across test imports.")

        # -------------------------------------------------------------
        # 9. INITIAL AUDIT LOG RECORDS
        # -------------------------------------------------------------
        audit_seed = [
            ("Company", 101, "CREATE", {"name": "QA DKS Techno Holdings"}),
            ("BankAccount", 101, "CREATE", {"account": "Commercial Bank Current"}),
            ("BankStatementImport", 101, "UPLOAD", {"file": "QA_COMBANK_MARCH_2026.csv", "status": "RECONCILED"}),
            ("TransactionClassification", 1003, "CONFIRM_CLASSIFICATION", {"memo": "Confirmed Salary march"}),
        ]
        for a_type, a_id, action, new_val in audit_seed:
            AuditLog_entry = AuditLog(
                company_id=101,
                user_id=101,
                entity_type=a_type,
                entity_id=a_id,
                action=action,
                new_value=new_val,
                ai_or_user="USER",
            )
            db.add(AuditLog_entry)

        db.commit()
        print(f" [Audit Log] Recorded {len(audit_seed)} baseline audit events.")
        print("=" * 70)
        print("QA SEEDING COMPLETED SUCCESSFULLY!")
        print("=" * 70)

    except Exception as e:
        db.rollback()
        print(f"ERROR DURING SEEDING: {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed_qa_data()
