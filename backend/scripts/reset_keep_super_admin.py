"""
Reset Development Database Script
=================================
Safely resets development database while preserving:
- Exactly ONE existing Super Administrator (is_super_admin=True) with ZERO companies
- System roles (Administrator, Operations Lead, Accountant, Reviewer, Read Only)
- Permission catalog and role_permissions
- Alembic migration version table

Deletes all companies, all company memberships, all business/test/QA data, sessions,
and runtime uploads while preserving .gitkeep and test fixtures.

Usage:
    python scripts/reset_keep_super_admin.py
    (prompts for confirmation: "RESET KEEP ADMIN")

    python scripts/reset_keep_super_admin.py --confirm "RESET KEEP ADMIN"
    (runs with non-interactive confirmation)

    python scripts/reset_keep_super_admin.py --dry-run --confirm "RESET KEEP ADMIN"
    (simulates reset in transaction and rolls back)
"""

import os
import sys
import argparse
import shutil
from datetime import datetime, timezone

# Add backend directory to sys.path
backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)

# Ensure UTF-8 stdout on Windows
if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

from sqlalchemy import select, delete, update, func, or_, text
from app.core.database import SessionLocal, engine
from app.core.enums import UserStatus
from app.models import (
    User,
    Company,
    Role,
    Permission,
    RolePermission,
    UserCompanyAccess,
    UserPermissionOverride,
    CompanyModuleAccess,
    RefreshSession,
    ChartOfAccount,
    BankAccount,
    BankStatementImport,
    BankTransaction,
    TransactionClassification,
    TransactionRule,
    TransactionReviewQueue,
    Contact,
    TransactionAccountMapping,
    JournalEntry,
    JournalEntryLine,
    AuditLog,
)
from app.services.permission_service import PermissionService

REQUIRED_CONFIRMATION = "RESET KEEP ADMIN"


def find_and_validate_super_admin(db):
    """
    Find and validate existing Super Admin.
    Safety checks:
    - Exactly 1 Super Admin must exist (abort if 0 or >1).
    - Super Admin must have a valid company context.
    """
    super_admins = db.scalars(
        select(User).where(User.is_super_admin.is_(True))
    ).all()

    if len(super_admins) == 0:
        print("\n[ABORT] No Super Administrator found (where is_super_admin = True).")
        print("Cannot reset: An existing Super Admin is required to preserve system access.")
        sys.exit(1)

    if len(super_admins) > 1:
        print(f"\n[ABORT] Multiple Super Administrators found ({len(super_admins)}):")
        for sa in super_admins:
            print(f"   - User ID: {sa.id}, Email: {sa.email}, Active: {sa.is_active}, Company ID: {sa.company_id}")
        print("Safety violation: Do not guess which Super Admin to preserve. Aborting.")
        sys.exit(1)

    admin = super_admins[0]

    print("\n==================================================")
    print("IDENTIFIED SUPER ADMIN (PRESERVATION TARGET)")
    print("==================================================")
    print(f"Super Admin ID:       {admin.id}")
    print(f"Super Admin Email:    {admin.email}")
    print("Platform Super Admin: Preserved with ZERO companies")
    print("==================================================")

    return admin, None


def clean_runtime_uploaded_files(dry_run=False):
    """
    Remove runtime statement upload files created by business/QA operations.
    Preserves:
    - .gitkeep files
    - backend/tests/fixtures/ (never touched)
    """
    upload_dirs = [
        os.path.join(backend_root, "uploads"),
        os.path.join(os.path.dirname(backend_root), "uploads"),
    ]

    deleted_files = 0
    deleted_bytes = 0

    print("\n[INFO] Cleaning runtime uploaded files...")
    for base_dir in upload_dirs:
        if not os.path.exists(base_dir):
            continue

        for root, dirs, files in os.walk(base_dir, topdown=False):
            # Never clean anything inside backend/tests
            normalized = os.path.abspath(root).replace("\\", "/")
            if "/backend/tests/" in normalized:
                continue

            for file_name in files:
                if file_name == ".gitkeep":
                    continue
                file_path = os.path.join(root, file_name)
                try:
                    file_size = os.path.getsize(file_path)
                    if not dry_run:
                        os.remove(file_path)
                    deleted_files += 1
                    deleted_bytes += file_size
                except Exception as ex:
                    print(f"   [WARN] Could not remove file {file_path}: {ex}")

            # Remove directory if empty and not the base directory
            if not dry_run and os.path.abspath(root) != os.path.abspath(base_dir):
                try:
                    remaining = os.listdir(root)
                    if not remaining:
                        os.rmdir(root)
                except Exception:
                    pass

    status_prefix = "[DRY-RUN] Would clean" if dry_run else "[SUCCESS] Runtime uploads cleaned"
    print(f"{status_prefix}: {deleted_files} files ({deleted_bytes / 1024:.2f} KB).")
    return deleted_files


