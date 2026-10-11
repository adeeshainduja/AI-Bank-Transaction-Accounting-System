import logging
from sqlalchemy import text, inspect
from app.core.database import engine

logger = logging.getLogger("app.schema_check")

# The Alembic revision expected by the current application codebase:
EXPECTED_ALEMBIC_HEAD = "0004_rule_source_and_matched_rule_id"


def verify_db_schema_version() -> None:
    """
    Safe development/startup schema check.
    Verifies that the current database has been migrated to the expected Alembic revision
    and that critical columns expected by models are present.
    DOES NOT automatically apply migrations (accounting software should never silently alter schema).
    """
    try:
        with engine.connect() as conn:
            # 1. Check alembic_version table
            current_revision = None
            try:
                result = conn.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).scalar()
                current_revision = result
            except Exception:
                # alembic_version table might not exist yet
                pass

            if current_revision != EXPECTED_ALEMBIC_HEAD:
                logger.warning(
                    "\n" + "=" * 80 + "\n"
                    "[DATABASE SCHEMA MISMATCH DETECTED]\n"
                    f"  Current DB Alembic Revision : {current_revision or 'None (Unmigrated)'}\n"
                    f"  Application Expected Head   : {EXPECTED_ALEMBIC_HEAD}\n\n"
                    "The current MySQL database schema is missing columns required by the models\n"
                    "(e.g., 'transaction_classifications.matched_rule_id', 'transaction_rules.source', 'transaction_rules.status').\n"
                    "Endpoints such as Review Queue (/reviews), Transactions (/transactions), and Rules (/rules) will fail with 500!\n\n"
                    "SAFE REMEDIATION COMMANDS (Run manually in terminal):\n"
                    "  cd D:\\Intern\\06\\AI_Bank_Transaction_Accounting_System\\backend\n"
                    "  venv\\Scripts\\activate\n"
                    "  alembic current\n"
                    "  alembic history\n"
                    "  alembic upgrade head\n"
                    + "=" * 80 + "\n"
                )

            # 2. Inspect specific critical columns
            inspector = inspect(conn)
            tables = inspector.get_table_names()
            if "transaction_classifications" in tables:
                col_names = [c["name"] for c in inspector.get_columns("transaction_classifications")]
                if "matched_rule_id" not in col_names:
                    logger.error(
                        "CRITICAL: Column 'matched_rule_id' is missing from 'transaction_classifications' table! "
                        "Run 'alembic upgrade head' to apply migration 0004_rule_source_and_matched_rule_id."
                    )
            if "transaction_rules" in tables:
                col_names = [c["name"] for c in inspector.get_columns("transaction_rules")]
                missing = [col for col in ["source", "status"] if col not in col_names]
                if missing:
                    logger.error(
                        f"CRITICAL: Column(s) {missing} missing from 'transaction_rules' table! "
                        "Run 'alembic upgrade head' to apply migration 0004_rule_source_and_matched_rule_id."
                    )
    except Exception as exc:
        logger.warning("Could not verify database schema version on startup: %s", exc)
