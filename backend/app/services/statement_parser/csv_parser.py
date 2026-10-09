import csv
import re
from decimal import Decimal
from typing import List, Optional

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.common import (
    FieldAliasMapper,
    clean_decimal,
    parse_date,
    post_process_statement,
)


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

        # Check for metadata headers before transactions
        account_regex = re.compile(
            r"(?:statement\s*of\s*account\s*number|account\s*(?:no\.?|num\.?|number)?|a/c)[\s:]+([0-9A-Za-z-]+)",
            re.IGNORECASE,
        )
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

            col_map_cand = FieldAliasMapper.map_headers(row)
            if "date" in col_map_cand and (
                "debit" in col_map_cand or "credit" in col_map_cand or "amount" in col_map_cand or "balance" in col_map_cand
            ):
                if header_row_index == -1:
                    header_row_index = idx

        if header_row_index == -1:
            header_row_index = 0

        headers = rows[header_row_index]
        col_map = FieldAliasMapper.map_headers(headers)
        if "date" not in col_map:
            raise AppException("Unable to locate 'Date' column in the CSV statement.")

        transactions: List[ParsedTransaction] = []

        for row_idx in range(header_row_index + 1, len(rows)):
            row = rows[row_idx]
            if not row or not any(row):
                continue

            date_col_idx = col_map.get("date")
            if date_col_idx is None or date_col_idx >= len(row):
                continue

            tx_date = parse_date(row[date_col_idx])
            if not tx_date:
                # Might be a summary footer row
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
            raise AppException("No valid transactions found in the uploaded CSV statement.")

        parsed_statement.transactions = transactions
        return post_process_statement(parsed_statement)
