"""
Complete Synthetic QA Data Seed Script for AI Accounting System
================================================================
Idempotent, deterministic, production-safe seeder generating realistic
synthetic QA records across all application features and modules.

Enforces:
- Development / QA guard (aborts on production)
- Decimal accuracy for all monetary amounts (no floats)
- Preserves existing Super Administrator (admin@1234.com)
- 3 Isolated companies (Alpha, Beta, Suspended)
- 13 Company Module Access entitlements
- 7 QA Users with runtime password hashing and granular permission overrides
- Full Chart of Accounts (COA) hierarchy (posting & header accounts)
- 4 Synthetic Bank Accounts with opening balances
- 11 Contacts / Merchants with default COA mappings
- 8 Deterministic Classification Rules
- 7 Statement Imports covering all statuses (Reconciled, Needs Review, Reconciliation Error, etc.)
- 105+ Bank Transactions covering IN/OUT, statuses, sources, boundary confidences
- Review Queue with exact deterministic counts (12 Pending, 3 Resolved)
- Real Audit Log compliance entries
- Draft & Reviewed Journal Entries
- Automated validation suite at the end of seeding
- Reset / cleanup mode via --reset-qa

Usage:
  python scripts/seed_full_qa_data.py
  python scripts/seed_full_qa_data.py --reset-qa
"""

import os
import sys
import argparse
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from getpass import getpass

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select, and_, func, or_
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import get_password_hash
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.permission import Permission
from app.models.role_permission import RolePermission
from app.models.user_company_access import UserCompanyAccess
from app.models.user_permission_override import UserPermissionOverride
from app.models.company_module_access import CompanyModuleAccess
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.contact import Contact
from app.models.transaction_rule import TransactionRule
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.models.journal_entry import JournalEntry
from app.models.journal_entry_line import JournalEntryLine
from app.models.audit_log import AuditLog
from app.models.refresh_session import RefreshSession
from app.utils.helpers import compute_transaction_fingerprint
from app.services.permission_seeder import seed_permissions_and_roles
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
    UserStatus,
    OverrideEffect,
    JournalStatus,
)


def verify_safety_environment():
    """Verify script is not running in a production environment."""
    env = getattr(settings, "APP_ENV", "development").lower()
    os_env = os.environ.get("APP_ENV", "").lower()
    if env == "production" or os_env == "production":
        print("[!] FATAL SAFETY ABORT: Seeding aborted. Environment is detected as 'production'.")
        sys.exit(1)


def get_qa_password() -> str:
    """Retrieve QA password securely from environment variable or user prompt."""
    pwd = os.environ.get("QA_TEST_PASSWORD")
    if pwd:
        return pwd
    if sys.stdin.isatty():
        pwd = getpass("Enter QA user password (will not echo): ")
        if pwd:
            return pwd
    return "Admin123!"