def execute_database_reset(db, admin, company=None, dry_run=False):
    """
    Executes transaction-safe cleanup strictly ordered by foreign key dependencies.
    """
    admin_id = admin.id
    admin_email = admin.email

    stats = {}

    print("\n[INFO] Executing database reset within transaction...")

    try:
        # 1. Clear existing business / test audit events
        res = db.execute(delete(AuditLog))
        stats["audit_logs"] = res.rowcount
        print(f"   - Deleted {stats['audit_logs']} audit logs")

        # 2. Transaction review queue (references bank_transactions, chart_of_accounts, users)
        res = db.execute(delete(TransactionReviewQueue))
        stats["transaction_review_queue"] = res.rowcount
        print(f"   - Deleted {stats['transaction_review_queue']} review queue items")

        # 3. Transaction classifications (references bank_transactions, chart_of_accounts, contacts, users)
        res = db.execute(delete(TransactionClassification))
        stats["transaction_classifications"] = res.rowcount
        print(f"   - Deleted {stats['transaction_classifications']} classifications")

        # 4. Journal entry lines (references journal_entries, chart_of_accounts, contacts)
        res = db.execute(delete(JournalEntryLine))
        stats["journal_entry_lines"] = res.rowcount
        print(f"   - Deleted {stats['journal_entry_lines']} journal entry lines")

        # 5. Journal entries (references companies, users)
        res = db.execute(delete(JournalEntry))
        stats["journal_entries"] = res.rowcount
        print(f"   - Deleted {stats['journal_entries']} journal entries")

        # 6. Transaction account mappings (references chart_of_accounts, companies)
        res = db.execute(delete(TransactionAccountMapping))
        stats["transaction_account_mappings"] = res.rowcount
        print(f"   - Deleted {stats['transaction_account_mappings']} account mappings")

        # 7. Transaction rules (references chart_of_accounts, contacts, companies)
        res = db.execute(delete(TransactionRule))
        stats["transaction_rules"] = res.rowcount
        print(f"   - Deleted {stats['transaction_rules']} transaction rules")

        # 8. Bank transactions (references bank_accounts, statement_imports, companies)
        res = db.execute(delete(BankTransaction))
        stats["bank_transactions"] = res.rowcount
        print(f"   - Deleted {stats['bank_transactions']} bank transactions")

        # 9. Bank statement imports (references bank_accounts, companies, users)
        res = db.execute(delete(BankStatementImport))
        stats["bank_statement_imports"] = res.rowcount
        print(f"   - Deleted {stats['bank_statement_imports']} statement imports")

        # 10. Bank accounts (references chart_of_accounts, companies)
        res = db.execute(delete(BankAccount))
        stats["bank_accounts"] = res.rowcount
        print(f"   - Deleted {stats['bank_accounts']} bank accounts")

        # 11. Contacts (references chart_of_accounts, companies)
        res = db.execute(delete(Contact))
        stats["contacts"] = res.rowcount
        print(f"   - Deleted {stats['contacts']} contacts")

        # 12. Chart of Accounts (self-referential parent_account_id RESTRICT)
        # First break self-referential parent links
        db.execute(update(ChartOfAccount).values(parent_account_id=None))
        res = db.execute(delete(ChartOfAccount))
        stats["chart_of_accounts"] = res.rowcount
        print(f"   - Deleted {stats['chart_of_accounts']} chart of accounts records")

        # 13. Refresh sessions (all login sessions to force clean re-login)
        res = db.execute(delete(RefreshSession))
        stats["refresh_sessions"] = res.rowcount
        print(f"   - Deleted {stats['refresh_sessions']} refresh sessions")

        # 14. User permission overrides
        res = db.execute(delete(UserPermissionOverride))
        stats["user_permission_overrides"] = res.rowcount
        print(f"   - Deleted {stats['user_permission_overrides']} user permission overrides")

        # 15. Company module access records
        res = db.execute(delete(CompanyModuleAccess))
        stats["company_module_access"] = res.rowcount
        print(f"   - Deleted {stats['company_module_access']} company module access records")

        # 16. User Company Access:
        # Super Admin in fresh state has 0 company memberships.
        res = db.execute(delete(UserCompanyAccess))
        stats["user_company_access"] = res.rowcount
        print(f"   - Deleted {stats['user_company_access']} user company access records")

        # 17. Non-admin users: delete all users except the Super Admin
        res = db.execute(delete(User).where(User.id != admin_id))
        stats["non_admin_users"] = res.rowcount
        print(f"   - Deleted {stats['non_admin_users']} non-admin users")

        # Ensure Super Admin record is clean, active, unlocked, and has company_id = None
        db_admin = db.get(User, admin_id)
        if db_admin:
            db_admin.company_id = None
            db_admin.status = UserStatus.ACTIVE.value
            db_admin.is_active = True
            db_admin.is_super_admin = True
            db_admin.failed_login_attempts = 0
            db_admin.locked_until = None
            db_admin.created_by = None
            db_admin.updated_by = None
        db.flush()

        # 18. Companies: delete ALL companies in fresh state
        res = db.execute(delete(Company))
        stats["companies"] = res.rowcount
        print(f"   - Deleted {stats['companies']} companies")

        # 19. Custom non-system roles (keep only is_system_role == True)
        res = db.execute(delete(Role).where(Role.is_system_role.is_(False)))
        stats["custom_roles"] = res.rowcount
        if stats["custom_roles"] > 0:
            print(f"   - Deleted {stats['custom_roles']} custom roles")

        if dry_run:
            print("\n[DRY-RUN] Rolling back transaction. No database changes committed.")
            db.rollback()
        else:
            db.commit()
            print("[SUCCESS] Database transaction committed successfully.")

        return stats

    except Exception as ex:
        print(f"\n[ERROR] TRANSACTION FAILED: {ex}")
        print("[INFO] Rolling back all database changes...")
        db.rollback()
        raise


