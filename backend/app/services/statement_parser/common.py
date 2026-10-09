import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Optional, Tuple

from app.core.enums import Direction
from app.services.statement_parser.base import ParsedStatement, ParsedTransaction


DATE_FORMATS = [
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%m/%d/%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%d.%m.%Y",
    "%Y.%m.%d",
    "%d %b %Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%B %d, %Y",
    "%d-%b-%Y",
    "%d-%b-%y",
    "%d/%m/%y",
    "%m/%d/%y",
    "%y-%m-%d",
]


def parse_date(date_str: Optional[str]) -> Optional[date]:
    """Parse various bank date formats into datetime.date."""
    if not date_str:
        return None
    clean = re.sub(r"\s+", " ", str(date_str).strip())
    # Strip any time component e.g. "2026-05-01 00:00:00" -> "2026-05-01"
    if " " in clean:
        parts = clean.split(" ")
        if len(parts) == 2 and ":" in parts[1]:
            clean = parts[0]

    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(clean, fmt).date()
        except ValueError:
            continue
    return None


def clean_decimal(val_str: Optional[Any]) -> Decimal:
    """Normalize currency / numeric strings into Decimal(18, 2)."""
    if val_str is None:
        return Decimal("0.00")
    if isinstance(val_str, (int, float, Decimal)):
        try:
            return Decimal(str(val_str)).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            return Decimal("0.00")

    s = str(val_str).strip()
    if not s:
        return Decimal("0.00")

    is_negative = False
    # Check parenthesized format e.g. (1,234.50) -> -1234.50
    if s.startswith("(") and s.endswith(")"):
        is_negative = True
        s = s[1:-1].strip()

    # Check trailing minus e.g. 1,234.50- -> -1234.50
    if s.endswith("-"):
        is_negative = True
        s = s[:-1].strip()
    elif s.startswith("-"):
        is_negative = True
        s = s[1:].strip()

    # Remove currency abbreviations, symbols and commas
    s = re.sub(r"[^\d.]", "", s)
    if not s or s == ".":
        return Decimal("0.00")

    try:
        val = Decimal(s).quantize(Decimal("0.01"))
        return -val if is_negative else val
    except InvalidOperation:
        return Decimal("0.00")


class FieldAliasMapper:
    """Centralized alias matcher for bank statement column headers."""

    ALIASES: Dict[str, List[str]] = {
        "date": [
            "date", "txn date", "txndate", "transaction date", "trans date",
            "value date", "posting date", "posted date", "post date",
            "trans_date", "entry date", "booking date",
        ],
        "debit": [
            "debit", "debit amount", "withdrawal", "withdrawals", "dr",
            "money out", "paid out", "payments", "debits", "outflow",
            "debit (lkr)", "debit lkr", "withdrawal amount", "debit_amount",
        ],
        "credit": [
            "credit", "credit amount", "deposit", "deposits", "cr",
            "money in", "paid in", "receipts", "credits", "inflow",
            "credit (lkr)", "credit lkr", "deposit amount", "credit_amount",
        ],
        "balance": [
            "balance", "running balance", "closing balance", "ending balance",
            "current balance", "ledger balance", "balance (lkr)", "bal",
            "available balance", "running_balance",
        ],
        "description": [
            "description", "narrative", "details", "remarks", "particulars",
            "transaction description", "memo", "payee", "counterparty",
            "transaction details", "narration", "trans details",
        ],
        "reference": [
            "reference", "ref", "transaction reference", "txn ref", "ref no",
            "reference number", "trans id", "transaction id", "doc ref",
            "cheque/ref", "ref_no", "chq / ref", "ref #",
        ],
        "cheque": [
            "cheque", "cheque number", "cheque no", "chq", "check",
            "check no", "chq no", "instrument no", "cheque_no",
        ],
        "type": [
            "type", "transaction type", "txn type", "trans type",
            "payment type", "txn_type", "channel", "trans_type",
        ],
        "amount": [
            "amount", "trans amount", "transaction amount", "net amount",
            "total amount", "txn amount", "amount (lkr)", "amount lkr",
        ],
    }

    @classmethod
    def normalize_header(cls, header: str) -> str:
        """Strip punctuation and whitespace for matching."""
        return re.sub(r"[\s_\-]+", " ", str(header).strip().lower())

    @classmethod
    def map_headers(cls, headers: List[str]) -> Dict[str, int]:
        """Map a list of raw column names to canonical field keys."""
        col_map: Dict[str, int] = {}
        cleaned_headers = [cls.normalize_header(h) for h in headers]

        for canonical_field, alias_list in cls.ALIASES.items():
            for idx, raw_name in enumerate(cleaned_headers):
                if not raw_name:
                    continue
                # Exact or phrase containment match
                for alias in alias_list:
                    if raw_name == alias or f" {alias} " in f" {raw_name} ":
                        if canonical_field not in col_map:
                            col_map[canonical_field] = idx
                            break
                if canonical_field in col_map:
                    break

        return col_map


