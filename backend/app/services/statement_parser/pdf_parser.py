import re
import io
from datetime import date
from decimal import Decimal
from typing import List, Optional, Union
import pypdf

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.csv_parser import clean_decimal, parse_date
from app.services.statement_parser.banks.commercial_bank import CommercialBankPdfParser


class PdfStatementParser(BaseStatementParser):
    """
    Extensible PDF statement parser supporting bank-specific engines (e.g. Commercial Bank)
    with a graceful generic tabular/line-matching fallback.
    """

    def parse(self, file_path: Union[str, bytes, io.BytesIO], password: Optional[str] = None) -> ParsedStatement:
        try:
            stream = io.BytesIO(file_path) if isinstance(file_path, bytes) else file_path
            reader = pypdf.PdfReader(stream)
            if reader.is_encrypted:
                if not password:
                    raise AppException("This PDF statement is password-protected. Please provide the statement password.")
                decrypt_success = reader.decrypt(password)
                if decrypt_success == 0:
                    raise AppException("Incorrect PDF password. Unable to decrypt statement.")
        except AppException:
            raise
        except Exception as e:
            raise AppException(f"Failed to read PDF statement: {str(e)}")

        all_text = ""
        for page in reader.pages:
            page_text = page.extract_text() or ""
            all_text += page_text + "\n"

        if not all_text.strip():
            raise AppException(
                "Unable to extract text from the PDF statement. Scanned or image-only statements require OCR processing."
            )

        # 1. Specialized Bank Layout Detection
        # Check Commercial Bank of Ceylon layout
        if CommercialBankPdfParser.can_parse(all_text):
            try:
                return CommercialBankPdfParser.parse(reader)
            except AppException:
                raise
            except Exception as e:
                raise AppException(f"Failed to parse Commercial Bank statement layout: {str(e)}")

        # 2. Generic PDF Parser Fallback (For single-line transaction tabular layouts)
        lines = [line.strip() for line in all_text.splitlines() if line.strip()]

        parsed_statement = ParsedStatement()

        account_regex = re.compile(r"(?:account\s*(?:no\.?|num\.?|number)?|a/c)[\s:]+([0-9A-Za-z-]+)", re.IGNORECASE)
        open_bal_regex = re.compile(r"(?:opening\s*balance|beginning\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)
        close_bal_regex = re.compile(r"(?:closing\s*balance|ending\s*balance)[\s:]*([0-9,.-]+)", re.IGNORECASE)

        for line in lines:
            acc_match = account_regex.search(line)
            if acc_match and not parsed_statement.statement_account_number:
                parsed_statement.statement_account_number = acc_match.group(1).strip()

            op_match = open_bal_regex.search(line)
            if op_match and parsed_statement.opening_balance is None:
                parsed_statement.opening_balance = clean_decimal(op_match.group(1))
                parsed_statement.opening_balance_source = "PRINTED"

            cl_match = close_bal_regex.search(line)
            if cl_match and parsed_statement.closing_balance is None:
                parsed_statement.closing_balance = clean_decimal(cl_match.group(1))

        date_pattern = r"^(\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4}|\d{2}\s+[A-Za-z]{3}\s+\d{4})"
        tx_line_regex = re.compile(
            rf"{date_pattern}\s+(.+?)\s+([\d,]+\.\d{2})(?:\s+([\d,]+\.\d{2}))?(?:\s+([\d,]+\.\d{2}))?$"
        )

        transactions: List[ParsedTransaction] = []
        total_debits = Decimal("0.00")
        total_credits = Decimal("0.00")

        for idx, line in enumerate(lines):
            match = tx_line_regex.match(line)
            if not match:
                continue

            raw_date = match.group(1)
            tx_date = parse_date(raw_date)
            if not tx_date:
                continue

            desc = match.group(2).strip()
            num1 = match.group(3)
            num2 = match.group(4)
            num3 = match.group(5)

            amt1 = clean_decimal(num1) if num1 else None
            amt2 = clean_decimal(num2) if num2 else None
            amt3 = clean_decimal(num3) if num3 else None

            debit_amt = Decimal("0.00")
            credit_amt = Decimal("0.00")
            balance = None

            if amt1 is not None and amt2 is not None and amt3 is not None:
                debit_amt = amt1
                credit_amt = amt2
                balance = amt3
            elif amt1 is not None and amt2 is not None:
                if "cr" in desc.lower() or "deposit" in desc.lower():
                    credit_amt = amt1
                    balance = amt2
                elif "dr" in desc.lower() or "withdrawal" in desc.lower():
                    debit_amt = amt1
                    balance = amt2
                else:
                    debit_amt = amt1
                    balance = amt2
            elif amt1 is not None:
                if "cr" in desc.lower() or "deposit" in desc.lower():
                    credit_amt = amt1
                else:
                    debit_amt = amt1

            if debit_amt > Decimal("0.00"):
                direction = Direction.OUT
                amount = debit_amt
                total_debits += debit_amt
            elif credit_amt > Decimal("0.00"):
                direction = Direction.IN
                amount = credit_amt
                total_credits += credit_amt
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
                source_row_number=idx + 1,
            )
            transactions.append(tx)

        if not transactions:
            raise AppException(
                "PDF text was extracted, but the bank statement layout is not currently supported or no transaction rows could be parsed."
            )

        dates = [t.transaction_date for t in transactions]
        parsed_statement.transactions = transactions
        parsed_statement.statement_start_date = min(dates)
        parsed_statement.statement_end_date = max(dates)
        parsed_statement.total_debit = total_debits
        parsed_statement.total_credit = total_credits

        return parsed_statement
