from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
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
    reconciliation_passed: bool = True
    reconciliation_error: Optional[str] = None
    start_classification: bool = True
    summary: Optional[StatementUploadSummary] = None
