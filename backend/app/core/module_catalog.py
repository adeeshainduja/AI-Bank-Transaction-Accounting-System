"""Application module catalog and page/permission mappings."""

from typing import Dict, List, Any, Set

MODULE_CATALOG: List[Dict[str, Any]] = [
    {
        "key": "dashboard",
        "name": "Dashboard",
        "description": "Executive dashboard metrics, cash movement analysis, and AI health stats",
        "category": "Main",
        "default_enabled": True,
    },
    {
        "key": "bank_accounts",
        "name": "Bank Accounts",
        "description": "Connected financial institutions, account details, and balance ledgers",
        "category": "Banking",
        "default_enabled": True,
    },
    {
        "key": "upload_statement",
        "name": "Upload Statement",
        "description": "Ingest bank statement files (CSV, PDF, Excel) for automated parsing",
        "category": "Banking",
        "default_enabled": True,
    },
    {
        "key": "statement_imports",
        "name": "Statement Imports",
        "description": "Parsed statement batches, integrity status, and reconciliation ledgers",
        "category": "Banking",
        "default_enabled": True,
    },
    {
        "key": "transactions",
        "name": "Transactions",
        "description": "Bank transaction feeds, classification state, and accounting ledger",
        "category": "Banking",
        "default_enabled": True,
    },
    {
        "key": "review_queue",
        "name": "Review Queue",
        "description": "Human triage and decision confirmation for low-confidence classifications",
        "category": "AI Classification",
        "default_enabled": True,
    },
    {
        "key": "classification_rules",
        "name": "Classification Rules",
        "description": "Deterministic pattern matching rules and priority hierarchy",
        "category": "AI Classification",
        "default_enabled": True,
    },
    {
        "key": "contacts_merchants",
        "name": "Contacts / Merchants",
        "description": "Entity directories, default accounts, and counterparty resolution",
        "category": "AI Classification",
        "default_enabled": True,
    },
    {
        "key": "chart_of_accounts",
        "name": "Chart of Accounts",
        "description": "General ledger account hierarchy and balance classifications",
        "category": "Accounting",
        "default_enabled": True,
    },
    {
        "key": "import_summary",
        "name": "Import Summary",
        "description": "Cross-account reconciliation metrics and batch health telemetry",
        "category": "Reports",
        "default_enabled": True,
    },
    {
        "key": "audit_log",
        "name": "Audit Log",
        "description": "Immutable compliance timeline of user actions, mutations, and AI decisions",
        "category": "Reports",
        "default_enabled": True,
    },
    {
        "key": "users_roles",
        "name": "Users & Roles",
        "description": "Company-level user directory, role assignments, and granular permissions",
        "category": "Management",
        "default_enabled": True,
    },
    {
        "key": "settings",
        "name": "Settings",
        "description": "System configuration, AI engine parameters, and fiscal rules",
        "category": "Management",
        "default_enabled": True,
    },
]

ALL_MODULE_KEYS: Set[str] = {m["key"] for m in MODULE_CATALOG}

