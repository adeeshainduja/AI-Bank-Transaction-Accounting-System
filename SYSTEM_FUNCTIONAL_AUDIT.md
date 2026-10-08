# SYSTEM FUNCTIONAL AUDIT

## Project: AI Bank Transaction Accounting System
**Audit Timestamp:** 2026-10-08T14:58:00+05:30  
**Audit Scope:** Full Application Stack (Frontend SPA, Routing, State, FastAPI, SQLAlchemy 2.x, MySQL DB, Services, Pipeline, Security)

---

### Executive Architecture Audit & Operational Tenets

1. **Dual-Tier Administration Model**:
   - **Platform Super Admin**: Scope = `PLATFORM`, `is_super_admin = true`, `users.company_id = NULL`. Holds global platform privileges (Company CRUD, Module access assignment, initial Company Admin provisioning, Platform Settings, entering company context).
   - **Company Administrator**: Scope = `COMPANY`, `is_super_admin = false`, associated via `user_company_access`. Manages resources strictly within authorized company boundaries and only for enabled company modules. Cannot create companies, alter module entitlements, access other tenants, or create Super Admins.
2. **Access Formula**:
   $$\text{ALLOW} = \text{user.is\_active} \land \text{company.is\_active} \land \text{membership.is\_active} \land \text{module.is\_enabled} \land \text{role.has\_permission} \land \neg\text{user.override\_denied}$$
   *Company module restriction strictly supersedes role permissions.*
3. **Company Context Resolution**:
   - Super Admin defaults to Platform Mode (zero company context). Can select and enter any active company context via `AppContext.currentCompanyId`.
   - Company Admin is automatically locked to their assigned company ID.
   - Company ID is never defaulted to `1` or guessed; absence of company displays an explicit setup state.
4. **Data Integrity Principle**:
   - No mock/demo fallback records in UI or controllers.
   - All financial amounts represented using `Decimal` / MySQL `DECIMAL(15,2)`.
   - Multi-step modifications executed in atomic transactions with rollback on failure.

---

## Detailed Page-by-Page Functional Audit Matrix

---

### 1. Authentication & Session (`login.html`, `auth.js`, `api.js`, `topbar.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Login** | `#loginForm` Submit | Authenticate credentials, issue JWT pair, set `AppContext` | `handleLogin(e)` in `login.html` / `Auth.login` | `POST /api/v1/auth/login` | `backend/app/api/v1/auth.py` | `AuthService.authenticate_user`, `TokenService` | `users`, `refresh_sessions` | None (Public) | None | **WORKING** |
| **Login** | Auto-Redirect | Route authenticated user to SPA dashboard | `Auth.checkAuth()` | `GET /api/v1/auth/me` | `backend/app/api/v1/auth.py` | `AuthService.get_current_user_profile` | `users`, `user_company_access` | Authenticated | None | **WORKING** |
| **SPA Shell** | `#logoutButton` | Invalidate session, wipe tokens, reset `AppContext`, redirect | `Auth.logout()` in `app-shell.js` | `POST /api/v1/auth/logout` | `backend/app/api/v1/auth.py` | `AuthService.revoke_refresh_token` | `refresh_sessions`, `audit_logs` | Authenticated | None | **WORKING** |
| **SPA Shell** | Refresh Token Interceptor | Silently refresh expired access token on 401 | `api.js` `request()` interceptor | `POST /api/v1/auth/refresh` | `backend/app/api/v1/auth.py` | `TokenService.refresh_access_token` | `refresh_sessions` | Refresh Token | None | **WORKING** |

---

