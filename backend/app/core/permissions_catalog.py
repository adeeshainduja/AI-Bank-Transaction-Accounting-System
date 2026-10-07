"""Permission catalog definition containing all granular permissions for the application."""

from typing import Dict, List, Any

# Complete catalog of 48 granular permissions organized by module
PERMISSION_CATALOG: List[Dict[str, str]] = [
    # Dashboard (3)
    {"key": "dashboard.view", "module": "dashboard", "action": "view", "description": "View executive and operations dashboard metrics"},
    {"key": "dashboard.export", "module": "dashboard", "action": "export", "description": "Export dashboard reports and summaries"},
    {"key": "dashboard.manage_widgets", "module": "dashboard", "action": "manage_widgets", "description": "Customize and rearrange dashboard widgets"},

    # Companies (5)
    {"key": "companies.view", "module": "companies", "action": "view", "description": "View company profile and settings"},
    {"key": "companies.create", "module": "companies", "action": "create", "description": "Create new client company entities"},
    {"key": "companies.update", "module": "companies", "action": "update", "description": "Modify company details and fiscal configuration"},
    {"key": "companies.delete", "module": "companies", "action": "delete", "description": "Archive or delete company profiles"},
    {"key": "companies.switch", "module": "companies", "action": "switch", "description": "Switch active operational company context"},

    # Bank Accounts (4)
    {"key": "bank_accounts.view", "module": "bank_accounts", "action": "view", "description": "View bank accounts and live balances"},
    {"key": "bank_accounts.create", "module": "bank_accounts", "action": "create", "description": "Link and register new bank accounts"},
    {"key": "bank_accounts.update", "module": "bank_accounts", "action": "update", "description": "Update bank account details and COA mappings"},
    {"key": "bank_accounts.delete", "module": "bank_accounts", "action": "delete", "description": "Deactivate or remove bank accounts"},

    # Statements & Imports (5)
    {"key": "statements.view", "module": "statements", "action": "view", "description": "View statement imports and parsing history"},
    {"key": "statements.upload", "module": "statements", "action": "upload", "description": "Upload statement files (CSV, PDF, MT940, OFX)"},
    {"key": "statements.parse", "module": "statements", "action": "parse", "description": "Trigger or re-run statement parsing engines"},
    {"key": "statements.reconcile", "module": "statements", "action": "reconcile", "description": "Run statement balance reconciliation checks"},
    {"key": "statements.delete", "module": "statements", "action": "delete", "description": "Delete unposted statement batches"},

    # Transactions (5)
    {"key": "transactions.view", "module": "transactions", "action": "view", "description": "View bank transactions and audit details"},
    {"key": "transactions.classify", "module": "transactions", "action": "classify", "description": "Execute deterministic and AI classification pipelines"},
    {"key": "transactions.confirm_classification", "module": "transactions", "action": "confirm_classification", "description": "Approve and lock classification proposals"},
    {"key": "transactions.override_classification", "module": "transactions", "action": "override_classification", "description": "Manually override category, account, or tax code"},
    {"key": "transactions.export", "module": "transactions", "action": "export", "description": "Export transaction ledgers and reports"},

    # Review Queue (3)
    {"key": "reviews.view", "module": "reviews", "action": "view", "description": "Access pending review queue items"},
    {"key": "reviews.resolve", "module": "reviews", "action": "resolve", "description": "Confirm, adjust, and resolve low-confidence reviews"},
    {"key": "reviews.skip", "module": "reviews", "action": "skip", "description": "Skip or postpone review items"},

    # Classification Rules (4)
    {"key": "rules.view", "module": "rules", "action": "view", "description": "View classification rules and priority rankings"},
    {"key": "rules.create", "module": "rules", "action": "create", "description": "Create new deterministic matching rules"},
    {"key": "rules.update", "module": "rules", "action": "update", "description": "Modify rule logic, regexes, and targets"},
    {"key": "rules.delete", "module": "rules", "action": "delete", "description": "Remove or disable classification rules"},

    # Chart of Accounts (4)
    {"key": "coa.view", "module": "coa", "action": "view", "description": "View chart of accounts structure and balances"},
    {"key": "coa.create", "module": "coa", "action": "create", "description": "Add new general ledger accounts"},
    {"key": "coa.update", "module": "coa", "action": "update", "description": "Edit account descriptions, codes, and subtypes"},
    {"key": "coa.map", "module": "coa", "action": "map", "description": "Map bank accounts and counterparties to COA codes"},

    # Contacts & Merchants (4)
    {"key": "contacts.view", "module": "contacts", "action": "view", "description": "View contacts, customers, and merchant profiles"},
    {"key": "contacts.create", "module": "contacts", "action": "create", "description": "Register new suppliers, customers, or merchants"},
    {"key": "contacts.update", "module": "contacts", "action": "update", "description": "Update contact defaults and tax IDs"},
    {"key": "contacts.delete", "module": "contacts", "action": "delete", "description": "Archive contact and merchant records"},

    # Journals & General Ledger (4)
    {"key": "journals.view", "module": "journals", "action": "view", "description": "View drafted and posted journal entries"},
    {"key": "journals.create_draft", "module": "journals", "action": "create_draft", "description": "Generate draft journal entries from transactions"},
    # journals.post is strictly controlled and reserved for authorized roles with explicit assignment
    {"key": "journals.post", "module": "journals", "action": "post", "description": "Post finalized journal entries into the immutable general ledger"},
    {"key": "journals.void", "module": "journals", "action": "void", "description": "Create reversing void journals for posted entries"},

    # Audit Logs (2)
    {"key": "audit.view", "module": "audit", "action": "view", "description": "Inspect tamper-evident system and transaction audit logs"},
    {"key": "audit.export", "module": "audit", "action": "export", "description": "Export compliance and security audit trails"},

    # Users & Access Control (5)
    {"key": "users.view", "module": "users", "action": "view", "description": "View user directory and company memberships"},
    {"key": "users.manage", "module": "users", "action": "manage", "description": "Create, invite, activate, or lock user accounts"},
    {"key": "roles.manage", "module": "roles", "action": "manage", "description": "Configure system roles and permission sets"},
    {"key": "permissions.manage", "module": "permissions", "action": "manage", "description": "Assign roles and grant user-specific permission overrides"},
    {"key": "system.settings", "module": "system", "action": "settings", "description": "Configure AI classification parameters and global settings"},
]

