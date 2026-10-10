import re
from typing import Dict, Any


class TransactionNormalizer:
    """
    Service for normalizing merchant names and transaction descriptions into stable,
    reusable matching patterns.
    Strips volatile transaction IDs, trailing reference tokens, and date/time stamps
    while preserving meaningful vendor and payment identity.
    Raw bank transactions remain immutable.
    """

    # Common bank noise prefixes (wire, pos, transfer, chq, card, atm)
    PREFIX_NOISE_REGEX = re.compile(
        r"^(?:POS\s+|CARD\s+|PURCHASE\s+|ATM\s+|TXN\s+|DEBIT\s+|CREDIT\s+|TRANSFER\s+|CHQ\s+|CHEQUE\s+|FT\s+|REF\s+|ONLINE\s+|PAYMENT\s+TO\s+|PAYMENT\s+FROM\s+)",
        re.IGNORECASE,
    )

    # Volatile patterns: long digits, UUIDs, hex sequences, date stamps, phone numbers
    HEX_UUID_REGEX = re.compile(r"\b[0-9a-fA-F]{8,}\b")
    LONG_NUMBERS_REGEX = re.compile(r"\b\d{4,}\b")
    DATE_STAMPS_REGEX = re.compile(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b")
    TIME_STAMPS_REGEX = re.compile(r"\b\d{1,2}:\d{2}(?::\d{2})?\b")
    SPECIAL_CHARS_REGEX = re.compile(r"[^A-Za-z0-9\s/&.-]")
    MULTIPLE_SPACES_REGEX = re.compile(r"\s+")

    @classmethod
    def clean_pattern(cls, text: str) -> str:
        """
        Normalize transaction narrative into a stable match pattern.
        Example:
          'AWS CLOUD SERVICE 93822' -> 'AWS CLOUD SERVICE'
          'DIALOG TELECOM BILL #1092823' -> 'DIALOG TELECOM BILL'
          'UBER TRIP * 123490' -> 'UBER TRIP'
        """
        if not text:
            return ""

        s = str(text).strip()

        # 1. Remove date and time patterns
        s = cls.DATE_STAMPS_REGEX.sub(" ", s)
        s = cls.TIME_STAMPS_REGEX.sub(" ", s)

        # 2. Remove long numeric sequences and hex IDs
        s = cls.HEX_UUID_REGEX.sub(" ", s)
        s = cls.LONG_NUMBERS_REGEX.sub(" ", s)

        # 3. Remove leading transactional noise prefixes if remainder is long enough
        trimmed_prefix = cls.PREFIX_NOISE_REGEX.sub("", s).strip()
        if len(trimmed_prefix) >= 3:
            s = trimmed_prefix

        # 4. Remove special noise symbols except common business chars (&, /, -, .)
        s = cls.SPECIAL_CHARS_REGEX.sub(" ", s)

        # 5. Collapse spaces
        s = cls.MULTIPLE_SPACES_REGEX.sub(" ", s).strip().upper()

        return s

    @classmethod
    def normalize(cls, original_description: str) -> Dict[str, Any]:
        """Extract clean pattern and merchant tokens without altering raw bank data."""
        pattern = cls.clean_pattern(original_description)
        return {
            "normalized_description": pattern,
            "merchant_name": pattern.split()[0] if pattern else None,
            "transaction_purpose": pattern if pattern else None,
        }