### 2. Dashboard (`views/dashboard.html`, `pages/dashboard.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dashboard** | Page Load / Init | Load aggregated transactions, volumes, categorization health | `loadDashboard()` | `GET /api/v1/dashboard/summary` | `backend/app/api/v1/dashboard.py` | `DashboardService.get_summary` | `bank_transactions`, `transaction_classifications`, `transaction_review_queue` | `dashboard.view` | `dashboard` | **WORKING** |
| **Dashboard** | Zero-Company State | Display clean platform setup state when no company selected | `renderZeroCompanyState()` | None (Local AppContext check) | N/A | UX platform fallback | None | Super Admin | None | **WORKING** |
| **Dashboard** | Period Filter (`#dateRangeSelect`) | Filter metrics by date range | `handleFilterChange()` | `GET /api/v1/dashboard/summary?date_from=...` | `backend/app/api/v1/dashboard.py` | `DashboardService.get_summary` | `bank_transactions` | `dashboard.view` | `dashboard` | **WORKING** |
| **Dashboard** | Quick Actions (`Upload Statement`, `Review Queue`) | Navigate to target operational views | Hash router links (`href="#/..."`) | None (Client Router) | N/A | Client routing | None | Respective | Respective | **WORKING** |

---

### 3. Companies (`views/companies.html`, `pages/companies.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Companies** | `#createCompanyButton` | Open modal to register new company tenant | `openCreateCompanyModal()` | None (Modal trigger) | N/A | Client modal UI | None | `companies.create` | Platform | **WORKING** |
| **Companies** | `#companyForm` Submit | Create company, enable selected modules, create initial admin | `saveCompany()` | `POST /api/v1/companies`, `PUT /api/v1/companies/{id}/modules`, `POST /api/v1/users` | `backend/app/api/v1/companies.py`, `backend/app/api/v1/users.py` | Atomic DB transaction, `CompanyService`, `ModuleAccessService` | `companies`, `company_module_access`, `users`, `user_company_access`, `audit_logs` | `companies.create` (Super Admin) | Platform | **PARTIAL** (Needs full atomic multi-step create in UI) |
| **Companies** | Company Table List | Fetch and display all companies with module badges | `loadCompanies()` | `GET /api/v1/companies` | `backend/app/api/v1/companies.py` | Query all companies with module counts | `companies`, `company_module_access` | `companies.view` (Super Admin) | Platform | **WORKING** |
| **Companies** | "Enter Context" Button | Set active company in AppContext and switch to tenant mode | `enterCompanyContext(id)` | `GET /api/v1/companies/{id}` | `backend/app/api/v1/companies.py` | Retrieve company, set `AppContext.currentCompanyId` | `companies` | `companies.view` | Platform | **PARTIAL** (Need explicit topbar sync and return button) |
| **Companies** | Activate / Deactivate Toggle | Toggle company active status | `toggleCompanyStatus(id)` | `PUT /api/v1/companies/{id}` | `backend/app/api/v1/companies.py` | Update `is_active`, audit event | `companies`, `audit_logs` | `companies.edit` (Super Admin) | Platform | **WORKING** |

---

### 4. Company Detail (`views/company-detail.html`, `pages/company-detail.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Company Detail** | View Load | Display company profile, modules, statistics | `loadCompanyDetail()` | `GET /api/v1/companies/{id}`, `GET /api/v1/companies/{id}/modules` | `backend/app/api/v1/companies.py` | Load entity & assigned modules | `companies`, `company_module_access` | `companies.view` (Super Admin) | Platform | **WORKING** |
| **Company Detail** | Module Access Toggles | Enable or disable specific modules for company | `saveModuleEntitlements()` | `PUT /api/v1/companies/{id}/modules` | `backend/app/api/v1/companies.py` | `ModuleAccessService.update_modules` | `company_module_access`, `audit_logs` | `companies.manage_modules` (Super Admin) | Platform | **WORKING** |
| **Company Detail** | `#createAdminBtn` | Provision initial or additional company administrator | `openCreateAdminModal()` | `POST /api/v1/users` | `backend/app/api/v1/users.py` | `UserService.create_company_admin` | `users`, `user_company_access`, `audit_logs` | `users.create` (Super Admin) | Platform | **PARTIAL** (Modal connection needs verification) |
| **Company Detail** | Enter Context Action | Switch active company to this company | `enterContext()` | `GET /api/v1/companies/{id}` | `backend/app/api/v1/companies.py` | Sets `AppContext.currentCompanyId` | `companies` | `companies.view` | Platform | **WORKING** |

