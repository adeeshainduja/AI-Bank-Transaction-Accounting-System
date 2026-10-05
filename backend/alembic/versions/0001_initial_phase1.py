"""Initial schema migration for Phase 1

Revision ID: 0001_initial_phase1
Revises: 
Create Date: 2026-10-05 09:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

# revision identifiers, used by Alembic.
revision: str = '0001_initial_phase1'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. companies
    op.create_table(
        'companies',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('display_name', sa.String(length=255), nullable=True),
        sa.Column('registration_number', sa.String(length=100), nullable=True),
        sa.Column('tax_number', sa.String(length=100), nullable=True),
        sa.Column('country', sa.String(length=2), nullable=False, server_default='US'),
        sa.Column('base_currency', sa.String(length=3), nullable=False, server_default='USD'),
        sa.Column('financial_year_start_month', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('financial_year_start_day', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('timezone', sa.String(length=50), nullable=False, server_default='UTC'),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_companies_id'), 'companies', ['id'], unique=False)

    # 2. users
    op.create_table(
        'users',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=False),
        sa.Column('password_hash', sa.String(length=255), nullable=False),
        sa.Column('role', sa.String(length=50), nullable=False, server_default='accountant'),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_users_id'), 'users', ['id'], unique=False)
    op.create_index(op.f('ix_users_company_id'), 'users', ['company_id'], unique=False)
    op.create_index(op.f('ix_users_email'), 'users', ['email'], unique=True)

    # 3. chart_of_accounts
    op.create_table(
        'chart_of_accounts',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('account_code', sa.String(length=50), nullable=False),
        sa.Column('account_name', sa.String(length=255), nullable=False),
        sa.Column('account_type', sa.Enum('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE', name='accounttype'), nullable=False),
        sa.Column('account_subtype', sa.String(length=100), nullable=True),
        sa.Column('parent_account_id', sa.Integer(), nullable=True),
        sa.Column('description', sa.String(length=500), nullable=True),
        sa.Column('normal_balance', sa.String(length=10), nullable=False, server_default='DEBIT'),
        sa.Column('is_system_account', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('status', sa.Enum('ACTIVE', 'INACTIVE', 'SUGGESTED', 'PENDING_APPROVAL', name='coastatus'), nullable=False, server_default='ACTIVE'),
        sa.Column('created_by_ai', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('ai_confidence', sa.Numeric(precision=5, scale=4), nullable=True),
        sa.Column('requires_review', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['parent_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('company_id', 'account_code', name='uq_company_account_code')
    )
    op.create_index(op.f('ix_chart_of_accounts_id'), 'chart_of_accounts', ['id'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_company_id'), 'chart_of_accounts', ['company_id'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_account_code'), 'chart_of_accounts', ['account_code'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_account_type'), 'chart_of_accounts', ['account_type'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_parent_account_id'), 'chart_of_accounts', ['parent_account_id'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_is_active'), 'chart_of_accounts', ['is_active'], unique=False)
    op.create_index(op.f('ix_chart_of_accounts_status'), 'chart_of_accounts', ['status'], unique=False)

    # 4. bank_accounts
    op.create_table(
        'bank_accounts',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('bank_name', sa.String(length=255), nullable=False),
        sa.Column('branch_name', sa.String(length=255), nullable=True),
        sa.Column('account_number', sa.String(length=100), nullable=False),
        sa.Column('account_name', sa.String(length=255), nullable=False),
        sa.Column('currency', sa.String(length=3), nullable=False, server_default='USD'),
        sa.Column('chart_account_id', sa.Integer(), nullable=True),
        sa.Column('opening_balance', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['chart_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_bank_accounts_id'), 'bank_accounts', ['id'], unique=False)
    op.create_index(op.f('ix_bank_accounts_company_id'), 'bank_accounts', ['company_id'], unique=False)
    op.create_index(op.f('ix_bank_accounts_account_number'), 'bank_accounts', ['account_number'], unique=False)
    op.create_index(op.f('ix_bank_accounts_chart_account_id'), 'bank_accounts', ['chart_account_id'], unique=False)
    op.create_index(op.f('ix_bank_accounts_is_active'), 'bank_accounts', ['is_active'], unique=False)

    # 5. contacts
    op.create_table(
        'contacts',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('type', sa.Enum('CUSTOMER', 'SUPPLIER', 'EMPLOYEE', 'DIRECTOR', 'OTHER', name='contacttype'), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=True),
        sa.Column('phone', sa.String(length=50), nullable=True),
        sa.Column('tax_number', sa.String(length=100), nullable=True),
        sa.Column('default_account_id', sa.Integer(), nullable=True),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['default_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_contacts_id'), 'contacts', ['id'], unique=False)
    op.create_index(op.f('ix_contacts_company_id'), 'contacts', ['company_id'], unique=False)
    op.create_index(op.f('ix_contacts_type'), 'contacts', ['type'], unique=False)
    op.create_index(op.f('ix_contacts_default_account_id'), 'contacts', ['default_account_id'], unique=False)
    op.create_index(op.f('ix_contacts_is_active'), 'contacts', ['is_active'], unique=False)

    # 6. bank_statement_imports
    op.create_table(
        'bank_statement_imports',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('bank_account_id', sa.Integer(), nullable=False),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('file_type', sa.String(length=50), nullable=False),
        sa.Column('statement_account_number', sa.String(length=100), nullable=True),
        sa.Column('statement_start_date', sa.Date(), nullable=True),
        sa.Column('statement_end_date', sa.Date(), nullable=True),
        sa.Column('opening_balance', sa.Numeric(precision=18, scale=2), nullable=True),
        sa.Column('opening_balance_source', sa.String(length=50), nullable=True),
        sa.Column('closing_balance', sa.Numeric(precision=18, scale=2), nullable=True),
        sa.Column('total_debit', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('total_credit', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('transaction_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('import_status', sa.Enum('UPLOADED', 'PARSING', 'EXTRACTED', 'CLASSIFYING', 'NEEDS_REVIEW', 'RECONCILED', 'RECONCILIATION_ERROR', 'COMPLETED', name='importstatus'), nullable=False, server_default='UPLOADED'),
        sa.Column('uploaded_by', sa.Integer(), nullable=True),
        sa.Column('uploaded_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('processed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('reconciled_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['bank_account_id'], ['bank_accounts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['uploaded_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_bank_statement_imports_id'), 'bank_statement_imports', ['id'], unique=False)
    op.create_index(op.f('ix_bank_statement_imports_company_id'), 'bank_statement_imports', ['company_id'], unique=False)
    op.create_index(op.f('ix_bank_statement_imports_bank_account_id'), 'bank_statement_imports', ['bank_account_id'], unique=False)
    op.create_index(op.f('ix_bank_statement_imports_import_status'), 'bank_statement_imports', ['import_status'], unique=False)

    # 7. bank_transactions (Immutable Raw Layer)
    op.create_table(
        'bank_transactions',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('bank_account_id', sa.Integer(), nullable=False),
        sa.Column('statement_import_id', sa.Integer(), nullable=True),
        sa.Column('transaction_date', sa.Date(), nullable=False),
        sa.Column('original_description', sa.Text(), nullable=False),
        sa.Column('transaction_reference', sa.String(length=255), nullable=True),
        sa.Column('cheque_number', sa.String(length=50), nullable=True),
        sa.Column('transaction_type', sa.String(length=50), nullable=True),
        sa.Column('debit_amount', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('credit_amount', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('amount', sa.Numeric(precision=18, scale=2), nullable=False),
        sa.Column('direction', sa.Enum('IN', 'OUT', name='direction'), nullable=False),
        sa.Column('balance', sa.Numeric(precision=18, scale=2), nullable=True),
        sa.Column('currency', sa.String(length=3), nullable=False, server_default='USD'),
        sa.Column('source_row_number', sa.Integer(), nullable=True),
        sa.Column('source_transaction_id', sa.String(length=100), nullable=True),
        sa.Column('fingerprint', sa.String(length=128), nullable=True),
        sa.Column('duplicate_status', sa.Enum('UNIQUE', 'POSSIBLE_DUPLICATE', 'CONFIRMED_DUPLICATE', name='duplicatestatus'), nullable=False, server_default='UNIQUE'),
        sa.Column('processing_status', sa.Enum('NEW', 'EXTRACTED', 'CLASSIFYING', 'AUTO_CLASSIFIED', 'NEEDS_REVIEW', 'CONFIRMED', 'JOURNAL_CREATED', 'POSTED', 'DUPLICATE', 'ERROR', name='transactionstatus'), nullable=False, server_default='NEW'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['bank_account_id'], ['bank_accounts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['statement_import_id'], ['bank_statement_imports.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_bank_transactions_id'), 'bank_transactions', ['id'], unique=False)
    op.create_index(op.f('ix_bank_transactions_company_id'), 'bank_transactions', ['company_id'], unique=False)
    op.create_index(op.f('ix_bank_transactions_bank_account_id'), 'bank_transactions', ['bank_account_id'], unique=False)
    op.create_index(op.f('ix_bank_transactions_statement_import_id'), 'bank_transactions', ['statement_import_id'], unique=False)
    op.create_index(op.f('ix_bank_transactions_transaction_date'), 'bank_transactions', ['transaction_date'], unique=False)
    op.create_index(op.f('ix_bank_transactions_transaction_reference'), 'bank_transactions', ['transaction_reference'], unique=False)
    op.create_index(op.f('ix_bank_transactions_direction'), 'bank_transactions', ['direction'], unique=False)
    op.create_index(op.f('ix_bank_transactions_fingerprint'), 'bank_transactions', ['fingerprint'], unique=False)
    op.create_index(op.f('ix_bank_transactions_duplicate_status'), 'bank_transactions', ['duplicate_status'], unique=False)
    op.create_index(op.f('ix_bank_transactions_processing_status'), 'bank_transactions', ['processing_status'], unique=False)

    # 8. transaction_classifications
    op.create_table(
        'transaction_classifications',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('bank_transaction_id', sa.Integer(), nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('normalized_description', sa.String(length=500), nullable=True),
        sa.Column('merchant_name', sa.String(length=255), nullable=True),
        sa.Column('transaction_purpose', sa.String(length=255), nullable=True),
        sa.Column('classification_type', sa.String(length=100), nullable=True),
        sa.Column('suggested_account_id', sa.Integer(), nullable=True),
        sa.Column('counterparty_type', sa.Enum('CUSTOMER', 'SUPPLIER', 'EMPLOYEE', 'DIRECTOR', 'OTHER', name='contacttype'), nullable=True),
        sa.Column('counterparty_id', sa.Integer(), nullable=True),
        sa.Column('ai_confidence', sa.Numeric(precision=5, scale=4), nullable=True),
        sa.Column('classification_source', sa.Enum('RULE', 'HISTORY', 'MERCHANT_MAPPING', 'RECURRING', 'SIMILARITY', 'AI', 'USER', name='classificationsource'), nullable=False, server_default='AI'),
        sa.Column('requires_review', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('user_confirmed', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('confirmed_by', sa.Integer(), nullable=True),
        sa.Column('confirmed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('ai_reason', sa.Text(), nullable=True),
        sa.Column('service_period', sa.String(length=100), nullable=True),
        sa.Column('related_bank_transaction_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['bank_transaction_id'], ['bank_transactions.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['confirmed_by'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['counterparty_id'], ['contacts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['related_bank_transaction_id'], ['bank_transactions.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['suggested_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('bank_transaction_id')
    )
    op.create_index(op.f('ix_transaction_classifications_id'), 'transaction_classifications', ['id'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_bank_transaction_id'), 'transaction_classifications', ['bank_transaction_id'], unique=True)
    op.create_index(op.f('ix_transaction_classifications_company_id'), 'transaction_classifications', ['company_id'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_merchant_name'), 'transaction_classifications', ['merchant_name'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_suggested_account_id'), 'transaction_classifications', ['suggested_account_id'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_counterparty_id'), 'transaction_classifications', ['counterparty_id'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_classification_source'), 'transaction_classifications', ['classification_source'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_requires_review'), 'transaction_classifications', ['requires_review'], unique=False)
    op.create_index(op.f('ix_transaction_classifications_user_confirmed'), 'transaction_classifications', ['user_confirmed'], unique=False)

    # 9. transaction_rules
    op.create_table(
        'transaction_rules',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('rule_name', sa.String(length=255), nullable=False),
        sa.Column('match_type', sa.Enum('EXACT', 'PREFIX', 'CONTAINS', 'REGEX', 'NORMALIZED_MERCHANT', 'SIMILARITY', name='rulematchtype'), nullable=False),
        sa.Column('match_pattern', sa.String(length=500), nullable=False),
        sa.Column('direction', sa.Enum('IN', 'OUT', name='direction'), nullable=True),
        sa.Column('merchant_name', sa.String(length=255), nullable=True),
        sa.Column('classification_type', sa.String(length=100), nullable=True),
        sa.Column('account_id', sa.Integer(), nullable=False),
        sa.Column('counterparty_id', sa.Integer(), nullable=True),
        sa.Column('minimum_amount', sa.Numeric(precision=18, scale=2), nullable=True),
        sa.Column('maximum_amount', sa.Numeric(precision=18, scale=2), nullable=True),
        sa.Column('priority', sa.Integer(), nullable=False, server_default='100'),
        sa.Column('confidence', sa.Numeric(precision=5, scale=4), nullable=False, server_default='1.0000'),
        sa.Column('user_confirmed', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('auto_apply', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('times_used', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('last_used_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['counterparty_id'], ['contacts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_transaction_rules_id'), 'transaction_rules', ['id'], unique=False)
    op.create_index(op.f('ix_transaction_rules_company_id'), 'transaction_rules', ['company_id'], unique=False)
    op.create_index(op.f('ix_transaction_rules_account_id'), 'transaction_rules', ['account_id'], unique=False)
    op.create_index(op.f('ix_transaction_rules_counterparty_id'), 'transaction_rules', ['counterparty_id'], unique=False)
    op.create_index(op.f('ix_transaction_rules_priority'), 'transaction_rules', ['priority'], unique=False)
    op.create_index(op.f('ix_transaction_rules_is_active'), 'transaction_rules', ['is_active'], unique=False)

    # 10. transaction_review_queue
    op.create_table(
        'transaction_review_queue',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('bank_transaction_id', sa.Integer(), nullable=False),
        sa.Column('suggested_account_id', sa.Integer(), nullable=True),
        sa.Column('suggested_classification', sa.String(length=100), nullable=True),
        sa.Column('confidence', sa.Numeric(precision=5, scale=4), nullable=True),
        sa.Column('question', sa.Text(), nullable=False),
        sa.Column('status', sa.Enum('PENDING', 'RESOLVED', 'SKIPPED', name='reviewstatus'), nullable=False, server_default='PENDING'),
        sa.Column('user_answer', sa.Text(), nullable=True),
        sa.Column('resolved_by', sa.Integer(), nullable=True),
        sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['bank_transaction_id'], ['bank_transactions.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['resolved_by'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['suggested_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('bank_transaction_id')
    )
    op.create_index(op.f('ix_transaction_review_queue_id'), 'transaction_review_queue', ['id'], unique=False)
    op.create_index(op.f('ix_transaction_review_queue_bank_transaction_id'), 'transaction_review_queue', ['bank_transaction_id'], unique=True)
    op.create_index(op.f('ix_transaction_review_queue_suggested_account_id'), 'transaction_review_queue', ['suggested_account_id'], unique=False)
    op.create_index(op.f('ix_transaction_review_queue_status'), 'transaction_review_queue', ['status'], unique=False)

    # 11. transaction_account_mappings
    op.create_table(
        'transaction_account_mappings',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('normalized_merchant', sa.String(length=255), nullable=False),
        sa.Column('transaction_pattern', sa.String(length=255), nullable=True),
        sa.Column('direction', sa.Enum('IN', 'OUT', name='direction'), nullable=True),
        sa.Column('account_id', sa.Integer(), nullable=False),
        sa.Column('secondary_account_id', sa.Integer(), nullable=True),
        sa.Column('user_confirmed', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('confidence', sa.Numeric(precision=5, scale=4), nullable=False, server_default='0.8000'),
        sa.Column('times_used', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['secondary_account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_transaction_account_mappings_id'), 'transaction_account_mappings', ['id'], unique=False)
    op.create_index(op.f('ix_transaction_account_mappings_company_id'), 'transaction_account_mappings', ['company_id'], unique=False)
    op.create_index(op.f('ix_transaction_account_mappings_normalized_merchant'), 'transaction_account_mappings', ['normalized_merchant'], unique=False)
    op.create_index(op.f('ix_transaction_account_mappings_account_id'), 'transaction_account_mappings', ['account_id'], unique=False)

    # 12. journal_entries
    op.create_table(
        'journal_entries',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('entry_number', sa.String(length=50), nullable=False),
        sa.Column('entry_date', sa.Date(), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('source_type', sa.String(length=50), nullable=True),
        sa.Column('source_id', sa.Integer(), nullable=True),
        sa.Column('status', sa.Enum('DRAFT', 'REVIEWED', 'POSTED', 'VOID', name='journalstatus'), nullable=False, server_default='DRAFT'),
        sa.Column('created_by', sa.Integer(), nullable=True),
        sa.Column('posted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_journal_entries_id'), 'journal_entries', ['id'], unique=False)
    op.create_index(op.f('ix_journal_entries_company_id'), 'journal_entries', ['company_id'], unique=False)
    op.create_index(op.f('ix_journal_entries_entry_number'), 'journal_entries', ['entry_number'], unique=False)
    op.create_index(op.f('ix_journal_entries_entry_date'), 'journal_entries', ['entry_date'], unique=False)
    op.create_index(op.f('ix_journal_entries_source_id'), 'journal_entries', ['source_id'], unique=False)
    op.create_index(op.f('ix_journal_entries_status'), 'journal_entries', ['status'], unique=False)

    # 13. journal_entry_lines
    op.create_table(
        'journal_entry_lines',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('journal_entry_id', sa.Integer(), nullable=False),
        sa.Column('account_id', sa.Integer(), nullable=False),
        sa.Column('description', sa.String(length=500), nullable=True),
        sa.Column('debit', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('credit', sa.Numeric(precision=18, scale=2), nullable=False, server_default='0.00'),
        sa.Column('counterparty_type', sa.Enum('CUSTOMER', 'SUPPLIER', 'EMPLOYEE', 'DIRECTOR', 'OTHER', name='contacttype'), nullable=True),
        sa.Column('counterparty_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['account_id'], ['chart_of_accounts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['counterparty_id'], ['contacts.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['journal_entry_id'], ['journal_entries.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_journal_entry_lines_id'), 'journal_entry_lines', ['id'], unique=False)
    op.create_index(op.f('ix_journal_entry_lines_journal_entry_id'), 'journal_entry_lines', ['journal_entry_id'], unique=False)
    op.create_index(op.f('ix_journal_entry_lines_account_id'), 'journal_entry_lines', ['account_id'], unique=False)
    op.create_index(op.f('ix_journal_entry_lines_counterparty_id'), 'journal_entry_lines', ['counterparty_id'], unique=False)

    # 14. audit_logs
    op.create_table(
        'audit_logs',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('entity_type', sa.String(length=50), nullable=False),
        sa.Column('entity_id', sa.Integer(), nullable=False),
        sa.Column('action', sa.String(length=50), nullable=False),
        sa.Column('old_value', sa.JSON(), nullable=True),
        sa.Column('new_value', sa.JSON(), nullable=True),
        sa.Column('ai_or_user', sa.String(length=10), nullable=False, server_default='USER'),
        sa.Column('timestamp', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_audit_logs_id'), 'audit_logs', ['id'], unique=False)
    op.create_index(op.f('ix_audit_logs_company_id'), 'audit_logs', ['company_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_user_id'), 'audit_logs', ['user_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_entity_type'), 'audit_logs', ['entity_type'], unique=False)
    op.create_index(op.f('ix_audit_logs_entity_id'), 'audit_logs', ['entity_id'], unique=False)
    op.create_index(op.f('ix_audit_logs_timestamp'), 'audit_logs', ['timestamp'], unique=False)


def downgrade() -> None:
    op.drop_table('audit_logs')
    op.drop_table('journal_entry_lines')
    op.drop_table('journal_entries')
    op.drop_table('transaction_account_mappings')
    op.drop_table('transaction_review_queue')
    op.drop_table('transaction_rules')
    op.drop_table('transaction_classifications')
    op.drop_table('bank_transactions')
    op.drop_table('bank_statement_imports')
    op.drop_table('contacts')
    op.drop_table('bank_accounts')
    op.drop_table('chart_of_accounts')
    op.drop_table('users')
    op.drop_table('companies')
