# Master Synthetic QA Data & Test Suite Report

**System**: AI Bank Transaction Accounting System  
**Report Generated**: October 7, 2026  
**Seed Environment**: Development / QA (MySQL)  
**Execution Script**: `backend/scripts/seed_full_qa_data.py`  
**Cleanup Script**: `backend/scripts/cleanup_full_qa_data.py` (or `--reset-qa`)  

---

## 1. Records Seeded
A comprehensive synthetic QA dataset has been seeded directly into the MySQL database using real SQLAlchemy models and application service layers. No frontend demo data, mock arrays, or hardcoded UI counters exist; all values displayed in the browser originate from real MySQL rows returned via authenticated FastAPI endpoints.

| Domain Entity | Record Count | Model / Source |
| :--- | :--- | :--- |
| **Companies** | 3 synthetic (1 preserved admin) | `Company` |
| **Users** | 7 synthetic (1 preserved admin) | `User` |
| **Company Module Entitlements** | 18 rows (13 enabled Alpha, 5 enabled Beta) | `CompanyModuleAccess` |
| **Bank Accounts** | 4 synthetic | `BankAccount` |
| **Chart of Accounts (COA)** | 39 accounts (36 Alpha, 3 Beta) | `ChartOfAccount` |
| **Contacts / Merchants** | 11 synthetic | `Contact` |
| **Classification Rules** | 8 active rules | `TransactionRule` |
| **Statement Imports** | 7 synthetic imports | `BankStatementImport` |
| **Bank Transactions** | 109 synthetic transactions | `BankTransaction` |
| **Transaction Classifications**| 109 classification records | `TransactionClassification` |
| **Review Queue Entries** | 18 items (15 Alpha, 3 Beta) | `TransactionReviewQueue` |
| **Audit Log Events** | 18 synthetic audit entries | `AuditLog` |
| **Permission Overrides** | 8 explicit user overrides | `UserPermissionOverride` |
| **Company Settings** | 2 sets configured | `CompanySetting` |

---

## 2. Companies Created
Three synthetic companies were created with unique roles for testing company lifecycle, multi-tenant isolation, and deactivation states:

1. **QA Alpha Technologies Pvt Ltd** (`ID: 6`)
   - **Status**: `ACTIVE`
   - **Country / Currency / Timezone**: Sri Lanka (LK) / LKR / `Asia/Colombo`
   - **Purpose**: Full-feature QA testing with all system modules enabled.
2. **QA Beta Services Pvt Ltd** (`ID: 7`)
   - **Status**: `ACTIVE`
   - **Country / Currency / Timezone**: Sri Lanka (LK) / LKR / `Asia/Colombo`
   - **Purpose**: Limited module testing (testing company entitlements where certain modules are disabled).
3. **QA Suspended Company** (`ID: 8`)
   - **Status**: `INACTIVE`
   - **Country / Currency / Timezone**: Sri Lanka (LK) / LKR / `Asia/Colombo`
   - **Purpose**: Deactivation testing. Even though users are active, login and data API endpoints reject access with HTTP 403 Forbidden.

*(Note: Platform Super Administrator company `SDK Techno Holdings` (`ID: 1`) is preserved and untouched).*

---

## 3. Company Modules
Real rows were populated in the `company_module_access` table:
- **QA Alpha Technologies**: All 13 modules enabled (`dashboard`, `bank_accounts`, `upload_statement`, `statement_imports`, `transactions`, `review_queue`, `classification_rules`, `contacts_merchants`, `chart_of_accounts`, `import_summary`, `audit_log`, `users_roles`, `settings`).
- **QA Beta Services**: Strictly 5 modules enabled (`dashboard`, `bank_accounts`, `statement_imports`, `transactions`, `review_queue`). The remaining 8 modules are disabled in the database.
- **QA Suspended Company**: Company is deactivated (`is_active=False`); module middleware rejects all requests with HTTP 403.

---

## 4. Users Created
All synthetic QA users are created with emails ending in `@example.test`. Passwords are provided at runtime and hashed using Argon2 (`pwd_context.hash`). No plain passwords or hashes are stored in source code or printed in logs:
- `qa.admin.alpha@example.test` (Administrator, Company 6)
- `qa.accountant.alpha@example.test` (Accountant, Company 6)
- `qa.reviewer.alpha@example.test` (Reviewer, Company 6)
- `qa.readonly.alpha@example.test` (Read Only, Company 6)
- `qa.admin.beta@example.test` (Administrator, Company 7)
- `qa.reviewer.beta@example.test` (Reviewer, Company 7)
- `qa.suspended@example.test` (Administrator, Company 8)

