import csv
import io
import re
from decimal import Decimal
from typing import List, Optional

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.banks.commercial_bank import CommercialBankPdfParser
from app.services.statement_parser.common import (
    FieldAliasMapper,
    clean_decimal,
    extract_metadata_from_text,
    parse_date,
    post_process_statement,
)


class TxtStatementParser(BaseStatementParser):
    """
    Intelligent plain-text bank statement parser supporting:
    1. Fixed-width / tabular banking statements (e.g. Commercial Bank Ceylon text extracts)
    2. Delimited text files (tab, pipe, comma separated)
    3. Multi-line transaction blocks with continuation lines
    """

    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        content = self._read_text_file(file_path)
        if not content or not content.strip():
            raise AppException("The uploaded text statement file is empty.")

        # 1. Try Commercial Bank Ceylon fixed-width parser if content matches signature
        if CommercialBankPdfParser.can_parse(content):
            try:
                stmt = self._parse_commercial_bank_txt(content)
                if stmt and stmt.transactions:
                    return post_process_statement(stmt)
            except Exception:
                pass  # Fall through to general fixed-width / delimited parsing

        # 2. Check if text is fixed-width or delimited
        if self._is_fixed_width(content):
            stmt = self._parse_fixed_width(content)
            if stmt and stmt.transactions:
                return post_process_statement(stmt)

        # 3. Delimited / line-based tabular parsing
        stmt = self._parse_delimited(content)
        if stmt and stmt.transactions:
            return post_process_statement(stmt)

        raise AppException(
            "Unable to parse transactions from the text statement. "
            "Please ensure the file contains transaction dates, descriptions, and amounts."
        )

    def _read_text_file(self, file_path: str) -> str:
        for enc in ["utf-8-sig", "utf-8", "latin-1", "cp1252"]:
            try:
                with open(file_path, "r", encoding=enc) as f:
                    return f.read()
            except (UnicodeDecodeError, LookupError):
                continue
        raise AppException("Unable to decode TXT file with supported character encodings.")

    def _parse_commercial_bank_txt(self, content: str) -> ParsedStatement:
        """
        Parse Commercial Bank text layout using CommercialBankPdfParser logic.
        """
        lines = [line.rstrip() for line in content.splitlines() if line.strip()]
        meta = extract_metadata_from_text(content)

        stmt = ParsedStatement(
            statement_account_number=meta.get("statement_account_number"),
            statement_start_date=meta.get("statement_start_date"),
            statement_end_date=meta.get("statement_end_date"),
            opening_balance=meta.get("opening_balance"),
            closing_balance=meta.get("closing_balance"),
        )

        date_line_regex = re.compile(r"^(\d{2}/\d{2}/\d{4})\s+(.+)$")
        amount_regex = re.compile(r"[\d,]+\.\d{2}")

        raw_tx_groups = []
        i = 0
        total_lines = len(lines)

        while i < total_lines:
            line = lines[i]
            m = date_line_regex.match(line.strip())
            if m:
                raw_date_str = m.group(1)
                remainder = m.group(2)
                numeric_tokens = amount_regex.findall(remainder)

                continuation_lines: List[str] = []
                j = i + 1
                while j < total_lines:
                    next_line = lines[j].strip()
                    if date_line_regex.match(next_line):
                        break
                    if any(h in next_line.lower() for h in CommercialBankPdfParser.HEADER_SKIP_PHRASES):
                        j += 1
                        continue
                    continuation_lines.append(next_line)
                    j += 1

                raw_tx_groups.append({
                    "date_str": raw_date_str,
                    "remainder": remainder,
                    "numeric_tokens": numeric_tokens,
                    "primary_line": line,
                    "continuation": continuation_lines,
                    "line_number": i + 1,
                })
                i = j
            else:
                i += 1

        if not raw_tx_groups:
            return stmt

        intermediate_txs = []
        for g in raw_tx_groups:
            tx_date = parse_date(g["date_str"])
            if not tx_date:
                continue

            nums = [clean_decimal(t) for t in g["numeric_tokens"]]
            nums = [n for n in nums if n is not None]
            if len(nums) < 2:
                continue

            amount = nums[0]
            balance = nums[1]

            cont_str = " ".join(g["continuation"]).strip()
            tx_type = None
            desc = cont_str

            for known_type in CommercialBankPdfParser.KNOWN_TRANSACTION_TYPES:
                if cont_str.startswith(known_type):
                    tx_type = known_type
                    desc = cont_str[len(known_type):].strip()
                    break

            cheque_no = None
            cheque_match = re.search(r"\bCHQ[\s:-]*(\d+)\b|\bCHEQUE[\s:-]*(\d+)\b", desc, re.IGNORECASE)
            if cheque_match:
                cheque_no = cheque_match.group(1) or cheque_match.group(2)

            intermediate_txs.append({
                "date": tx_date,
                "amount": amount,
                "balance": balance,
                "transaction_type": tx_type,
                "description": desc or "Bank Transaction",
                "primary_line": g["primary_line"],
                "source_row": g["line_number"],
                "cheque_number": cheque_no,
            })

        if not intermediate_txs:
            return stmt

        # Determine direction using running balance delta where available
        transactions: List[ParsedTransaction] = []
        for k, tx_data in enumerate(intermediate_txs):
            amt = tx_data["amount"]
            bal = tx_data["balance"]

            direction = Direction.OUT
            if k > 0:
                prev_bal = intermediate_txs[k - 1]["balance"]
                delta = bal - prev_bal
                if abs(delta - amt) < Decimal("0.05"):
                    direction = Direction.IN
                elif abs(delta - (-amt)) < Decimal("0.05"):
                    direction = Direction.OUT
                else:
                    direction = Direction.IN if delta > 0 else Direction.OUT
            else:
                # Row 0: inspect column position
                p_line = tx_data["primary_line"]
                m_pos = re.search(r"[\d,]+\.\d{2}", p_line[10:])
                first_pos = (10 + m_pos.start()) if m_pos else 15
                if first_pos >= 24:
                    direction = Direction.IN
                else:
                    direction = Direction.OUT

            debit_amt = amt if direction == Direction.OUT else Decimal("0.00")
            credit_amt = amt if direction == Direction.IN else Decimal("0.00")

            transactions.append(
                ParsedTransaction(
                    transaction_date=tx_data["date"],
                    original_description=tx_data["description"],
                    debit_amount=debit_amt,
                    credit_amount=credit_amt,
                    amount=amt,
                    direction=direction,
                    balance=bal,
                    transaction_reference=tx_data.get("cheque_number"),
                    cheque_number=tx_data.get("cheque_number"),
                    transaction_type=tx_data.get("transaction_type"),
                    source_row_number=tx_data["source_row"],
                )
            )

        stmt.transactions = transactions
        return stmt

    def _is_fixed_width(self, content: str) -> bool:
        """Check if lines use fixed column spacing rather than common delimiters."""
        lines = [line for line in content.splitlines() if line.strip()]
        if len(lines) < 3:
            return False

        # Look for headers containing multiple spaces
        for line in lines[:15]:
            lower = line.lower()
            if "date" in lower and ("balance" in lower or "debit" in lower or "credit" in lower or "amount" in lower):
                if re.search(r"[A-Za-z]\s{3,}[A-Za-z]", line):
                    return True
        return False

    def _parse_fixed_width(self, content: str) -> ParsedStatement:
        """Parse arbitrary fixed-width table text."""
        lines = [line.rstrip() for line in content.splitlines() if line.strip()]
        meta = extract_metadata_from_text(content)

        stmt = ParsedStatement(
            statement_account_number=meta.get("statement_account_number"),
            statement_start_date=meta.get("statement_start_date"),
            statement_end_date=meta.get("statement_end_date"),
            opening_balance=meta.get("opening_balance"),
            closing_balance=meta.get("closing_balance"),
        )

        header_idx = -1
        header_line = ""
        for idx, line in enumerate(lines[:20]):
            lower = line.lower()
            if "date" in lower and ("debit" in lower or "credit" in lower or "amount" in lower or "balance" in lower):
                header_idx = idx
                header_line = line
                break

        if header_idx == -1:
            return stmt

        # Determine column spans using header tokens and their start/end indices
        col_spans = self._extract_column_spans(header_line)
        if not col_spans:
            return stmt

        transactions: List[ParsedTransaction] = []
        for row_idx in range(header_idx + 1, len(lines)):
            line = lines[row_idx]
            if not line or set(line.strip()) <= {"-", "=", "_", "*"}:
                continue

            extracted: dict = {}
            for col_name, (start, end) in col_spans.items():
                segment = line[start:end] if start < len(line) else ""
                extracted[col_name] = segment.strip()

            date_val = extracted.get("date")
            tx_date = parse_date(date_val)
            if not tx_date:
                continue

            desc = extracted.get("description") or "Bank Transaction"
            ref = extracted.get("reference")
            chq = extracted.get("cheque")
            tx_type = extracted.get("type")

            bal_str = extracted.get("balance")
            balance = clean_decimal(bal_str) if bal_str else None

            debit_amt = clean_decimal(extracted.get("debit"))
            credit_amt = clean_decimal(extracted.get("credit"))

            if debit_amt == Decimal("0.00") and credit_amt == Decimal("0.00"):
                amt_str = extracted.get("amount")
                if amt_str:
                    raw_amt = clean_decimal(amt_str)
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
                    source_row_number=row_idx + 1,
                )
            )

        stmt.transactions = transactions
        return stmt

    def _extract_column_spans(self, header_line: str) -> dict:
        """Find start and end indices of columns from a fixed-width header line."""
        tokens = [m for m in re.finditer(r"\S+(?:\s+\S+)*?(?=\s{2,}|\s*$)", header_line)]
        if not tokens:
            return {}

        headers = [t.group(0) for t in tokens]
        col_map = FieldAliasMapper.map_headers(headers)

        col_spans = {}
        for canonical_name, token_idx in col_map.items():
            token_match = tokens[token_idx]
            start = token_match.start()
            end = tokens[token_idx + 1].start() if token_idx + 1 < len(tokens) else len(header_line) + 200
            col_spans[canonical_name] = (start, end)

        return col_spans

    def _parse_delimited(self, content: str) -> ParsedStatement:
        """Parse text statements formatted with tabs, pipes, or commas."""
        lines = [line.strip() for line in content.splitlines() if line.strip()]
        if not lines:
            return ParsedStatement()

        sample = "\n".join(lines[:10])
        try:
            sniffer = csv.Sniffer()
            delimiter = sniffer.sniff(sample, delimiters="\t|;,").delimiter
        except Exception:
            delimiter = "\t" if "\t" in lines[0] else ","

        meta = extract_metadata_from_text(content)
        stmt = ParsedStatement(
            statement_account_number=meta.get("statement_account_number"),
            statement_start_date=meta.get("statement_start_date"),
            statement_end_date=meta.get("statement_end_date"),
            opening_balance=meta.get("opening_balance"),
            closing_balance=meta.get("closing_balance"),
        )

        reader = csv.reader(lines, delimiter=delimiter)
        rows = [row for row in reader if row]
        if not rows:
            return stmt

        header_idx = -1
        for idx, row in enumerate(rows[:20]):
            lowered = [c.strip().lower() for c in row]
            if any("date" in c for c in lowered) and (
                any("desc" in c or "particular" in c or "narrat" in c for c in lowered)
                or any("debit" in c or "credit" in c or "amount" in c for c in lowered)
            ):
                header_idx = idx
                break

        if header_idx == -1:
            header_idx = 0

        headers = rows[header_idx]
        col_map = FieldAliasMapper.map_headers(headers)
        if "date" not in col_map:
            return stmt

        transactions: List[ParsedTransaction] = []
        for row_idx in range(header_idx + 1, len(rows)):
            row = rows[row_idx]
            if not row or not any(row):
                continue

            date_idx = col_map.get("date")
            if date_idx is None or date_idx >= len(row):
                continue

            tx_date = parse_date(row[date_idx])
            if not tx_date:
                continue

            desc_idx = col_map.get("description")
            desc = row[desc_idx].strip() if desc_idx is not None and desc_idx < len(row) else "Bank Transaction"

            ref_idx = col_map.get("reference")
            ref = row[ref_idx].strip() if ref_idx is not None and ref_idx < len(row) else None

            chq_idx = col_map.get("cheque")
            chq = row[chq_idx].strip() if chq_idx is not None and chq_idx < len(row) else None

            type_idx = col_map.get("type")
            tx_type = row[type_idx].strip() if type_idx is not None and type_idx < len(row) else None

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
                    source_row_number=row_idx + 1,
                )
            )

        stmt.transactions = transactions
        return stmt