def extract_metadata_from_text(text: str) -> Dict[str, Any]:
    """Scan raw text for common bank statement headers and metadata."""
    meta: Dict[str, Any] = {
        "statement_account_number": None,
        "statement_start_date": None,
        "statement_end_date": None,
        "opening_balance": None,
        "closing_balance": None,
    }

    # Account Number regexes
    acc_patterns = [
        re.compile(r"statement\s*of\s*account\s*number\s*[:#]?\s*([0-9A-Za-z-]+)", re.IGNORECASE),
        re.compile(r"account\s*(?:no\.?|num\.?|number)?\s*[:#]?\s*([0-9A-Za-z-]+)", re.IGNORECASE),
        re.compile(r"a/c\s*(?:no\.?|number)?\s*[:#]?\s*([0-9A-Za-z-]+)", re.IGNORECASE),
    ]
    for pat in acc_patterns:
        match = pat.search(text)
        if match:
            cand = match.group(1).strip()
            # Must contain at least 4 digits/characters and not be a placeholder
            if len(cand) >= 4 and not cand.lower().startswith("xxxx"):
                meta["statement_account_number"] = cand
                break

    # Date range regexes
    period_patterns = [
        re.compile(r"transactions\s*from\s*([0-9/.-]+)\s*to\s*([0-9/.-]+)", re.IGNORECASE),
        re.compile(r"statement\s*period\s*[:#]?\s*([0-9/.-]+)\s*(?:to|-)\s*([0-9/.-]+)", re.IGNORECASE),
        re.compile(r"from\s*date\s*[:#]?\s*([0-9/.-]+)\s*to\s*date\s*[:#]?\s*([0-9/.-]+)", re.IGNORECASE),
    ]
    for pat in period_patterns:
        match = pat.search(text)
        if match:
            s_dt = parse_date(match.group(1))
            e_dt = parse_date(match.group(2))
            if s_dt and e_dt:
                meta["statement_start_date"] = s_dt
                meta["statement_end_date"] = e_dt
                break

    # Balances
    open_bal_match = re.search(r"(?:opening\s*balance|beginning\s*balance)[\s:]*([0-9,.-]+)", text, re.IGNORECASE)
    if open_bal_match:
        meta["opening_balance"] = clean_decimal(open_bal_match.group(1))

    close_bal_match = re.search(r"(?:closing\s*balance|ending\s*balance)[\s:]*([0-9,.-]+)", text, re.IGNORECASE)
    if close_bal_match:
        meta["closing_balance"] = clean_decimal(close_bal_match.group(1))

    return meta


def post_process_statement(stmt: ParsedStatement) -> ParsedStatement:
    """
    Ensure all financial amounts use Decimal, recalculate totals,
    and derive missing metadata from transactions where possible.
    """
    total_debits = Decimal("0.00")
    total_credits = Decimal("0.00")
    tx_dates: List[date] = []

    for tx in stmt.transactions:
        # Enforce direction and absolute amount consistency
        if tx.debit_amount > Decimal("0.00") and tx.credit_amount == Decimal("0.00"):
            tx.direction = Direction.OUT
            tx.amount = tx.debit_amount
        elif tx.credit_amount > Decimal("0.00") and tx.debit_amount == Decimal("0.00"):
            tx.direction = Direction.IN
            tx.amount = tx.credit_amount
        elif tx.amount > Decimal("0.00"):
            if tx.direction == Direction.IN:
                tx.credit_amount = tx.amount
                tx.debit_amount = Decimal("0.00")
            else:
                tx.direction = Direction.OUT
                tx.debit_amount = tx.amount
                tx.credit_amount = Decimal("0.00")

        total_debits += tx.debit_amount
        total_credits += tx.credit_amount

        if tx.transaction_date:
            tx_dates.append(tx.transaction_date)

    stmt.total_debit = total_debits
    stmt.total_credit = total_credits

    # Derive date boundaries if not already set
    if tx_dates:
        if not stmt.statement_start_date:
            stmt.statement_start_date = min(tx_dates)
        if not stmt.statement_end_date:
            stmt.statement_end_date = max(tx_dates)

    # Derive opening / closing balance from running balance if not set
    if stmt.transactions:
        first_tx = stmt.transactions[0]
        last_tx = stmt.transactions[-1]
        if stmt.opening_balance is None and first_tx.balance is not None:
            # opening = first_tx.balance + first_tx.debit - first_tx.credit
            stmt.opening_balance = (first_tx.balance + first_tx.debit_amount - first_tx.credit_amount).quantize(Decimal("0.01"))
            stmt.opening_balance_source = "CALCULATED"
        if stmt.closing_balance is None and last_tx.balance is not None:
            stmt.closing_balance = last_tx.balance

    return stmt