# Total permissions count check: 3+5+4+5+5+3+4+4+4+4+2+5 = 48 permissions.

# Default System Roles definition
# NOTE: journals.post is intentionally NOT included in default roles (even Administrator/Accountant)
# unless explicitly granted or configured by user override / explicit role setup!
SYSTEM_ROLES_CONFIG: Dict[str, Dict[str, Any]] = {
    "Administrator": {
        "description": "Full administrative access across operations, users, rules, and configuration",
        "is_system_role": True,
        # Excludes journals.post by default to preserve independent accounting control segregation
        "exclude": ["journals.post"],
        "wildcard": True,
    },
    "Operations Lead": {
        "description": "Supervises statements, imports, classification rules, review queue, and contacts",
        "is_system_role": True,
        "permissions": [
            "dashboard.view", "dashboard.export",
            "companies.view", "companies.switch",
            "bank_accounts.view", "bank_accounts.create", "bank_accounts.update",
            "statements.view", "statements.upload", "statements.parse", "statements.reconcile",
            "transactions.view", "transactions.classify", "transactions.confirm_classification", "transactions.override_classification", "transactions.export",
            "reviews.view", "reviews.resolve", "reviews.skip",
            "rules.view", "rules.create", "rules.update", "rules.delete",
            "coa.view", "coa.map",
            "contacts.view", "contacts.create", "contacts.update",
            "journals.view", "journals.create_draft",
            "audit.view",
            "users.view",
        ],
    },
    "Accountant": {
        "description": "Prepares reconciliations, confirms classifications, manages COA and draft journals",
        "is_system_role": True,
        "permissions": [
            "dashboard.view", "dashboard.export",
            "companies.view", "companies.switch",
            "bank_accounts.view",
            "statements.view", "statements.upload", "statements.parse", "statements.reconcile",
            "transactions.view", "transactions.classify", "transactions.confirm_classification", "transactions.override_classification", "transactions.export",
            "reviews.view", "reviews.resolve",
            "rules.view",
            "coa.view", "coa.create", "coa.update", "coa.map",
            "contacts.view", "contacts.create", "contacts.update",
            "journals.view", "journals.create_draft",
            "audit.view",
        ],
    },
    "Reviewer": {
        "description": "Triage and resolve low-confidence transaction exceptions in the review queue",
        "is_system_role": True,
        "permissions": [
            "dashboard.view",
            "companies.view", "companies.switch",
            "bank_accounts.view",
            "statements.view",
            "transactions.view",
            "reviews.view", "reviews.resolve", "reviews.skip",
            "rules.view",
            "coa.view",
            "contacts.view",
        ],
    },
    "Read Only": {
        "description": "Read-only auditor and observer across transactions, dashboards, and audit trails",
        "is_system_role": True,
        "permissions": [
            "dashboard.view",
            "companies.view", "companies.switch",
            "bank_accounts.view",
            "statements.view",
            "transactions.view",
            "reviews.view",
            "rules.view",
            "coa.view",
            "contacts.view",
            "journals.view",
            "audit.view",
        ],
    },
}