---

## 5. Roles and Overrides
Database rows were seeded into `user_permission_overrides` using `OverrideEffect.ALLOW` and `OverrideEffect.DENY`:
- **QA Alpha Reviewer**:
  - `ALLOW`: `transactions.view`, `reviews.view`, `reviews.resolve`
  - `DENY`: `transactions.export`, `rules.update`, `coa.update`, `users.manage`
- **QA Alpha Accountant**:
  - `ALLOW`: `transactions.view`, `transactions.confirm_classification`, `coa.view`, `coa.update`, `journals.create_draft`
  - `DENY`: `journals.post`
- **QA Alpha Read Only**:
  - Only view permissions granted; any mutating action returns 403.

---

## 6. COA Records
A complete hierarchical Chart of Accounts (36 accounts) was created for QA Alpha:
- **1000 Assets** (Header)
  - 1100 Bank Accounts (Header)
    - 1101 Commercial Bank QA Current (Posting)
    - 1102 BOC QA Current (Posting)
    - 1103 Sampath QA Savings (Posting)
  - 1200 Accounts Receivable
  - 1250 Payment Gateway Clearing
  - 1300 Loans / Advances Receivable
- **2000 Liabilities** (Header)
  - 2100 Accounts Payable
  - 2200 Loans Payable
  - 2300 Tax Payable
  - 2400 Salaries Payable
- **3000 Equity** (Header)
  - 3100 Share Capital
  - 3200 Director Current Account
- **4000 Income** (Header)
  - 4100 Sales Revenue
  - 4200 Service Revenue
  - 4300 Other Income
- **6000 Expenses** (Header)
  - 6100 Salary Expense
  - 6200 Freelancer / Contractor Expense
  - 6300 Rent Expense
  - 6400 Utilities (Header)
    - 6410 Electricity
    - 6420 Water
    - 6430 Telephone / Internet
  - 6500 Fuel & Transport
  - 6600 Software Subscriptions
  - 6700 Cloud Hosting
  - 6800 Bank Charges
  - 6810 Payment Gateway Fees
  - 6900 Marketing
  - 6950 Staff Welfare
  - 7000 Interest Expense

Parent-child relationships are strictly mapped via `parent_account_id`.

---

## 7. Bank Accounts
4 synthetic bank accounts with exact `Decimal` opening balances:
1. `Commercial Bank` - QA Business Current (`QA-COM-0001`): 100,000.00 LKR (Linked to COA 1101)
2. `Bank of Ceylon` - QA Operations (`QA-BOC-0002`): 250,000.00 LKR (Linked to COA 1102)
3. `Sampath Bank` - QA Savings (`QA-SAMP-0003`): 500,000.00 LKR (Linked to COA 1103)
4. `Commercial Bank` - QA Beta Primary (`QA-BETA-0001`): 150,000.00 LKR (Linked to COA 1101)

---

## 8. Contacts / Merchants
11 synthetic counterparties created for QA Alpha with pre-linked default posting accounts:
- `Amazon Web Services` (SUPPLIER, COA 6700)
- `Dialog Axiata` (SUPPLIER, COA 6430)
- `Google Cloud` (SUPPLIER, COA 6700)
- `Meta Ads` (SUPPLIER, COA 6900)
- `Uber Sri Lanka` (SUPPLIER, COA 6500)
- `PayHere` (PAYMENT_GATEWAY, COA 1250)
- `QA Office Landlord` (SUPPLIER, COA 6300)
- `QA Employee Reshanthi` (EMPLOYEE, COA 6100)
- `QA Freelancer Hashan` (SUPPLIER, COA 6200)
- `QA Customer 001` (CUSTOMER, COA 1200)
- `QA Director Dilan` (DIRECTOR, COA 3200)

---

## 9. Classification Rules
8 active database rules in `transaction_rules`:
1. Contains `AWS` (OUT) → Cloud Hosting (6700), Priority 10
2. Contains `DIALOG` (OUT) → Telephone / Internet (6430), Priority 10
3. Starts with `PAYHERE` (IN) → Payment Gateway Clearing (1250), Priority 10
4. Contains `SALARY` (OUT) → Salary Expense (6100), Priority 10
5. Contains `UBER` (OUT) → Fuel & Transport (6500), Priority 10
6. Contains `BANK CHARGE` (OUT) → Bank Charges (6800), Priority 10
7. Contains `META ADS` (OUT) → Marketing (6900), Priority 10
8. Contains `OFFICE RENT` (OUT) → Rent Expense (6300), Priority 10

