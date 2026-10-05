import os
import sys
from datetime import date, datetime, timezone
from decimal import Decimal

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.core.database import SessionLocal
from app.models.company import Company
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_account import BankAccount
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_review_queue import TransactionReviewQueue
from app.core.enums import (
    AccountType,
    COAStatus,
    Direction,
    TransactionStatus,
    ImportStatus,
    ReviewStatus,
    ClassificationSource,
)


def seed():
    db = SessionLocal()
    try:
        # Check if already seeded
        existing_comp = db.get(Company, 1)
        if existing_comp:
            print("Company 1 already exists. Skipping seed.")
            return

        print("Seeding initial company and bank transaction data...")

        # 1. Company
        company = Company(
            id=1,
            name="DKS Techno Holdings",
            display_name="DKS Techno",
            registration_number="PV-102948",
            tax_number="TAX-778899",
            country="LK",
            base_currency="LKR",
            financial_year_start_month=1,
            financial_year_start_day=1,
            timezone="Asia/Colombo",
            is_active=True,
        )
        db.add(company)
        db.flush()

        # 2. Chart of Accounts
        coa_cash = ChartOfAccount(
            company_id=1,
            account_code="1000",
            account_name="Cash & Bank Assets",
            account_type=AccountType.ASSET,
            normal_balance="DEBIT",
            status=COAStatus.ACTIVE,
        )
        coa_rent = ChartOfAccount(
            company_id=1,
            account_code="6010",
            account_name="Office Rent",
            account_type=AccountType.EXPENSE,
            normal_balance="DEBIT",
            status=COAStatus.ACTIVE,
        )
        coa_cloud = ChartOfAccount(
            company_id=1,
            account_code="6020",
            account_name="Cloud & Infrastructure",
            account_type=AccountType.EXPENSE,
            normal_balance="DEBIT",
            status=COAStatus.ACTIVE,
        )
        coa_util = ChartOfAccount(
            company_id=1,
            account_code="6030",
            account_name="Utilities & Comms",
            account_type=AccountType.EXPENSE,
            normal_balance="DEBIT",
            status=COAStatus.ACTIVE,
        )
        coa_salary = ChartOfAccount(
            company_id=1,
            account_code="6000",
            account_name="Salary & Payroll",
            account_type=AccountType.EXPENSE,
            normal_balance="DEBIT",
            status=COAStatus.ACTIVE,
        )
        db.add_all([coa_cash, coa_rent, coa_cloud, coa_util, coa_salary])
        db.flush()

        # 3. Bank Accounts
        b1 = BankAccount(
            id=1,
            company_id=1,
            bank_name="Commercial Bank",
            account_name="Business Current Account",
            account_number="009210006580",
            currency="LKR",
            chart_account_id=coa_cash.id,
            opening_balance=Decimal("227170.70"),
            is_active=True,
        )
        b2 = BankAccount(
            id=2,
            company_id=1,
            bank_name="Bank of Ceylon",
            account_name="Corporate Premier Account",
            account_number="001200002101",
            currency="LKR",
            chart_account_id=coa_cash.id,
            opening_balance=Decimal("1840552.35"),
            is_active=True,
        )
        b3 = BankAccount(
            id=3,
            company_id=1,
            bank_name="Sampath Bank",
            account_name="Operational Account",
            account_number="004500007890",
            currency="LKR",
            chart_account_id=coa_cash.id,
            opening_balance=Decimal("562310.20"),
            is_active=True,
        )
        b4 = BankAccount(
            id=4,
            company_id=1,
            bank_name="Hatton National Bank",
            account_name="Reserve Account",
            account_number="008800001234",
            currency="LKR",
            chart_account_id=coa_cash.id,
            opening_balance=Decimal("940120.50"),
            is_active=True,
        )
        db.add_all([b1, b2, b3, b4])
        db.flush()

        # 4. Bank Statement Import
        stmt_import = BankStatementImport(
            id=1,
            company_id=1,
            bank_account_id=1,
            file_name="Commercial_Bank_Oct2026.csv",
            file_type="csv",
            statement_account_number="009210006580",
            statement_start_date=date(2026, 10, 1),
            statement_end_date=date(2026, 10, 31),
            opening_balance=Decimal("200000.00"),
            closing_balance=Decimal("760000.00"),
            total_debit=Decimal("2860000.00"),
            total_credit=Decimal("3420000.00"),
            transaction_count=428,
            import_status=ImportStatus.NEEDS_REVIEW,
            uploaded_at=datetime.now(timezone.utc),
        )
        db.add(stmt_import)
        db.flush()

        # 5. Core Bank Transactions for October 2026
        # Recent visible transactions matching the dashboard
        tx1 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 5),
            original_description="AWS EMEA 937291",
            amount=Decimal("12500.00"),
            debit_amount=Decimal("12500.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            balance=Decimal("227170.70"),
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        tx2 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 5),
            original_description="rent ruwan",
            amount=Decimal("75000.00"),
            debit_amount=Decimal("75000.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            balance=Decimal("239670.70"),
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        tx3 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 4),
            original_description="ERM1279007695",
            amount=Decimal("91512.72"),
            debit_amount=Decimal("0.00"),
            credit_amount=Decimal("91512.72"),
            direction=Direction.IN,
            balance=Decimal("314670.70"),
            currency="LKR",
            processing_status=TransactionStatus.NEEDS_REVIEW,
        )
        tx4 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 4),
            original_description="PAYHERE_FT039482",
            amount=Decimal("5318.00"),
            debit_amount=Decimal("0.00"),
            credit_amount=Decimal("5318.00"),
            direction=Direction.IN,
            balance=Decimal("223157.98"),
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        tx5 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 3),
            original_description="Dialog Axiata PLC",
            amount=Decimal("8450.00"),
            debit_amount=Decimal("8450.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            balance=Decimal("217839.98"),
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        tx6 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 3),
            original_description="japan loan",
            amount=Decimal("63000.00"),
            debit_amount=Decimal("63000.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            balance=Decimal("226289.98"),
            currency="LKR",
            processing_status=TransactionStatus.NEEDS_REVIEW,
        )
        tx7 = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 2),
            original_description="Cash Deposit 099",
            amount=Decimal("2000.00"),
            debit_amount=Decimal("0.00"),
            credit_amount=Decimal("2000.00"),
            direction=Direction.IN,
            balance=Decimal("289289.98"),
            currency="LKR",
            processing_status=TransactionStatus.NEEDS_REVIEW,
        )
        # Macro totals to reach the design targets:
        # Salary & Payroll outgoing batch
        tx_salary = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="Bulk Salary Disbursal Oct 2026",
            amount=Decimal("985000.00"),
            debit_amount=Decimal("985000.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        # Rent remainder
        tx_rent_rest = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="Office Rent Branch B",
            amount=Decimal("275000.00"),
            debit_amount=Decimal("275000.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        # Cloud remainder
        tx_cloud_rest = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="Google Cloud Infra & Workspace",
            amount=Decimal("232500.00"),
            debit_amount=Decimal("232500.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        # Utilities remainder
        tx_util_rest = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="CEB Electricity & Leased Line",
            amount=Decimal("171550.00"),
            debit_amount=Decimal("171550.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        # Software subscriptions
        tx_soft = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="Software Subscriptions GitHub & Slack",
            amount=Decimal("142000.00"),
            debit_amount=Decimal("142000.00"),
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )
        # Balance out to exactly 2,860,000.00 OUT
        cur_out = (
            Decimal("12500.00")
            + Decimal("75000.00")
            + Decimal("8450.00")
            + Decimal("63000.00")
            + Decimal("985000.00")
            + Decimal("275000.00")
            + Decimal("232500.00")
            + Decimal("171550.00")
            + Decimal("142000.00")
        )
        rem_out = Decimal("2860000.00") - cur_out
        tx_other_out = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 2),
            original_description="Vendor Invoices & Operational Misc",
            amount=rem_out,
            debit_amount=rem_out,
            credit_amount=Decimal("0.00"),
            direction=Direction.OUT,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )

        # Money IN to reach exactly 3,420,000.00 IN
        cur_in = Decimal("91512.72") + Decimal("5318.00") + Decimal("2000.00")
        rem_in = Decimal("3420000.00") - cur_in
        tx_cust_in = BankTransaction(
            company_id=1,
            bank_account_id=1,
            statement_import_id=1,
            transaction_date=date(2026, 10, 1),
            original_description="Client Invoices Settlements Batch",
            amount=rem_in,
            debit_amount=Decimal("0.00"),
            credit_amount=rem_in,
            direction=Direction.IN,
            currency="LKR",
            processing_status=TransactionStatus.AUTO_CLASSIFIED,
        )

        all_txs = [
            tx1, tx2, tx3, tx4, tx5, tx6, tx7,
            tx_salary, tx_rent_rest, tx_cloud_rest, tx_util_rest, tx_soft, tx_other_out, tx_cust_in
        ]
        db.add_all(all_txs)
        db.flush()

        # Classifications
        c1 = TransactionClassification(
            bank_transaction_id=tx1.id,
            company_id=1,
            merchant_name="Amazon Web Services",
            classification_type="Cloud Hosting",
            ai_confidence=Decimal("0.9700"),
            classification_source=ClassificationSource.AI,
        )
        c2 = TransactionClassification(
            bank_transaction_id=tx2.id,
            company_id=1,
            merchant_name="Ruwan",
            classification_type="Rent",
            ai_confidence=Decimal("0.9900"),
            classification_source=ClassificationSource.AI,
        )
        c4 = TransactionClassification(
            bank_transaction_id=tx4.id,
            company_id=1,
            merchant_name="PayHere",
            classification_type="Payment Gateway Settlement",
            ai_confidence=Decimal("0.9600"),
            classification_source=ClassificationSource.AI,
        )
        c5 = TransactionClassification(
            bank_transaction_id=tx5.id,
            company_id=1,
            merchant_name="Dialog Telecom",
            classification_type="Utilities",
            ai_confidence=Decimal("0.9400"),
            classification_source=ClassificationSource.AI,
        )
        c_sal = TransactionClassification(
            bank_transaction_id=tx_salary.id,
            company_id=1,
            merchant_name="Employees Payroll",
            classification_type="Salary & Payroll",
            ai_confidence=Decimal("0.9800"),
            classification_source=ClassificationSource.RULE,
        )
        c_rent_r = TransactionClassification(
            bank_transaction_id=tx_rent_rest.id,
            company_id=1,
            merchant_name="Commercial Properties",
            classification_type="Office Rent",
            ai_confidence=Decimal("0.9500"),
            classification_source=ClassificationSource.AI,
        )
        c_cloud_r = TransactionClassification(
            bank_transaction_id=tx_cloud_rest.id,
            company_id=1,
            merchant_name="Google Cloud",
            classification_type="Cloud & Infrastructure",
            ai_confidence=Decimal("0.9600"),
            classification_source=ClassificationSource.AI,
        )
        c_util_r = TransactionClassification(
            bank_transaction_id=tx_util_rest.id,
            company_id=1,
            merchant_name="Ceylon Electricity Board",
            classification_type="Utilities & Comms",
            ai_confidence=Decimal("0.9200"),
            classification_source=ClassificationSource.AI,
        )
        c_soft_r = TransactionClassification(
            bank_transaction_id=tx_soft.id,
            company_id=1,
            merchant_name="SaaS Vendors",
            classification_type="Software Subscriptions",
            ai_confidence=Decimal("0.9100"),
            classification_source=ClassificationSource.AI,
        )
        db.add_all([c1, c2, c4, c5, c_sal, c_rent_r, c_cloud_r, c_util_r, c_soft_r])

        # Review queue items for tx3, tx6, tx7
        rq1 = TransactionReviewQueue(
            bank_transaction_id=tx3.id,
            question="Reference-only incoming transaction with no reliable merchant or purpose match.",
            confidence=Decimal("0.2200"),
            status=ReviewStatus.PENDING,
        )
        rq2 = TransactionReviewQueue(
            bank_transaction_id=tx6.id,
            suggested_classification="Loan Related",
            question="Principal, interest, or loan-given treatment cannot be determined from the description alone.",
            confidence=Decimal("0.4100"),
            status=ReviewStatus.PENDING,
        )
        rq3 = TransactionReviewQueue(
            bank_transaction_id=tx7.id,
            suggested_classification="Cash Source",
            question="The deposit is known to be cash, but its source still needs confirmation.",
            confidence=Decimal("0.4800"),
            status=ReviewStatus.PENDING,
        )
        db.add_all([rq1, rq2, rq3])

        # Trailing 5 months cash flow seed (May 2026 to Sep 2026)
        # May: IN 2.8M, OUT 2.3M
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 5, 15), original_description="May Cashflow In", amount=Decimal("2800000.00"), direction=Direction.IN))
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 5, 20), original_description="May Cashflow Out", amount=Decimal("2300000.00"), direction=Direction.OUT))
        # Jun: IN 3.1M, OUT 2.5M
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 6, 15), original_description="Jun Cashflow In", amount=Decimal("3100000.00"), direction=Direction.IN))
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 6, 20), original_description="Jun Cashflow Out", amount=Decimal("2500000.00"), direction=Direction.OUT))
        # Jul: IN 2.9M, OUT 2.4M
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 7, 15), original_description="Jul Cashflow In", amount=Decimal("2900000.00"), direction=Direction.IN))
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 7, 20), original_description="Jul Cashflow Out", amount=Decimal("2400000.00"), direction=Direction.OUT))
        # Aug: IN 3.6M, OUT 2.9M
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 8, 15), original_description="Aug Cashflow In", amount=Decimal("3600000.00"), direction=Direction.IN))
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 8, 20), original_description="Aug Cashflow Out", amount=Decimal("2900000.00"), direction=Direction.OUT))
        # Sep: IN 3.2M, OUT 2.7M
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 9, 15), original_description="Sep Cashflow In", amount=Decimal("3200000.00"), direction=Direction.IN))
        db.add(BankTransaction(company_id=1, bank_account_id=1, transaction_date=date(2026, 9, 20), original_description="Sep Cashflow Out", amount=Decimal("2700000.00"), direction=Direction.OUT))

        db.commit()
        print("Seed completed successfully!")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
