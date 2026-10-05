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
    uploaded_by: Optional[int] = None
    uploaded_at: datetime
    processed_at: Optional[datetime] = None
    reconciled_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
