from enum import Enum


class AccountType(str, Enum):
    ASSET = "ASSET"
    LIABILITY = "LIABILITY"
    EQUITY = "EQUITY"
    INCOME = "INCOME"
    EXPENSE = "EXPENSE"


class Direction(str, Enum):
    IN = "IN"
    OUT = "OUT"


class ContactType(str, Enum):
    CUSTOMER = "CUSTOMER"
    SUPPLIER = "SUPPLIER"
    EMPLOYEE = "EMPLOYEE"
    DIRECTOR = "DIRECTOR"
    OTHER = "OTHER"


class TransactionStatus(str, Enum):
    NEW = "NEW"
    EXTRACTED = "EXTRACTED"
    CLASSIFYING = "CLASSIFYING"
    AUTO_CLASSIFIED = "AUTO_CLASSIFIED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    CONFIRMED = "CONFIRMED"
    JOURNAL_CREATED = "JOURNAL_CREATED"
    POSTED = "POSTED"
    DUPLICATE = "DUPLICATE"
    ERROR = "ERROR"


class ImportStatus(str, Enum):
    UPLOADED = "UPLOADED"
    PARSING = "PARSING"
    EXTRACTED = "EXTRACTED"
    CLASSIFYING = "CLASSIFYING"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    RECONCILED = "RECONCILED"
    RECONCILIATION_ERROR = "RECONCILIATION_ERROR"
    COMPLETED = "COMPLETED"


class JournalStatus(str, Enum):
    DRAFT = "DRAFT"
    REVIEWED = "REVIEWED"
    POSTED = "POSTED"
    VOID = "VOID"


class COAStatus(str, Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    SUGGESTED = "SUGGESTED"
    PENDING_APPROVAL = "PENDING_APPROVAL"


class ReviewStatus(str, Enum):
    PENDING = "PENDING"
    RESOLVED = "RESOLVED"
    SKIPPED = "SKIPPED"


class DuplicateStatus(str, Enum):
    UNIQUE = "UNIQUE"
    POSSIBLE_DUPLICATE = "POSSIBLE_DUPLICATE"
    CONFIRMED_DUPLICATE = "CONFIRMED_DUPLICATE"


class ClassificationSource(str, Enum):
    RULE = "RULE"
    HISTORY = "HISTORY"
    MERCHANT_MAPPING = "MERCHANT_MAPPING"
    RECURRING = "RECURRING"
    SIMILARITY = "SIMILARITY"
    AI = "AI"
    USER = "USER"


class RuleMatchType(str, Enum):
    EXACT = "EXACT"
    PREFIX = "PREFIX"
    CONTAINS = "CONTAINS"
    REGEX = "REGEX"
    NORMALIZED_MERCHANT = "NORMALIZED_MERCHANT"
    SIMILARITY = "SIMILARITY"


class UserStatus(str, Enum):
    ACTIVE = "ACTIVE"
    INVITED = "INVITED"
    INACTIVE = "INACTIVE"
    LOCKED = "LOCKED"


class OverrideEffect(str, Enum):
    ALLOW = "ALLOW"
    DENY = "DENY"