---

## 10. Statement Imports
7 synthetic statement imports covering the full lifecycle:
1. `QA_CLEAN_OCT_2026.csv`: `RECONCILED` (14 transactions, 0.00 variance)
2. `QA_AI_REVIEW_OCT_2026.csv`: `NEEDS_REVIEW` (18 transactions)
3. `QA_DUPLICATE_NOV_2026.csv`: `NEEDS_REVIEW` (15 transactions)
4. `QA_RECONCILIATION_ERROR.csv`: `RECONCILIATION_ERROR` (10 transactions, exact 100.00 variance)
5. `QA_PARSING.csv`: `EXTRACTED` (15 transactions)
6. `QA_COMPLETED.csv`: `COMPLETED` (20 transactions)
7. `QA_BETA_OCT_2026.csv`: `COMPLETED` (10 transactions, Beta company)

---

## 11. Transactions
109 total synthetic bank transactions seeded (99 in Alpha, 10 in Beta). Both `IN` and `OUT` directions are populated across customer receipts, gateway settlements, cloud infrastructure, advertising, telecommunication, transport, payroll, freelancer payouts, facility rent, fuel, bank charges, cash deposits, loan installments, and director advances.

---

## 12. Classification State Coverage
All database transaction processing states are represented:
- `EXTRACTED`
- `AUTO_CLASSIFIED`
- `NEEDS_REVIEW`
- `CONFIRMED`
- `RECONCILED`
- `POSSIBLE_DUPLICATE`
- `CONFIRMED_DUPLICATE`

---

## 13. Confidence Boundary Coverage
Specific synthetic classifications target key policy thresholds:
- **100%**: Bank Charge Transfer Fee (`RULE`)
- **98%**: AWS EMEA (`RULE`)
- **97%**: Dialog Axiata Corporate (`RULE`)
- **95%**: PayHere Bulk Batch (`HISTORY`)
- **90%** / **89%**: High/Medium boundary testing (`SIMILARITY` / `RECURRING`)
- **85%**: Software subscription (`AI`)
- **70%** / **69%**: Medium/Low boundary testing (`SIMILARITY` / `AI`)
- **50%**: Ambiguous local merchant (`AI`)
- **25%**: Remittance code `ERM1279007695` (`AI`)
- **20%**: Unknown Merchant 88421 (`AI`)

---

## 14. Review Queue Statistics
Deterministic queue counts verified in MySQL:
- **QA Alpha Technologies**:
  - **Pending Reviews**: **12**
    - Low Confidence (< 70%): 5
    - Medium Confidence (70% - 89%): 4
    - Unclassified: 2
    - Possible Duplicates: 1
  - **Resolved Reviews**: **3** (Dialog, AWS, Confirmed Duplicate)
- **QA Beta Services**:
  - **Pending Reviews**: **2**
  - **Resolved Reviews**: **1**

---

## 15. Duplicate Cases
- **Case A (Exact Match)**: Identical date, amount, description, reference, and balance flagged as `POSSIBLE_DUPLICATE`.
- **Case B (Different Reference)**: Identical date and amount with different reference maintained as valid distinct records.
- **Case C (Confirmed Duplicate)**: A resolved review marked `CONFIRMED_DUPLICATE` without physical deletion.

---

## 16. Reconciliation Cases
- **Clean Match**: `QA_CLEAN_OCT_2026.csv`
  - Opening: 100,000.00 | Credits: 152,500.00 | Debits: 85,200.00 | Closing: 167,300.00 | Variance: **0.00**
- **Reconciliation Error**: `QA_RECONCILIATION_ERROR.csv`
  - Opening: 500,000.00 | Credits: 60,000.00 | Debits: 24,900.00 | Stated Closing: 535,000.00 | Calculated Closing: 535,100.00 | Variance: **100.00**

---

## 17. Reports Covered
Transaction dates span from May 2026 through October 2026. Summary charts and ledger aggregation endpoints dynamically compute metrics directly from transactions and imports without pre-aggregated mock tables.

---

