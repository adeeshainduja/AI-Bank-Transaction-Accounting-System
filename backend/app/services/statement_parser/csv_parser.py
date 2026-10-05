import csv
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Dict, List, Optional
from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction


DATE_FORMATS = [
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%m/%d/%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%d.%m.%Y",
    "%d %b %Y",
    "%d %B %Y",
]


def parse_date(date_str: str) -> Optional[date]:
    clean = re.sub(r"\s+", " ", date_str.strip())
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(clean, fmt).date()
        except ValueError:
            continue
    return None


def clean_decimal(val_str: Optional[str]) -> Decimal:
    if not val_str:
        return Decimal("0.00")
    clean = re.sub(r"[^\d.-]", "", str(val_str).replace(",", "").strip())
    if not clean or clean == "-" or clean == ".":
        return Decimal("0.00")
    try:
        return Decimal(clean).quantize(Decimal("0.01"))
    except InvalidOperation:
        return Decimal("0.00")


class CsvStatementParser(BaseStatementParser):
    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        # Read lines detecting encoding
        encodings = ["utf-8-sig", "utf-8", "latin-1", "cp1252"]
        content = None
        for enc in encodings:
            try:
                with open(file_path, "r", encoding=enc) as f:
                    content = f.read()
                break
            except (UnicodeDecodeError, LookupError):
                continue

        if content is None:
            raise AppException("Unable to decode CSV statement file with supported encodings.")

        lines = [line.strip() for line in content.splitlines() if line.strip()]
        if not lines:
            raise AppException("The uploaded CSV file is empty.")

        # Detect dialect / delimiter
        sample = "\n".join(lines[:10])
        try:
            sniffer = csv.Sniffer()
            delimiter = sniffer.sniff(sample, delimiters=",\t;|").delimiter
        except Exception:
            delimiter = ","

        parsed_statement = ParsedStatement()

        # Check for metadata headers before transactions (e.g. Account: 12345, Opening Balance: 1000)
        account_regex = re.compile(r"(?:account\s*(?:no\.?|num\.?|number)?|a/c)[\s:]+([0-9A-Za-z-]+)", re.IGNORECASE)
        open_bal_regex = re.compile(r"(?:opening\s*balance|beginning\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)
        close_bal_regex = re.compile(r"(?:closing\s*balance|ending\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)

        header_row_index = -1
        rows: List[List[str]] = []
        reader = csv.reader(lines, delimiter=delimiter)
        for idx, row in enumerate(reader):
            rows.append(row)
            row_str = " ".join(row)
            
            acc_match = account_regex.search(row_str)
            if acc_match and not parsed_statement.statement_account_number:
                parsed_statement.statement_account_number = acc_match.group(1).strip()

            op_match = open_bal_regex.search(row_str)
            if op_match and parsed_statement.opening_balance is None:
                parsed_statement.opening_balance = clean_decimal(op_match.group(1))
                parsed_statement.opening_balance_source = "parsed"

            cl_match = close_bal_regex.search(row_str)
            if cl_match and parsed_statement.closing_balance is None:
                parsed_statement.closing_balance = clean_decimal(cl_match.group(1))

            # Detect table column headers
            lowered = [col.strip().lower() for col in row]
            if any("date" in c for c in lowered) and (
                any("desc" in c or "particular" in c or "narrat" in c or "detail" in c for c in lowered)
                or any("debit" in c or "credit" in c or "amount" in c for c in lowered)
            ):
                header_row_index = idx

        if header_row_index == -1:
            # Fallback: assume first row is header
            header_row_index = 0

        header_cols = [c.strip().lower() for c in rows[header_row_index]]
        col_map: Dict[str, int] = {}
        for idx, name in enumerate(header_cols):
            if "date" in name and "value" not in name and "trans_date" not in col_map:
                col_map["date"] = idx
            elif any(k in name for k in ["desc", "particular", "narrat", "detail", "memo"]):
                if "desc" not in col_map:
                    col_map["desc"] = idx
            elif "debit" in name or "withdrawal" in name or "dr" == name:
                col_map["debit"] = idx
            elif "credit" in name or "deposit" in name or "cr" == name:
                col_map["credit"] = idx
            elif "balance" in name:
                col_map["balance"] = idx
            elif "amount" in name:
                col_map["amount"] = idx
            elif "type" in name:
                col_map["type"] = idx
            elif any(k in name for k in ["ref", "cheque", "chq", "check"]):
                col_map["ref"] = idx

        transactions: List[ParsedTransaction] = []
        total_debits = Decimal("0.00")
        total_credits = Decimal("0.00")

        for row_idx in range(header_row_index + 1, len(rows)):
            row = rows[row_idx]
            if not row or not any(row):
                continue

            date_col_idx = col_map.get("date")
            if date_col_idx is None or date_col_idx >= len(row):
                continue

            tx_date = parse_date(row[date_col_idx])
            if not tx_date:
                # Might be a summary footer row like "Total Debits" or "Closing Balance"
                row_str = " ".join(row)
                cl_match = close_bal_regex.search(row_str)
                if cl_match and parsed_statement.closing_balance is None:
                    parsed_statement.closing_balance = clean_decimal(cl_match.group(1))
                continue

            desc_idx = col_map.get("desc")
            desc = row[desc_idx].strip() if desc_idx is not None and desc_idx < len(row) else "Bank Transaction"

            ref_idx = col_map.get("ref")
            ref = row[ref_idx].strip() if ref_idx is not None and ref_idx < len(row) else None

            type_idx = col_map.get("type")
            tx_type = row[type_idx].strip() if type_idx is not None and type_idx < len(row) else None

            bal_idx = col_map.get("balance")
            balance = clean_decimal(row[bal_idx]) if bal_idx is not None and bal_idx < len(row) and row[bal_idx].strip() else None

            debit_amt = Decimal("0.00")
            credit_amt = Decimal("0.00")

            if "debit" in col_map or "credit" in col_map:
                if "debit" in col_map and col_map["debit"] < len(row):
                    debit_amt = clean_decimal(row[col_map["debit"]])
                if "credit" in col_map and col_map["credit"] < len(row):
                    credit_amt = clean_decimal(row[col_map["credit"]])
            elif "amount" in col_map and col_map["amount"] < len(row):
                raw_amt = clean_decimal(row[col_map["amount"]])
                # Check sign or tx_type
                if raw_amt < Decimal("0.00"):
                    debit_amt = abs(raw_amt)
                elif tx_type and any(d in tx_type.lower() for d in ["dr", "debit", "withdrawal"]):
                    debit_amt = abs(raw_amt)
                else:
                    credit_amt = abs(raw_amt)

            if debit_amt > Decimal("0.00"):
                direction = Direction.OUT
                amount = debit_amt
                total_debits += debit_amt
            elif credit_amt > Decimal("0.00"):
                direction = Direction.IN
                amount = credit_amt
                total_credits += credit_amt
            else:
                # 0.00 row or non-financial notice
                continue

            tx = ParsedTransaction(
                transaction_date=tx_date,
                original_description=desc,
                debit_amount=debit_amt,
                credit_amount=credit_amt,
                amount=amount,
                direction=direction,
                balance=balance,
                transaction_reference=ref,
                transaction_type=tx_type,
                source_row_number=row_idx + 1,
            )
            transactions.append(tx)

        if not transactions:
            raise AppException("No valid transactions found in the uploaded CSV statement.")

        # Determine start/end date
        dates = [t.transaction_date for t in transactions]
        parsed_statement.transactions = transactions
        parsed_statement.statement_start_date = min(dates)
        parsed_statement.statement_end_date = max(dates)
        parsed_statement.total_debit = total_debits
        parsed_statement.total_credit = total_credits

        # Opening balance derivation if not printed
        if parsed_statement.opening_balance is None and transactions[0].balance is not None:
            # First row balance = Opening + First Credit - First Debit
            # Therefore: Opening = First row balance + First Debit - First Credit
            first_tx = transactions[0]
            parsed_statement.opening_balance = first_tx.balance + first_tx.debit_amount - first_tx.credit_amount
            parsed_statement.opening_balance_source = "DERIVED"
        elif parsed_statement.opening_balance is not None:
            parsed_statement.opening_balance_source = "PRINTED"

        return parsed_statement
