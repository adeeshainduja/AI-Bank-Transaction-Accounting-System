import re
from datetime import date, datetime
from decimal import Decimal
from typing import Dict, List, Optional
import openpyxl

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.common import (
    FieldAliasMapper,
    clean_decimal,
    parse_date,
    post_process_statement,
)


class ExcelStatementParser(BaseStatementParser):
    """
    Parser for Excel statements supporting modern .xlsx and legacy .xls formats.
    Utilizes openpyxl for .xlsx and xlrd (if available) for .xls.
    """

    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        # Check if legacy .xls or .xlsx
        is_legacy_xls = self._is_legacy_xls(file_path)

        if is_legacy_xls:
            return self._parse_legacy_xls(file_path)
        else:
            return self._parse_xlsx(file_path)

    def _is_legacy_xls(self, file_path: str) -> bool:
        """Check OLE2 magic bytes for legacy XLS."""
        try:
            with open(file_path, "rb") as f:
                header = f.read(8)
            return header == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
        except Exception:
            return False

    def _parse_legacy_xls(self, file_path: str) -> ParsedStatement:
        """Parse legacy Excel .xls files using xlrd if available."""
        try:
            import xlrd  # type: ignore
        except ImportError:
            raise AppException(
                "Legacy Excel format (.xls) requires the 'xlrd' library or conversion to modern Excel (.xlsx) / CSV format. "
                "Please save the file as .xlsx or .csv and try again."
            )

        try:
            wb = xlrd.open_workbook(file_path)
            sheet = wb.sheet_by_index(0)
        except Exception as e:
            raise AppException(f"Failed to read legacy Excel (.xls) statement: {str(e)}")

        rows: List[List[str]] = []
        for row_idx in range(sheet.nrows):
            row_vals = []
            for col_idx in range(sheet.ncols):
                val = sheet.cell_value(row_idx, col_idx)
                row_vals.append(str(val).strip() if val is not None else "")
            rows.append(row_vals)

        return self._extract_statement_from_grid(rows)

    def _parse_xlsx(self, file_path: str) -> ParsedStatement:
        """Parse modern .xlsx files using openpyxl."""
        try:
            wb = openpyxl.load_workbook(file_path, data_only=True)
        except Exception as e:
            raise AppException(f"Failed to read Excel statement file: {str(e)}")

        sheet = wb.active
        if not sheet:
            raise AppException("The Excel statement has no active sheet.")

        rows: List[List[str]] = []
        for row in sheet.iter_rows(values_only=True):
            row_vals = [str(val).strip() if val is not None else "" for val in row]
            rows.append(row_vals)

        return self._extract_statement_from_grid(rows)

    def _extract_statement_from_grid(self, rows: List[List[str]]) -> ParsedStatement:
        if not rows:
            raise AppException("The Excel statement contains no data.")

        parsed_statement = ParsedStatement()

        account_regex = re.compile(
            r"(?:statement\s*of\s*account\s*number|account\s*(?:no\.?|num\.?|number)?|a/c)[\s:]+([0-9A-Za-z-]+)",
            re.IGNORECASE,
        )
        open_bal_regex = re.compile(r"(?:opening\s*balance|beginning\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)
        close_bal_regex = re.compile(r"(?:closing\s*balance|ending\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)

        header_row_index = -1

        for r_idx, row_vals in enumerate(rows[:25]):
            row_str = " ".join(row_vals)

            acc_match = account_regex.search(row_str)
            if acc_match and not parsed_statement.statement_account_number:
                cand = acc_match.group(1).strip()
                if len(cand) >= 4 and not cand.lower().startswith("xxxx"):
                    parsed_statement.statement_account_number = cand

            op_match = open_bal_regex.search(row_str)
            if op_match and parsed_statement.opening_balance is None:
                parsed_statement.opening_balance = clean_decimal(op_match.group(1))
                parsed_statement.opening_balance_source = "parsed"

            cl_match = close_bal_regex.search(row_str)
            if cl_match and parsed_statement.closing_balance is None:
                parsed_statement.closing_balance = clean_decimal(cl_match.group(1))

            col_map_cand = FieldAliasMapper.map_headers(row_vals)
            if "date" in col_map_cand and (
                "debit" in col_map_cand or "credit" in col_map_cand or "amount" in col_map_cand or "balance" in col_map_cand
            ):
                if header_row_index == -1:
                    header_row_index = r_idx

        if header_row_index == -1:
            header_row_index = 0

        headers = rows[header_row_index]
        col_map = FieldAliasMapper.map_headers(headers)

        if "date" not in col_map:
            raise AppException("Unable to locate 'Date' column in the Excel statement.")

        transactions: List[ParsedTransaction] = []

        for row_idx in range(header_row_index + 1, len(rows)):
            row = rows[row_idx]
            if not row or not any(row):
                continue

            date_col_idx = col_map.get("date")
            if date_col_idx is None or date_col_idx >= len(row):
                continue

            raw_date = row[date_col_idx]
            if " " in raw_date:
                raw_date = raw_date.split(" ")[0]
            tx_date = parse_date(raw_date)
            if not tx_date:
                # Check for footer closing balance
                row_str = " ".join(row)
                cl_match = close_bal_regex.search(row_str)
                if cl_match and parsed_statement.closing_balance is None:
                    parsed_statement.closing_balance = clean_decimal(cl_match.group(1))
                continue

            desc_idx = col_map.get("description")
            desc = row[desc_idx].strip() if desc_idx is not None and desc_idx < len(row) and row[desc_idx].strip() else "Bank Transaction"

            ref_idx = col_map.get("reference")
            ref = row[ref_idx].strip() if ref_idx is not None and ref_idx < len(row) and row[ref_idx].strip() else None

            chq_idx = col_map.get("cheque")
            chq = row[chq_idx].strip() if chq_idx is not None and chq_idx < len(row) and row[chq_idx].strip() else None

            type_idx = col_map.get("type")
            tx_type = row[type_idx].strip() if type_idx is not None and type_idx < len(row) and row[type_idx].strip() else None

            bal_idx = col_map.get("balance")
            balance = (
                clean_decimal(row[bal_idx])
                if bal_idx is not None and bal_idx < len(row) and row[bal_idx].strip()
                else None
            )

            debit_idx = col_map.get("debit")
            credit_idx = col_map.get("credit")
            amt_idx = col_map.get("amount")

            debit_amt = clean_decimal(row[debit_idx]) if debit_idx is not None and debit_idx < len(row) else Decimal("0.00")
            credit_amt = clean_decimal(row[credit_idx]) if credit_idx is not None and credit_idx < len(row) else Decimal("0.00")

            if debit_amt == Decimal("0.00") and credit_amt == Decimal("0.00") and amt_idx is not None and amt_idx < len(row):
                raw_amt = clean_decimal(row[amt_idx])
                if raw_amt < Decimal("0.00"):
                    debit_amt = abs(raw_amt)
                elif tx_type and any(d in tx_type.lower() for d in ["dr", "debit", "withdrawal"]):
                    debit_amt = abs(raw_amt)
                else:
                    credit_amt = abs(raw_amt)

            if debit_amt > Decimal("0.00"):
                direction = Direction.OUT
                amount = debit_amt
            elif credit_amt > Decimal("0.00"):
                direction = Direction.IN
                amount = credit_amt
            else:
                continue

            tx = ParsedTransaction(
                transaction_date=tx_date,
                original_description=desc,
                debit_amount=debit_amt,
                credit_amount=credit_amt,
                amount=amount,
                direction=direction,
                balance=balance,
                transaction_reference=ref or chq,
                cheque_number=chq,
                transaction_type=tx_type,
                source_row_number=row_idx + 1,
            )
            transactions.append(tx)

        if not transactions:
            raise AppException("No valid transactions found in the Excel statement.")

        parsed_statement.transactions = transactions
        return post_process_statement(parsed_statement)
