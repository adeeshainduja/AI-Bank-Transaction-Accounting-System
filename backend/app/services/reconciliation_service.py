from decimal import Decimal
from typing import Dict, Any
from sqlalchemy.orm import Session
from app.models.bank_statement_import import BankStatementImport


class ReconciliationService:
    """
    Placeholder service for reconciling statement opening/closing balances against
    imported transaction sums.
    """

    @classmethod
    def verify_statement_balance(
        cls, db: Session, statement_import_id: int
    ) -> Dict[str, Any]:
        """
        Validate: Opening Balance + Total Credits - Total Debits == Closing Balance.
        Placeholder for statement import reconciliation phase.
        """
        stmt_import = db.get(BankStatementImport, statement_import_id)
        if not stmt_import:
            return {"valid": False, "reason": "Import not found"}

        if (
            stmt_import.opening_balance is not None
            and stmt_import.closing_balance is not None
        ):
            expected = stmt_import.opening_balance + stmt_import.total_credit - stmt_import.total_debit
            is_valid = expected == stmt_import.closing_balance
            return {
                "valid": is_valid,
                "expected_closing": expected,
                "actual_closing": stmt_import.closing_balance,
            }

        return {"valid": True, "note": "Balances not supplied on statement"}