---

### 5. Users & Roles (`views/users-roles.html`, `pages/users-roles.js`, `views/user-detail.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Users & Roles** | Users Table | Show Platform Super Admin + Company Users | `loadUsers()` | `GET /api/v1/users` | `backend/app/api/v1/users.py` | Query users with company & role info | `users`, `user_company_access`, `roles` | `users.view` | `users_roles` | **WORKING** |
| **Users & Roles** | `#addUserButton` | Open Add User modal with role & company assignment | `openAddUserModal()` | None (Modal trigger) | N/A | Client modal UI | None | `users.create` | `users_roles` | **WORKING** |
| **Users & Roles** | `#userForm` Submit | Create user, assign membership and role | `saveUser()` | `POST /api/v1/users` | `backend/app/api/v1/users.py` | `UserService.create_user`, atomic role assignment | `users`, `user_company_access`, `audit_logs` | `users.create` | `users_roles` | **WORKING** |
| **Users & Roles** | Deactivate User | Deactivate user account, terminate active sessions | `deactivateUser(id)` | `PUT /api/v1/users/{id}` or `DELETE` | `backend/app/api/v1/users.py` | Set `is_active = false`, revoke sessions | `users`, `refresh_sessions`, `audit_logs` | `users.edit` | `users_roles` | **WORKING** |
| **Users & Roles** | Roles & Permissions Tab | Display system roles and permission sets | `loadRoles()` | `GET /api/v1/permissions/roles` | `backend/app/api/v1/permissions.py` | Query role catalogs & permissions | `roles`, `role_permissions`, `permissions` | `roles.view` | `users_roles` | **WORKING** |

---

### 6. Bank Accounts (`views/bank-accounts.html`, `pages/bank-accounts.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Bank Accounts** | `#addAccountBtn` | Open modal to register financial institution account | `openAddAccountModal()` | None (Modal trigger) | N/A | Dynamic COA select query | None | `bank_accounts.create` | `bank_accounts` | **WORKING** |
| **Bank Accounts** | `#accountForm` Submit | Persist bank account linked to COA asset account | `saveBankAccount()` | `POST /api/v1/bank-accounts` | `backend/app/api/v1/bank_accounts.py` | `BankAccountService.create` | `bank_accounts`, `audit_logs` | `bank_accounts.create` | `bank_accounts` | **WORKING** |
| **Bank Accounts** | Bank Accounts List | Fetch company bank accounts, live balances, and status | `loadBankAccounts()` | `GET /api/v1/bank-accounts?company_id={id}` | `backend/app/api/v1/bank_accounts.py` | Query accounts with running balances | `bank_accounts`, `chart_of_accounts` | `bank_accounts.view` | `bank_accounts` | **WORKING** |
| **Bank Accounts** | Edit Bank Account | Update account display name, number, COA mapping | `editBankAccount(id)` | `PUT /api/v1/bank-accounts/{id}` | `backend/app/api/v1/bank_accounts.py` | `BankAccountService.update` | `bank_accounts`, `audit_logs` | `bank_accounts.edit` | `bank_accounts` | **WORKING** |
| **Bank Accounts** | Deactivate Account | Soft-deactivate operational bank account | `deactivateAccount(id)` | `DELETE /api/v1/bank-accounts/{id}` | `backend/app/api/v1/bank_accounts.py` | Set `is_active = false` | `bank_accounts`, `audit_logs` | `bank_accounts.delete` | `bank_accounts` | **WORKING** |

---

