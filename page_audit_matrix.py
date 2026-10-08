import os, glob, re, json

pages = [
    {
        "id": "login",
        "name": "Authentication (Login/Logout)",
        "view": "frontend/login.html, app-shell.js, auth.js",
        "controls": [
            {"ctrl": "Login Form (#loginForm)", "expected": "Authenticate user, issue JWT access + refresh tokens, populate AppContext", "api": "POST /api/v1/auth/login", "perm": "None", "mod": "None"},
            {"ctrl": "Logout Button (#logoutButton)", "expected": "Revoke refresh session, clear storage & AppContext, redirect to login", "api": "POST /api/v1/auth/logout", "perm": "None", "mod": "None"},
            {"ctrl": "Auth Me (SPA Init)", "expected": "Validate active token, return user details, roles, permissions, company membership", "api": "GET /api/v1/auth/me", "perm": "None", "mod": "None"},
            {"ctrl": "Refresh Token", "expected": "Exchange refresh token for new access token on 401", "api": "POST /api/v1/auth/refresh", "perm": "None", "mod": "None"}
        ]
    },
    {
        "id": "dashboard",
        "name": "Dashboard",
        "view": "frontend/views/dashboard.html",
        "controls": [
            {"ctrl": "Company / Date Filters", "expected": "Filter metrics by active company and date range", "api": "GET /api/v1/dashboard/summary", "perm": "dashboard.view", "mod": "dashboard"},
            {"ctrl": "Summary Metric Cards", "expected": "Display total transactions, classified %, review queue count, volume", "api": "GET /api/v1/dashboard/summary", "perm": "dashboard.view", "mod": "dashboard"},
            {"ctrl": "Upload Statement Shortcut", "expected": "Navigate to #/upload-statement", "api": "None", "perm": "statements.upload", "mod": "upload_statement"},
            {"ctrl": "Review Queue Shortcut", "expected": "Navigate to #/review-queue", "api": "None", "perm": "review.view", "mod": "review_queue"}
        ]
    },
    {
        "id": "companies",
        "name": "Companies Management",
        "view": "frontend/views/companies.html",
        "controls": [
            {"ctrl": "Add Company Button / Modal", "expected": "Open modal, create company, configure modules, create initial admin", "api": "POST /api/v1/companies, PUT /api/v1/companies/{id}/modules, POST /api/v1/users", "perm": "companies.create (Super Admin)", "mod": "Platform"},
            {"ctrl": "Company Table & Search", "expected": "List all registered companies with status and module badges", "api": "GET /api/v1/companies", "perm": "companies.view (Super Admin)", "mod": "Platform"},
            {"ctrl": "Enter Company Context", "expected": "Switch active company context in AppContext and topbar", "api": "GET /api/v1/companies/{id}", "perm": "companies.view", "mod": "Platform"},
            {"ctrl": "Activate / Deactivate Company", "expected": "Toggle active state of company", "api": "PUT /api/v1/companies/{id}", "perm": "companies.edit (Super Admin)", "mod": "Platform"}
        ]
    },
    {
        "id": "company-detail",
        "name": "Company Detail",
        "view": "frontend/views/company-detail.html",
        "controls": [
            {"ctrl": "Edit Company Form", "expected": "Update company profile and financial year settings", "api": "PUT /api/v1/companies/{id}", "perm": "companies.edit (Super Admin)", "mod": "Platform"},
            {"ctrl": "Module Access Matrix", "expected": "Toggle enabled modules for this company", "api": "PUT /api/v1/companies/{id}/modules", "perm": "companies.manage_modules (Super Admin)", "mod": "Platform"},
            {"ctrl": "Create Company Admin", "expected": "Create initial/additional company admin user", "api": "POST /api/v1/users", "perm": "users.create", "mod": "users_roles"},
            {"ctrl": "Switch Context Button", "expected": "Enter company context from detail page", "api": "GET /api/v1/companies/{id}", "perm": "companies.view", "mod": "Platform"}
        ]
    },
    {
        "id": "users-roles",
        "name": "Users & Roles",
        "view": "frontend/views/users-roles.html",
        "controls": [
            {"ctrl": "Add User Button / Modal", "expected": "Create user, assign company, assign role", "api": "POST /api/v1/users", "perm": "users.create", "mod": "users_roles"},
            {"ctrl": "Users List & Filter", "expected": "List platform & company users, filter by company/role", "api": "GET /api/v1/users", "perm": "users.view", "mod": "users_roles"},
            {"ctrl": "Roles Catalog Tab", "expected": "List available system and company roles", "api": "GET /api/v1/permissions/roles", "perm": "roles.view", "mod": "users_roles"},
            {"ctrl": "Deactivate User", "expected": "Deactivate user account", "api": "DELETE /api/v1/users/{id} or PUT", "perm": "users.edit", "mod": "users_roles"}
        ]
    },
    {
        "id": "bank-accounts",
        "name": "Bank Accounts",
        "view": "frontend/views/bank-accounts.html",
        "controls": [
            {"ctrl": "Add Bank Account Modal", "expected": "Create bank account linked to COA ledger account", "api": "POST /api/v1/bank-accounts", "perm": "bank_accounts.create", "mod": "bank_accounts"},
            {"ctrl": "Bank Accounts List", "expected": "Display company accounts, balances, institution info", "api": "GET /api/v1/bank-accounts?company_id={id}", "perm": "bank_accounts.view", "mod": "bank_accounts"},
            {"ctrl": "Edit Bank Account", "expected": "Update account details and COA mapping", "api": "PUT /api/v1/bank-accounts/{id}", "perm": "bank_accounts.edit", "mod": "bank_accounts"},
            {"ctrl": "Deactivate Account", "expected": "Deactivate bank account", "api": "DELETE /api/v1/bank-accounts/{id}", "perm": "bank_accounts.delete", "mod": "bank_accounts"}
        ]
    },
    {
        "id": "chart-of-accounts",
        "name": "Chart of Accounts",
        "view": "frontend/views/chart-of-accounts.html",
        "controls": [
            {"ctrl": "Create Account Modal", "expected": "Add new general ledger account", "api": "POST /api/v1/chart-of-accounts", "perm": "coa.create", "mod": "chart_of_accounts"},
            {"ctrl": "Import COA Modal", "expected": "Upload CSV/Excel file of accounts", "api": "POST /api/v1/chart-of-accounts/import", "perm": "coa.create", "mod": "chart_of_accounts"},
            {"ctrl": "Download Template", "expected": "Download COA CSV import template", "api": "GET /api/v1/chart-of-accounts/template", "perm": "coa.view", "mod": "chart_of_accounts"},
            {"ctrl": "Tree / Table View & Filter", "expected": "Browse hierarchy, filter by type/status", "api": "GET /api/v1/chart-of-accounts?company_id={id}", "perm": "coa.view", "mod": "chart_of_accounts"},
            {"ctrl": "Deactivate Account", "expected": "Deactivate account", "api": "PATCH /api/v1/chart-of-accounts/{id}/deactivate", "perm": "coa.edit", "mod": "chart_of_accounts"}
        ]
    },
    {
        "id": "contacts-merchants",
        "name": "Contacts & Merchants",
        "view": "frontend/views/contacts-merchants.html",
        "controls": [
            {"ctrl": "Add Contact Modal", "expected": "Create contact/merchant with default COA account", "api": "POST /api/v1/contacts", "perm": "contacts.create", "mod": "contacts_merchants"},
            {"ctrl": "Contacts List & Search", "expected": "List merchants, search by name/tax ID", "api": "GET /api/v1/contacts?company_id={id}", "perm": "contacts.view", "mod": "contacts_merchants"},
            {"ctrl": "Edit Contact", "expected": "Update contact details", "api": "PUT /api/v1/contacts/{id}", "perm": "contacts.edit", "mod": "contacts_merchants"}
        ]
    },
    {
        "id": "classification-rules",
        "name": "Classification Rules",
        "view": "frontend/views/classification-rules.html",
        "controls": [
            {"ctrl": "Create Rule Modal", "expected": "Create rule with priority, pattern, direction, target COA", "api": "POST /api/v1/rules", "perm": "rules.create", "mod": "classification_rules"},
            {"ctrl": "Rules List & Reorder", "expected": "List rules in priority order", "api": "GET /api/v1/rules?company_id={id}", "perm": "rules.view", "mod": "classification_rules"},
            {"ctrl": "Toggle Active / Deactivate", "expected": "Enable or disable rule", "api": "PUT /api/v1/rules/{id}", "perm": "rules.edit", "mod": "classification_rules"}
        ]
    },
    {
        "id": "upload-statement",
        "name": "Upload Statement",
        "view": "frontend/views/upload-statement.html",
        "controls": [
            {"ctrl": "Bank & Account Selector", "expected": "Select target bank account in active company", "api": "GET /api/v1/bank-accounts?company_id={id}", "perm": "statements.upload", "mod": "upload_statement"},
            {"ctrl": "File Dropzone & Upload", "expected": "Upload CSV/PDF/Excel statement file", "api": "POST /api/v1/statement-imports/upload", "perm": "statements.upload", "mod": "upload_statement"},
            {"ctrl": "Process Pipeline", "expected": "Execute parsing, duplicate check, reconciliation, classification", "api": "POST /api/v1/statement-imports/upload", "perm": "statements.upload", "mod": "upload_statement"}
        ]
    },
    {
        "id": "statement-imports",
        "name": "Statement Imports",
        "view": "frontend/views/statement-imports.html",
        "controls": [
            {"ctrl": "Imports Table", "expected": "List statement batches, extracted counts, status", "api": "GET /api/v1/statement-imports?company_id={id}", "perm": "statements.view", "mod": "statement_imports"},
            {"ctrl": "View Detail Link", "expected": "Navigate to #/statement-imports/{id}", "api": "None", "perm": "statements.view", "mod": "statement_imports"}
        ]
    },
    {
        "id": "statement-import-detail",
        "name": "Statement Import Detail",
        "view": "frontend/views/statement-import-detail.html",
        "controls": [
            {"ctrl": "Import Summary & Reconciliation Cards", "expected": "Show balances, extracted, duplicates, variance", "api": "GET /api/v1/statement-imports/{id}/detail", "perm": "statements.view", "mod": "statement_imports"},
            {"ctrl": "Transactions Table", "expected": "List transactions extracted from this statement", "api": "GET /api/v1/transactions?statement_import_id={id}", "perm": "transactions.view", "mod": "statement_imports"},
            {"ctrl": "Download Original File", "expected": "Download ingested statement file", "api": "GET /api/v1/statement-imports/{id}/file", "perm": "statements.view", "mod": "statement_imports"},
            {"ctrl": "Export CSV", "expected": "Export parsed transactions to CSV", "api": "GET /api/v1/statement-imports/{id}/transactions/export", "perm": "transactions.export", "mod": "statement_imports"}
        ]
    },
    {
        "id": "transactions",
        "name": "Transactions",
        "view": "frontend/views/transactions.html",
        "controls": [
            {"ctrl": "Transactions Ledger Table", "expected": "List normalized bank transactions with pagination and sorting", "api": "GET /api/v1/transactions", "perm": "transactions.view", "mod": "transactions"},
            {"ctrl": "Search & Filters", "expected": "Filter by text, date, amount range, status, bank account", "api": "GET /api/v1/transactions", "perm": "transactions.view", "mod": "transactions"},
            {"ctrl": "Quick Classification Action", "expected": "Confirm classification or assign COA directly", "api": "POST /api/v1/transactions/{id}/confirm-classification", "perm": "transactions.classify", "mod": "transactions"},
            {"ctrl": "Export Transactions", "expected": "Download CSV/Excel of filtered transactions", "api": "GET /api/v1/transactions/export", "perm": "transactions.export", "mod": "transactions"}
        ]
    },
    {
        "id": "transaction-detail",
        "name": "Transaction Detail",
        "view": "frontend/views/transaction-detail.html",
        "controls": [
            {"ctrl": "Raw Bank Data vs Normalized View", "expected": "Display immutable raw bank payload and clean normalized fields", "api": "GET /api/v1/transactions/{id}/detail", "perm": "transactions.view", "mod": "transactions"},
            {"ctrl": "Classification History & Audit", "expected": "Show engine decisions, rule match, confidence, user overrides", "api": "GET /api/v1/transactions/{id}/detail", "perm": "transactions.view", "mod": "transactions"}
        ]
    },
    {
        "id": "review-queue",
        "name": "Review Queue",
        "view": "frontend/views/review-queue.html",
        "controls": [
            {"ctrl": "Review Items Table", "expected": "List transactions requiring manual human review", "api": "GET /api/v1/reviews?company_id={id}", "perm": "review.view", "mod": "review_queue"},
            {"ctrl": "Metrics Summary Strip", "expected": "Show pending, high/medium/low confidence breakdown", "api": "GET /api/v1/reviews/summary?company_id={id}", "perm": "review.view", "mod": "review_queue"},
            {"ctrl": "Resolve Review Action", "expected": "Confirm COA, contact, or reject suggestion", "api": "POST /api/v1/reviews/{id}/resolve", "perm": "review.resolve", "mod": "review_queue"}
        ]
    },
    {
        "id": "review-detail",
        "name": "Review Detail",
        "view": "frontend/views/review-detail.html",
        "controls": [
            {"ctrl": "Review Workspace", "expected": "Side-by-side inspection of transaction, AI rationale, rule suggestions", "api": "GET /api/v1/reviews/{id}", "perm": "review.view", "mod": "review_queue"},
            {"ctrl": "Confirm / Change Classification", "expected": "Assign target COA and merchant, resolve review item", "api": "POST /api/v1/reviews/{id}/resolve", "perm": "review.resolve", "mod": "review_queue"}
        ]
    },
    {
        "id": "import-summary",
        "name": "Import Summary / Reports",
        "view": "frontend/views/import-summary.html",
        "controls": [
            {"ctrl": "Summary Report Cards", "expected": "Aggregate totals for imports, volume, reconciliation health", "api": "GET /api/v1/statement-imports?company_id={id}", "perm": "statements.view", "mod": "import_summary"},
            {"ctrl": "Filters & Reset", "expected": "Filter reports by company, date, status", "api": "GET /api/v1/statement-imports", "perm": "statements.view", "mod": "import_summary"}
        ]
    },
    {
        "id": "audit-log",
        "name": "Audit Log",
        "view": "frontend/views/audit-log.html",
        "controls": [
            {"ctrl": "Audit Events Feed", "expected": "List chronological system and financial events", "api": "GET /api/v1/audit-logs?company_id={id}", "perm": "audit.view", "mod": "audit_log"},
            {"ctrl": "Filter by Entity / Action", "expected": "Filter by Company, User, EntityType, Action", "api": "GET /api/v1/audit-logs", "perm": "audit.view", "mod": "audit_log"},
            {"ctrl": "Event Detail Modal", "expected": "View old_value, new_value diff and actor metadata", "api": "GET /api/v1/audit-logs/{id}", "perm": "audit.view", "mod": "audit_log"}
        ]
    },
    {
        "id": "settings",
        "name": "Settings",
        "view": "frontend/views/settings.html",
        "controls": [
            {"ctrl": "Platform Settings Tab (Super Admin)", "expected": "Global platform configurations, token expiry, AI engine config", "api": "GET /api/v1/companies", "perm": "Super Admin", "mod": "Platform"},
            {"ctrl": "Company Settings Tab", "expected": "Active company timezone, currency, fiscal year", "api": "PUT /api/v1/companies/{id}", "perm": "companies.edit", "mod": "settings"}
        ]
    }
]

print("Ready to generate SYSTEM_FUNCTIONAL_AUDIT.md with", len(pages), "sections.")
