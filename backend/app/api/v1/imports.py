from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.bank_statement_import import BankStatementImport
from app.models.bank_transaction import BankTransaction
from app.schemas.bank_statement_import import (
    AccountDetectionResponse,
    BankStatementImportResponse,
    StatementUploadResponse,
)
from app.services.statement_import_service import StatementImportService

from app.models.user import User
from app.api.deps import require_company_module, get_current_user, get_current_company_id

router = APIRouter(prefix="/statement-imports", tags=["Statement Imports"])


@router.post(
    "/detect-account",
    response_model=AccountDetectionResponse,
    summary="Auto-detect target bank account from statement file",
    dependencies=[Depends(require_company_module("upload_statement"))],
)
def detect_bank_account(
    company_id: int = Form(..., description="Target Legal Entity / Company ID"),
    file_password: Optional[str] = Form(None, description="In-memory password if PDF statement is encrypted"),
    file: UploadFile = File(..., description="Statement file (.pdf, .xlsx, .xls, .csv, .txt, .jpg, .jpeg, .png, .json)"),
    db: Session = Depends(get_db),
):
    """
    Parse an uploaded statement file to extract account identifiers and automatically
    match registered bank accounts for the specified company.
    """
    return StatementImportService.detect_bank_account_from_statement(
        db=db,
        company_id=company_id,
        file=file,
        file_password=file_password,
    )


@router.post(
    "/upload",
    response_model=StatementUploadResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and process bank statement",
    dependencies=[Depends(require_company_module("upload_statement"))],
)
def upload_statement(
    company_id: int = Form(..., description="Target Legal Entity / Company ID"),
    bank_account_id: Optional[int] = Form(None, description="Target Bank Account ID (optional if auto-detected)"),
    confirm_mismatch: bool = Form(False, description="Confirm manual override if detected account mismatches selected account"),
    statement_start_date: Optional[date] = Form(None, description="Optional custom statement start date"),
    statement_end_date: Optional[date] = Form(None, description="Optional custom statement end date"),
    check_duplicates: bool = Form(True, description="Enable duplicate fingerprint check"),
    validate_running_balance: bool = Form(True, description="Enable running balance reconciliation check"),
    start_classification: bool = Form(True, description="Flag indicating if classification pipeline should begin"),
    file_password: Optional[str] = Form(None, description="In-memory password if PDF statement is encrypted"),
    file: UploadFile = File(..., description="Statement file (.pdf, .xlsx, .xls, .csv, .txt, .jpg, .jpeg, .png, .json)"),
    db: Session = Depends(get_db),
):
    """
    Upload a bank statement file, validate account association, extract transactions,
    compute fingerprints, verify balance reconciliation, and persist raw immutable transaction rows.
    """
    result = StatementImportService.upload_and_process_statement(
        db=db,
        company_id=company_id,
        bank_account_id=bank_account_id,
        confirm_mismatch=confirm_mismatch,
        file=file,
        statement_start_date=statement_start_date,
        statement_end_date=statement_end_date,
        check_duplicates=check_duplicates,
        validate_running_balance=validate_running_balance,
        start_classification=start_classification,
        file_password=file_password,
        user_id=None,
    )
    return result


