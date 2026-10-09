import json
from decimal import Decimal
from typing import Any, Dict, List, Optional

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.common import (
    FieldAliasMapper,
    clean_decimal,
    parse_date,
    post_process_statement,
)


class JsonStatementParser(BaseStatementParser):
    """
    Parser for JSON bank statement exports.
    Supports top-level array of transactions or structured objects with metadata and nested transaction list.
    """

    TRANSACTION_LIST_KEYS = [
        "transactions", "txns", "items", "entries", "records", "data", "rows", "statement_lines"
    ]

    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        content = self._read_file(file_path)
        try:
            payload = json.loads(content)
        except Exception as e:
            raise AppException(f"Invalid JSON format in statement file: {str(e)}")

        parsed_statement = ParsedStatement()

        # Handle top-level list vs object
        raw_tx_list: List[Any] = []
        if isinstance(payload, list):
            raw_tx_list = payload
        elif isinstance(payload, dict):
            # Extract metadata from root object
            self._extract_root_metadata(payload, parsed_statement)

            # Find nested list of transactions
            for key in self.TRANSACTION_LIST_KEYS:
                if key in payload and isinstance(payload[key], list):
                    raw_tx_list = payload[key]
                    break

            if not raw_tx_list:
                # Search one level deeper (e.g. payload["data"]["transactions"])
                for k, v in payload.items():
                    if isinstance(v, dict):
                        for sub_k in self.TRANSACTION_LIST_KEYS:
                            if sub_k in v and isinstance(v[sub_k], list):
                                raw_tx_list = v[sub_k]
                                self._extract_root_metadata(v, parsed_statement)
                                break
                    if raw_tx_list:
                        break
        else:
            raise AppException("JSON content must be an object or a list of transactions.")

        if not raw_tx_list:
            raise AppException("No transaction records found in the JSON statement.")

        transactions: List[ParsedTransaction] = []

        for idx, item in enumerate(raw_tx_list):
            if not isinstance(item, dict):
                continue

            # Map keys using FieldAliasMapper
            item_keys = list(item.keys())
            col_map = FieldAliasMapper.map_headers(item_keys)

            # 1. Date
            date_idx = col_map.get("date")
            raw_date = item[item_keys[date_idx]] if date_idx is not None else None
            tx_date = parse_date(raw_date)
            if not tx_date:
                continue

            # 2. Description
            desc_idx = col_map.get("description")
            desc = (
                str(item[item_keys[desc_idx]]).strip()
                if desc_idx is not None and item[item_keys[desc_idx]] is not None
                else "Bank Transaction"
            )

            # 3. Reference & Cheque
            ref_idx = col_map.get("reference")
            ref = str(item[item_keys[ref_idx]]).strip() if ref_idx is not None and item[item_keys[ref_idx]] else None

            chq_idx = col_map.get("cheque")
            chq = str(item[item_keys[chq_idx]]).strip() if chq_idx is not None and item[item_keys[chq_idx]] else None

            # 4. Type
            type_idx = col_map.get("type")
            tx_type = str(item[item_keys[type_idx]]).strip() if type_idx is not None and item[item_keys[type_idx]] else None

            # 5. Balance
            bal_idx = col_map.get("balance")
            balance = (
                clean_decimal(item[item_keys[bal_idx]])
                if bal_idx is not None and item[item_keys[bal_idx]] is not None
                else None
            )

            # 6. Amounts
            debit_idx = col_map.get("debit")
            credit_idx = col_map.get("credit")
            amt_idx = col_map.get("amount")

            debit_amt = clean_decimal(item[item_keys[debit_idx]]) if debit_idx is not None else Decimal("0.00")
            credit_amt = clean_decimal(item[item_keys[credit_idx]]) if credit_idx is not None else Decimal("0.00")

            if debit_amt == Decimal("0.00") and credit_amt == Decimal("0.00") and amt_idx is not None:
                raw_amt = clean_decimal(item[item_keys[amt_idx]])
                # Check direction / sign / type
                direction_raw = str(item.get("direction", "")).lower()
                if raw_amt < Decimal("0.00") or direction_raw in ("out", "debit", "dr"):
                    debit_amt = abs(raw_amt)
                elif direction_raw in ("in", "credit", "cr"):
                    credit_amt = abs(raw_amt)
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

            transactions.append(
                ParsedTransaction(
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
                    source_row_number=idx + 1,
                )
            )

        if not transactions:
            raise AppException("No valid transactions could be parsed from the JSON statement.")

        parsed_statement.transactions = transactions
        return post_process_statement(parsed_statement)

    def _read_file(self, file_path: str) -> str:
        for enc in ["utf-8-sig", "utf-8", "latin-1"]:
            try:
                with open(file_path, "r", encoding=enc) as f:
                    return f.read()
            except (UnicodeDecodeError, LookupError):
                continue
        raise AppException("Unable to decode JSON statement file with supported encodings.")

    def _extract_root_metadata(self, obj: Dict[str, Any], stmt: ParsedStatement) -> None:
        """Extract statement account number, dates, and balances from JSON root object."""
        for k, v in obj.items():
            if not isinstance(v, (str, int, float)):
                continue
            k_low = k.lower()
            if "account" in k_low and ("number" in k_low or "no" in k_low or "id" in k_low) and not stmt.statement_account_number:
                stmt.statement_account_number = str(v).strip()
            elif "opening" in k_low and "balance" in k_low and stmt.opening_balance is None:
                stmt.opening_balance = clean_decimal(v)
                stmt.opening_balance_source = "parsed"
            elif "closing" in k_low and "balance" in k_low and stmt.closing_balance is None:
                stmt.closing_balance = clean_decimal(v)
            elif ("start_date" in k_low or "from_date" in k_low) and stmt.statement_start_date is None:
                stmt.statement_start_date = parse_date(str(v))
            elif ("end_date" in k_low or "to_date" in k_low) and stmt.statement_end_date is None:
                stmt.statement_end_date = parse_date(str(v))
