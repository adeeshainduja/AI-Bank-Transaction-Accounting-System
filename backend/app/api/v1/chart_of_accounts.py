import csv
import io
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, status, UploadFile, File, Form, Response, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import select
import openpyxl

from app.core.database import get_db
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
    DuplicateResourceException,
)
from app.core.enums import AccountType, COAStatus
from app.models.company import Company
from app.models.user import User
from app.models.chart_of_account import ChartOfAccount
from app.schemas.chart_of_account import (
    ChartOfAccountCreate,
    ChartOfAccountUpdate,
    ChartOfAccountResponse,
)
from app.services.audit_service import AuditService
from app.api.deps import require_company_module, require_permission, get_current_user, get_current_company_id, verify_company_access

router = APIRouter(
    prefix="/chart-of-accounts",
    tags=["Chart of Accounts"],
    dependencies=[Depends(require_company_module("chart_of_accounts"))],
)


@router.get("/template", summary="Download Chart of Accounts CSV template")
def download_coa_template():
    csv_content = (
        "account_code,account_name,account_type,parent_account_code,normal_balance,description,status\n"
        "1000,Current Assets,ASSET,,DEBIT,Operational assets,ACTIVE\n"
        "1010,Operating Bank Account,ASSET,1000,DEBIT,Primary commercial bank account,ACTIVE\n"
        "1200,Accounts Receivable,ASSET,1000,DEBIT,Customer trade receivables,ACTIVE\n"
        "2000,Current Liabilities,LIABILITY,,CREDIT,Short-term financial obligations,ACTIVE\n"
        "2100,Accounts Payable,LIABILITY,2000,CREDIT,Vendor trade payables,ACTIVE\n"
        "3000,Share Capital,EQUITY,,CREDIT,Owner / shareholder capital,ACTIVE\n"
        "4000,Sales Revenue,INCOME,,CREDIT,Primary operating income,ACTIVE\n"
        "6000,Operating Expenses,EXPENSE,,DEBIT,General & administrative expenses,ACTIVE\n"
        "6100,Bank & Processing Fees,EXPENSE,6000,DEBIT,Bank transaction charges,ACTIVE\n"
    )
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=chart_of_accounts_template.csv"},
    )


