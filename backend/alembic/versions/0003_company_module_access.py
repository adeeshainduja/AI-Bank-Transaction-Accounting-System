"""Add company_module_access table for system-admin controlled module assignment

Revision ID: 0003_company_module_access
Revises: 0002_auth_and_permissions
Create Date: 2026-10-07 11:35:00.000000

"""
from typing import Sequence, Union
from datetime import datetime, timezone
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '0003_company_module_access'
down_revision: Union[str, None] = '0002_auth_and_permissions'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STANDARD_MODULE_KEYS = [
    "dashboard",
    "bank_accounts",
    "upload_statement",
    "statement_imports",
    "transactions",
    "review_queue",
    "classification_rules",
    "contacts_merchants",
    "chart_of_accounts",
    "import_summary",
    "audit_log",
    "users_roles",
    "settings",
]


def upgrade() -> None:
    # 1. Create company_module_access table
    op.create_table(
        'company_module_access',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('company_id', sa.Integer(), nullable=False),
        sa.Column('module_key', sa.String(length=100), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_by', sa.Integer(), nullable=True),
        sa.Column('updated_by', sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['updated_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('company_id', 'module_key', name='uq_company_module_access_company_mod')
    )
    op.create_index(op.f('ix_company_module_access_id'), 'company_module_access', ['id'], unique=False)
    op.create_index(op.f('ix_company_module_access_company_id'), 'company_module_access', ['company_id'], unique=False)
    op.create_index(op.f('ix_company_module_access_module_key'), 'company_module_access', ['module_key'], unique=False)

    # 2. Seed default module access for any existing companies
    bind = op.get_bind()
    companies = bind.execute(sa.text("SELECT id FROM companies")).fetchall()
    now_utc = datetime.now(timezone.utc)

    for comp in companies:
        company_id = comp[0]
        for mod in STANDARD_MODULE_KEYS:
            bind.execute(
                sa.text(
                    """
                    INSERT INTO company_module_access (company_id, module_key, enabled, created_at, updated_at)
                    VALUES (:company_id, :module_key, :enabled, :created_at, :updated_at)
                    """
                ),
                {
                    "company_id": company_id,
                    "module_key": mod,
                    "enabled": True,
                    "created_at": now_utc,
                    "updated_at": now_utc,
                }
            )


def downgrade() -> None:
    op.drop_index(op.f('ix_company_module_access_module_key'), table_name='company_module_access')
    op.drop_index(op.f('ix_company_module_access_company_id'), table_name='company_module_access')
    op.drop_index(op.f('ix_company_module_access_id'), table_name='company_module_access')
    op.drop_table('company_module_access')