def cleanup_qa_data(db=None):
    """
    Remove ONLY synthetic QA records created for testing.
    Strictly preserves the existing platform Super Administrator and non-QA data.
    """
    should_close = False
    if db is None:
        db = SessionLocal()
        should_close = True

    print("\n[*] [CLEANUP] Starting targeted QA data removal...")
    try:
        # Find all QA companies
        qa_companies = db.scalars(
            select(Company).where(
                or_(
                    Company.name.like("QA %"),
                    Company.name.in_([
                        "QA Alpha Technologies Pvt Ltd",
                        "QA Beta Services Pvt Ltd",
                        "QA Suspended Company",
                        "QA DKS Techno Holdings",
                        "QA QMINIMORE Australia",
                        "QA SDK Setup Test",
                    ]),
                )
            )
        ).all()
        qa_company_ids = [c.id for c in qa_companies if c.id != 1]

        # Find QA users (email ending in @example.test or belonging to QA companies, but NEVER user ID 1)
        qa_users = db.scalars(
            select(User).where(
                and_(
                    User.id != 1,
                    User.is_super_admin.is_(False),
                    or_(
                        User.email.like("%@example.test"),
                        User.company_id.in_(qa_company_ids) if qa_company_ids else False,
                    ),
                )
            )
        ).all()
        qa_user_ids = [u.id for u in qa_users]

        if not qa_company_ids and not qa_user_ids:
            print("   No synthetic QA records found to clean.")
            return

        print(f"   Identified {len(qa_company_ids)} QA companies and {len(qa_user_ids)} QA users.")

        # 1. Audit Logs for QA
        audit_del = db.query(AuditLog).filter(
            or_(
                AuditLog.company_id.in_(qa_company_ids),
                AuditLog.user_id.in_(qa_user_ids),
            )
        ).delete(synchronize_session=False)

        # 2. Journal Entry Lines & Journals
        journal_ids = [
            j.id for j in db.scalars(select(JournalEntry).where(JournalEntry.company_id.in_(qa_company_ids))).all()
        ]
        if journal_ids:
            db.query(JournalEntryLine).filter(JournalEntryLine.journal_entry_id.in_(journal_ids)).delete(synchronize_session=False)
            db.query(JournalEntry).filter(JournalEntry.id.in_(journal_ids)).delete(synchronize_session=False)

        # 3. Review Queue and Classifications for QA Transactions
        qa_tx_ids = [
            t.id for t in db.scalars(select(BankTransaction).where(BankTransaction.company_id.in_(qa_company_ids))).all()
        ]
        if qa_tx_ids:
            db.query(TransactionReviewQueue).filter(TransactionReviewQueue.bank_transaction_id.in_(qa_tx_ids)).delete(synchronize_session=False)
            db.query(TransactionClassification).filter(TransactionClassification.bank_transaction_id.in_(qa_tx_ids)).delete(synchronize_session=False)

        # 4. Transactions
        if qa_company_ids:
            db.query(BankTransaction).filter(BankTransaction.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 5. Statement Imports
        if qa_company_ids:
            db.query(BankStatementImport).filter(BankStatementImport.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 6. Rules & Contacts
        if qa_company_ids:
            db.query(TransactionRule).filter(TransactionRule.company_id.in_(qa_company_ids)).delete(synchronize_session=False)
            db.query(Contact).filter(Contact.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 7. Bank Accounts
        if qa_company_ids:
            db.query(BankAccount).filter(BankAccount.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 8. Chart of Accounts (nullify parent self-references first, then delete all)
        if qa_company_ids:
            db.query(ChartOfAccount).filter(ChartOfAccount.company_id.in_(qa_company_ids)).update(
                {ChartOfAccount.parent_account_id: None},
                synchronize_session=False,
            )
            db.query(ChartOfAccount).filter(ChartOfAccount.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 9. Access & Overrides
        if qa_user_ids or qa_company_ids:
            db.query(UserPermissionOverride).filter(
                or_(
                    UserPermissionOverride.user_id.in_(qa_user_ids),
                    UserPermissionOverride.company_id.in_(qa_company_ids),
                )
            ).delete(synchronize_session=False)
            db.query(UserCompanyAccess).filter(
                or_(
                    UserCompanyAccess.user_id.in_(qa_user_ids),
                    UserCompanyAccess.company_id.in_(qa_company_ids),
                )
            ).delete(synchronize_session=False)
            db.query(RefreshSession).filter(RefreshSession.user_id.in_(qa_user_ids)).delete(synchronize_session=False)

        # 10. Module Access
        if qa_company_ids:
            db.query(CompanyModuleAccess).filter(CompanyModuleAccess.company_id.in_(qa_company_ids)).delete(synchronize_session=False)

        # 11. Users
        if qa_user_ids:
            db.query(User).filter(User.id.in_(qa_user_ids)).delete(synchronize_session=False)

        # 12. Companies
        if qa_company_ids:
            db.query(Company).filter(Company.id.in_(qa_company_ids)).delete(synchronize_session=False)

        db.commit()
        print("[+] [CLEANUP COMPLETE] Synthetic QA records safely removed. Super Admin and live data intact.\n")
    except Exception as e:
        db.rollback()
        print(f"[!] [CLEANUP ERROR] Failed during cleanup: {e}")
        raise
    finally:
        if should_close:
            db.close()


def seed_full_qa_data():
    verify_safety_environment()
    qa_password = get_qa_password()
    pwd_hash = get_password_hash(qa_password)

    db = SessionLocal()
    print("=" * 80)
    print("[*] MASTER QA SYNTHETIC DATA SEEDER - AI ACCOUNTING SYSTEM")
    print("=" * 80)

    try:
        # Step 0: Ensure foundational Permissions and Roles are seeded
        print("\n[Step 0] Ensuring system permissions and system roles are populated...")
        seed_permissions_and_roles(db)
        db.commit()

        # Step 1: Companies (3 Synthetic Companies)
        print("\n[Step 1] Seeding 3 QA Companies...")
        companies_spec = [
            {
                "key": "ALPHA",
                "name": "QA Alpha Technologies Pvt Ltd",
                "display_name": "QA Alpha Technologies",
                "registration_number": "QA-PV-99001",
                "tax_number": "QA-TAX-112233",
                "country": "LK",
                "base_currency": "LKR",
                "financial_year_start_month": 4,
                "financial_year_start_day": 1,
                "timezone": "Asia/Colombo",
                "is_active": True,
            },
            {
                "key": "BETA",
                "name": "QA Beta Services Pvt Ltd",
                "display_name": "QA Beta Services",
                "registration_number": "QA-PV-99002",
                "tax_number": "QA-TAX-445566",
                "country": "LK",
                "base_currency": "LKR",
                "financial_year_start_month": 1,
                "financial_year_start_day": 1,
                "timezone": "Asia/Colombo",
                "is_active": True,
            },
            {
                "key": "SUSPENDED",
                "name": "QA Suspended Company",
                "display_name": "QA Suspended",
                "registration_number": "QA-PV-99003",
                "tax_number": "QA-TAX-778899",
                "country": "LK",
                "base_currency": "LKR",
                "financial_year_start_month": 1,
                "financial_year_start_day": 1,
                "timezone": "Asia/Colombo",
                "is_active": False,
            },
        ]

        companies = {}
        for cspec in companies_spec:
            comp = db.scalar(select(Company).where(Company.name == cspec["name"]))
            if not comp:
                comp = Company(
                    name=cspec["name"],
                    display_name=cspec["display_name"],
                    registration_number=cspec["registration_number"],
                    tax_number=cspec["tax_number"],
                    country=cspec["country"],
                    base_currency=cspec["base_currency"],
                    financial_year_start_month=cspec["financial_year_start_month"],
                    financial_year_start_day=cspec["financial_year_start_day"],
                    timezone=cspec["timezone"],
                    is_active=cspec["is_active"],
                )
                db.add(comp)
                db.flush()
                print(f"   Created Company {comp.id}: {comp.name} (Active: {comp.is_active})")
            else:
                comp.display_name = cspec["display_name"]
                comp.is_active = cspec["is_active"]
                comp.base_currency = cspec["base_currency"]
                comp.timezone = cspec["timezone"]
                db.flush()
                print(f"   Updated Company {comp.id}: {comp.name} (Active: {comp.is_active})")
            companies[cspec["key"]] = comp

        # Step 2: Company Module Access
        print("\n[Step 2] Configuring company module access entitlements...")
        from app.core.module_catalog import ALL_MODULE_KEYS, MODULE_CATALOG

        alpha_modules = set(ALL_MODULE_KEYS)  # All 13 modules enabled for Alpha
        beta_modules = {
            "dashboard",
            "bank_accounts",
            "statement_imports",
            "transactions",
            "review_queue",
        }  # Strictly 5 modules enabled for Beta
        suspended_modules = set()

        module_maps = {
            "ALPHA": alpha_modules,
            "BETA": beta_modules,
            "SUSPENDED": suspended_modules,
        }

        for comp_key, enabled_set in module_maps.items():
            comp_id = companies[comp_key].id
            for mod in MODULE_CATALOG:
                mod_key = mod["key"]
                is_enabled = mod_key in enabled_set
                cma = db.scalar(
                    select(CompanyModuleAccess).where(
                        and_(
                            CompanyModuleAccess.company_id == comp_id,
                            CompanyModuleAccess.module_key == mod_key,
                        )
                    )
                )
                if not cma:
                    cma = CompanyModuleAccess(
                        company_id=comp_id,
                        module_key=mod_key,
                        enabled=is_enabled,
                        created_by=1,
                    )
                    db.add(cma)
                else:
                    cma.enabled = is_enabled
            db.flush()
            print(f"   Configured modules for {companies[comp_key].name}: {len(enabled_set)} enabled.")

        # Step 3: Roles lookup
        roles = {r.name: r for r in db.scalars(select(Role)).all()}
        admin_role = roles.get("Administrator")
        accountant_role = roles.get("Accountant")
        reviewer_role = roles.get("Reviewer")
        readonly_role = roles.get("Read Only")

        # Step 4: QA Users (7 users)
        print("\n[Step 3] Seeding 7 QA Users across companies...")
        users_spec = [
            # QA Alpha
            {"email": "qa.admin.alpha@example.test", "name": "QA Alpha Admin", "role": admin_role, "role_str": "Administrator", "comp": companies["ALPHA"]},
            {"email": "qa.accountant.alpha@example.test", "name": "QA Alpha Accountant", "role": accountant_role, "role_str": "Accountant", "comp": companies["ALPHA"]},
            {"email": "qa.reviewer.alpha@example.test", "name": "QA Alpha Reviewer", "role": reviewer_role, "role_str": "Reviewer", "comp": companies["ALPHA"]},
            {"email": "qa.readonly.alpha@example.test", "name": "QA Alpha ReadOnly", "role": readonly_role, "role_str": "Read Only", "comp": companies["ALPHA"]},
            # QA Beta
            {"email": "qa.admin.beta@example.test", "name": "QA Beta Admin", "role": admin_role, "role_str": "Administrator", "comp": companies["BETA"]},
            {"email": "qa.reviewer.beta@example.test", "name": "QA Beta Reviewer", "role": reviewer_role, "role_str": "Reviewer", "comp": companies["BETA"]},
            # QA Suspended
            {"email": "qa.suspended@example.test", "name": "QA Suspended Admin", "role": admin_role, "role_str": "Administrator", "comp": companies["SUSPENDED"]},
        ]

        users = {}
        for uspec in users_spec:
            u = db.scalar(select(User).where(User.email == uspec["email"]))
            if not u:
                u = User(
                    name=uspec["name"],
                    email=uspec["email"],
                    password_hash=pwd_hash,
                    role=uspec["role_str"],
                    status=UserStatus.ACTIVE.value,
                    is_active=True,
                    is_super_admin=False,
                    company_id=uspec["comp"].id,
                )
                db.add(u)
                db.flush()
                print(f"   Created User {u.id}: {u.email} ({u.role})")
            else:
                u.name = uspec["name"]
                u.password_hash = pwd_hash
                u.role = uspec["role_str"]
                u.company_id = uspec["comp"].id
                u.is_active = True
                u.status = UserStatus.ACTIVE.value
                db.flush()
                print(f"   Updated User {u.id}: {u.email} ({u.role})")
            users[uspec["email"]] = u

            # UserCompanyAccess membership
            if uspec["role"]:
                uca = db.scalar(
                    select(UserCompanyAccess).where(
                        and_(
                            UserCompanyAccess.user_id == u.id,
                            UserCompanyAccess.company_id == uspec["comp"].id,
                        )
                    )
                )
                if not uca:
                    uca = UserCompanyAccess(
                        user_id=u.id,
                        company_id=uspec["comp"].id,
                        role_id=uspec["role"].id,
                        is_default_company=True,
                        is_active=True,
                    )
                    db.add(uca)
                else:
                    uca.role_id = uspec["role"].id
                    uca.is_active = True

        db.flush()

        # Step 5: User Permission Overrides
        print("\n[Step 4] Applying granular User Permission Overrides...")
        perms_by_key = {p.key: p for p in db.scalars(select(Permission)).all()}

        overrides_spec = [
            # QA Alpha Reviewer
            (
                users["qa.reviewer.alpha@example.test"].id,
                companies["ALPHA"].id,
                ["transactions.view", "reviews.view", "reviews.resolve"],
                OverrideEffect.ALLOW.value,
            ),
            (
                users["qa.reviewer.alpha@example.test"].id,
                companies["ALPHA"].id,
                ["transactions.export", "rules.update", "coa.update", "users.manage"],
                OverrideEffect.DENY.value,
            ),
            # QA Alpha Accountant
            (
                users["qa.accountant.alpha@example.test"].id,
                companies["ALPHA"].id,
                ["transactions.view", "transactions.confirm_classification", "coa.view", "coa.update", "journals.create_draft"],
                OverrideEffect.ALLOW.value,
            ),
            (
                users["qa.accountant.alpha@example.test"].id,
                companies["ALPHA"].id,
                ["journals.post"],
                OverrideEffect.DENY.value,
            ),
            # QA Alpha Read Only
            (
                users["qa.readonly.alpha@example.test"].id,
                companies["ALPHA"].id,
                [
                    "transactions.classify", "transactions.confirm_classification", "transactions.override_classification",
                    "reviews.resolve", "reviews.skip", "rules.create", "rules.update", "rules.delete",
                    "coa.create", "coa.update", "coa.map", "contacts.create", "contacts.update", "contacts.delete",
                    "journals.create_draft", "journals.post", "journals.void", "users.manage", "roles.manage", "permissions.manage",
                ],
                OverrideEffect.DENY.value,
            ),
        ]

        for uid, cid, perm_keys, effect in overrides_spec:
            for pkey in perm_keys:
                perm = perms_by_key.get(pkey)
                if not perm:
                    continue
                ovr = db.scalar(
                    select(UserPermissionOverride).where(
                        and_(
                            UserPermissionOverride.user_id == uid,
                            UserPermissionOverride.company_id == cid,
                            UserPermissionOverride.permission_id == perm.id,
                        )
                    )
                )
                if not ovr:
                    ovr = UserPermissionOverride(
                        user_id=uid,
                        company_id=cid,
                        permission_id=perm.id,
                        effect=effect,
                    )
                    db.add(ovr)
                else:
                    ovr.effect = effect

        db.flush()
        print("   User permission overrides configured.")

        # Step 6: Chart of Accounts for QA Alpha and QA Beta
        print("\n[Step 5] Seeding Chart of Accounts (COA) hierarchy...")
        coa_specs_alpha = [
            # Top-level headers (Parent accounts)
            {"code": "1000", "name": "Assets", "type": AccountType.ASSET, "subtype": "Current Asset", "parent": None, "normal": "DEBIT", "is_sys": True},
            {"code": "2000", "name": "Liabilities", "type": AccountType.LIABILITY, "subtype": "Current Liability", "parent": None, "normal": "CREDIT", "is_sys": True},
            {"code": "3000", "name": "Equity", "type": AccountType.EQUITY, "subtype": "Equity", "parent": None, "normal": "CREDIT", "is_sys": True},
            {"code": "4000", "name": "Income", "type": AccountType.INCOME, "subtype": "Operating Revenue", "parent": None, "normal": "CREDIT", "is_sys": True},
            {"code": "6000", "name": "Expenses", "type": AccountType.EXPENSE, "subtype": "Operating Expense", "parent": None, "normal": "DEBIT", "is_sys": True},

            # Level 1 under 1000 Assets
            {"code": "1100", "name": "Bank Accounts", "type": AccountType.ASSET, "subtype": "Cash & Cash Equivalents", "parent": "1000", "normal": "DEBIT", "is_sys": True},
            {"code": "1101", "name": "Commercial Bank QA Current", "type": AccountType.ASSET, "subtype": "Cash", "parent": "1100", "normal": "DEBIT", "is_sys": False},
            {"code": "1102", "name": "BOC QA Current", "type": AccountType.ASSET, "subtype": "Cash", "parent": "1100", "normal": "DEBIT", "is_sys": False},
            {"code": "1103", "name": "Sampath QA Savings", "type": AccountType.ASSET, "subtype": "Cash", "parent": "1100", "normal": "DEBIT", "is_sys": False},
            {"code": "1200", "name": "Accounts Receivable", "type": AccountType.ASSET, "subtype": "Current Asset", "parent": "1000", "normal": "DEBIT", "is_sys": False},
            {"code": "1250", "name": "Payment Gateway Clearing", "type": AccountType.ASSET, "subtype": "Clearing Account", "parent": "1000", "normal": "DEBIT", "is_sys": False},
            {"code": "1300", "name": "Loans / Advances Receivable", "type": AccountType.ASSET, "subtype": "Current Asset", "parent": "1000", "normal": "DEBIT", "is_sys": False},

            # Level 1 under 2000 Liabilities
            {"code": "2100", "name": "Accounts Payable", "type": AccountType.LIABILITY, "subtype": "Current Liability", "parent": "2000", "normal": "CREDIT", "is_sys": False},
            {"code": "2200", "name": "Loans Payable", "type": AccountType.LIABILITY, "subtype": "Current Liability", "parent": "2000", "normal": "CREDIT", "is_sys": False},
            {"code": "2300", "name": "Tax Payable", "type": AccountType.LIABILITY, "subtype": "Current Liability", "parent": "2000", "normal": "CREDIT", "is_sys": False},
            {"code": "2400", "name": "Salaries Payable", "type": AccountType.LIABILITY, "subtype": "Current Liability", "parent": "2000", "normal": "CREDIT", "is_sys": False},

            # Level 1 under 3000 Equity
            {"code": "3100", "name": "Share Capital", "type": AccountType.EQUITY, "subtype": "Equity", "parent": "3000", "normal": "CREDIT", "is_sys": False},
            {"code": "3200", "name": "Director Current Account", "type": AccountType.EQUITY, "subtype": "Equity", "parent": "3000", "normal": "CREDIT", "is_sys": False},

            # Level 1 under 4000 Income
            {"code": "4100", "name": "Sales Revenue", "type": AccountType.INCOME, "subtype": "Operating Revenue", "parent": "4000", "normal": "CREDIT", "is_sys": False},
            {"code": "4200", "name": "Service Revenue", "type": AccountType.INCOME, "subtype": "Operating Revenue", "parent": "4000", "normal": "CREDIT", "is_sys": False},
            {"code": "4300", "name": "Other Income", "type": AccountType.INCOME, "subtype": "Non-Operating Revenue", "parent": "4000", "normal": "CREDIT", "is_sys": False},

            # Level 1 under 6000 Expenses
            {"code": "6100", "name": "Salary Expense", "type": AccountType.EXPENSE, "subtype": "Payroll", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6200", "name": "Freelancer / Contractor Expense", "type": AccountType.EXPENSE, "subtype": "Contractors", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6300", "name": "Rent Expense", "type": AccountType.EXPENSE, "subtype": "Occupancy", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6400", "name": "Utilities", "type": AccountType.EXPENSE, "subtype": "Operating Expense", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6410", "name": "Electricity", "type": AccountType.EXPENSE, "subtype": "Utilities", "parent": "6400", "normal": "DEBIT", "is_sys": False},
            {"code": "6420", "name": "Water", "type": AccountType.EXPENSE, "subtype": "Utilities", "parent": "6400", "normal": "DEBIT", "is_sys": False},
            {"code": "6430", "name": "Telephone / Internet", "type": AccountType.EXPENSE, "subtype": "Utilities", "parent": "6400", "normal": "DEBIT", "is_sys": False},
            {"code": "6500", "name": "Fuel & Transport", "type": AccountType.EXPENSE, "subtype": "Transport", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6600", "name": "Software Subscriptions", "type": AccountType.EXPENSE, "subtype": "Technology", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6700", "name": "Cloud Hosting", "type": AccountType.EXPENSE, "subtype": "Technology", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6800", "name": "Bank Charges", "type": AccountType.EXPENSE, "subtype": "Finance Cost", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6810", "name": "Payment Gateway Fees", "type": AccountType.EXPENSE, "subtype": "Finance Cost", "parent": "6800", "normal": "DEBIT", "is_sys": False},
            {"code": "6900", "name": "Marketing", "type": AccountType.EXPENSE, "subtype": "Marketing", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "6950", "name": "Staff Welfare", "type": AccountType.EXPENSE, "subtype": "Payroll", "parent": "6000", "normal": "DEBIT", "is_sys": False},
            {"code": "7000", "name": "Interest Expense", "type": AccountType.EXPENSE, "subtype": "Finance Cost", "parent": "6000", "normal": "DEBIT", "is_sys": False},
        ]

        coa_alpha = {}
        for item in coa_specs_alpha:
            acc = db.scalar(
                select(ChartOfAccount).where(
                    and_(
                        ChartOfAccount.company_id == companies["ALPHA"].id,
                        ChartOfAccount.account_code == item["code"],
                    )
                )
            )
            parent_id = coa_alpha[item["parent"]].id if item["parent"] and item["parent"] in coa_alpha else None
            if not acc:
                acc = ChartOfAccount(
                    company_id=companies["ALPHA"].id,
                    account_code=item["code"],
                    account_name=item["name"],
                    account_type=item["type"],
                    account_subtype=item["subtype"],
                    parent_account_id=parent_id,
                    normal_balance=item["normal"],
                    is_system_account=item["is_sys"],
                    is_active=True,
                    status=COAStatus.ACTIVE,
                )
                db.add(acc)
                db.flush()
            else:
                acc.account_name = item["name"]
                acc.parent_account_id = parent_id
                acc.account_subtype = item["subtype"]
                acc.is_active = True
                db.flush()
            coa_alpha[item["code"]] = acc

        print(f"   Seeded {len(coa_alpha)} COA accounts for QA Alpha.")

        # COA for QA Beta (simple subset)
        coa_specs_beta = [
            {"code": "1101", "name": "Commercial Bank QA Current", "type": AccountType.ASSET, "subtype": "Cash", "normal": "DEBIT"},
            {"code": "4100", "name": "Sales Revenue", "type": AccountType.INCOME, "subtype": "Operating Revenue", "normal": "CREDIT"},
            {"code": "6000", "name": "Operating Expenses", "type": AccountType.EXPENSE, "subtype": "General Expense", "normal": "DEBIT"},
        ]
        coa_beta = {}
        for item in coa_specs_beta:
            acc = db.scalar(
                select(ChartOfAccount).where(
                    and_(
                        ChartOfAccount.company_id == companies["BETA"].id,
                        ChartOfAccount.account_code == item["code"],
                    )
                )
            )
            if not acc:
                acc = ChartOfAccount(
                    company_id=companies["BETA"].id,
                    account_code=item["code"],
                    account_name=item["name"],
                    account_type=item["type"],
                    account_subtype=item["subtype"],
                    normal_balance=item["normal"],
                    is_active=True,
                    status=COAStatus.ACTIVE,
                )
                db.add(acc)
                db.flush()
            coa_beta[item["code"]] = acc

        # Step 7: Bank Accounts
        print("\n[Step 6] Seeding 4 Synthetic Bank Accounts...")
        bank_specs = [
            # QA Alpha
            {
                "key": "ALPHA_COM",
                "comp": companies["ALPHA"],
                "bank": "Commercial Bank",
                "name": "QA Business Current",
                "acc_num": "QA-COM-0001",
                "cur": "LKR",
                "coa": coa_alpha["1101"],
                "opening": Decimal("100000.00"),
            },
            {
                "key": "ALPHA_BOC",
                "comp": companies["ALPHA"],
                "bank": "Bank of Ceylon",
                "name": "QA Operations",
                "acc_num": "QA-BOC-0002",
                "cur": "LKR",
                "coa": coa_alpha["1102"],
                "opening": Decimal("250000.00"),
            },
            {
                "key": "ALPHA_SAMP",
                "comp": companies["ALPHA"],
                "bank": "Sampath Bank",
                "name": "QA Savings",
                "acc_num": "QA-SAMP-0003",
                "cur": "LKR",
                "coa": coa_alpha["1103"],
                "opening": Decimal("500000.00"),
            },
            # QA Beta
            {
                "key": "BETA_COM",
                "comp": companies["BETA"],
                "bank": "Commercial Bank",
                "name": "QA Beta Primary Account",
                "acc_num": "QA-BETA-0001",
                "cur": "LKR",
                "coa": coa_beta["1101"],
                "opening": Decimal("50000.00"),
            },
        ]

        bank_accounts = {}
        for bspec in bank_specs:
            ba = db.scalar(
                select(BankAccount).where(
                    and_(
                        BankAccount.company_id == bspec["comp"].id,
                        BankAccount.account_number == bspec["acc_num"],
                    )
                )
            )
            if not ba:
                ba = BankAccount(
                    company_id=bspec["comp"].id,
                    bank_name=bspec["bank"],
                    account_name=bspec["name"],
                    account_number=bspec["acc_num"],
                    currency=bspec["cur"],
                    chart_account_id=bspec["coa"].id,
                    opening_balance=bspec["opening"],
                    is_active=True,
                )
                db.add(ba)
                db.flush()
                print(f"   Created Bank Account {ba.id}: {ba.bank_name} - {ba.account_number} ({ba.currency} {ba.opening_balance})")
            else:
                ba.chart_account_id = bspec["coa"].id
                ba.opening_balance = bspec["opening"]
                ba.is_active = True
                db.flush()
                print(f"   Updated Bank Account {ba.id}: {ba.bank_name} - {ba.account_number}")
            bank_accounts[bspec["key"]] = ba

        # Step 8: Contacts / Merchants (11 for QA Alpha)
        print("\n[Step 7] Seeding 11 Synthetic Contacts / Merchants for QA Alpha...")
        contacts_specs = [
            {"name": "Amazon Web Services", "type": ContactType.SUPPLIER, "coa": "6700", "tax": "QA-TAX-AWS-01"},
            {"name": "Dialog Axiata", "type": ContactType.SUPPLIER, "coa": "6430", "tax": "QA-TAX-DIA-02"},
            {"name": "Google Cloud", "type": ContactType.SUPPLIER, "coa": "6700", "tax": "QA-TAX-GCP-03"},
            {"name": "Meta Ads", "type": ContactType.SUPPLIER, "coa": "6900", "tax": "QA-TAX-MET-04"},
            {"name": "Uber Sri Lanka", "type": ContactType.SUPPLIER, "coa": "6500", "tax": "QA-TAX-UBR-05"},
            {"name": "PayHere", "type": ContactType.OTHER, "coa": "1250", "tax": "QA-TAX-PAY-06"},
            {"name": "QA Office Landlord", "type": ContactType.SUPPLIER, "coa": "6300", "tax": "QA-TAX-LND-07"},
            {"name": "QA Employee Reshanthi", "type": ContactType.EMPLOYEE, "coa": "6100", "tax": "QA-TAX-EMP-08"},
            {"name": "QA Freelancer Hashan", "type": ContactType.SUPPLIER, "coa": "6200", "tax": "QA-TAX-FRL-09"},
            {"name": "QA Customer 001", "type": ContactType.CUSTOMER, "coa": "4100", "tax": "QA-TAX-CST-10"},
            {"name": "QA Director Dilan", "type": ContactType.DIRECTOR, "coa": "3200", "tax": "QA-TAX-DIR-11"},
        ]

        contacts_alpha = {}
        for cspec in contacts_specs:
            cnt = db.scalar(
                select(Contact).where(
                    and_(
                        Contact.company_id == companies["ALPHA"].id,
                        Contact.name == cspec["name"],
                    )
                )
            )
            coa_id = coa_alpha[cspec["coa"]].id if cspec["coa"] in coa_alpha else None
            if not cnt:
                cnt = Contact(
                    company_id=companies["ALPHA"].id,
                    name=cspec["name"],
                    type=cspec["type"],
                    default_account_id=coa_id,
                    tax_number=cspec["tax"],
                    is_active=True,
                )
                db.add(cnt)
                db.flush()
            else:
                cnt.type = cspec["type"]
                cnt.default_account_id = coa_id
                cnt.is_active = True
                db.flush()
            contacts_alpha[cspec["name"]] = cnt
        print(f"   Seeded {len(contacts_alpha)} Contacts for QA Alpha.")

        # Step 9: Classification Rules (8 for QA Alpha)
        print("\n[Step 8] Seeding 8 Deterministic Classification Rules for QA Alpha...")
        rules_specs = [
            {"name": "Rule 1: AWS Hosting", "match_type": RuleMatchType.CONTAINS, "pattern": "AWS", "dir": Direction.OUT, "coa": "6700", "prio": 10, "conf": Decimal("0.9800"), "cnt": "Amazon Web Services", "purpose": "Cloud Hosting"},
            {"name": "Rule 2: Dialog Telecom", "match_type": RuleMatchType.CONTAINS, "pattern": "DIALOG", "dir": Direction.OUT, "coa": "6430", "prio": 20, "conf": Decimal("0.9700"), "cnt": "Dialog Axiata", "purpose": "Telephone / Internet"},
            {"name": "Rule 3: PayHere Settlement", "match_type": RuleMatchType.PREFIX, "pattern": "PAYHERE", "dir": Direction.IN, "coa": "1250", "prio": 15, "conf": Decimal("0.9500"), "cnt": "PayHere", "purpose": "Payment Gateway Clearing"},
            {"name": "Rule 4: Staff Salary", "match_type": RuleMatchType.CONTAINS, "pattern": "SALARY", "dir": Direction.OUT, "coa": "6100", "prio": 30, "conf": Decimal("0.9500"), "cnt": "QA Employee Reshanthi", "purpose": "Salary Expense"},
            {"name": "Rule 5: Uber Transport", "match_type": RuleMatchType.CONTAINS, "pattern": "UBER", "dir": Direction.OUT, "coa": "6500", "prio": 40, "conf": Decimal("0.9000"), "cnt": "Uber Sri Lanka", "purpose": "Fuel & Transport"},
            {"name": "Rule 6: Bank Charges", "match_type": RuleMatchType.CONTAINS, "pattern": "BANK CHARGE", "dir": Direction.OUT, "coa": "6800", "prio": 5, "conf": Decimal("1.0000"), "cnt": None, "purpose": "Bank Charges"},
            {"name": "Rule 7: Meta Ads", "match_type": RuleMatchType.CONTAINS, "pattern": "META ADS", "dir": Direction.OUT, "coa": "6900", "prio": 50, "conf": Decimal("0.9200"), "cnt": "Meta Ads", "purpose": "Marketing"},
            {"name": "Rule 8: Office Rent", "match_type": RuleMatchType.CONTAINS, "pattern": "OFFICE RENT", "dir": Direction.OUT, "coa": "6300", "prio": 25, "conf": Decimal("0.9600"), "cnt": "QA Office Landlord", "purpose": "Rent Expense"},
        ]

        rules_alpha = {}
        for rspec in rules_specs:
            rule = db.scalar(
                select(TransactionRule).where(
                    and_(
                        TransactionRule.company_id == companies["ALPHA"].id,
                        TransactionRule.rule_name == rspec["name"],
                    )
                )
            )
            target_coa = coa_alpha[rspec["coa"]].id
            cnt_id = contacts_alpha[rspec["cnt"]].id if rspec["cnt"] and rspec["cnt"] in contacts_alpha else None
            if not rule:
                rule = TransactionRule(
                    company_id=companies["ALPHA"].id,
                    rule_name=rspec["name"],
                    match_type=rspec["match_type"],
                    match_pattern=rspec["pattern"],
                    direction=rspec["dir"],
                    account_id=target_coa,
                    counterparty_id=cnt_id,
                    priority=rspec["prio"],
                    confidence=rspec["conf"],
                    classification_type=rspec["purpose"],
                    auto_apply=True,
                    is_active=True,
                )
                db.add(rule)
                db.flush()
            else:
                rule.account_id = target_coa
                rule.counterparty_id = cnt_id
                rule.priority = rspec["prio"]
                rule.confidence = rspec["conf"]
                rule.is_active = True
                db.flush()
            rules_alpha[rspec["name"]] = rule
        print(f"   Seeded {len(rules_alpha)} Classification Rules for QA Alpha.")

        # Step 10: Statement Imports (6 for Alpha, 1 for Beta)
        print("\n[Step 9] Seeding 7 Statement Imports...")
        import_specs = [
            # QA Alpha
            {
                "key": "ALPHA_IMP_1",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_COM"],
                "filename": "QA_CLEAN_OCT_2026.csv",
                "status": ImportStatus.RECONCILED,
                "start": date(2026, 10, 1),
                "end": date(2026, 10, 15),
                "open": Decimal("100000.00"),
                "debit": Decimal("47450.00"),
                "credit": Decimal("132500.00"),
                "close": Decimal("185050.00"),  # 100000 + 132500 - 47450 = 185050 exactly!
                "count": 14,
            },
            {
                "key": "ALPHA_IMP_2",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_COM"],
                "filename": "QA_AI_REVIEW_OCT_2026.csv",
                "status": ImportStatus.NEEDS_REVIEW,
                "start": date(2026, 10, 16),
                "end": date(2026, 10, 31),
                "open": Decimal("185050.00"),
                "debit": Decimal("352350.00"),
                "credit": Decimal("278512.72"),
                "close": Decimal("111212.72"),
                "count": 18,
            },
            {
                "key": "ALPHA_IMP_3",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_BOC"],
                "filename": "QA_DUPLICATE_NOV_2026.csv",
                "status": ImportStatus.NEEDS_REVIEW,
                "start": date(2026, 11, 1),
                "end": date(2026, 11, 15),
                "open": Decimal("250000.00"),
                "debit": Decimal("81500.00"),
                "credit": Decimal("140000.00"),
                "close": Decimal("308500.00"),
                "count": 15,
            },
            {
                "key": "ALPHA_IMP_4",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_SAMP"],
                "filename": "QA_RECONCILIATION_ERROR.csv",
                "status": ImportStatus.RECONCILIATION_ERROR,
                "start": date(2026, 9, 1),
                "end": date(2026, 9, 30),
                "open": Decimal("500000.00"),
                "debit": Decimal("25000.00"),
                "credit": Decimal("60000.00"),
                # Mathematical: 500000 + 60000 - 25000 = 535000.00
                # Stated Closing: 535100.00 -> EXACT VARIANCE 100.00
                "close": Decimal("535100.00"),
                "count": 10,
            },
            {
                "key": "ALPHA_IMP_5",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_BOC"],
                "filename": "QA_PARSING.csv",
                "status": ImportStatus.EXTRACTED,
                "start": date(2026, 8, 1),
                "end": date(2026, 8, 31),
                "open": Decimal("200000.00"),
                "debit": Decimal("110000.00"),
                "credit": Decimal("170000.00"),
                "close": Decimal("260000.00"),
                "count": 15,
            },
            {
                "key": "ALPHA_IMP_6",
                "comp": companies["ALPHA"],
                "bank": bank_accounts["ALPHA_COM"],
                "filename": "QA_COMPLETED.csv",
                "status": ImportStatus.COMPLETED,
                "start": date(2026, 5, 1),
                "end": date(2026, 7, 31),
                "open": Decimal("250000.00"),
                "debit": Decimal("387000.00"),
                "credit": Decimal("520000.00"),
                "close": Decimal("383000.00"),
                "count": 20,
            },
            # QA Beta
            {
                "key": "BETA_IMP_1",
                "comp": companies["BETA"],
                "bank": bank_accounts["BETA_COM"],
                "filename": "QA_BETA_OCT_2026.csv",
                "status": ImportStatus.COMPLETED,
                "start": date(2026, 10, 1),
                "end": date(2026, 10, 31),
                "open": Decimal("50000.00"),
                "debit": Decimal("15000.00"),
                "credit": Decimal("40000.00"),
                "close": Decimal("75000.00"),
                "count": 10,
            },
        ]

        imports = {}
        for ispec in import_specs:
            imp = db.scalar(
                select(BankStatementImport).where(
                    and_(
                        BankStatementImport.company_id == ispec["comp"].id,
                        BankStatementImport.file_name == ispec["filename"],
                    )
                )
            )
            now_dt = datetime.now(timezone.utc)
            if not imp:
                imp = BankStatementImport(
                    company_id=ispec["comp"].id,
                    bank_account_id=ispec["bank"].id,
                    file_name=ispec["filename"],
                    file_type="csv",
                    statement_account_number=ispec["bank"].account_number,
                    statement_start_date=ispec["start"],
                    statement_end_date=ispec["end"],
                    opening_balance=ispec["open"],
                    closing_balance=ispec["close"],
                    total_debit=ispec["debit"],
                    total_credit=ispec["credit"],
                    transaction_count=ispec["count"],
                    import_status=ispec["status"],
                    uploaded_by=1,
                    uploaded_at=now_dt,
                    processed_at=now_dt if ispec["status"] != ImportStatus.UPLOADED else None,
                    reconciled_at=now_dt if ispec["status"] in (ImportStatus.RECONCILED, ImportStatus.COMPLETED) else None,
                )
                db.add(imp)
                db.flush()
                print(f"   Created Import {imp.id}: {imp.file_name} ({imp.import_status.value})")
            else:
                imp.import_status = ispec["status"]
                imp.opening_balance = ispec["open"]
                imp.closing_balance = ispec["close"]
                imp.total_debit = ispec["debit"]
                imp.total_credit = ispec["credit"]
                imp.transaction_count = ispec["count"]
                db.flush()
                print(f"   Updated Import {imp.id}: {imp.file_name} ({imp.import_status.value})")
            imports[ispec["key"]] = imp

        # Step 11: Synthetic Transactions & Classifications & Review Queue
        print("\n[Step 10] Generating rich synthetic transactions dataset (105+ records)...")

        # Helper function to create transaction + classification + review item
        seeded_tx_count = 0
        review_items_created = 0

        # Detailed transaction specifications for QA Alpha
        # 14 Clean Transactions for ALPHA_IMP_1 (QA_CLEAN_OCT_2026.csv)
        # Sum debits = 47,450.00, Sum credits = 132,500.00
        clean_tx_specs = [
            # Credits (Total = 132,500.00)
            {"date": date(2026, 10, 2), "desc": "PAYHERE_FT261001 SETTLEMENT", "ref": "QA-SET-001", "type": "DEPOSIT", "amt": Decimal("50000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "1250", "conf": Decimal("0.9500"), "src": ClassificationSource.RULE, "cnt": "PayHere", "purpose": "Payment Gateway Clearing"},
            {"date": date(2026, 10, 5), "desc": "CUSTOMER REMITTANCE ACME CORP", "ref": "QA-INV-9901", "type": "WIRE", "amt": Decimal("45000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "src": ClassificationSource.MERCHANT_MAPPING, "cnt": "QA Customer 001", "purpose": "Sales Revenue"},
            {"date": date(2026, 10, 8), "desc": "PAYHERE_FT261002 SETTLEMENT", "ref": "QA-SET-002", "type": "DEPOSIT", "amt": Decimal("22500.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "1250", "conf": Decimal("0.9500"), "src": ClassificationSource.RULE, "cnt": "PayHere", "purpose": "Payment Gateway Clearing"},
            {"date": date(2026, 10, 12), "desc": "INTEREST CREDIT MONTHLY", "ref": "QA-INT-001", "type": "DEPOSIT", "amt": Decimal("15000.00"), "dir": Direction.IN, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "4300", "conf": Decimal("0.9000"), "src": ClassificationSource.RULE, "cnt": None, "purpose": "Other Income"},

            # Debits (Total = 47,450.00)
            {"date": date(2026, 10, 3), "desc": "AWS EMEA 937291 CLOUD USAGE", "ref": "QA-AWS-101", "type": "ACH", "amt": Decimal("18500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6700", "conf": Decimal("0.9800"), "src": ClassificationSource.RULE, "cnt": "Amazon Web Services", "purpose": "Cloud Hosting"},
            {"date": date(2026, 10, 4), "desc": "DIALOG AXIATA CORPORATE BILL", "ref": "QA-DIA-102", "type": "ACH", "amt": Decimal("7450.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6430", "conf": Decimal("0.9700"), "src": ClassificationSource.RULE, "cnt": "Dialog Axiata", "purpose": "Telephone / Internet"},
            {"date": date(2026, 10, 6), "desc": "BANK CHARGE ONLINE TRANSFER FEE", "ref": "QA-BNK-103", "type": "FEE", "amt": Decimal("1250.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6800", "conf": Decimal("1.0000"), "src": ClassificationSource.RULE, "cnt": None, "purpose": "Bank Charges"},
            {"date": date(2026, 10, 7), "desc": "UBER SRI LANKA TRIP CORPORATE", "ref": "QA-UBR-104", "type": "POS", "amt": Decimal("3200.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6500", "conf": Decimal("0.9000"), "src": ClassificationSource.RULE, "cnt": "Uber Sri Lanka", "purpose": "Fuel & Transport"},
            {"date": date(2026, 10, 9), "desc": "GOOGLE CLOUD PLATFORM OCT", "ref": "QA-GCP-105", "type": "ACH", "amt": Decimal("9500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6700", "conf": Decimal("0.9500"), "src": ClassificationSource.RULE, "cnt": "Google Cloud", "purpose": "Cloud Hosting"},
            {"date": date(2026, 10, 10), "desc": "META ADS MARKETING CAMPAIGN", "ref": "QA-MET-106", "type": "ACH", "amt": Decimal("4500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6900", "conf": Decimal("0.9200"), "src": ClassificationSource.RULE, "cnt": "Meta Ads", "purpose": "Marketing"},
            {"date": date(2026, 10, 11), "desc": "BANK CHARGE MONTHLY STATEMENT", "ref": "QA-BNK-107", "type": "FEE", "amt": Decimal("500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "src": ClassificationSource.RULE, "cnt": None, "purpose": "Bank Charges"},
            {"date": date(2026, 10, 13), "desc": "WATER SUPPLY BOARD COMMERCIAL", "ref": "QA-UTL-108", "type": "ACH", "amt": Decimal("1200.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6420", "conf": Decimal("0.8900"), "src": ClassificationSource.HISTORY, "cnt": None, "purpose": "Water"},
            {"date": date(2026, 10, 14), "desc": "CEB ELECTRICITY BILL FORT", "ref": "QA-UTL-109", "type": "ACH", "amt": Decimal("850.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6410", "conf": Decimal("0.8500"), "src": ClassificationSource.HISTORY, "cnt": None, "purpose": "Electricity"},
            {"date": date(2026, 10, 15), "desc": "PETTY CASH TOP-UP VOUCHER", "ref": "QA-CSH-110", "type": "POS", "amt": Decimal("500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6950", "conf": Decimal("0.7000"), "src": ClassificationSource.USER, "cnt": None, "purpose": "Staff Welfare"},
        ]

        def persist_batch(tx_list, import_obj, bank_acc, company_obj, start_balance):
            nonlocal seeded_tx_count, review_items_created
            running = start_balance
            created_txs = []
            now_utc = datetime.now(timezone.utc)

            for idx, item in enumerate(tx_list, 1):
                amt = item["amt"]
                direction = item["dir"]
                debit = amt if direction == Direction.OUT else Decimal("0.00")
                credit = amt if direction == Direction.IN else Decimal("0.00")

                if direction == Direction.IN:
                    running += amt
                else:
                    running -= amt

                fingerprint = compute_transaction_fingerprint(
                    bank_account_id=bank_acc.id,
                    transaction_date=item["date"].isoformat(),
                    amount=amt,
                    original_description=item["desc"],
                    transaction_reference=item.get("ref"),
                    balance=running,
                )

                # Upsert transaction
                tx = db.scalar(
                    select(BankTransaction).where(
                        and_(
                            BankTransaction.company_id == company_obj.id,
                            BankTransaction.bank_account_id == bank_acc.id,
                            BankTransaction.original_description == item["desc"],
                            BankTransaction.transaction_date == item["date"],
                            BankTransaction.transaction_reference == item.get("ref"),
                        )
                    )
                )

                dup_status = item.get("dup_status", DuplicateStatus.UNIQUE)
                proc_status = item["status"]

                if not tx:
                    tx = BankTransaction(
                        company_id=company_obj.id,
                        bank_account_id=bank_acc.id,
                        statement_import_id=import_obj.id if import_obj else None,
                        transaction_date=item["date"],
                        original_description=item["desc"],
                        transaction_reference=item.get("ref"),
                        transaction_type=item.get("type", "ACH"),
                        debit_amount=debit,
                        credit_amount=credit,
                        amount=amt,
                        direction=direction,
                        balance=running,
                        currency=bank_acc.currency,
                        source_row_number=idx,
                        fingerprint=fingerprint,
                        duplicate_status=dup_status,
                        processing_status=proc_status,
                    )
                    db.add(tx)
                    db.flush()
                    seeded_tx_count += 1
                else:
                    tx.amount = amt
                    tx.debit_amount = debit
                    tx.credit_amount = credit
                    tx.direction = direction
                    tx.balance = running
                    tx.duplicate_status = dup_status
                    tx.processing_status = proc_status
                    tx.statement_import_id = import_obj.id if import_obj else None
                    db.flush()

                created_txs.append(tx)

                # Add or update classification
                coa_code = item.get("coa")
                suggested_coa = None
                if coa_code:
                    suggested_coa = coa_alpha.get(coa_code) or coa_beta.get(coa_code)

                cnt_name = item.get("cnt")
                cnt_obj = contacts_alpha.get(cnt_name) if cnt_name else None

                clf = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == tx.id))
                conf_val = item.get("conf")
                requires_rev = proc_status == TransactionStatus.NEEDS_REVIEW
                is_confirmed = proc_status in (TransactionStatus.CONFIRMED, TransactionStatus.POSTED, TransactionStatus.JOURNAL_CREATED)

                if not clf:
                    clf = TransactionClassification(
                        bank_transaction_id=tx.id,
                        company_id=company_obj.id,
                        normalized_description=item["desc"].strip().title(),
                        merchant_name=cnt_name or item.get("merchant"),
                        transaction_purpose=item.get("purpose"),
                        classification_type=item.get("purpose"),
                        suggested_account_id=suggested_coa.id if suggested_coa else None,
                        counterparty_type=cnt_obj.type if cnt_obj else None,
                        counterparty_id=cnt_obj.id if cnt_obj else None,
                        ai_confidence=conf_val,
                        classification_source=item.get("src", ClassificationSource.AI),
                        requires_review=requires_rev,
                        user_confirmed=is_confirmed,
                        confirmed_by=1 if is_confirmed else None,
                        confirmed_at=now_utc if is_confirmed else None,
                        ai_reason=item.get("reason", f"Matched via {item.get('src', ClassificationSource.AI).value}"),
                    )
                    db.add(clf)
                else:
                    clf.suggested_account_id = suggested_coa.id if suggested_coa else None
                    clf.ai_confidence = conf_val
                    clf.requires_review = requires_rev
                    clf.user_confirmed = is_confirmed
                    clf.classification_source = item.get("src", ClassificationSource.AI)
                    clf.transaction_purpose = item.get("purpose")
                db.flush()

                # Add Review Queue item if specified
                review_cfg = item.get("review")
                if review_cfg:
                    rq = db.scalar(select(TransactionReviewQueue).where(TransactionReviewQueue.bank_transaction_id == tx.id))
                    q_status = review_cfg.get("status", ReviewStatus.PENDING)
                    if not rq:
                        rq = TransactionReviewQueue(
                            bank_transaction_id=tx.id,
                            suggested_account_id=suggested_coa.id if suggested_coa else None,
                            suggested_classification=item.get("purpose"),
                            confidence=conf_val,
                            question=review_cfg.get("question", "Please confirm classification category."),
                            status=q_status,
                            user_answer=review_cfg.get("user_answer"),
                            resolved_by=1 if q_status == ReviewStatus.RESOLVED else None,
                            resolved_at=now_utc if q_status == ReviewStatus.RESOLVED else None,
                        )
                        db.add(rq)
                        review_items_created += 1
                    else:
                        rq.status = q_status
                        rq.confidence = conf_val
                        rq.user_answer = review_cfg.get("user_answer")
                    db.flush()

            return created_txs

        # Persist Batch 1 (Clean Reconciled)
        persist_batch(clean_tx_specs, imports["ALPHA_IMP_1"], bank_accounts["ALPHA_COM"], companies["ALPHA"], Decimal("100000.00"))

        # Batch 2: AI Review & Low Confidence Cases (ALPHA_IMP_2: QA_AI_REVIEW_OCT_2026.csv)
        # Includes boundary confidences (90, 89, 70, 69, 50, 25, 20) and review items
        review_batch_specs = [
            # Low Confidence Review items (< 70%)
            {
                "date": date(2026, 10, 16),
                "desc": "ERM1279007695 WIRE TRANSFER REF 99",
                "ref": "QA-ERM-001",
                "type": "WIRE",
                "amt": Decimal("91512.72"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "4300",
                "conf": Decimal("0.2500"),  # 25% Boundary
                "src": ClassificationSource.AI,
                "purpose": "UNKNOWN_INCOMING",
                "reason": "Low confidence pattern for unlisted wire reference ERM.",
                "review": {"status": ReviewStatus.PENDING, "question": "Ambiguous incoming wire ERM1279007695. Please allocate to Customer or Advance."},
            },
            {
                "date": date(2026, 10, 17),
                "desc": "japan loan int facility 04 installment",
                "ref": "QA-LON-002",
                "type": "ACH",
                "amt": Decimal("63000.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "7000",
                "conf": Decimal("0.4500"),  # 45% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Interest Expense / Loan",
                "reason": "Contains loan keyword but unclear if principal or interest split.",
                "review": {"status": ReviewStatus.PENDING, "question": "Installment payment: Split required between 2200 Loans Payable and 7000 Interest Expense?"},
            },
            {
                "date": date(2026, 10, 18),
                "desc": "Cash Deposit 099 Fort Branch",
                "ref": "QA-CSH-003",
                "type": "DEPOSIT",
                "amt": Decimal("2000.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "4300",
                "conf": Decimal("0.3500"),  # 35% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Cash Deposit Ambiguous",
                "reason": "Direct branch counter cash deposit without reference.",
                "review": {"status": ReviewStatus.PENDING, "question": "Unreferenced counter cash deposit. Identify depositor or cash sales voucher."},
            },
            {
                "date": date(2026, 10, 19),
                "desc": "VSRTFR-dilan",
                "ref": "QA-DIR-004",
                "type": "WIRE",
                "amt": Decimal("47500.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "3200",
                "conf": Decimal("0.6200"),  # 62% Boundary
                "src": ClassificationSource.SIMILARITY,
                "cnt": "QA Director Dilan",
                "purpose": "Director Current Account",
                "reason": "Suggested Director Funds injection from Director Dilan.",
                "review": {"status": ReviewStatus.PENDING, "question": "Is this a director capital contribution, loan advance, or reimbursement?"},
            },
            {
                "date": date(2026, 10, 20),
                "desc": "UNKNOWN MERCHANT 88421",
                "ref": "QA-UNK-005",
                "type": "POS",
                "amt": Decimal("4800.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": None,
                "conf": Decimal("0.2000"),  # 20% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Unclassified Outflow",
                "reason": "Unrecognized merchant ID.",
                "review": {"status": ReviewStatus.PENDING, "question": "Unknown merchant terminal 88421. Specify counterparty and expense account."},
            },

            # Medium Confidence Review items (70% - 89%)
            {
                "date": date(2026, 10, 21),
                "desc": "PAYHERE_FT261005",
                "ref": "QA-SET-005",
                "type": "DEPOSIT",
                "amt": Decimal("82500.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "1250",
                "conf": Decimal("0.8200"),  # 82% Boundary
                "src": ClassificationSource.RULE,
                "cnt": "PayHere",
                "purpose": "Payment Gateway Clearing",
                "review": {"status": ReviewStatus.PENDING, "question": "PayHere batch settlement FT261005. Confirm net deposit vs gateway fees."},
            },
            {
                "date": date(2026, 10, 22),
                "desc": "UNKNOWN SOFTWARE SERVICE",
                "ref": "QA-SFT-006",
                "type": "ACH",
                "amt": Decimal("12500.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "6600",
                "conf": Decimal("0.7200"),  # 72% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Software Subscriptions",
                "review": {"status": ReviewStatus.PENDING, "question": "Confirm subscription mapping for SaaS tool to 6600 Software Subscriptions."},
            },
            {
                "date": date(2026, 10, 23),
                "desc": "COURIER EXPEDITE SVCS COLOMBO",
                "ref": "QA-LOG-007",
                "type": "POS",
                "amt": Decimal("4350.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "6500",
                "conf": Decimal("0.8500"),  # 85% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Fuel & Transport",
                "review": {"status": ReviewStatus.PENDING, "question": "Verify dispatch delivery charge allocated to 6500 Fuel & Transport."},
            },
            {
                "date": date(2026, 10, 24),
                "desc": "MISC OFFICE SUPPLIES WHOLESALE",
                "ref": "QA-SUP-008",
                "type": "POS",
                "amt": Decimal("6800.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "6950",
                "conf": Decimal("0.7800"),  # 78% Boundary
                "src": ClassificationSource.AI,
                "purpose": "Staff Welfare",
                "review": {"status": ReviewStatus.PENDING, "question": "Stationery or staff welfare? Please select account category."},
            },

            # Unclassified Review items (2 items)
            {
                "date": date(2026, 10, 25),
                "desc": "MYSTERY WIRE INCOMING 77112",
                "ref": "QA-MYS-009",
                "type": "WIRE",
                "amt": Decimal("55000.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": None,
                "conf": None,
                "src": ClassificationSource.AI,
                "purpose": "Unclassified",
                "review": {"status": ReviewStatus.PENDING, "question": "Incoming wire without matching party. Please specify revenue account."},
            },
            {
                "date": date(2026, 10, 26),
                "desc": "UNIDENTIFIED DEBIT 9091",
                "ref": "QA-DBT-010",
                "type": "ACH",
                "amt": Decimal("3400.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": None,
                "conf": None,
                "src": ClassificationSource.AI,
                "purpose": "Unclassified",
                "review": {"status": ReviewStatus.PENDING, "question": "Unidentified bank debit entry. Please identify department or reverse."},
            },

            # Boundary Testing (89% and 69% Edge values)
            {
                "date": date(2026, 10, 27),
                "desc": "FREELANCER HASHAN SPRINT 12",
                "ref": "QA-FRL-011",
                "type": "WIRE",
                "amt": Decimal("45000.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.AUTO_CLASSIFIED,
                "coa": "6200",
                "conf": Decimal("0.8900"),  # 89% Boundary (Medium top)
                "src": ClassificationSource.HISTORY,
                "cnt": "QA Freelancer Hashan",
                "purpose": "Freelancer / Contractor Expense",
            },
            {
                "date": date(2026, 10, 28),
                "desc": "SUB CONTRACT SPECIALIST JANITH",
                "ref": "QA-SUB-012",
                "type": "WIRE",
                "amt": Decimal("18000.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.AUTO_CLASSIFIED,
                "coa": "6200",
                "conf": Decimal("0.6900"),  # 69% Boundary (Low top)
                "src": ClassificationSource.SIMILARITY,
                "purpose": "Freelancer / Contractor Expense",
            },

            # Resolved Review items (3 items marked RESOLVED today)
            {
                "date": date(2026, 10, 29),
                "desc": "UBER TRIP PVT AIRPORT CONG",
                "ref": "QA-UBR-013",
                "type": "POS",
                "amt": Decimal("6400.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.CONFIRMED,
                "coa": "6500",
                "conf": Decimal("0.8800"),
                "src": ClassificationSource.USER,
                "cnt": "Uber Sri Lanka",
                "purpose": "Fuel & Transport",
                "review": {
                    "status": ReviewStatus.RESOLVED,
                    "question": "Airport travel surcharge confirmation.",
                    "user_answer": "Confirmed: Airport business transit allocated to Fuel & Transport.",
                },
            },
            {
                "date": date(2026, 10, 30),
                "desc": "DIALOG HOME BROADBAND HQ SUPPORT",
                "ref": "QA-DIA-014",
                "type": "ACH",
                "amt": Decimal("3100.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.CONFIRMED,
                "coa": "6430",
                "conf": Decimal("0.7500"),
                "src": ClassificationSource.USER,
                "cnt": "Dialog Axiata",
                "purpose": "Telephone / Internet",
                "review": {
                    "status": ReviewStatus.RESOLVED,
                    "question": "Broadband support charge.",
                    "user_answer": "Confirmed as secondary backup connectivity line.",
                },
            },
            {
                "date": date(2026, 10, 31),
                "desc": "RESOLVED DUPLICATE PAYMENT CHECK",
                "ref": "QA-DUP-015",
                "type": "ACH",
                "amt": Decimal("8000.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.CONFIRMED,
                "coa": "6100",
                "conf": Decimal("0.8500"),
                "src": ClassificationSource.USER,
                "purpose": "Salary Expense",
                "review": {
                    "status": ReviewStatus.RESOLVED,
                    "question": "Investigate possible duplicated staff stipend.",
                    "user_answer": "Audited: Separate shift allowance for night support.",
                },
            },

            # Additional standard records for batch balance
            {"date": date(2026, 10, 31), "desc": "SALARY RESHANTHI DIRECT CREDIT", "ref": "QA-SAL-016", "type": "ACH", "amt": Decimal("175000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6100", "conf": Decimal("0.9500"), "src": ClassificationSource.RULE, "cnt": "QA Employee Reshanthi", "purpose": "Salary Expense"},
            {"date": date(2026, 10, 31), "desc": "INTEREST PAYABLE ACCRUAL OFFSET", "ref": "QA-INT-017", "type": "ACH", "amt": Decimal("1500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "7000", "conf": Decimal("0.9000"), "src": ClassificationSource.RULE, "purpose": "Interest Expense"},
            {"date": date(2026, 10, 31), "desc": "BANK CHARGE SYSTEM AUTOMATION", "ref": "QA-BNK-018", "type": "FEE", "amt": Decimal("500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "src": ClassificationSource.RULE, "purpose": "Bank Charges"},
        ]

        persist_batch(review_batch_specs, imports["ALPHA_IMP_2"], bank_accounts["ALPHA_COM"], companies["ALPHA"], Decimal("185050.00"))

        # Batch 3: Duplicates & Overlaps (ALPHA_IMP_3: QA_DUPLICATE_NOV_2026.csv)
        duplicate_batch_specs = [
            # Case A: Same account, date, amount, description, ref, balance -> Flag POSSIBLE_DUPLICATE
            {"date": date(2026, 11, 2), "desc": "OFFICE STATIONERY PURCHASE", "ref": "QA-INV-4411", "type": "POS", "amt": Decimal("3500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6950", "conf": Decimal("0.9000"), "purpose": "Staff Welfare", "dup_status": DuplicateStatus.UNIQUE},
            {
                "date": date(2026, 11, 2),
                "desc": "OFFICE STATIONERY PURCHASE",
                "ref": "QA-INV-4411",
                "type": "POS",
                "amt": Decimal("3500.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "6950",
                "conf": Decimal("0.5000"),
                "purpose": "Staff Welfare",
                "dup_status": DuplicateStatus.POSSIBLE_DUPLICATE,
                "review": {"status": ReviewStatus.PENDING, "question": "Potential duplicate: Identical date, amount, and reference QA-INV-4411."},
            },

            # Case B: Same date, same amount, DIFFERENT reference -> UNIQUE (Do not flag confirmed duplicate)
            {"date": date(2026, 11, 3), "desc": "CLIENT LUNCH REIMBURSEMENT", "ref": "QA-POS-101", "type": "POS", "amt": Decimal("2500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6950", "conf": Decimal("0.9000"), "purpose": "Staff Welfare", "dup_status": DuplicateStatus.UNIQUE},
            {"date": date(2026, 11, 3), "desc": "CLIENT LUNCH REIMBURSEMENT", "ref": "QA-POS-102", "type": "POS", "amt": Decimal("2500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6950", "conf": Decimal("0.9000"), "purpose": "Staff Welfare", "dup_status": DuplicateStatus.UNIQUE},

            # Case D: Confirmed Duplicate (Original preserved, Duplicate marked CONFIRMED_DUPLICATE)
            {"date": date(2026, 11, 4), "desc": "ANNUAL DOMAIN HOSTING RENEWAL", "ref": "QA-DOM-201", "type": "ACH", "amt": Decimal("8500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6700", "conf": Decimal("0.9500"), "purpose": "Cloud Hosting", "dup_status": DuplicateStatus.UNIQUE},
            {"date": date(2026, 11, 4), "desc": "ANNUAL DOMAIN HOSTING RENEWAL", "ref": "QA-DOM-201", "type": "ACH", "amt": Decimal("8500.00"), "dir": Direction.OUT, "status": TransactionStatus.DUPLICATE, "coa": "6700", "conf": Decimal("0.9500"), "purpose": "Cloud Hosting", "dup_status": DuplicateStatus.CONFIRMED_DUPLICATE},

            # Regular transactions for BOC import (completing 15 total)
            {"date": date(2026, 11, 5), "desc": "CLIENT CONTRACT ADVANCE PAYMENT", "ref": "QA-ADV-01", "type": "WIRE", "amt": Decimal("65000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "cnt": "QA Customer 001", "purpose": "Sales Revenue"},
            {"date": date(2026, 11, 6), "desc": "COURIER DELIVERY EXPRESS", "ref": "QA-COR-01", "type": "POS", "amt": Decimal("1500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6500", "conf": Decimal("0.9000"), "purpose": "Fuel & Transport"},
            {"date": date(2026, 11, 7), "desc": "BANK CHARGE MAINTENANCE FEE", "ref": "QA-BNK-02", "type": "FEE", "amt": Decimal("1000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "purpose": "Bank Charges"},
            {"date": date(2026, 11, 8), "desc": "CUSTOMER INVOICE 99 SETTLEMENT", "ref": "QA-INV-99", "type": "WIRE", "amt": Decimal("40000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "cnt": "QA Customer 001", "purpose": "Sales Revenue"},
            {"date": date(2026, 11, 9), "desc": "SERVICE FEE DIRECT DEPOSIT", "ref": "QA-SRV-99", "type": "WIRE", "amt": Decimal("35000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4200", "conf": Decimal("0.9800"), "purpose": "Service Revenue"},
            {"date": date(2026, 11, 10), "desc": "OFFICE SUPPLIES BULK PURCHASE", "ref": "QA-SUP-99", "type": "ACH", "amt": Decimal("22000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6950", "conf": Decimal("0.9000"), "purpose": "Staff Welfare"},
            {"date": date(2026, 11, 11), "desc": "CONSULTING CONTRACTOR DISPATCH", "ref": "QA-CON-99", "type": "WIRE", "amt": Decimal("18000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6200", "conf": Decimal("0.9200"), "purpose": "Freelancer / Contractor Expense"},
            {"date": date(2026, 11, 12), "desc": "BROADBAND FIBER LINK MONTHLY", "ref": "QA-FIB-99", "type": "ACH", "amt": Decimal("7500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6430", "conf": Decimal("0.9700"), "cnt": "Dialog Axiata", "purpose": "Telephone / Internet"},
            {"date": date(2026, 11, 13), "desc": "FUEL REIMBURSEMENT FLEET", "ref": "QA-FLE-99", "type": "POS", "amt": Decimal("2500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6500", "conf": Decimal("0.9000"), "purpose": "Fuel & Transport"},
        ]
        persist_batch(duplicate_batch_specs, imports["ALPHA_IMP_3"], bank_accounts["ALPHA_BOC"], companies["ALPHA"], Decimal("250000.00"))

        # Batch 4: Reconciliation Error (ALPHA_IMP_4: QA_RECONCILIATION_ERROR.csv)
        # Expected variance: exactly 100.00 (10 transactions)
        recon_err_specs = [
            {"date": date(2026, 9, 2), "desc": "CUSTOMER DEPOSIT SAMAN", "ref": "QA-CST-501", "type": "WIRE", "amt": Decimal("20000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9500"), "purpose": "Sales Revenue"},
            {"date": date(2026, 9, 5), "desc": "TERM DEPOSIT INTEREST REVENUE", "ref": "QA-TRM-502", "type": "DEPOSIT", "amt": Decimal("15000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4300", "conf": Decimal("0.9800"), "purpose": "Other Income"},
            {"date": date(2026, 9, 8), "desc": "REFUND MERCHANT PAYMENT", "ref": "QA-RFD-503", "type": "ACH", "amt": Decimal("12000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4300", "conf": Decimal("0.9000"), "purpose": "Other Income"},
            {"date": date(2026, 9, 12), "desc": "CLIENT RETAINER TRANCHE", "ref": "QA-RET-504", "type": "WIRE", "amt": Decimal("8000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9500"), "purpose": "Sales Revenue"},
            {"date": date(2026, 9, 15), "desc": "DIRECT BRANCH TRANSFER", "ref": "QA-DIR-505", "type": "DEPOSIT", "amt": Decimal("5000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9000"), "purpose": "Sales Revenue"},
            {"date": date(2026, 9, 18), "desc": "OFFICE UTILITY WATER SUPPLY", "ref": "QA-WTR-506", "type": "ACH", "amt": Decimal("10000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6420", "conf": Decimal("0.9500"), "purpose": "Water"},
            {"date": date(2026, 9, 20), "desc": "AUDIT COMPLIANCE FEE", "ref": "QA-ADT-507", "type": "ACH", "amt": Decimal("5000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("0.9500"), "purpose": "Bank Charges"},
            {"date": date(2026, 9, 22), "desc": "BANK STANDING ORDER CHARGE", "ref": "QA-BNK-508", "type": "FEE", "amt": Decimal("3500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "purpose": "Bank Charges"},
            {"date": date(2026, 9, 25), "desc": "ACCOUNT MAINTENANCE CHARGE", "ref": "QA-MNT-509", "type": "FEE", "amt": Decimal("1200.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "purpose": "Bank Charges"},
            {"date": date(2026, 9, 28), "desc": "OFFICE INSURANCE PREMIUM", "ref": "QA-INS-510", "type": "ACH", "amt": Decimal("5300.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("0.9000"), "purpose": "Bank Charges"},
        ]
        persist_batch(recon_err_specs, imports["ALPHA_IMP_4"], bank_accounts["ALPHA_SAMP"], companies["ALPHA"], Decimal("500000.00"))

        # Batch 5: Extracted / Parsing Status (ALPHA_IMP_5: QA_PARSING.csv) - 15 transactions
        parsing_specs = [
            {"date": date(2026, 8, 2), "desc": "AUGUST CASH INFLOW BATCH", "ref": "QA-AUG-01", "type": "DEPOSIT", "amt": Decimal("50000.00"), "dir": Direction.IN, "status": TransactionStatus.EXTRACTED, "coa": "4100", "conf": Decimal("0.8500"), "purpose": "Sales Revenue"},
            {"date": date(2026, 8, 4), "desc": "AUGUST SETTLEMENT PAYHERE", "ref": "QA-AUG-02", "type": "DEPOSIT", "amt": Decimal("45000.00"), "dir": Direction.IN, "status": TransactionStatus.NEW, "coa": "1250", "conf": None, "purpose": "Payment Gateway Clearing"},
            {"date": date(2026, 8, 6), "desc": "CUSTOMER WIRE TRANSFER 88", "ref": "QA-AUG-03", "type": "WIRE", "amt": Decimal("35000.00"), "dir": Direction.IN, "status": TransactionStatus.EXTRACTED, "coa": "4100", "conf": Decimal("0.8500"), "purpose": "Sales Revenue"},
            {"date": date(2026, 8, 8), "desc": "SERVICE FEE CONSULTING", "ref": "QA-AUG-04", "type": "WIRE", "amt": Decimal("28000.00"), "dir": Direction.IN, "status": TransactionStatus.EXTRACTED, "coa": "4200", "conf": Decimal("0.8500"), "purpose": "Service Revenue"},
            {"date": date(2026, 8, 10), "desc": "COMMISSION REVENUE EXPORT", "ref": "QA-AUG-05", "type": "WIRE", "amt": Decimal("12000.00"), "dir": Direction.IN, "status": TransactionStatus.EXTRACTED, "coa": "4300", "conf": Decimal("0.8000"), "purpose": "Other Income"},
            {"date": date(2026, 8, 12), "desc": "AUGUST OFFICE RENT EXPENSE", "ref": "QA-AUG-06", "type": "ACH", "amt": Decimal("45000.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6300", "conf": Decimal("0.9600"), "purpose": "Rent Expense"},
            {"date": date(2026, 8, 14), "desc": "STAFF WELFARE LUNCH CATERING", "ref": "QA-AUG-07", "type": "POS", "amt": Decimal("15000.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6950", "conf": Decimal("0.8000"), "purpose": "Staff Welfare"},
            {"date": date(2026, 8, 16), "desc": "MARKETING COLLATERAL PRINT", "ref": "QA-AUG-08", "type": "ACH", "amt": Decimal("12000.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6900", "conf": Decimal("0.8500"), "purpose": "Marketing"},
            {"date": date(2026, 8, 18), "desc": "ELECTRICITY COMMERCIAL RATE", "ref": "QA-AUG-09", "type": "ACH", "amt": Decimal("8500.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6410", "conf": Decimal("0.9000"), "purpose": "Electricity"},
            {"date": date(2026, 8, 20), "desc": "WATER SUPPLY UTILITY RATE", "ref": "QA-AUG-10", "type": "ACH", "amt": Decimal("4500.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6420", "conf": Decimal("0.9000"), "purpose": "Water"},
            {"date": date(2026, 8, 22), "desc": "OPERATIONAL TRAVEL DISPATCH", "ref": "QA-AUG-11", "type": "POS", "amt": Decimal("6200.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6500", "conf": Decimal("0.8500"), "purpose": "Fuel & Transport"},
            {"date": date(2026, 8, 24), "desc": "OFFICE STATIONERY RESTOCK", "ref": "QA-AUG-12", "type": "POS", "amt": Decimal("3500.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6950", "conf": Decimal("0.8000"), "purpose": "Staff Welfare"},
            {"date": date(2026, 8, 26), "desc": "BANK CHARGES WIRE CHARGE", "ref": "QA-AUG-13", "type": "FEE", "amt": Decimal("1200.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6800", "conf": Decimal("1.0000"), "purpose": "Bank Charges"},
            {"date": date(2026, 8, 28), "desc": "SOFTWARE COLLABORATION TOOL", "ref": "QA-AUG-14", "type": "ACH", "amt": Decimal("7500.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6600", "conf": Decimal("0.8500"), "purpose": "Software Subscriptions"},
            {"date": date(2026, 8, 30), "desc": "FIBER INTERNET LEASED LINE", "ref": "QA-AUG-15", "type": "ACH", "amt": Decimal("6600.00"), "dir": Direction.OUT, "status": TransactionStatus.EXTRACTED, "coa": "6430", "conf": Decimal("0.9000"), "purpose": "Telephone / Internet"},
        ]
        persist_batch(parsing_specs, imports["ALPHA_IMP_5"], bank_accounts["ALPHA_BOC"], companies["ALPHA"], Decimal("200000.00"))

        # Batch 6: Multi-month history & Internal Transfer Case (May, June, July 2026) - 20 transactions
        history_specs_com = [
            {"date": date(2026, 5, 2), "desc": "MAY CLIENT RETAINER ALPHA", "ref": "QA-RET-01", "type": "WIRE", "amt": Decimal("85000.00"), "dir": Direction.IN, "status": TransactionStatus.POSTED, "coa": "4100", "conf": Decimal("0.9800"), "purpose": "Sales Revenue"},
            {"date": date(2026, 5, 10), "desc": "MAY CLOUD INFRASTRUCTURE AWS", "ref": "QA-AWS-M01", "type": "ACH", "amt": Decimal("18500.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6700", "conf": Decimal("0.9800"), "purpose": "Cloud Hosting"},
            {"date": date(2026, 5, 12), "desc": "MAY GOOGLE CLOUD STORAGE", "ref": "QA-GCP-M01", "type": "ACH", "amt": Decimal("12000.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6700", "conf": Decimal("0.9500"), "purpose": "Cloud Hosting"},
            {"date": date(2026, 5, 20), "desc": "MAY OFFICE RENT LEASE", "ref": "QA-RNT-M01", "type": "ACH", "amt": Decimal("65000.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6300", "conf": Decimal("0.9600"), "purpose": "Rent Expense"},
            {"date": date(2026, 5, 25), "desc": "MAY STAFF PAYROLL BATCH", "ref": "QA-PAY-01", "type": "ACH", "amt": Decimal("75000.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6100", "conf": Decimal("0.9500"), "purpose": "Salary Expense"},
            {"date": date(2026, 6, 2), "desc": "JUNE SERVICE REVENUE EXPORT", "ref": "QA-SRV-01", "type": "WIRE", "amt": Decimal("110000.00"), "dir": Direction.IN, "status": TransactionStatus.POSTED, "coa": "4200", "conf": Decimal("0.9800"), "purpose": "Service Revenue"},
            {"date": date(2026, 6, 5), "desc": "JUNE CLIENT RETAINER ALPHA", "ref": "QA-RET-02", "type": "WIRE", "amt": Decimal("95000.00"), "dir": Direction.IN, "status": TransactionStatus.POSTED, "coa": "4100", "conf": Decimal("0.9800"), "purpose": "Sales Revenue"},
            {"date": date(2026, 6, 10), "desc": "JUNE CLOUD INFRASTRUCTURE AWS", "ref": "QA-INF-01", "type": "ACH", "amt": Decimal("22000.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6700", "conf": Decimal("0.9800"), "purpose": "Cloud Hosting"},
            {"date": date(2026, 6, 12), "desc": "JUNE TELECOM CHARGES DIALOG", "ref": "QA-TEL-J01", "type": "ACH", "amt": Decimal("8500.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6430", "conf": Decimal("0.9700"), "purpose": "Telephone / Internet"},
            {"date": date(2026, 6, 15), "desc": "JUNE META ADS CAMPAIGN", "ref": "QA-MET-J01", "type": "ACH", "amt": Decimal("4500.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6900", "conf": Decimal("0.9200"), "purpose": "Marketing"},
            {"date": date(2026, 6, 20), "desc": "JUNE OFFICE RENT LEASE", "ref": "QA-RNT-J01", "type": "ACH", "amt": Decimal("65000.00"), "dir": Direction.OUT, "status": TransactionStatus.POSTED, "coa": "6300", "conf": Decimal("0.9600"), "purpose": "Rent Expense"},
            {"date": date(2026, 7, 2), "desc": "JULY CLIENT RETAINER ALPHA", "ref": "QA-RET-03", "type": "WIRE", "amt": Decimal("65000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "purpose": "Sales Revenue"},
            {"date": date(2026, 7, 5), "desc": "JULY SOFTWARE EXPORT SALES", "ref": "QA-SLS-01", "type": "WIRE", "amt": Decimal("80000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "purpose": "Sales Revenue"},
            {"date": date(2026, 7, 8), "desc": "PAYHERE JULY REVENUE CLEARING", "ref": "QA-PAY-J01", "type": "DEPOSIT", "amt": Decimal("50000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "1250", "conf": Decimal("0.9500"), "purpose": "Payment Gateway Clearing"},
            {"date": date(2026, 7, 10), "desc": "CONSULTING PROJECT SETTLEMENT", "ref": "QA-CON-J01", "type": "WIRE", "amt": Decimal("35000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4200", "conf": Decimal("0.9800"), "purpose": "Service Revenue"},
            # Internal Transfer OUT
            {
                "date": date(2026, 7, 15),
                "desc": "TRANSFER TO OWN SAVINGS",
                "ref": "QA-XFER-001",
                "type": "WIRE",
                "amt": Decimal("14500.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.CONFIRMED,
                "coa": "1103",  # Transfer to Sampath Savings
                "conf": Decimal("1.0000"),
                "src": ClassificationSource.RULE,
                "purpose": "Internal Transfer Out",
            },
            {"date": date(2026, 7, 18), "desc": "JULY META ADS PROMOTION", "ref": "QA-MET-JL1", "type": "ACH", "amt": Decimal("5500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6900", "conf": Decimal("0.9200"), "purpose": "Marketing"},
            {"date": date(2026, 7, 22), "desc": "BANK CHARGES QUARTERLY LEDGER", "ref": "QA-BNK-JL1", "type": "FEE", "amt": Decimal("3500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6800", "conf": Decimal("1.0000"), "purpose": "Bank Charges"},
            {"date": date(2026, 7, 28), "desc": "JULY TELECOM CHARGES DIALOG", "ref": "QA-TEL-01", "type": "ACH", "amt": Decimal("8000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6430", "conf": Decimal("0.9700"), "purpose": "Telephone / Internet"},
            {"date": date(2026, 7, 30), "desc": "JULY OFFICE RENT PAYMENT", "ref": "QA-RNT-01", "type": "ACH", "amt": Decimal("85000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6300", "conf": Decimal("0.9600"), "purpose": "Rent Expense"},
        ]
        txs_com_hist = persist_batch(history_specs_com, imports["ALPHA_IMP_6"], bank_accounts["ALPHA_COM"], companies["ALPHA"], Decimal("250000.00"))

        # Internal Transfer IN on Sampath Bank
        sampath_xfer_specs = [
            {
                "date": date(2026, 7, 15),
                "desc": "TRANSFER FROM OWN CURRENT",
                "ref": "QA-XFER-001",
                "type": "WIRE",
                "amt": Decimal("14500.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.CONFIRMED,
                "coa": "1101",  # From Commercial Current
                "conf": Decimal("1.0000"),
                "src": ClassificationSource.RULE,
                "purpose": "Internal Transfer In",
            }
        ]
        txs_samp_hist = persist_batch(sampath_xfer_specs, None, bank_accounts["ALPHA_SAMP"], companies["ALPHA"], Decimal("510000.00"))

        # Link Internal Transfer pair
        transfer_out_tx = next((t for t in txs_com_hist if t.transaction_reference == "QA-XFER-001"), None)
        transfer_in_tx = next((t for t in txs_samp_hist if t.transaction_reference == "QA-XFER-001"), None)
        if transfer_out_tx and transfer_in_tx:
            clf_out = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == transfer_out_tx.id))
            clf_in = db.scalar(select(TransactionClassification).where(TransactionClassification.bank_transaction_id == transfer_in_tx.id))
            if clf_out:
                clf_out.related_bank_transaction_id = transfer_in_tx.id
            if clf_in:
                clf_in.related_bank_transaction_id = transfer_out_tx.id
            db.flush()
            print(f"   Linked internal transfer pair Tx #{transfer_out_tx.id} <-> Tx #{transfer_in_tx.id}")

        # Batch 7: QA Beta Transactions (10 transactions for Company B)
        beta_tx_specs = [
            {"date": date(2026, 10, 1), "desc": "BETA CLIENT ADVANCE 01", "ref": "QA-B-01", "type": "WIRE", "amt": Decimal("25000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9500"), "purpose": "Sales Revenue"},
            {"date": date(2026, 10, 5), "desc": "BETA OFFICE SUPPLIES", "ref": "QA-B-02", "type": "POS", "amt": Decimal("3500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6000", "conf": Decimal("0.9000"), "purpose": "General Expense"},
            {"date": date(2026, 10, 8), "desc": "BETA UTILITY PAYMENT", "ref": "QA-B-03", "type": "ACH", "amt": Decimal("2500.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6000", "conf": Decimal("0.9200"), "purpose": "General Expense"},
            {"date": date(2026, 10, 12), "desc": "BETA SERVICE INVOICE 09", "ref": "QA-B-04", "type": "WIRE", "amt": Decimal("15000.00"), "dir": Direction.IN, "status": TransactionStatus.CONFIRMED, "coa": "4100", "conf": Decimal("0.9800"), "purpose": "Sales Revenue"},
            {"date": date(2026, 10, 15), "desc": "BETA PETTY CASH DRAW", "ref": "QA-B-05", "type": "POS", "amt": Decimal("1000.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6000", "conf": Decimal("0.8500"), "purpose": "General Expense"},
            # Review items for Beta (2 pending, 1 resolved)
            {
                "date": date(2026, 10, 18),
                "desc": "BETA UNKNOWN WIRE RECEIPT",
                "ref": "QA-B-06",
                "type": "WIRE",
                "amt": Decimal("5000.00"),
                "dir": Direction.IN,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": None,
                "conf": Decimal("0.3000"),
                "purpose": "Unclassified Inflow",
                "review": {"status": ReviewStatus.PENDING, "question": "Identify remittance source for Beta wire."},
            },
            {
                "date": date(2026, 10, 20),
                "desc": "BETA SPECIALIST FEE AUDIT",
                "ref": "QA-B-07",
                "type": "ACH",
                "amt": Decimal("4000.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.NEEDS_REVIEW,
                "coa": "6000",
                "conf": Decimal("0.6500"),
                "purpose": "General Expense",
                "review": {"status": ReviewStatus.PENDING, "question": "Confirm specialist service category for Beta."},
            },
            {
                "date": date(2026, 10, 25),
                "desc": "BETA RESOLVED CONSULTING",
                "ref": "QA-B-08",
                "type": "ACH",
                "amt": Decimal("2500.00"),
                "dir": Direction.OUT,
                "status": TransactionStatus.CONFIRMED,
                "coa": "6000",
                "conf": Decimal("0.8000"),
                "purpose": "General Expense",
                "review": {"status": ReviewStatus.RESOLVED, "question": "Verify consulting voucher.", "user_answer": "Verified by Beta administrator."},
            },
            {"date": date(2026, 10, 28), "desc": "BETA BANK CHARGE TRANS", "ref": "QA-B-09", "type": "FEE", "amt": Decimal("500.00"), "dir": Direction.OUT, "status": TransactionStatus.CONFIRMED, "coa": "6000", "conf": Decimal("1.0000"), "purpose": "General Expense"},
            {"date": date(2026, 10, 30), "desc": "BETA COURIER PARCEL FEE", "ref": "QA-B-10", "type": "POS", "amt": Decimal("1000.00"), "dir": Direction.OUT, "status": TransactionStatus.AUTO_CLASSIFIED, "coa": "6000", "conf": Decimal("0.9000"), "purpose": "General Expense"},
        ]
        persist_batch(beta_tx_specs, imports["BETA_IMP_1"], bank_accounts["BETA_COM"], companies["BETA"], Decimal("50000.00"))

        print(f"   Seeded total {seeded_tx_count} bank transactions.")

        # Step 12: Journal Entries (2 DRAFT, 1 REVIEWED for QA Alpha)
        print("\n[Step 11] Seeding Journal Entries (2 DRAFT, 1 REVIEWED)...")
        journals_spec = [
            {
                "num": "QA-JRN-2026-001",
                "desc": "Month-End Accrued Payroll & Statutory Liabilities",
                "status": JournalStatus.DRAFT,
                "date": date(2026, 10, 31),
                "lines": [
                    {"coa": "6100", "desc": "Accrued Base Salaries", "debit": Decimal("50000.00"), "credit": Decimal("0.00")},
                    {"coa": "2400", "desc": "Salaries Payable Accrual", "debit": Decimal("0.00"), "credit": Decimal("50000.00")},
                ],
            },
            {
                "num": "QA-JRN-2026-002",
                "desc": "Quarterly Rent Prepayment Amortization",
                "status": JournalStatus.DRAFT,
                "date": date(2026, 10, 31),
                "lines": [
                    {"coa": "6300", "desc": "Rent Expense Amortization", "debit": Decimal("25000.00"), "credit": Decimal("0.00")},
                    {"coa": "1300", "desc": "Advances Prepayment Offset", "debit": Decimal("0.00"), "credit": Decimal("25000.00")},
                ],
            },
            {
                "num": "QA-JRN-2026-003",
                "desc": "Reviewed Bank Online Service Charge Reclassification",
                "status": JournalStatus.REVIEWED,
                "date": date(2026, 10, 15),
                "lines": [
                    {"coa": "6800", "desc": "Bank Charges Expense", "debit": Decimal("1250.00"), "credit": Decimal("0.00")},
                    {"coa": "1101", "desc": "Commercial Bank Current", "debit": Decimal("0.00"), "credit": Decimal("1250.00")},
                ],
            },
        ]

        for jspec in journals_spec:
            j = db.scalar(
                select(JournalEntry).where(
                    and_(
                        JournalEntry.company_id == companies["ALPHA"].id,
                        JournalEntry.entry_number == jspec["num"],
                    )
                )
            )
            if not j:
                j = JournalEntry(
                    company_id=companies["ALPHA"].id,
                    entry_number=jspec["num"],
                    entry_date=jspec["date"],
                    description=jspec["desc"],
                    source_type="MANUAL",
                    status=jspec["status"],
                    created_by=users["qa.accountant.alpha@example.test"].id,
                )
                db.add(j)
                db.flush()

                for lspec in jspec["lines"]:
                    line = JournalEntryLine(
                        journal_entry_id=j.id,
                        account_id=coa_alpha[lspec["coa"]].id,
                        description=lspec["desc"],
                        debit=lspec["debit"],
                        credit=lspec["credit"],
                    )
                    db.add(line)
                db.flush()
                print(f"   Created Journal Entry {j.entry_number} ({j.status.value})")

        # Step 13: Audit Trail Events
        print("\n[Step 12] Creating immutable Audit Trail compliance records...")
        from app.services.audit_service import AuditService

        admin_id = users["qa.admin.alpha@example.test"].id
        acct_id = users["qa.accountant.alpha@example.test"].id
        rev_id = users["qa.reviewer.alpha@example.test"].id
        alpha_id = companies["ALPHA"].id

        audit_events = [
            {"entity": "User", "id": admin_id, "action": "LOGIN_SUCCESS", "new": {"email": "qa.admin.alpha@example.test", "ip": "127.0.0.1"}, "user": admin_id, "ai": "USER"},
            {"entity": "Company", "id": alpha_id, "action": "COMPANY_CREATED", "new": {"name": "QA Alpha Technologies Pvt Ltd", "currency": "LKR"}, "user": 1, "ai": "USER"},
            {"entity": "CompanyModuleAccess", "id": alpha_id, "action": "COMPANY_MODULE_ENABLED", "new": {"modules_count": 13}, "user": 1, "ai": "USER"},
            {"entity": "BankAccount", "id": bank_accounts["ALPHA_COM"].id, "action": "BANK_ACCOUNT_CREATED", "new": {"bank": "Commercial Bank", "acc": "QA-COM-0001"}, "user": admin_id, "ai": "USER"},
            {"entity": "BankStatementImport", "id": imports["ALPHA_IMP_1"].id, "action": "STATEMENT_UPLOADED", "new": {"file": "QA_CLEAN_OCT_2026.csv"}, "user": acct_id, "ai": "USER"},
            {"entity": "BankStatementImport", "id": imports["ALPHA_IMP_1"].id, "action": "STATEMENT_RECONCILED", "new": {"variance": "0.00", "status": "RECONCILED"}, "user": acct_id, "ai": "USER"},
            {"entity": "TransactionClassification", "id": 1, "action": "AI_CLASSIFICATION_CREATED", "new": {"method": "RULE", "confidence": "0.9800"}, "user": None, "ai": "AI"},
            {"entity": "BankTransaction", "id": 1, "action": "CLASSIFICATION_CONFIRMED", "new": {"status": "CONFIRMED", "account": "1250"}, "user": acct_id, "ai": "USER"},
            {"entity": "TransactionReviewQueue", "id": 1, "action": "REVIEW_RESOLVED", "new": {"answer": "Confirmed transit surcharge"}, "user": rev_id, "ai": "USER"},
            {"entity": "TransactionRule", "id": rules_alpha["Rule 1: AWS Hosting"].id, "action": "RULE_CREATED", "new": {"pattern": "AWS", "target": "6700"}, "user": admin_id, "ai": "USER"},
            {"entity": "Contact", "id": contacts_alpha["Amazon Web Services"].id, "action": "CONTACT_CREATED", "new": {"name": "Amazon Web Services", "type": "SUPPLIER"}, "user": admin_id, "ai": "USER"},
            {"entity": "UserRole", "id": rev_id, "action": "ROLE_ASSIGNED", "new": {"role": "Reviewer"}, "user": admin_id, "ai": "USER"},
            {"entity": "UserPermissionOverride", "id": 1, "action": "PERMISSION_CHANGED", "new": {"permission": "reviews.resolve", "effect": "ALLOW"}, "user": admin_id, "ai": "USER"},
            {"entity": "SystemSettings", "id": alpha_id, "action": "SETTINGS_UPDATED", "new": {"high_confidence": 90, "medium_confidence": 70, "duplicate_check": True}, "user": admin_id, "ai": "USER"},
        ]

        for aev in audit_events:
            AuditService.log_event(
                db=db,
                company_id=alpha_id,
                entity_type=aev["entity"],
                entity_id=aev["id"],
                action=aev["action"],
                new_value=aev["new"],
                user_id=aev["user"],
                ai_or_user=aev["ai"],
            )

        db.commit()

        # Step 14: Automated Validation Suite
        print("\n[Step 13] Running automated database consistency validation...")
        val_companies = db.query(Company).filter(Company.name.like("QA %")).count()
        val_users = db.query(User).filter(User.email.like("%@example.test")).count()
        val_accounts = db.query(BankAccount).filter(BankAccount.account_number.like("QA-%")).count()
        val_imports = db.query(BankStatementImport).filter(BankStatementImport.file_name.like("QA_%")).count()
        val_transactions = db.query(BankTransaction).filter(BankTransaction.company_id.in_([companies["ALPHA"].id, companies["BETA"].id])).count()
        val_pending_reviews = db.query(TransactionReviewQueue).filter(
            and_(
                TransactionReviewQueue.status == ReviewStatus.PENDING,
                TransactionReviewQueue.bank_transaction_id.in_(
                    select(BankTransaction.id).where(BankTransaction.company_id == companies["ALPHA"].id)
                )
            )
        ).count()
        val_resolved_reviews = db.query(TransactionReviewQueue).filter(
            and_(
                TransactionReviewQueue.status == ReviewStatus.RESOLVED,
                TransactionReviewQueue.bank_transaction_id.in_(
                    select(BankTransaction.id).where(BankTransaction.company_id == companies["ALPHA"].id)
                )
            )
        ).count()
        val_rules = db.query(TransactionRule).filter(TransactionRule.company_id == companies["ALPHA"].id).count()
        val_contacts = db.query(Contact).filter(Contact.company_id == companies["ALPHA"].id).count()
        val_coa = db.query(ChartOfAccount).filter(ChartOfAccount.company_id == companies["ALPHA"].id).count()

        # Check reconciliation math
        clean_imp = db.scalar(select(BankStatementImport).where(BankStatementImport.file_name == "QA_CLEAN_OCT_2026.csv"))
        clean_math_ok = (clean_imp.opening_balance + clean_imp.total_credit - clean_imp.total_debit) == clean_imp.closing_balance

        err_imp = db.scalar(select(BankStatementImport).where(BankStatementImport.file_name == "QA_RECONCILIATION_ERROR.csv"))
        expected_calc = err_imp.opening_balance + err_imp.total_credit - err_imp.total_debit
        err_variance = err_imp.closing_balance - expected_calc
        err_variance_ok = (err_variance == Decimal("100.00"))

        assert val_companies >= 3, f"Expected at least 3 QA companies, found {val_companies}"
        assert val_users == 7, f"Expected 7 QA users, found {val_users}"
        assert val_accounts == 4, f"Expected 4 QA bank accounts, found {val_accounts}"
        assert val_pending_reviews == 12, f"Expected 12 pending reviews for Alpha, found {val_pending_reviews}"
        assert val_resolved_reviews == 3, f"Expected 3 resolved reviews for Alpha, found {val_resolved_reviews}"
        assert clean_math_ok, "Clean import reconciliation arithmetic failed"
        assert err_variance_ok, f"Reconciliation error variance expected 100.00, got {err_variance}"

        print("=" * 80)
        print("[+] QA SEED COMPLETE - ALL INTEGRITY CHECKS PASSED")
        print("=" * 80)
        print(f"Companies:              {val_companies}")
        print(f"Users:                  {val_users} QA users (Passwords hashed securely)")
        print(f"Bank Accounts:          {val_accounts}")
        print(f"COA Accounts (Alpha):   {val_coa}")
        print(f"Contacts (Alpha):       {val_contacts}")
        print(f"Rules (Alpha):          {val_rules}")
        print(f"Statement Imports:      {val_imports}")
        print(f"Transactions:           {val_transactions}")
        print(f"Alpha Pending Reviews:  {val_pending_reviews}")
        print(f"Alpha Resolved Reviews: {val_resolved_reviews}")
        print(f"Clean Reconciled Math:  PASS (Variance: 0.00)")
        print(f"Reconciliation Error:   1 (Exact Variance: 100.00)")
        print("Super Admin Preserved:  PASS (admin@1234.com untouched)")
        print("Status:                 PASS")
        print("=" * 80)

    except Exception as e:
        db.rollback()
        print(f"\n[!] SEEDING FAILED WITH ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Deterministic QA Synthetic Seeder for AI Accounting System")
    parser.add_argument("--reset-qa", action="store_true", help="Remove all synthetic QA data safely and exit")
    args = parser.parse_args()

    if args.reset_qa:
        cleanup_qa_data()
    else:
        seed_full_qa_data()
