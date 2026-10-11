"""Add rule source and matched_rule_id linkage

Revision ID: 0004_rule_source_and_matched_rule_id
Revises: 0003_company_module_access
Create Date: 2026-10-10 20:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '0004_rule_source_and_matched_rule_id'
down_revision: Union[str, None] = '0003_company_module_access'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Add source and status to transaction_rules
    op.add_column(
        'transaction_rules',
        sa.Column('source', sa.String(length=50), nullable=False, server_default='MANUAL')
    )
    op.add_column(
        'transaction_rules',
        sa.Column('status', sa.String(length=50), nullable=False, server_default='ACTIVE')
    )

    # 2. Add matched_rule_id to transaction_classifications
    op.add_column(
        'transaction_classifications',
        sa.Column('matched_rule_id', sa.Integer(), nullable=True)
    )
    op.create_foreign_key(
        'fk_transaction_classifications_matched_rule_id',
        'transaction_classifications',
        'transaction_rules',
        ['matched_rule_id'],
        ['id'],
        ondelete='SET NULL'
    )
    op.create_index(
        'ix_transaction_classifications_matched_rule_id',
        'transaction_classifications',
        ['matched_rule_id']
    )


def downgrade() -> None:
    op.drop_index('ix_transaction_classifications_matched_rule_id', table_name='transaction_classifications')
    op.drop_constraint('fk_transaction_classifications_matched_rule_id', 'transaction_classifications', type_='foreignkey')
    op.drop_column('transaction_classifications', 'matched_rule_id')
    op.drop_column('transaction_rules', 'status')
    op.drop_column('transaction_rules', 'source')