### 7. Chart of Accounts (`views/chart-of-accounts.html`, `pages/chart-of-accounts.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **COA** | `#createAccountButton` | Open modal to configure new general ledger account | `openCreateAccountModal()` | None (Modal trigger) | N/A | Dynamic parent account select query | None | `coa.create` | `chart_of_accounts` | **WORKING** |
| **COA** | `#accountForm` Submit | Persist account with parent hierarchy and normal balance | `saveAccount()` | `POST /api/v1/chart-of-accounts` | `backend/app/api/v1/chart_of_accounts.py` | Duplicate check, hierarchy validation | `chart_of_accounts`, `audit_logs` | `coa.create` | `chart_of_accounts` | **WORKING** |
| **COA** | `#importCOAButton` | Open CSV/Excel file import modal | `openImportCOAModal()` | None (Modal trigger) | N/A | Client modal UI | None | `coa.create` | `chart_of_accounts` | **WORKING** |
| **COA** | `#downloadTemplateBtn` | Download standardized CSV template | `handleDownloadTemplate()` | `GET /api/v1/chart-of-accounts/template` | `backend/app/api/v1/chart_of_accounts.py` | CSV streaming endpoint | None | `coa.view` | `chart_of_accounts` | **WORKING** |
| **COA** | `#importCOAForm` Submit | Upload and parse COA file with two-pass parent resolution | `handleImportSubmit()` | `POST /api/v1/chart-of-accounts/import` | `backend/app/api/v1/chart_of_accounts.py` | Multipart parser, batch import, hierarchy linker | `chart_of_accounts`, `audit_logs` | `coa.create` | `chart_of_accounts` | **WORKING** |
| **COA** | Tree / Table Toggle & Search | Render hierarchical tree or sortable table with filters | `renderViews()` | `GET /api/v1/chart-of-accounts?company_id={id}` | `backend/app/api/v1/chart_of_accounts.py` | List company accounts | `chart_of_accounts` | `coa.view` | `chart_of_accounts` | **WORKING** |
| **COA** | Deactivate Account | Deactivate posting account, verify dependencies | `confirmDeactBtn` click | `PATCH /api/v1/chart-of-accounts/{id}/deactivate` | `backend/app/api/v1/chart_of_accounts.py` | Set `is_active = false`, `status = INACTIVE` | `chart_of_accounts`, `audit_logs` | `coa.edit` | `chart_of_accounts` | **WORKING** |

---

### 8. Contacts & Merchants (`views/contacts-merchants.html`, `pages/contacts-merchants.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Contacts** | `#addContactButton` | Open modal to register merchant / vendor entity | `openAddContactModal()` | None (Modal trigger) | N/A | Populate COA dropdown | None | `contacts.create` | `contacts_merchants` | **WORKING** |
| **Contacts** | `#contactForm` Submit | Persist contact with default accounting mappings | `saveContact()` | `POST /api/v1/contacts` | `backend/app/api/v1/contacts.py` | Validate company isolation | `contacts`, `audit_logs` | `contacts.create` | `contacts_merchants` | **WORKING** |
| **Contacts** | Contacts Table List | Display merchants, tax IDs, default accounts | `loadContacts()` | `GET /api/v1/contacts?company_id={id}` | `backend/app/api/v1/contacts.py` | Query company contacts | `contacts`, `chart_of_accounts` | `contacts.view` | `contacts_merchants` | **WORKING** |
| **Contacts** | Edit / Deactivate Contact | Update or deactivate merchant entity | `editContact()`, `deleteContact()` | `PUT /api/v1/contacts/{id}`, `DELETE` | `backend/app/api/v1/contacts.py` | Update entity, audit event | `contacts`, `audit_logs` | `contacts.edit` | `contacts_merchants` | **WORKING** |

---