@router.get(
    "",
    response_model=List[BankStatementImportResponse],
    summary="List statement imports",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def list_imports(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    bank_account_id: Optional[int] = Query(None, description="Filter by bank account ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    user: User = Depends(get_current_user),
    active_cid: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    effective_cid = company_id or active_cid
    if not effective_cid and not user.is_super_admin:
        effective_cid = user.company_id

    if not effective_cid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active company context is required to list statement imports.",
        )

    query = select(BankStatementImport).where(BankStatementImport.company_id == effective_cid)
    if bank_account_id is not None:
        query = query.where(BankStatementImport.bank_account_id == bank_account_id)
    query = query.order_by(BankStatementImport.created_at.desc()).offset(skip).limit(limit)
    imports = list(db.scalars(query).all())

    # Enrich computed fields
    for imp in imports:
        imp.status = imp.import_status.value
        if imp.statement_start_date and imp.statement_end_date:
            imp.period = f"{imp.statement_start_date.strftime('%B %Y')}"
        elif imp.statement_start_date:
            imp.period = imp.statement_start_date.strftime('%B %Y')
        else:
            imp.period = imp.uploaded_at.strftime('%B %Y')

    return imports


@router.get(
    "/{id}/detail",
    summary="Get comprehensive statement import detail with analytics and reconciliation",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def get_import_detail(
    id: int,
    db: Session = Depends(get_db),
):
    from app.services.statement_import_detail_service import StatementImportDetailService
    return StatementImportDetailService.get_statement_import_detail(db=db, import_id=id)


@router.get(
    "/{id}/file",
    summary="Securely view or download the uploaded statement file",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def download_statement_file(
    id: int,
    download: bool = Query(False, description="Set true to download as attachment"),
    db: Session = Depends(get_db),
):
    import os
    from fastapi.responses import FileResponse
    from app.core.config import settings

    stmt = db.get(BankStatementImport, id)
    if not stmt:
        raise EntityNotFoundException("BankStatementImport", id)

    folder_path = os.path.join(settings.UPLOAD_DIR, f"company_{stmt.company_id}", f"bank_{stmt.bank_account_id}")
    if not os.path.exists(folder_path):
        raise EntityNotFoundException("StatementFile", id)

    files = [f for f in os.listdir(folder_path) if f.endswith(stmt.file_name) or stmt.file_name in f]
    if not files:
        raise EntityNotFoundException("StatementFile", id)

    disk_path = os.path.join(folder_path, files[0])
    if not os.path.exists(disk_path):
        raise EntityNotFoundException("StatementFile", id)

    media_types = {
        "pdf": "application/pdf",
        "csv": "text/csv",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xls": "application/vnd.ms-excel",
        "txt": "text/plain",
    }
    media_type = media_types.get(stmt.file_type.lower(), "application/octet-stream")

    return FileResponse(
        path=disk_path,
        media_type=media_type,
        filename=stmt.file_name if download else None,
        content_disposition_type="attachment" if download else "inline",
    )


@router.get(
    "/{id}/transactions/export",
    summary="Export statement transactions as CSV",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def export_statement_transactions_csv(
    id: int,
    db: Session = Depends(get_db),
):
    import io
    import csv
    from fastapi.responses import Response

    stmt = db.get(BankStatementImport, id)
    if not stmt:
        raise EntityNotFoundException("BankStatementImport", id)

    transactions = list(
        db.scalars(
            select(BankTransaction)
            .where(BankTransaction.statement_import_id == id)
            .order_by(BankTransaction.transaction_date.asc(), BankTransaction.id.asc())
        ).all()
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Date", "Description", "Reference", "Debit", "Credit", "Amount", "Direction", "Balance", "Currency", "Status"
    ])

    for t in transactions:
        writer.writerow([
            t.transaction_date.isoformat(),
            t.original_description,
            t.transaction_reference or "",
            f"{t.debit_amount:.2f}",
            f"{t.credit_amount:.2f}",
            f"{t.amount:.2f}",
            t.direction.value,
            f"{t.balance:.2f}" if t.balance is not None else "",
            t.currency,
            t.processing_status.value,
        ])

    csv_data = output.getvalue()
    export_filename = f"{stmt.file_name.rsplit('.', 1)[0]}_transactions.csv"

    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{export_filename}"'},
    )


@router.get(
    "/{id}",
    response_model=BankStatementImportResponse,
    summary="Get statement import by ID",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def get_import(
    id: int,
    db: Session = Depends(get_db),
):
    stmt = db.get(BankStatementImport, id)
    if not stmt:
        raise EntityNotFoundException("BankStatementImport", id)
    stmt.status = stmt.import_status.value
    if stmt.statement_start_date:
        stmt.period = stmt.statement_start_date.strftime('%B %Y')
    else:
        stmt.period = stmt.uploaded_at.strftime('%B %Y')
    return stmt


@router.post(
    "/{id}/classify",
    summary="Execute classification pipeline for all transactions in an import",
    dependencies=[Depends(require_company_module("statement_imports"))],
)
def classify_import_transactions(
    id: int,
    db: Session = Depends(get_db),
):
    from app.services.classification_pipeline import ClassificationPipeline
    stmt = db.get(BankStatementImport, id)
    if not stmt:
        raise EntityNotFoundException("BankStatementImport", id)
    return ClassificationPipeline.classify_import_transactions(db=db, statement_import_id=id)
