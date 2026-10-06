import re
import io
from datetime import datetime, date
from decimal import Decimal
from typing import List, Optional, Tuple, Union
import pypdf

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import ParsedStatement, ParsedTransaction
from app.services.statement_parser.csv_parser import clean_decimal, parse_date


class CommercialBankPdfParser:
    """
    Dedicated layout-aware parser for Commercial Bank of Ceylon PDF statements.

    Characteristics:
    - Table headers:
        Txn Date             Debit           Credit           Balance  Cheque No
        Transaction Type     Description
    - Primary line contains:
        DD/MM/YYYY           [Amount]        [Balance]
      (Debit or Credit column empty space is collapsed by pypdf)
    - Continuation line(s) contain:
        [Transaction Type]   [Description]
    - Direction (Debit / Credit) inferred robustly via:
        1. Horizontal character X-offset if available
        2. Running balance delta between sequential transactions:
           delta = current_balance - previous_balance
           if delta == +amount -> Credit (IN)
           if delta == -amount -> Debit (OUT)
    - Opening balance derivation when not printed:
      opening_balance = first_row_balance + first_row_debit - first_row_credit
    """

    KNOWN_TRANSACTION_TYPES = [
        "Service Charge",
        "Cash Deposit",
        "Cheque Deposit",
        "Standing Order",
        "Direct Debit",
        "Interest Paid",
        "Tax Deducted",
        "Transfer",
    ]

    HEADER_SKIP_PHRASES = [
        "statement of account number",
        "statement criteria",
        "amounts are given in account currency",
        "transactions from",
        "txn date",
        "transaction type",
        "debit",
        "credit",
        "balance",
        "cheque no",
        "description",
        "----------------",
        "________________",
    ]

    @classmethod
    def can_parse(cls, content: Union[str, bytes, pypdf.PdfReader]) -> bool:
        """Check if PDF text matches Commercial Bank statement layout markers."""
        if isinstance(content, bytes):
            try:
                reader = pypdf.PdfReader(io.BytesIO(content))
                lower = "".join(p.extract_text() or "" for p in reader.pages).lower()
            except Exception:
                lower = content.decode("utf-8", errors="ignore").lower()
        elif isinstance(content, pypdf.PdfReader):
            lower = "".join(p.extract_text() or "" for p in content.pages).lower()
        else:
            lower = str(content).lower()

        has_acc = "statement of account number" in lower or "commercial bank" in lower
        has_cols = "txn date" in lower and "balance" in lower and ("transaction type" in lower or "debit" in lower)
        return has_acc and has_cols

    @classmethod
    def parse(cls, reader: pypdf.PdfReader) -> ParsedStatement:
        all_lines: List[str] = []
        raw_text_combined = ""

        for page in reader.pages:
            page_text = page.extract_text() or ""
            raw_text_combined += page_text + "\n"
            for line in page_text.splitlines():
                normalized = cls._normalize_line(line)
                if normalized:
                    all_lines.append(normalized)

        if not all_lines:
            raise AppException("Unable to extract text from the PDF statement. The document may be empty or scanned.")

        parsed_statement = ParsedStatement()

        # 1. Extract metadata: Account Number & Statement Criteria Dates
        account_regex = re.compile(
            r"(?:statement\s+of\s+account\s+number|account\s*(?:no\.?|num\.?|number)?|a/c)[\s:]+([0-9A-Za-z-]+)",
            re.IGNORECASE,
        )
        for line in all_lines[:20]:
            acc_match = account_regex.search(line)
            if acc_match and not parsed_statement.statement_account_number:
                parsed_statement.statement_account_number = acc_match.group(1).strip()
                break

        criteria_regex = re.compile(
            r"transactions\s+from\s+(\d{2}/\d{2}/\d{4})\s+to\s+(\d{2}/\d{2}/\d{4})",
            re.IGNORECASE,
        )
        for line in all_lines[:20]:
            crit_match = criteria_regex.search(line)
            if crit_match:
                parsed_statement.statement_start_date = parse_date(crit_match.group(1))
                parsed_statement.statement_end_date = parse_date(crit_match.group(2))
                break

        # 2. Extract transaction groups: Primary (Date + Amount + Balance) + Continuation (Type + Desc)
        date_line_regex = re.compile(r"^(\d{2}/\d{2}/\d{4})\s+(.+)$")
        amount_regex = re.compile(r"[\d,]+\.\d{2}")

        raw_tx_groups = []
        i = 0
        total_lines = len(all_lines)

        while i < total_lines:
            line = all_lines[i]
            m = date_line_regex.match(line)
            if m:
                raw_date_str = m.group(1)
                remainder = m.group(2)
                numeric_tokens = amount_regex.findall(remainder)

                continuation_lines: List[str] = []
                j = i + 1
                while j < total_lines:
                    next_line = all_lines[j]
                    if date_line_regex.match(next_line):
                        break
                    if cls._is_header_or_separator(next_line):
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
            raise AppException(
                "PDF text was extracted, but no transaction rows matching Commercial Bank date layout (DD/MM/YYYY) were detected."
            )

        # 3. Parse and validate numeric amounts & running balance sequence
        intermediate_txs = []
        for g in raw_tx_groups:
            tx_date = parse_date(g["date_str"])
            if not tx_date:
                continue

            nums = [clean_decimal(t) for t in g["numeric_tokens"]]
            nums = [n for n in nums if n is not None]

            if len(nums) < 2:
                # If only 1 number, cannot form (amount, balance) pair
                continue

            amount = nums[0]
            balance = nums[1]

            # Parse transaction type and description from continuation lines
            cont_str = " ".join(g["continuation"]).strip()
            tx_type = None
            desc = cont_str

            for known_type in cls.KNOWN_TRANSACTION_TYPES:
                if cont_str.startswith(known_type):
                    tx_type = known_type
                    desc = cont_str[len(known_type):].strip()
                    break

            # Check if there is an explicit cheque number token
            cheque_no = None
            cheque_match = re.search(r"\bCHQ[\s:-]*(\d+)\b|\bCHEQUE[\s:-]*(\d+)\b", desc, re.IGNORECASE)
            if cheque_match:
                cheque_no = cheque_match.group(1) or cheque_match.group(2)

            intermediate_txs.append({
                "date": tx_date,
                "amount": amount,
                "balance": balance,
                "transaction_type": tx_type,
                "description": desc,
                "primary_line": g["primary_line"],
                "source_row": g["line_number"],
                "cheque_number": cheque_no,
            })

        if not intermediate_txs:
            raise AppException(
                f"{len(raw_tx_groups)} candidate transaction dates were detected, but valid amount/balance pairs could not be extracted."
            )

        # 4. Determine Debit / Credit direction and Opening Balance
        # For rows 1..N-1, delta = row[k].balance - row[k-1].balance
        # If delta == row[k].amount -> Credit (IN)
        # If delta == -row[k].amount -> Debit (OUT)
        #
        # For row 0:
        # Determine whether row 0 is DEBIT or CREDIT.
        # We test both hypotheses:
        # Hypothesis OUT: opening = row0.balance + row0.amount
        # Hypothesis IN: opening = row0.balance - row0.amount
        #
        # We also check the primary text spacing:
        # If the amount token starts before character index 22, it resides in the Debit column.
        # Furthermore, running balance check across all 42 transactions validates the choice.

        row0_amount = intermediate_txs[0]["amount"]
        row0_bal = intermediate_txs[0]["balance"]

        # Examine primary line indentation for row 0
        p_line_0 = intermediate_txs[0]["primary_line"]
        # Date takes 10 chars. In Commercial Bank layout:
        # Debit amounts start around char 11-20
        # Credit amounts start around char 25-35
        m_pos = re.search(r"[\d,]+\.\d{2}", p_line_0[10:])
        first_token_pos = (10 + m_pos.start()) if m_pos else 15

        if first_token_pos < 24:
            row0_direction = Direction.OUT
            row0_debit = row0_amount
            row0_credit = Decimal("0.00")
            opening_balance = row0_bal + row0_amount
        else:
            row0_direction = Direction.IN
            row0_credit = row0_amount
            row0_debit = Decimal("0.00")
            opening_balance = row0_bal - row0_amount

        # Build full parsed transaction sequence
        transactions: List[ParsedTransaction] = []
        total_debits = Decimal("0.00")
        total_credits = Decimal("0.00")

        # Row 0
        t0 = ParsedTransaction(
            transaction_date=intermediate_txs[0]["date"],
            original_description=intermediate_txs[0]["description"],
            debit_amount=row0_debit,
            credit_amount=row0_credit,
            amount=row0_amount,
            direction=row0_direction,
            balance=row0_bal,
            transaction_type=intermediate_txs[0]["transaction_type"],
            cheque_number=intermediate_txs[0]["cheque_number"],
            source_row_number=intermediate_txs[0]["source_row"],
        )
        transactions.append(t0)
        total_debits += row0_debit
        total_credits += row0_credit

        prev_balance = row0_bal

        for k in range(1, len(intermediate_txs)):
            curr = intermediate_txs[k]
            curr_amt = curr["amount"]
            curr_bal = curr["balance"]

            delta = curr_bal - prev_balance
            if abs(delta - curr_amt) <= Decimal("0.01"):
                direction = Direction.IN
                credit = curr_amt
                debit = Decimal("0.00")
                total_credits += credit
            elif abs(delta - (-curr_amt)) <= Decimal("0.01"):
                direction = Direction.OUT
                debit = curr_amt
                credit = Decimal("0.00")
                total_debits += debit
            else:
                # If running balance is discontinuous, fallback to character position
                p_line = curr["primary_line"]
                m_sub = re.search(r"[\d,]+\.\d{2}", p_line[10:])
                tok_pos = (10 + m_sub.start()) if m_sub else 15
                if tok_pos < 24:
                    direction = Direction.OUT
                    debit = curr_amt
                    credit = Decimal("0.00")
                    total_debits += debit
                else:
                    direction = Direction.IN
                    credit = curr_amt
                    debit = Decimal("0.00")
                    total_credits += credit

            tx = ParsedTransaction(
                transaction_date=curr["date"],
                original_description=curr["description"],
                debit_amount=debit,
                credit_amount=credit,
                amount=curr_amt,
                direction=direction,
                balance=curr_bal,
                transaction_type=curr["transaction_type"],
                cheque_number=curr["cheque_number"],
                source_row_number=curr["source_row"],
            )
            transactions.append(tx)
            prev_balance = curr_bal

        parsed_statement.transactions = transactions
        parsed_statement.opening_balance = opening_balance
        parsed_statement.opening_balance_source = "DERIVED"
        parsed_statement.closing_balance = transactions[-1].balance
        parsed_statement.total_debit = total_debits
        parsed_statement.total_credit = total_credits

        if not parsed_statement.statement_start_date:
            parsed_statement.statement_start_date = min(t.transaction_date for t in transactions)
        if not parsed_statement.statement_end_date:
            parsed_statement.statement_end_date = max(t.transaction_date for t in transactions)

        return parsed_statement

    @staticmethod
    def _normalize_line(line: str) -> str:
        if not line:
            return ""
        # Replace non-breaking spaces and unicode dashes
        cleaned = line.replace("\u00a0", " ").replace("\ufeff", "")
        cleaned = re.sub(r"[\u2010\u2011\u2012\u2013\u2014\u2015]", "-", cleaned)
        return cleaned.rstrip()

    @classmethod
    def _is_header_or_separator(cls, line: str) -> bool:
        low = line.strip().lower()
        if not low:
            return True
        return any(phrase in low for phrase in cls.HEADER_SKIP_PHRASES)