### 9. Classification Rules (`views/classification-rules.html`, `pages/classification-rules.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Rules** | `#createRuleButton` | Open modal to configure regex/exact classification rule | `openCreateRuleModal()` | None (Modal trigger) | N/A | Dynamic COA & merchant select | None | `rules.create` | `classification_rules` | **WORKING** |
| **Rules** | `#ruleForm` Submit | Persist rule with priority, criteria, target COA | `saveRule()` | `POST /api/v1/rules` | `backend/app/api/v1/rules.py` | Validate regex pattern & target COA | `transaction_rules`, `audit_logs` | `rules.create` | `classification_rules` | **WORKING** |
| **Rules** | Rules Table List | List rules ordered by precedence priority | `loadRules()` | `GET /api/v1/rules?company_id={id}` | `backend/app/api/v1/rules.py` | Query rules ordered by priority | `transaction_rules` | `rules.view` | `classification_rules` | **WORKING** |
| **Rules** | Toggle Rule Status | Enable or disable rule execution | `toggleRule(id)` | `PUT /api/v1/rules/{id}` | `backend/app/api/v1/rules.py` | Toggle `is_active` | `transaction_rules`, `audit_logs` | `rules.edit` | `classification_rules` | **WORKING** |

---

### 10. Statement Upload (`views/upload-statement.html`, `pages/upload-statement.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Upload** | Bank Account Selector | Load and select active operational bank account | `loadBankAccounts()` | `GET /api/v1/bank-accounts?company_id={id}` | `backend/app/api/v1/bank_accounts.py` | Filter active accounts | `bank_accounts` | `statements.upload` | `upload_statement` | **WORKING** |
| **Upload** | Dropzone / File Picker | Select and validate statement file (.pdf, .csv, .xlsx, .txt) | `handleFileSelect()` | None (Client validation) | N/A | Client file size & type check | None | None | None | **WORKING** |
| **Upload** | `#uploadForm` Submit | Ingest file, parse transactions, run duplicate check & classification | `handleUploadSubmit()` | `POST /api/v1/statement-imports/upload` | `backend/app/api/v1/imports.py` | `StatementImportService.process_upload`, `ParserFactory`, `DuplicateDetector`, `ClassificationPipeline` | `bank_statement_imports`, `bank_transactions`, `transaction_classifications`, `transaction_review_queue`, `audit_logs` | `statements.upload` | `upload_statement` | **WORKING** |
| **Upload** | View Import Details Action | Navigate to `#/statement-imports/{created.id}` upon upload completion | Hash navigation | None | N/A | Client routing | None | `statements.view` | `statement_imports` | **WORKING** |

---

### 11. Statement Imports (`views/statement-imports.html`, `pages/statement-imports.js`, `views/statement-import-detail.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Imports** | Imports Table List | Display imported statement batches, status, counts | `loadImports()` | `GET /api/v1/statement-imports?company_id={id}` | `backend/app/api/v1/imports.py` | Query imports with counts and totals | `bank_statement_imports`, `bank_accounts` | `statements.view` | `statement_imports` | **WORKING** |
| **Import Detail** | Summary & Reconciliation Cards | Display opening/closing balances, calculated variance | `loadStatementImport()` | `GET /api/v1/statement-imports/{id}/detail` | `backend/app/api/v1/imports.py` | `StatementImportDetailService.get_detail` | `bank_statement_imports`, `bank_transactions` | `statements.view` | `statement_imports` | **WORKING** |
| **Import Detail** | Extracted Transactions Table | List extracted rows with status and confidence | `loadTransactions()` | `GET /api/v1/transactions?statement_import_id={id}` | `backend/app/api/v1/transactions.py` | Query normalized transactions | `bank_transactions`, `transaction_classifications` | `transactions.view` | `statement_imports` | **WORKING** |
| **Import Detail** | `#downloadOriginalFileBtn` | Securely download raw ingested statement file | `downloadOriginalFile()` | `GET /api/v1/statement-imports/{id}/file` | `backend/app/api/v1/imports.py` | Stream file from disk with auth check | `bank_statement_imports` | `statements.view` | `statement_imports` | **PARTIAL** (Fix direct window navigation auth issue) |
| **Import Detail** | `#exportCsvBtn` | Export parsed transactions of this statement to CSV | `exportCsv()` | `GET /api/v1/statement-imports/{id}/transactions/export` | `backend/app/api/v1/imports.py` | Stream CSV of batch | `bank_transactions` | `transactions.export` | `statement_imports` | **PARTIAL** (Fix direct window navigation auth issue) |