PAGE_TO_MODULE_MAP: Dict[str, str] = {
    "dashboard.html": "dashboard",
    "dashboard": "dashboard",
    "bank-accounts.html": "bank_accounts",
    "bank-accounts": "bank_accounts",
    "upload-statement.html": "upload_statement",
    "upload-statement": "upload_statement",
    "statement-imports.html": "statement_imports",
    "statement-imports": "statement_imports",
    "statement-import-detail.html": "statement_imports",
    "statement-import-detail": "statement_imports",
    "transactions.html": "transactions",
    "transactions": "transactions",
    "transaction-detail.html": "transactions",
    "transaction-detail": "transactions",
    "transaction-audit-detail.html": "transactions",
    "transaction-audit-detail": "transactions",
    "review-queue.html": "review_queue",
    "review-queue": "review_queue",
    "review-detail.html": "review_queue",
    "review-detail": "review_queue",
    "classification-rules.html": "classification_rules",
    "classification-rules": "classification_rules",
    "classification-rule-detail.html": "classification_rules",
    "classification-rule-detail": "classification_rules",
    "contacts-merchants.html": "contacts_merchants",
    "contacts-merchants": "contacts_merchants",
    "contact-detail.html": "contacts_merchants",
    "contact-detail": "contacts_merchants",
    "chart-of-accounts.html": "chart_of_accounts",
    "chart-of-accounts": "chart_of_accounts",
    "account-detail.html": "chart_of_accounts",
    "account-detail": "chart_of_accounts",
    "import-summary.html": "import_summary",
    "import-summary": "import_summary",
    "import-summary-detail.html": "import_summary",
    "import-summary-detail": "import_summary",
    "audit-log.html": "audit_log",
    "audit-log": "audit_log",
    "audit-event-detail.html": "audit_log",
    "audit-event-detail": "audit_log",
    "users-roles.html": "users_roles",
    "users-roles": "users_roles",
    "user-detail.html": "users_roles",
    "user-detail": "users_roles",
    "role-detail.html": "users_roles",
    "role-detail": "users_roles",
    "settings.html": "settings",
    "settings": "settings",
}

# Permission to required module mapping:
# A user can only have a permission if at least one of its required modules is enabled for the company!
PERMISSION_REQUIRED_MODULES: Dict[str, List[str]] = {
    # Dashboard
    "dashboard.view": ["dashboard"],
    "dashboard.export": ["dashboard"],
    "dashboard.manage_widgets": ["dashboard"],

    # Bank Accounts
    "bank_accounts.view": ["bank_accounts"],
    "bank_accounts.create": ["bank_accounts"],
    "bank_accounts.update": ["bank_accounts"],
    "bank_accounts.delete": ["bank_accounts"],

    # Statements & Upload
    "statements.upload": ["upload_statement"],
    "statements.parse": ["upload_statement", "statement_imports"],
    "statements.view": ["statement_imports", "upload_statement", "import_summary"],
    "statements.reconcile": ["statement_imports"],
    "statements.delete": ["statement_imports"],

    # Transactions & Journals
    "transactions.view": ["transactions"],
    "transactions.classify": ["transactions"],
    "transactions.confirm_classification": ["transactions"],
    "transactions.override_classification": ["transactions"],
    "transactions.export": ["transactions"],
    "journals.view": ["transactions"],
    "journals.create_draft": ["transactions"],
    "journals.post": ["transactions"],
    "journals.void": ["transactions"],

    # Review Queue
    "reviews.view": ["review_queue"],
    "reviews.resolve": ["review_queue"],
    "reviews.skip": ["review_queue"],

    # Classification Rules
    "rules.view": ["classification_rules"],
    "rules.create": ["classification_rules"],
    "rules.update": ["classification_rules"],
    "rules.delete": ["classification_rules"],

    # Contacts & Merchants
    "contacts.view": ["contacts_merchants"],
    "contacts.create": ["contacts_merchants"],
    "contacts.update": ["contacts_merchants"],
    "contacts.delete": ["contacts_merchants"],

    # Chart of Accounts
    "coa.view": ["chart_of_accounts"],
    "coa.create": ["chart_of_accounts"],
    "coa.update": ["chart_of_accounts"],
    "coa.map": ["chart_of_accounts"],

    # Audit Logs
    "audit.view": ["audit_log"],
    "audit.export": ["audit_log"],

    # Users & Roles
    "users.view": ["users_roles"],
    "users.manage": ["users_roles"],
    "roles.manage": ["users_roles"],
    "permissions.manage": ["users_roles"],

    # Settings
    "system.settings": ["settings"],

    # Companies (Platform Super Admin only, or general switch)
    "companies.view": ["companies"],
    "companies.create": ["companies"],
    "companies.update": ["companies"],
    "companies.delete": ["companies"],
    "companies.switch": ["companies"],
}