@router.post("/import", summary="Import chart of accounts from CSV or Excel file")
def import_chart_of_accounts(
    company_id: int = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(require_permission("coa.create")),
    db: Session = Depends(get_db),
):
    # 1. Verify company exists
    company = db.get(Company, company_id)
    if not company:
        raise EntityNotFoundException("Company", company_id)

    # 2. Check file extension
    filename = file.filename or ""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ("csv", "xlsx", "xls"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Please upload a .csv, .xlsx, or .xls file.",
        )

    # Read file content
    contents = file.file.read()
    if not contents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file is empty.",
        )

    # Parse rows: List[Dict[str, str]]
    raw_rows = []
    if ext == "csv":
        try:
            text = contents.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = contents.decode("latin-1")
        reader = csv.reader(io.StringIO(text))
        rows_list = [r for r in reader if any(cell.strip() for cell in r)]
        if not rows_list:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No data rows found in CSV.")

        header = [c.strip().lower().replace(" ", "_").replace("-", "_") for c in rows_list[0]]
        for row_idx, r in enumerate(rows_list[1:], start=2):
            row_dict = {}
            for col_idx, col_name in enumerate(header):
                row_dict[col_name] = r[col_idx].strip() if col_idx < len(r) else ""
            row_dict["_row_number"] = row_idx
            raw_rows.append(row_dict)
    else:
        try:
            wb = openpyxl.load_workbook(io.BytesIO(contents), data_only=True)
            sheet = wb.active
            if not sheet:
                raise Exception("No active sheet")
            all_excel_rows = []
            for r in sheet.iter_rows(values_only=True):
                r_vals = [str(c).strip() if c is not None else "" for c in r]
                if any(r_vals):
                    all_excel_rows.append(r_vals)
            if not all_excel_rows:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No data found in Excel sheet.")
            header = [c.strip().lower().replace(" ", "_").replace("-", "_") for c in all_excel_rows[0]]
            for row_idx, r in enumerate(all_excel_rows[1:], start=2):
                row_dict = {}
                for col_idx, col_name in enumerate(header):
                    row_dict[col_name] = r[col_idx] if col_idx < len(r) else ""
                row_dict["_row_number"] = row_idx
                raw_rows.append(row_dict)
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Failed to parse Excel file: {str(e)}",
            )

    def get_val(row, *aliases):
        for a in aliases:
            if a in row and row[a]:
                return row[a]
        return ""

    existing_accounts = db.scalars(
        select(ChartOfAccount).where(ChartOfAccount.company_id == company_id)
    ).all()
    code_to_account = {a.account_code: a for a in existing_accounts}

    total_rows = len(raw_rows)
    imported = 0
    skipped = 0
    errors = []
    created_in_batch = []
    seen_in_file = set()

    # Pass 1: Validate and create accounts
    for r in raw_rows:
        row_num = r.get("_row_number", 0)
        code = get_val(r, "account_code", "code", "acc_code")
        name = get_val(r, "account_name", "name", "title", "account_title")
        raw_type = get_val(r, "account_type", "type").upper()
        parent_code = get_val(r, "parent_account_code", "parent_code", "parent")
        normal_bal = get_val(r, "normal_balance", "normal").upper()
        desc = get_val(r, "description", "desc")
        raw_status = get_val(r, "status", "state").upper()

        if not code or not name:
            errors.append({"row": row_num, "account_code": code or "—", "reason": "Account code and name are required"})
            continue

        if code in seen_in_file:
            errors.append({"row": row_num, "account_code": code, "reason": f"Duplicate account code '{code}' in import file"})
            continue
        seen_in_file.add(code)

        if code in code_to_account:
            skipped += 1
            errors.append({"row": row_num, "account_code": code, "reason": f"Account code '{code}' already exists in company (skipped)"})
            continue

        try:
            account_type = AccountType(raw_type)
        except ValueError:
            errors.append({"row": row_num, "account_code": code, "reason": f"Invalid account type '{raw_type}'. Expected ASSET, LIABILITY, EQUITY, INCOME, or EXPENSE"})
            continue

        if normal_bal not in ("DEBIT", "CREDIT"):
            normal_bal = "DEBIT" if account_type in (AccountType.ASSET, AccountType.EXPENSE) else "CREDIT"

        try:
            coa_status = COAStatus(raw_status) if raw_status else COAStatus.ACTIVE
        except ValueError:
            coa_status = COAStatus.ACTIVE

        new_acc = ChartOfAccount(
            company_id=company_id,
            account_code=code,
            account_name=name,
            account_type=account_type,
            parent_account_id=None,
            normal_balance=normal_bal,
            description=desc or None,
            is_active=(coa_status == COAStatus.ACTIVE),
            status=coa_status,
        )
        db.add(new_acc)
        created_in_batch.append((new_acc, parent_code, row_num))

    db.commit()

    for acc, parent_code, row_num in created_in_batch:
        db.refresh(acc)
        code_to_account[acc.account_code] = acc
        imported += 1

    # Pass 2: Resolve parent account codes
    parent_updates = 0
    for acc, parent_code, row_num in created_in_batch:
        if parent_code:
            parent_acc = code_to_account.get(parent_code)
            if parent_acc:
                if parent_acc.id != acc.id:
                    acc.parent_account_id = parent_acc.id
                    db.add(acc)
                    parent_updates += 1
            else:
                errors.append({
                    "row": row_num,
                    "account_code": acc.account_code,
                    "reason": f"Account created, but parent code '{parent_code}' was not found"
                })

    if parent_updates > 0:
        db.commit()

    AuditService.log_event(
        db=db,
        company_id=company_id,
        entity_type="ChartOfAccount",
        entity_id=company_id,
        action="IMPORT",
        new_value={"total_rows": total_rows, "imported": imported, "skipped": skipped, "failed": len(errors)},
    )

    return {
        "total_rows": total_rows,
        "imported": imported,
        "skipped": skipped,
        "failed": len(errors),
        "errors": errors,
    }