## 18. Audit Events
18 synthetic audit events populated via `AuditLogger` / `AuditLog`:
- `LOGIN_SUCCESS`, `COMPANY_CREATED`, `COMPANY_MODULE_ENABLED`, `BANK_ACCOUNT_CREATED`, `STATEMENT_UPLOADED`, `STATEMENT_RECONCILED`, `AI_CLASSIFICATION_CREATED`, `CLASSIFICATION_CONFIRMED`, `REVIEW_RESOLVED`, `RULE_CREATED`, `CONTACT_CREATED`, `ROLE_ASSIGNED`, `PERMISSION_CHANGED`.
- **Zero Sensitive Data**: No passwords, tokens, API keys, or statement secrets are included in any audit event payload.

---

## 19. Settings
Populated in `company_settings`:
- `high_confidence_threshold`: 90.0
- `medium_confidence_threshold`: 70.0
- `duplicate_detection_enabled`: True
- `running_balance_validation`: True
- `ai_fallback_enabled`: True
- `auto_classification_enabled`: True

---

## 20. Company Isolation Cases
- QA Alpha user accessing QA Beta bank transactions returns **HTTP 403 Forbidden**.
- Creating a contact or bank account in Beta referencing an Alpha COA ID returns **HTTP 400 / 403**.
- Listing transactions in Beta strictly scopes to Beta company ID (`company_id=7`).

---

## 21. Module Restriction Cases
- QA Beta users attempting to navigate to or invoke API routes for `classification_rules`, `chart_of_accounts`, `audit_log`, `settings`, or `users_roles` receive **HTTP 403 Forbidden**.
- QA Suspended company user login or API invocation receives **HTTP 403 Forbidden**.

---

## 22. Idempotency Test
The seed script `backend/scripts/seed_full_qa_data.py` was executed multiple consecutive times. It safely detects existing entities by name/code/reference, updates records in-place without duplicating rows, and exits with code 0 and identical entity counts.

---

## 23. Cleanup Test
Execution of `backend/scripts/cleanup_full_qa_data.py` (or `seed_full_qa_data.py --reset-qa`):
- Nullifies self-referential `parent_account_id` references before COA deletion.
- Deletes all synthetic records belonging to QA companies and users.
- Leaves Platform Super Admin (`admin@1234.com`) and `SDK Techno Holdings` completely intact.

---

## 24. Automated Test Results
Test suite `backend/tests/test_qa_seed.py` was executed via pytest:
```
============================= test session starts =============================
platform win32 -- Python 3.14.7, pytest-9.1.1, pluggy-1.6.0
collected 10 items

tests\test_qa_seed.py ..........                                         [100%]

======================= 10 passed, 2 warnings in 0.33s ========================
```
All 10 validation tests passed:
- `test_qa_companies_created`: PASS
- `test_super_admin_preserved`: PASS
- `test_company_module_entitlements`: PASS
- `test_qa_users_and_permission_overrides`: PASS
- `test_chart_of_accounts_hierarchy`: PASS
- `test_bank_accounts`: PASS
- `test_statement_reconciliation_math`: PASS
- `test_review_queue_counts`: PASS
- `test_confidence_boundaries_and_duplicates`: PASS
- `test_company_data_isolation`: PASS

---

## 25. Missing Modules / Features
- **General Ledger / Journal Posting Module**:
  - Status: **SKIPPED — MODULE NOT IMPLEMENTED**
  - The core database currently focuses on bank transaction intake, AI classification, review queue, and statement reconciliation. While `journals.create_draft` and `journals.post` permission definitions exist in RBAC, a dedicated `journal_entries` table is not present in the current schema. Seed script respected this and skipped journal seeding.

---

## 26. BUSINESS DECISION REQUIRED Items
1. **Handling Inactive Companies on Login**:
   - Currently, `deps.require_company_module` rejects inactive companies with 403. Frontend login redirects should display an informative banner ("Company account suspended. Please contact administrator.") when receiving 403.
2. **Reconciliation Variance Auto-Adjustment**:
   - In `QA_RECONCILIATION_ERROR.csv`, variance is 100.00 LKR. Policy needed on whether users can write off minor reconciliation discrepancies to a dedicated rounding/expense COA or if reconciliation must strictly block until manually balanced.

---

## 27. Final QA Readiness Status
**Status: READY FOR FULL MANUAL & AUTOMATED QA TESTING**
- All 23 frontend pages can be loaded with authentic database rows.
- No frontend mock data remains.
- Multi-tenancy, RBAC, boundary confidences, and reconciliation errors are fully primed for end-to-end verification.