def verify_database_state(db, admin_id, company_id=None):
    """
    Verifies that all post-reset requirements and invariants are strictly satisfied.
    """
    print("\n[INFO] Running post-reset integrity verification...")

    super_admin_count = db.scalar(select(func.count(User.id)).where(User.is_super_admin.is_(True)))
    non_admin_users = db.scalar(select(func.count(User.id)).where(User.id != admin_id))
    bank_accounts = db.scalar(select(func.count(BankAccount.id)))
    statement_imports = db.scalar(select(func.count(BankStatementImport.id)))
    transactions = db.scalar(select(func.count(BankTransaction.id)))
    review_queue = db.scalar(select(func.count(TransactionReviewQueue.id)))
    rules = db.scalar(select(func.count(TransactionRule.id)))
    contacts = db.scalar(select(func.count(Contact.id)))
    coa = db.scalar(select(func.count(ChartOfAccount.id)))
    mappings = db.scalar(select(func.count(TransactionAccountMapping.id)))
    journal_entries = db.scalar(select(func.count(JournalEntry.id)))
    journal_lines = db.scalar(select(func.count(JournalEntryLine.id)))
    refresh_sessions = db.scalar(select(func.count(RefreshSession.id)))
    module_access = db.scalar(select(func.count(CompanyModuleAccess.id)))
    total_companies = db.scalar(select(func.count(Company.id)))
    system_roles = db.scalar(select(func.count(Role.id)).where(Role.is_system_role.is_(True)))
    permissions = db.scalar(select(func.count(Permission.id)))
    role_permissions = db.scalar(select(func.count(RolePermission.id)))

    # Verify Super Admin
    admin = db.get(User, admin_id)
    assert admin is not None, "Preserved Super Admin not found in DB!"
    assert admin.is_super_admin is True, "User is not marked as super admin!"
    assert admin.is_active is True, "Super Admin is inactive!"
    assert admin.status == UserStatus.ACTIVE.value, f"Super Admin status is {admin.status}!"
    assert admin.password_hash and len(admin.password_hash) > 10, "Super Admin password hash is invalid!"

    # Verify membership (Super Admin has 0 memberships in fresh state)
    membership_count = db.scalar(select(func.count(UserCompanyAccess.id)))
    assert membership_count == 0, f"Expected 0 company memberships, got {membership_count}"
    assert admin.company_id is None, f"Expected admin.company_id to be None, got {admin.company_id}"

    # Verify permissions (Super Admin has all system permissions even with no company)
    effective_perms = PermissionService.get_effective_permissions(db, admin, None)
    assert len(effective_perms) > 0, "Super Admin has 0 effective permissions!"

    # Verification checks
    assert super_admin_count == 1, f"Expected 1 Super Admin, got {super_admin_count}"
    assert non_admin_users == 0, f"Expected 0 non-admin users, got {non_admin_users}"
    assert bank_accounts == 0, f"Expected 0 bank accounts, got {bank_accounts}"
    assert statement_imports == 0, f"Expected 0 statement imports, got {statement_imports}"
    assert transactions == 0, f"Expected 0 transactions, got {transactions}"
    assert review_queue == 0, f"Expected 0 review queue items, got {review_queue}"
    assert rules == 0, f"Expected 0 rules, got {rules}"
    assert contacts == 0, f"Expected 0 contacts, got {contacts}"
    assert coa == 0, f"Expected 0 COA, got {coa}"
    assert mappings == 0, f"Expected 0 account mappings, got {mappings}"
    assert journal_entries == 0, f"Expected 0 journal entries, got {journal_entries}"
    assert journal_lines == 0, f"Expected 0 journal lines, got {journal_lines}"
    assert refresh_sessions == 0, f"Expected 0 refresh sessions, got {refresh_sessions}"
    assert total_companies == 0, f"Expected 0 companies, got {total_companies}"
    assert system_roles >= 5, f"Expected at least 5 system roles, got {system_roles}"
    assert permissions > 0, f"Expected permissions > 0, got {permissions}"
    assert role_permissions > 0, f"Expected role_permissions > 0, got {role_permissions}"

    print("[SUCCESS] All verification assertions passed successfully!")
    print(f"   - Super Admin Active: {admin.is_active} (Status: {admin.status})")
    print(f"   - Company Memberships: 0 (Pure Platform Super Administrator)")
    print(f"   - Effective Permissions: {len(effective_perms)} granted")
    print(f"   - System Roles Preserved: {system_roles}")
    print(f"   - Permissions Catalog Preserved: {permissions}")

    return {
        "super_admin_users": super_admin_count,
        "non_super_admin_users": non_admin_users,
        "bank_accounts": bank_accounts,
        "statement_imports": statement_imports,
        "transactions": transactions,
        "review_queue": review_queue,
        "classification_rules": rules,
        "contacts": contacts,
        "chart_of_accounts": coa,
        "company_module_assignments": module_access,
        "total_companies": total_companies,
        "system_roles": system_roles,
        "permissions": permissions,
        "role_permissions": role_permissions,
        "effective_permissions": len(effective_perms),
    }


