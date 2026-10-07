# QA Test Users & Entitlement Guide

This document lists the synthetic QA user accounts provisioned for testing authentication, multi-tenant company isolation, role-based access control (RBAC), and company module restrictions.

> [!SECURITY NOTE]
> Passwords are **NEVER** stored in this document.
> All QA user accounts are initialized using the runtime password provided during the seed script execution (`QA_TEST_PASSWORD` environment variable or secure prompt).

---

## 1. QA Alpha Technologies Pvt Ltd (Full Feature Company)

### 1.1 Company Administrator
- **Email**: `qa.admin.alpha@example.test`
- **Role**: Company Administrator
- **Company**: QA Alpha Technologies Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Bank Accounts
  - Upload Statement
  - Statement Imports
  - Transactions
  - Review Queue
  - Classification Rules
  - Contacts / Merchants
  - Chart of Accounts
  - Import Summary
  - Audit Log
  - Users & Roles
  - Settings
- **Restrictions**: Cannot access Platform Companies management (Super Admin exclusive).

---

### 1.2 Senior Accountant
- **Email**: `qa.accountant.alpha@example.test`
- **Role**: Accountant
- **Company**: QA Alpha Technologies Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Bank Accounts
  - Statement Imports
  - Transactions
  - Review Queue
  - Contacts / Merchants
  - Chart of Accounts
  - Import Summary
- **Permission Overrides**:
  - **ALLOWED**: `transactions.view`, `transactions.confirm_classification`, `coa.view`, `coa.update`, `journals.create_draft`
  - **DENIED**: `journals.post`, `users.manage`, `rules.update`

---

### 1.3 Transaction Reviewer
- **Email**: `qa.reviewer.alpha@example.test`
- **Role**: Reviewer
- **Company**: QA Alpha Technologies Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Transactions
  - Review Queue
- **Permission Overrides**:
  - **ALLOWED**: `transactions.view`, `reviews.view`, `reviews.resolve`
  - **DENIED**: `transactions.export`, `rules.update`, `coa.update`, `users.manage`

---

### 1.4 Read Only Auditor
- **Email**: `qa.readonly.alpha@example.test`
- **Role**: Read Only
- **Company**: QA Alpha Technologies Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Bank Accounts
  - Statement Imports
  - Transactions
  - Contacts / Merchants
  - Chart of Accounts
  - Import Summary
  - Audit Log
- **Permission Overrides**:
  - Strictly view-only (`GET` access only). All `POST`, `PATCH`, `PUT`, `DELETE` operations are rejected with HTTP 403 Forbidden.

---

## 2. QA Beta Services Pvt Ltd (Limited Module Testing Company)

### 2.1 Beta Company Administrator
- **Email**: `qa.admin.beta@example.test`
- **Role**: Company Administrator
- **Company**: QA Beta Services Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Bank Accounts
  - Statement Imports
  - Transactions
  - Review Queue
- **Disabled Modules (Denied by Company Entitlement)**:
  - Classification Rules
  - Contacts / Merchants
  - Chart of Accounts
  - Import Summary
  - Audit Log
  - Users & Roles
  - Settings
  - Companies

---

### 2.2 Beta Transaction Reviewer
- **Email**: `qa.reviewer.beta@example.test`
- **Role**: Reviewer
- **Company**: QA Beta Services Pvt Ltd
- **Expected Sidebar Modules**:
  - Dashboard
  - Transactions
  - Review Queue
- **Disabled Modules (Denied by Company Entitlement & Role)**:
  - All non-operational modules remain blocked.

---

## 3. QA Suspended Company (Deactivation / 403 Access Testing)

### 3.1 Suspended Administrator
- **Email**: `qa.suspended@example.test`
- **Role**: Company Administrator
- **Company**: QA Suspended Company
- **Expected Behavior**:
  - **Authentication / API Rejection**: Login attempts or API access to company endpoints fail with HTTP 403 Forbidden.
  - Verifies that deactivated companies cannot access business data regardless of user active status.

---

## 4. Preserved Platform Super Administrator

### 4.1 Platform Super Admin
- **Email**: `admin@1234.com`
- **Role**: System Administrator / Super Admin
- **Company**: SDK Techno Holdings (Platform Level)
- **Expected Sidebar Modules**:
  - All platform and administrative modules, including Companies Management (`companies.html`) and global company module configuration.
