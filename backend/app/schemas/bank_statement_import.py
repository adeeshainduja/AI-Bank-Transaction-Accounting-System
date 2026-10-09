from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_serializer
from app.core.enums import ImportStatus


class BankStatementImportBase(BaseModel):
    company_id: int
    bank_account_id: int
    file_name: str = Field(..., max_length=255)
    file_type: str = Field(..., max_length=50)
    statement_account_number: Optional[str] = Field(None, max_length=100)
    statement_start_date: Optional[date] = None
    statement_end_date: Optional[date] = None
    opening_balance: Optional[Decimal] = None
    opening_balance_source: Optional[str] = Field(None, max_length=50)
    closing_balance: Optional[Decimal] = None


class BankStatementImportCreate(BankStatementImportBase):
    pass


class BankStatementImportResponse(BankStatementImportBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    total_debit: Decimal
    total_credit: Decimal
    transaction_count: int
    import_status: ImportStatus
    status: Optional[str] = None
    period: Optional[str] = None
    needs_review: int = 0
    uploaded_by: Optional[int] = None
    uploaded_at: datetime
    processed_at: Optional[datetime] = None
    reconciled_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    @field_serializer("uploaded_at", "processed_at", "reconciled_at", "created_at", "updated_at", mode="plain", check_fields=False)
    def serialize_utc_datetime(self, v: Optional[datetime]) -> Optional[str]:
        if v is None:
            return None
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        else:
            v = v.astimezone(timezone.utc)
        return v.strftime("%Y-%m-%dT%H:%M:%SZ")


class StatementUploadSummary(BaseModel):
    transaction_count: int
    opening_balance: Optional[str] = None
    closing_balance: Optional[str] = None
    total_debit: str
    total_credit: str
    possible_duplicates: int = 0
    needs_review: int = 0


class StatementUploadResponse(BaseModel):
    success: bool
    import_id: int
    id: Optional[int] = None
    status: Optional[str] = None
    import_status: str
    message: Optional[str] = None
    company_id: int
    bank_account_id: int
    file_name: str
    file_type: str
    transaction_count: int
    total_debit: Decimal
    total_credit: Decimal
    opening_balance: Optional[Decimal] = None
    closing_balance: Optional[Decimal] = None
    statement_start_date: Optional[date] = None
    statement_end_date: Optional[date] = None
    possible_duplicates_count: int = 0
    duplicate_import_warning: Optional[str] = None
    reconciliation_passed: bool = True
    reconciliation_error: Optional[str] = None
    start_classification: bool = True
    summary: Optional[StatementUploadSummary] = None
    is_exact_duplicate: bool = False
    duplicate_case: Optional[str] = None
    existing_import_id: Optional[int] = None
    existing_batch: Optional[str] = None
    existing_period: Optional[str] = None
    existing_tx_count: Optional[int] = None
    existing_uploaded_at: Optional[str] = None
    already_imported_count: int = 0
    new_transactions_count: int = 0
    account_number_mismatch: bool = False


class DetectedAccountInfo(BaseModel):
    id: int
    bank_name: str
    account_name: str
    masked_account_number: str
    currency: str
    coa_name: Optional[str] = None
    coa_code: Optional[str] = None
    current_balance: Optional[str] = None


class CandidateAccountInfo(BaseModel):
    id: int
    bank_name: str
    account_name: str
    masked_account_number: str
    currency: str


class AccountDetectionResponse(BaseModel):
    success: bool
    statement_account_number: Optional[str] = None
    statement_start_date: Optional[str] = None
    statement_end_date: Optional[str] = None
    matched: bool
    confidence: str  # HIGH, MEDIUM, UNKNOWN
    status: str      # MATCHED, AMBIGUOUS, NOT_FOUND
    message: str
    matched_account_id: Optional[int] = None
    matched_account: Optional[DetectedAccountInfo] = None
    candidates: List[CandidateAccountInfo] = []