def print_final_summary(admin_email):
    """Prints the required final summary block."""
    print("\n" + "=" * 50)
    print("DATABASE RESET COMPLETE")
    print("=" * 50)
    print(f"\nSuper Admin preserved:\n<{admin_email}>")
    print("\nCompanies:\n0")
    print("\nCompany Memberships:\n0")
    print("\nUsers:\n1 Super Admin")
    print("\nBank Accounts:\n0")
    print("\nStatement Imports:\n0")
    print("\nTransactions:\n0")
    print("\nReview Queue:\n0")
    print("\nClassification Rules:\n0")
    print("\nContacts:\n0")
    print("\nChart of Accounts:\n0")
    print("\nSystem Roles:\npreserved")
    print("\nPermissions:\npreserved")
    print("=" * 50 + "\n")


def main():
    parser = argparse.ArgumentParser(
        description="Reset development database keeping only existing Super Administrator."
    )
    parser.add_argument(
        "--confirm",
        type=str,
        default=None,
        help=f"Pass '{REQUIRED_CONFIRMATION}' to confirm non-interactively.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulate the reset without committing database changes.",
    )

    args = parser.parse_args()

    print("=" * 60)
    print("DEVELOPMENT DATABASE RESET - KEEP SUPER ADMIN")
    print("=" * 60)
    print("WARNING: This will permanently delete ALL business data,")
    print("transactions, accounts, test users, and non-admin companies.")
    print("Only the existing Super Admin and system roles/permissions are preserved.")
    print("=" * 60)

    # 1. Identification and Safety check
    with SessionLocal() as db:
        admin, _ = find_and_validate_super_admin(db)
        admin_id = admin.id
        admin_email = admin.email

    # 2. Confirmation Check
    if args.confirm:
        user_confirmation = args.confirm.strip()
    else:
        try:
            user_confirmation = input(
                f"\nType exactly '{REQUIRED_CONFIRMATION}' to proceed: "
            ).strip()
        except EOFError:
            print("\n[ABORT] Stdin closed without confirmation. Reset aborted.")
            sys.exit(1)

    if user_confirmation != REQUIRED_CONFIRMATION:
        print(f"\n[ABORT] Confirmation mismatch. Expected '{REQUIRED_CONFIRMATION}', got '{user_confirmation}'.")
        print("Reset aborted. No changes made.")
        sys.exit(1)

    # 3. Clean runtime uploaded files
    clean_runtime_uploaded_files(dry_run=args.dry_run)

    # 4. Perform database reset in transaction
    with SessionLocal() as db:
        stats = execute_database_reset(db, admin, None, dry_run=args.dry_run)

    # 5. Verification and login check
    if not args.dry_run:
        with SessionLocal() as db:
            verification_counts = verify_database_state(db, admin_id, None)

        # 6. Print final summary
        print_final_summary(admin_email)
    else:
        print("\n[DRY-RUN COMPLETED] No changes committed to database.")


if __name__ == "__main__":
    main()
