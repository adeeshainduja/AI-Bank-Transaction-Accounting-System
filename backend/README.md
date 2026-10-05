# AI Bank Transaction Classification & Accounting System - Backend

Production-oriented backend foundation for the AI Bank Transaction Accounting System built with FastAPI, MySQL, SQLAlchemy 2.x, Alembic, and Pydantic.

---

## 🏛️ Core Architecture Principle

The system strictly decouples the following four financial tiers:

1. **Raw Bank Transaction Layer (`bank_transactions`)**
   - Stores raw extracted data from bank statements (OFX/CSV/PDF).
   - **Strictly immutable** after ingestion.
   - Contains original description, reference, amount, direction, and balance.
   - No AI interpretations or accounting account codes are stored in this table.
2. **Transaction Classification Layer (`transaction_classifications`)**
   - Stores AI/rule-suggested metadata: normalized merchant, classification type, suggested COA, confidence scores, and brief human-facing explanations.
   - Decoupled from the raw transaction record.
3. **Chart of Accounts (COA) Layer (`chart_of_accounts`)**
   - Standard double-entry COA (Asset, Liability, Equity, Income, Expense).
   - Company-isolated with uniqueness constraints on `(company_id, account_code)`.
4. **Accounting & Journal Entry Layer (`journal_entries`, `journal_entry_lines`)**
   - Balanced double-entry debits and credits (`total debit == total credit`).
   - Journal creation and posting remain distinct actions and are protected from automatic unreviewed mutations.

---

## 📋 System Requirements

- **Python**: 3.10+ (tested with Python 3.14)
- **MySQL**: 8.0+ or MariaDB 10.5+
- **Driver**: `pymysql` with `cryptography`
- **Package Manager**: `pip`

---

## 🚀 Setup & Installation

### 1. Create and Activate Python Virtual Environment

```bash
# Navigate to the backend directory
cd backend

# Create virtual environment
python -m venv venv

# Windows (Command Prompt / PowerShell)
venv\Scripts\activate

# Linux / macOS
source venv/bin/activate
```

### 2. Install Dependencies

```bash
pip install -r requirements.txt
```

### 3. Setup MySQL Database

In your MySQL shell:

```sql
CREATE DATABASE ai_bank_accounting
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

### 4. Configure Environment Variables

Copy the example environment file and configure your credentials:

```bash
# Windows
copy .env.example .env

# Linux / macOS
cp .env.example .env
```

Edit `.env` with your actual MySQL credentials:

```ini
APP_NAME=AI Bank Transaction Accounting System
APP_ENV=development
DEBUG=true

DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=ai_bank_accounting
DB_USER=root
DB_PASSWORD=your_mysql_password_here

SECRET_KEY=change-this-secret-key-super-secret-key-must-be-long
ACCESS_TOKEN_EXPIRE_MINUTES=60

UPLOAD_DIR=uploads
ALLOWED_ORIGINS=http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000
```

---

## 🗄️ Database Migrations (Alembic)

Alembic manages all schema revisions. `Base.metadata.create_all()` is not used as a production migration strategy.

### Run Migrations to Latest Head:

```bash
alembic upgrade head
```

### Inspect SQL Output (Dry Run / Offline Mode):

```bash
alembic upgrade head --sql
```

### Create New Migrations (when modifying models in future phases):

```bash
alembic revision --autogenerate -m "describe_changes"
```

---

## 🏃 Running the Application

Start the development server with hot reload:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

- **Interactive Swagger UI**: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- **Interactive ReDoc UI**: [http://127.0.0.1:8000/redoc](http://127.0.0.1:8000/redoc)
- **Health Check API**: [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health)

---

## 🧪 Running Automated Tests

Run unit and integration tests using `pytest`:

```bash
pytest
```

---

## 📡 Available API Endpoints (v1)

### Health Check
- `GET /api/v1/health` - Check API and MySQL database connectivity.

### Companies
- `POST /api/v1/companies` - Register a new company entity.
- `GET /api/v1/companies` - List companies with pagination and active state filters.
- `GET /api/v1/companies/{id}` - Retrieve company details.
- `PUT /api/v1/companies/{id}` - Complete company update.
- `PATCH /api/v1/companies/{id}` - Partial company update.
- `PATCH /api/v1/companies/{id}/deactivate` - Soft-deactivate company.

### Bank Accounts
- `POST /api/v1/bank-accounts` - Create bank account with cross-company validation against COA.
- `GET /api/v1/bank-accounts` - List bank accounts (supports `company_id` filter).
- `GET /api/v1/bank-accounts/{id}` - Retrieve bank account.
- `PUT /api/v1/bank-accounts/{id}` - Update bank account.
- `PATCH /api/v1/bank-accounts/{id}/deactivate` - Soft-deactivate bank account.

### Chart of Accounts (COA)
- `POST /api/v1/chart-of-accounts` - Create COA account (enforces unique code per company).
- `GET /api/v1/chart-of-accounts` - List COA entries (filters: `company_id`, `account_type`, `status`, `is_active`).
- `GET /api/v1/chart-of-accounts/{id}` - Retrieve COA account.
- `PUT /api/v1/chart-of-accounts/{id}` - Update COA account.
- `PATCH /api/v1/chart-of-accounts/{id}/deactivate` - Soft-deactivate COA account.

### Contacts
- `POST /api/v1/contacts` - Create contact with cross-company default account validation.
- `GET /api/v1/contacts` - List contacts (filters: `company_id`, `type`, `is_active`).
- `GET /api/v1/contacts/{id}` - Retrieve contact.
- `PUT /api/v1/contacts/{id}` - Update contact.
- `PATCH /api/v1/contacts/{id}/deactivate` - Soft-deactivate contact.

### Architecture Placeholders (Ready for subsequent phases)
- `GET /api/v1/users` & `POST /api/v1/users`
- `GET /api/v1/imports` & `GET /api/v1/imports/{id}`
- `GET /api/v1/transactions` & `GET /api/v1/transactions/{id}`
- `GET /api/v1/reviews` & `GET /api/v1/reviews/{id}`
- `GET /api/v1/rules` & `GET /api/v1/rules/{id}`
- `GET /api/v1/audit-logs` & `GET /api/v1/audit-logs/{id}`