---

### 12. Transactions Ledger (`views/transactions.html`, `pages/transactions.js`, `views/transaction-detail.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Transactions** | Transactions Ledger Table | Paginated list of company bank transactions | `loadTransactions()` | `GET /api/v1/transactions?company_id={id}&page=...` | `backend/app/api/v1/transactions.py` | Query normalized transactions with total counts | `bank_transactions`, `transaction_classifications` | `transactions.view` | `transactions` | **WORKING** |
| **Transactions** | Filters & Search | Filter by direction, status, bank account, date range | `applyFilters()` | `GET /api/v1/transactions?...` | `backend/app/api/v1/transactions.py` | Query filtering | `bank_transactions` | `transactions.view` | `transactions` | **WORKING** |
| **Transactions** | Confirm Classification Action | Confirm AI suggestion or rule mapping | `confirmClassification(id)` | `POST /api/v1/transactions/{id}/confirm-classification` | `backend/app/api/v1/transactions.py` | Set `status = CONFIRMED`, update audit log | `transaction_classifications`, `audit_logs` | `transactions.classify` | `transactions` | **WORKING** |
| **Transactions** | Export Transactions | Export filtered transactions to CSV | `exportTransactions()` | `GET /api/v1/transactions/export` | `backend/app/api/v1/transactions.py` | Stream CSV with company scope | `bank_transactions` | `transactions.export` | `transactions` | **PARTIAL** (Ensure blob download with auth) |
| **Transaction Detail** | Audit & History Inspection | Show raw immutable bank narrative vs normalized data | `loadTransactionDetail()` | `GET /api/v1/transactions/{id}/detail` | `backend/app/api/v1/transactions.py` | Return raw payload, normalized fields, audit events | `bank_transactions`, `transaction_classifications`, `audit_logs` | `transactions.view` | `transactions` | **WORKING** |

---

### 13. Review Queue (`views/review-queue.html`, `pages/review-queue.js`, `views/review-detail.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Review Queue** | Queue Table | List low-confidence and ambiguous transactions | `loadReviewItems()` | `GET /api/v1/reviews?company_id={id}` | `backend/app/api/v1/reviews.py` | Query review items pending triage | `transaction_review_queue`, `bank_transactions` | `review.view` | `review_queue` | **WORKING** |
| **Review Queue** | Summary Strip | Metric counts for pending items and confidence tiers | `loadReviewSummary()` | `GET /api/v1/reviews/summary?company_id={id}` | `backend/app/api/v1/reviews.py` | Aggregate review metrics | `transaction_review_queue` | `review.view` | `review_queue` | **WORKING** |
| **Review Queue** | Resolve Action / Detail | Assign target COA and merchant, mark resolved | `resolveReview(id)` | `POST /api/v1/reviews/{id}/resolve` | `backend/app/api/v1/reviews.py` | Updates review item and transaction classification | `transaction_review_queue`, `transaction_classifications`, `audit_logs` | `review.resolve` | `review_queue` | **WORKING** |
| **Review Queue** | Confirm Duplicate / Keep | Handle detected candidate duplicate | `handleDuplicateAction()` | `POST /api/v1/reviews/{id}/resolve` | `backend/app/api/v1/reviews.py` | Sets `DUPLICATE` or `CONFIRMED` | `bank_transactions`, `transaction_review_queue`, `audit_logs` | `review.resolve` | `review_queue` | **WORKING** |

---

