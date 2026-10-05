from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import List, Optional
from app.core.enums import Direction


@dataclass
class ParsedTransaction:
    transaction_date: date
    original_description: str
    debit_amount: Decimal = Decimal("0.00")
    credit_amount: Decimal = Decimal("0.00")
    amount: Decimal = Decimal("0.00")
    direction: Direction = Direction.OUT
    balance: Optional[Decimal] = None
    transaction_reference: Optional[str] = None
    cheque_number: Optional[str] = None
    transaction_type: Optional[str] = None
    source_row_number: Optional[int] = None
    source_transaction_id: Optional[str] = None


@dataclass
class ParsedStatement:
    transactions: List[ParsedTransaction] = field(default_factory=list)
    statement_account_number: Optional[str] = None
    statement_start_date: Optional[date] = None
    statement_end_date: Optional[date] = None
    opening_balance: Optional[Decimal] = None
    closing_balance: Optional[Decimal] = None
    total_debit: Decimal = Decimal("0.00")
    total_credit: Decimal = Decimal("0.00")
    opening_balance_source: Optional[str] = None  # parsed, calculated, user


class BaseStatementParser:
    """
    Abstract/base interface for all statement parsers.
    """
    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        raise NotImplementedError("Subclasses must implement parse()")