@router.post("", response_model=ChartOfAccountResponse, status_code=status.HTTP_201_CREATED, summary="Create chart of accounts entry")
def create_chart_of_account(
    account_in: ChartOfAccountCreate,
    current_user: User = Depends(require_permission("coa.create")),
    db: Session = Depends(get_db),
):
    # Verify company exists
    company = db.get(Company, account_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", account_in.company_id)

    # Check duplicate account_code per company
    existing = db.scalar(
        select(ChartOfAccount).where(
            ChartOfAccount.company_id == account_in.company_id,
            ChartOfAccount.account_code == account_in.account_code,
        )
    )
    if existing:
        raise DuplicateResourceException(
            f"Account code '{account_in.account_code}' already exists for company ID {account_in.company_id}"
        )

    # Validate parent_account if supplied
    if account_in.parent_account_id is not None:
        parent = db.get(ChartOfAccount, account_in.parent_account_id)
        if not parent:
            raise EntityNotFoundException("Parent ChartOfAccount", account_in.parent_account_id)
        if parent.company_id != account_in.company_id:
            raise CrossCompanyViolationException("Parent account must belong to the same company")

    account = ChartOfAccount(**account_in.model_dump())
    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="CREATE",
        new_value=account_in.model_dump(mode="json"),
    )
    return account


@router.get("", response_model=List[ChartOfAccountResponse], summary="List chart of accounts")
def list_chart_of_accounts(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    account_type: Optional[AccountType] = Query(None, description="Filter by account type"),
    status: Optional[COAStatus] = Query(None, description="Filter by status"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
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
            detail="Active company context is required to list chart of accounts.",
        )

    if not verify_company_access(db, user, effective_cid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this company.",
        )

    query = select(ChartOfAccount).where(ChartOfAccount.company_id == effective_cid)
    if account_type is not None:
        query = query.where(ChartOfAccount.account_type == account_type)
    if status is not None:
        query = query.where(ChartOfAccount.status == status)
    if is_active is not None:
        query = query.where(ChartOfAccount.is_active == is_active)

    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=ChartOfAccountResponse, summary="Get chart of accounts entry by ID")
def get_chart_of_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)
    return account


@router.put("/{id}", response_model=ChartOfAccountResponse, summary="Update chart of accounts entry")
def update_chart_of_account(
    id: int,
    account_in: ChartOfAccountUpdate,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)

    update_data = account_in.model_dump(exclude_unset=True)

    # Validate parent if updated
    if "parent_account_id" in update_data and update_data["parent_account_id"] is not None:
        if update_data["parent_account_id"] == account.id:
            raise CrossCompanyViolationException("An account cannot be its own parent")
        parent = db.get(ChartOfAccount, update_data["parent_account_id"])
        if not parent:
            raise EntityNotFoundException("Parent ChartOfAccount", update_data["parent_account_id"])
        if parent.company_id != account.company_id:
            raise CrossCompanyViolationException("Parent account must belong to the same company")

        # Circular hierarchy check
        curr_parent_id = update_data["parent_account_id"]
        visited = {account.id}
        while curr_parent_id:
            if curr_parent_id in visited:
                raise CrossCompanyViolationException("Circular parent hierarchy detected")
            visited.add(curr_parent_id)
            anc = db.get(ChartOfAccount, curr_parent_id)
            curr_parent_id = anc.parent_account_id if anc else None

    old_data = {k: getattr(account, k) for k in update_data.keys() if hasattr(account, k)}

    for key, value in update_data.items():
        setattr(account, key, value)

    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="UPDATE",
        old_value=old_data,
        new_value=update_data,
    )
    return account


@router.patch("/{id}/deactivate", response_model=ChartOfAccountResponse, summary="Deactivate chart of accounts entry")
def deactivate_chart_of_account(
    id: int,
    db: Session = Depends(get_db),
):
    account = db.get(ChartOfAccount, id)
    if not account:
        raise EntityNotFoundException("ChartOfAccount", id)

    account.is_active = False
    account.status = COAStatus.INACTIVE
    db.add(account)
    db.commit()
    db.refresh(account)

    AuditService.log_event(
        db=db,
        company_id=account.company_id,
        entity_type="ChartOfAccount",
        entity_id=account.id,
        action="DEACTIVATE",
        new_value={"is_active": False, "status": COAStatus.INACTIVE.value},
    )
    return account


coa_router = APIRouter(
    prefix="/coa",
    tags=["Chart of Accounts Alias"],
    dependencies=[Depends(require_company_module("chart_of_accounts"))],
)


@coa_router.get("", response_model=List[ChartOfAccountResponse], summary="List chart of accounts (alias)")
def list_coa_alias(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    account_type: Optional[AccountType] = Query(None, description="Filter by account type"),
    status: Optional[COAStatus] = Query(None, description="Filter by status"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    return list_chart_of_accounts(
        company_id=company_id,
        account_type=account_type,
        status=status,
        is_active=is_active,
        skip=skip,
        limit=limit,
        db=db,
    )