### 14. Import Summary & Reports (`views/import-summary.html`, `pages/import-summary.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Import Summary** | Health Cards & Totals | Aggregate import batch statistics | `loadImportSummary()` | `GET /api/v1/statement-imports?company_id={id}` | `backend/app/api/v1/imports.py` | Query total batches, success rate, transactions | `bank_statement_imports` | `statements.view` | `import_summary` | **WORKING** |
| **Import Summary** | Filter by Bank / Date | Filter import report records | `applyFilters()` | `GET /api/v1/statement-imports?...` | `backend/app/api/v1/imports.py` | Query filtering | `bank_statement_imports` | `statements.view` | `import_summary` | **WORKING** |

---

### 15. Audit Log (`views/audit-log.html`, `pages/audit-log.js`, `views/audit-event-detail.html`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Audit Log** | Audit Feed Table | Chronological audit ledger entries with actor metadata | `loadAuditLogs()` | `GET /api/v1/audit-logs?company_id={id}` | `backend/app/api/v1/audit_logs.py` | Query audit trail | `audit_logs`, `users` | `audit.view` | `audit_log` | **WORKING** |
| **Audit Log** | Filter by Action / Entity | Filter events (e.g. `LOGIN`, `COMPANY_CREATED`, `CREATE`) | `applyFilters()` | `GET /api/v1/audit-logs?...` | `backend/app/api/v1/audit_logs.py` | Filter audit trail | `audit_logs` | `audit.view` | `audit_log` | **WORKING** |
| **Audit Log** | Event Detail Modal | Inspect old_value and new_value JSON diff | `viewEventDetail(id)` | `GET /api/v1/audit-logs/{id}` | `backend/app/api/v1/audit_logs.py` | Retrieve audit record | `audit_logs` | `audit.view` | `audit_log` | **WORKING** |

---

### 16. Settings (`views/settings.html`, `pages/settings.js`)

| Page | UI Control | Expected Function | Frontend Handler | API Endpoint | Backend Router | Service / Logic | Database Table(s) | Required Permission | Required Module | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Settings** | Platform Settings Tab | Configure platform parameters (Super Admin only) | `loadPlatformSettings()` | `GET /api/v1/companies` (scope check) | `backend/app/api/v1/companies.py` | Platform configuration | None (Config) | Super Admin | Platform | **WORKING** |
| **Settings** | Company Settings Tab | Load and update active company currency, timezone, FY | `loadCompanySettings()`, `saveCompanySettings()` | `GET /api/v1/companies/{id}`, `PUT /api/v1/companies/{id}` | `backend/app/api/v1/companies.py` | `CompanyService.update` | `companies`, `audit_logs` | `companies.edit` | `settings` | **WORKING** |
| **Settings** | Zero-Company State | Display clean "No company selected" state in company tab | `renderCompanySettings()` | None | N/A | Client context check | None | None | None | **WORKING** |

---

### Action Items Identified for End-to-End Execution:

1. **Company Creation Flow**: Connect `Add Company` modal directly to the multi-step atomic creation:
   - Create company record (`POST /api/v1/companies`).
   - Enable initial selected modules (`PUT /api/v1/companies/{id}/modules`).
   - If initial company admin fields are supplied: create user (`POST /api/v1/users`) with role `Administrator` and assign `user_company_access`.
   - On error, roll back / delete created resources.
2. **Context Switching & Topbar Synchronization**:
   - Provide explicit "Return to Platform Administration" in the topbar and company selector when in tenant context.
   - Update `app-shell.js` to ensure the company switcher dynamically reflects active company name or "Platform Administration".
3. **Authenticated Downloads & Exports**:
   - Update export buttons and original statement file download links across `statement-import-detail.js` and `transactions.js` to use authenticated blob fetches (`fetch` with `Authorization: Bearer <token>`) rather than raw `window.location.href`, preventing 401 Unauthorized errors.
4. **Scrub Stale Demo Fallbacks**:
   - Remove any remaining hardcoded company names ("Apex Technologies", "DKS Techno Holdings", "SDK Techno Holdings"), fake balances, or dummy charts across any view or JS controller.
