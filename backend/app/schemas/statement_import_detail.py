from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict
from app.core.enums import Direction, DuplicateStatus, ImportStatus, TransactionStatus
from app.schemas.bank_statement_import import BankStatementImportResponse


class ImportDetailCompany(BaseModel):
    id: int
    name: str


class ImportDetailBankAccount(BaseModel):
    id: int
    bank_name: str
    account_name: str
    account_number: Optional[str] = None
    masked_account_number: str
    currency: str


class ImportDetailChartAccount(BaseModel):
    id: int
    account_code: str
    account_name: str
    account_type: str


class ImportDetailSummary(BaseModel):
    total_transactions: int
    credit_count: int
    debit_count: int
    auto_classified: int
    needs_review: int
    possible_duplicates: int
    classification_rate: float


class ImportDetailReconciliation(BaseModel):
    opening_balance: Optional[str] = None
    total_credit: str
    total_debit: str
    calculated_closing_balance: Optional[str] = None
    statement_closing_balance: Optional[str] = None
    difference: str
    running_balance_rows_checked: int
    running_balance_rows_matched: int
    is_reconciled: bool


class ImportDetailConfidence(BaseModel):
    high_confidence: int
    medium_confidence: int
    low_confidence: int


class ImportDetailTopCategory(BaseModel):
    name: str
    transaction_count: int
    amount: str
    percentage: float


class ImportDetailHistoryItem(BaseModel):
    timestamp: str
    time: str
    event: str
    message: str


class ImportDetailReviewItem(BaseModel):
    review_id: Optional[int] = None
    transaction_id: int
    transaction_date: str
    original_description: str
    amount: str
    direction: str
    suggested_classification: Optional[str] = None
    confidence: Optional[float] = None
    confidence_track: Optional[float] = None
    confidence_color: Optional[str] = None
    question: Optional[str] = None
    review_reason: Optional[str] = None


class StatementImportFullDetailResponse(BaseModel):
    import_: BankStatementImportResponse
    company: ImportDetailCompany
    bank_account: ImportDetailBankAccount
    chart_account: Optional[ImportDetailChartAccount] = None
    summary: ImportDetailSummary
    reconciliation: ImportDetailReconciliation
    classification: ImportDetailConfidence
    top_categories: List[ImportDetailTopCategory] = []
    processing_history: List[ImportDetailHistoryItem] = []
    review_preview: List[ImportDetailReviewItem] = []
    uploaded_by_name: Optional[str] = None
    file_size_bytes: Optional[int] = None
    file_size_formatted: Optional[str] = None
    file_hash: Optional[str] = None


class EnrichedLedgerTransactionItem(BaseModel):
    id: int
    statement_import_id: Optional[int] = None
    transaction_date: str
    original_description: str
    transaction_reference: Optional[str] = None
    cheque_number: Optional[str] = None
    transaction_type: Optional[str] = None
    debit_amount: str
    credit_amount: str
    amount: str
    direction: str
    balance: Optional[str] = None
    currency: str
    merchant_name: Optional[str] = None
    classification: Optional[str] = None
    confidence: Optional[float] = None
    confidence_color: Optional[str] = None
    processing_status: str
    duplicate_status: str
    review_id: Optional[int] = None


class PaginatedLedgerTransactionsResponse(BaseModel):
    items: List[EnrichedLedgerTransactionItem]
    page: int
    page_size: int
    total: int
    pages: int
