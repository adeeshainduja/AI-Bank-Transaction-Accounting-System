import csv
import io
import re
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status, UploadFile, File, Form, HTTPException, Response
from sqlalchemy.orm import Session
from sqlalchemy import select, func, case, or_
from app.core.database import get_db
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
)
from app.core.enums import ContactType, Direction
from app.models.company import Company
from app.models.contact import Contact
from app.models.chart_of_account import ChartOfAccount
from app.models.bank_transaction import BankTransaction
from app.models.transaction_classification import TransactionClassification
from app.models.transaction_rule import TransactionRule
from app.models.transaction_account_mapping import TransactionAccountMapping
from app.models.user import User
from app.schemas.contact import (
    ContactCreate,
    ContactUpdate,
    ContactResponse,
    ContactSummaryResponse,
    ContactImportResponse,
    ContactImportError,
)
from app.services.audit_service import AuditService
from app.services.permission_service import PermissionService
from app.services.module_access_service import ModuleAccessService

from app.api.deps import require_company_module, get_current_user, verify_company_access

router = APIRouter(
    prefix="/contacts",
    tags=["Contacts"],
    dependencies=[Depends(require_company_module("contacts_merchants"))],
)


def enrich_contacts(db: Session, contacts: list[Contact], company_id: int) -> list[ContactResponse]:
    """
    Enrich contact records with:
    - Canonical default COA code and name (from ChartOfAccount)
    - Matched patterns (from TransactionRule and TransactionAccountMapping)
    - Authoritative transaction counts, total inflow (Decimal), total outflow (Decimal), and last seen date
    - Related classification rules count
    """
    if not contacts:
        return []

    # 1. COA resolution (ensure active and belongs to company_id)
    coa_ids = {c.default_account_id for c in contacts if c.default_account_id is not None}
    coa_map = {}
    if coa_ids:
        coas = db.scalars(
            select(ChartOfAccount).where(
                ChartOfAccount.id.in_(coa_ids),
                ChartOfAccount.company_id == company_id,
                ChartOfAccount.is_active.is_(True),
            )
        ).all()
        coa_map = {a.id: a for a in coas}

    # 2. Rules & Mappings for patterns and rules_count
    rules = db.scalars(
        select(TransactionRule).where(
            TransactionRule.company_id == company_id,
            TransactionRule.is_active.is_(True),
        )
    ).all()

    mappings = db.scalars(
        select(TransactionAccountMapping).where(
            TransactionAccountMapping.company_id == company_id,
        )
    ).all()

    rules_by_cid = {}
    rules_by_merchant = {}
    for r in rules:
        if r.counterparty_id:
            rules_by_cid.setdefault(r.counterparty_id, []).append(r)
        if r.merchant_name:
            rules_by_merchant.setdefault(r.merchant_name.strip().lower(), []).append(r)

    mappings_by_merchant = {}
    for m in mappings:
        if m.normalized_merchant:
            mappings_by_merchant.setdefault(m.normalized_merchant.strip().lower(), []).append(m)

    # 3. Transaction Aggregates
    # Group transactions by tc.counterparty_id (where counterparty_id is set)
    by_counterparty = db.execute(
        select(
            TransactionClassification.counterparty_id,
            func.count(BankTransaction.id).label("cnt"),
            func.coalesce(
                func.sum(
                    case(
                        (BankTransaction.direction == Direction.IN, BankTransaction.amount),
                        else_=Decimal("0.00"),
                    )
                ),
                Decimal("0.00"),
            ).label("inflow"),
            func.coalesce(
                func.sum(
                    case(
                        (BankTransaction.direction == Direction.OUT, BankTransaction.amount),
                        else_=Decimal("0.00"),
                    )
                ),
                Decimal("0.00"),
            ).label("outflow"),
            func.max(BankTransaction.transaction_date).label("last_seen"),
        )
        .join(TransactionClassification, TransactionClassification.bank_transaction_id == BankTransaction.id)
        .where(
            BankTransaction.company_id == company_id,
            TransactionClassification.counterparty_id.is_not(None),
        )
        .group_by(TransactionClassification.counterparty_id)
    ).all()

    # Group transactions by lower(tc.merchant_name) where counterparty_id is null
    by_merchant = db.execute(
        select(
            func.lower(TransactionClassification.merchant_name).label("merchant_lower"),
            func.count(BankTransaction.id).label("cnt"),
            func.coalesce(
                func.sum(
                    case(
                        (BankTransaction.direction == Direction.IN, BankTransaction.amount),
                        else_=Decimal("0.00"),
                    )
                ),
                Decimal("0.00"),
            ).label("inflow"),
            func.coalesce(
                func.sum(
                    case(
                        (BankTransaction.direction == Direction.OUT, BankTransaction.amount),
                        else_=Decimal("0.00"),
                    )
                ),
                Decimal("0.00"),
            ).label("outflow"),
            func.max(BankTransaction.transaction_date).label("last_seen"),
        )
        .join(TransactionClassification, TransactionClassification.bank_transaction_id == BankTransaction.id)
        .where(
            BankTransaction.company_id == company_id,
            TransactionClassification.counterparty_id.is_(None),
            TransactionClassification.merchant_name.is_not(None),
        )
        .group_by(func.lower(TransactionClassification.merchant_name))
    ).all()

    cid_stats = {
        row.counterparty_id: {
            "cnt": int(row.cnt or 0),
            "inflow": Decimal(str(row.inflow or Decimal("0.00"))),
            "outflow": Decimal(str(row.outflow or Decimal("0.00"))),
            "last_seen": row.last_seen,
        }
        for row in by_counterparty
    }

    merchant_stats = {
        row.merchant_lower: {
            "cnt": int(row.cnt or 0),
            "inflow": Decimal(str(row.inflow or Decimal("0.00"))),
            "outflow": Decimal(str(row.outflow or Decimal("0.00"))),
            "last_seen": row.last_seen,
        }
        for row in by_merchant
    }

    enriched = []
    for c in contacts:
        name_lower = c.name.strip().lower()

        # COA
        coa = coa_map.get(c.default_account_id)
        coa_code = coa.account_code if coa else None
        coa_name = coa.account_name if coa else None

        # Rules
        matched_rules = list(rules_by_cid.get(c.id, []))
        seen_rule_ids = {r.id for r in matched_rules}
        for r in rules_by_merchant.get(name_lower, []):
            if r.id not in seen_rule_ids:
                matched_rules.append(r)
                seen_rule_ids.add(r.id)

        rules_count = len(matched_rules)

        # Patterns
        patterns = []
        for r in matched_rules:
            if r.match_pattern and r.match_pattern.strip():
                patterns.append(r.match_pattern.strip())
        for m in mappings_by_merchant.get(name_lower, []):
            pat = (m.transaction_pattern or m.normalized_merchant or "").strip()
            if pat:
                patterns.append(pat)
        matched_patterns = list(dict.fromkeys(patterns))

        # Transactions
        s1 = cid_stats.get(c.id, {"cnt": 0, "inflow": Decimal("0.00"), "outflow": Decimal("0.00"), "last_seen": None})
        s2 = merchant_stats.get(name_lower, {"cnt": 0, "inflow": Decimal("0.00"), "outflow": Decimal("0.00"), "last_seen": None})

        tx_cnt = s1["cnt"] + s2["cnt"]
        inflow = s1["inflow"] + s2["inflow"]
        outflow = s1["outflow"] + s2["outflow"]
        dates = [d for d in (s1["last_seen"], s2["last_seen"]) if d is not None]
        last_seen_str = max(dates).strftime("%Y-%m-%d") if dates else None

        enriched.append(
            ContactResponse(
                id=c.id,
                company_id=c.company_id,
                name=c.name,
                type=c.type,
                email=c.email,
                phone=c.phone,
                tax_number=c.tax_number,
                default_account_id=c.default_account_id,
                default_account_code=coa_code,
                default_account_name=coa_name,
                matched_patterns=matched_patterns,
                transactions_count=tx_cnt,
                total_inflow=inflow,
                total_outflow=outflow,
                last_seen=last_seen_str,
                rules_count=rules_count,
                is_active=c.is_active,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
        )

    return enriched


@router.post("", response_model=ContactResponse, status_code=status.HTTP_201_CREATED, summary="Create contact")
def create_contact(
    contact_in: ContactCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Verify company exists
    company = db.get(Company, contact_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", contact_in.company_id)

    # Enforce company isolation
    if not verify_company_access(db, current_user, contact_in.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to create contacts for this company.",
        )

    # Duplicate contact prevention
    norm_name = contact_in.name.strip().lower()
    existing = db.scalar(
        select(Contact).where(
            Contact.company_id == contact_in.company_id,
            func.lower(Contact.name) == norm_name,
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Contact with name '{contact_in.name.strip()}' already exists for this company.",
        )

    # Validate default_account_id if specified (must belong to same company and be active)
    if contact_in.default_account_id is not None:
        coa = db.get(ChartOfAccount, contact_in.default_account_id)
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", contact_in.default_account_id)
        if coa.company_id != contact_in.company_id:
            raise CrossCompanyViolationException(
                f"Default Chart of Account {contact_in.default_account_id} does not belong to company {contact_in.company_id}"
            )
        if not coa.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Selected Chart of Account '{coa.account_code}' is inactive.",
            )

    contact = Contact(**contact_in.model_dump())
    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        user_id=current_user.id,
        entity_type="Contact",
        entity_id=contact.id,
        action="CONTACT_CREATED",
        new_value=contact_in.model_dump(),
    )
    return enrich_contacts(db, [contact], contact.company_id)[0]


@router.get("/summary", response_model=ContactSummaryResponse, summary="Get contacts summary metrics")
def get_contacts_summary(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    effective_cid = company_id or current_user.company_id
    if not effective_cid:
        if current_user.is_super_admin:
            first_c = db.scalar(select(Company.id).where(Company.is_active.is_(True)).order_by(Company.id.asc()))
            effective_cid = first_c or 1
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No active company context specified.",
            )

    if not verify_company_access(db, current_user, effective_cid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this company.",
        )

    contacts = db.scalars(select(Contact).where(Contact.company_id == effective_cid)).all()
    total = len(contacts)
    suppliers = sum(1 for c in contacts if c.type == ContactType.SUPPLIER)
    customers = sum(1 for c in contacts if c.type == ContactType.CUSTOMER)
    employees = sum(1 for c in contacts if c.type == ContactType.EMPLOYEE)
    directors = sum(1 for c in contacts if c.type == ContactType.DIRECTOR)

    active_coa_ids = set(
        db.scalars(
            select(ChartOfAccount.id).where(
                ChartOfAccount.company_id == effective_cid,
                ChartOfAccount.is_active.is_(True),
            )
        ).all()
    )
    unmapped = sum(1 for c in contacts if not c.default_account_id or c.default_account_id not in active_coa_ids)

    return ContactSummaryResponse(
        total=total,
        suppliers=suppliers,
        customers=customers,
        employees=employees,
        directors=directors,
        unmapped=unmapped,
    )


@router.get("", response_model=List[ContactResponse], summary="List contacts")
def list_contacts(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    type: Optional[ContactType] = Query(None, description="Filter by contact type"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    search: Optional[str] = Query(None, description="Search term for name, email, phone, or tax number"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    effective_cid = company_id or current_user.company_id
    if not effective_cid:
        if current_user.is_super_admin:
            first_c = db.scalar(select(Company.id).where(Company.is_active.is_(True)).order_by(Company.id.asc()))
            effective_cid = first_c or 1
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No active company context specified.",
            )

    if not verify_company_access(db, current_user, effective_cid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this company.",
        )

    query = select(Contact).where(Contact.company_id == effective_cid)
    if type is not None:
        query = query.where(Contact.type == type)
    if is_active is not None:
        query = query.where(Contact.is_active == is_active)
    if search:
        s = f"%{search.strip().lower()}%"
        query = query.where(
            or_(
                func.lower(Contact.name).like(s),
                func.lower(Contact.email).like(s),
                func.lower(Contact.phone).like(s),
                func.lower(Contact.tax_number).like(s),
            )
        )

    query = query.order_by(Contact.name.asc()).offset(skip).limit(limit)
    contacts = list(db.scalars(query).all())
    return enrich_contacts(db, contacts, effective_cid)


@router.get("/template", summary="Download Contacts CSV Template")
def download_contacts_template():
    csv_content = (
        "name,type,email,phone,tax_number,default_coa_code,status\n"
        "Acme Supplies Ltd,SUPPLIER,billing@acme.com,+1-555-0199,TX-98765,6000,ACTIVE\n"
        "Global Tech Corp,CUSTOMER,finance@globaltech.com,+1-555-0144,TX-12345,4000,ACTIVE\n"
        "John Doe,EMPLOYEE,john.doe@company.com,+1-555-0155,,6100,ACTIVE\n"
        "Jane Smith,DIRECTOR,jane.smith@company.com,+1-555-0166,,3200,ACTIVE\n"
    )
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=contacts_import_template.csv"},
    )


@router.post("/import", response_model=ContactImportResponse, status_code=status.HTTP_200_OK, summary="Import contacts from CSV/Excel")
async def import_contacts(
    company_id: int = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Verify company exists and is active
    company = db.get(Company, company_id)
    if not company:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Company with ID {company_id} not found.")
    if not company.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected company is inactive.")

    # Authorization checks
    if not current_user.is_super_admin:
        if current_user.company_id != company_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot import contacts for another company.",
            )
        if not ModuleAccessService.is_module_enabled_for_company(db, company_id, "contacts_merchants"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Module 'contacts_merchants' is not enabled for this company.",
            )

    has_perm = PermissionService.has_permission(
        db=db,
        user=current_user,
        company_id=company_id,
        permission_key="contacts.create",
    )
    if not has_perm:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Missing required permission 'contacts.create'.",
        )

    # File format validation
    filename = (file.filename or "").lower()
    if not (filename.endswith(".csv") or filename.endswith(".xlsx") or filename.endswith(".xls")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Please upload a .csv, .xlsx, or .xls file.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    raw_rows = []
    if filename.endswith(".csv"):
        decoded = None
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                decoded = file_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unable to decode CSV file. Please ensure it is UTF-8 encoded.",
            )

        reader = csv.reader(io.StringIO(decoded))
        all_csv_rows = [r for r in reader if any(field.strip() for field in r)]
        if not all_csv_rows:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No data rows found in CSV file.",
            )
        header = [c.strip().lower().replace(" ", "_").replace("-", "_") for c in all_csv_rows[0]]
        for row_idx, r in enumerate(all_csv_rows[1:], start=2):
            row_dict = {}
            for col_idx, col_name in enumerate(header):
                row_dict[col_name] = r[col_idx].strip() if col_idx < len(r) else ""
            row_dict["_row_number"] = row_idx
            raw_rows.append(row_dict)
    else:
        try:
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
            sheet = wb.active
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
                return str(row[a]).strip()
        return ""

    sample_first = raw_rows[0] if raw_rows else {}
    has_name_col = any(col in sample_first for col in ("name", "contact_name", "merchant_name"))
    if raw_rows and not has_name_col:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CSV header must include a 'name' column.",
        )

    # Pre-load company contacts to detect duplicates
    existing_contacts = db.scalars(
        select(Contact).where(Contact.company_id == company_id)
    ).all()
    existing_names = {c.name.strip().lower(): c for c in existing_contacts}

    # Pre-load COA accounts for company
    existing_coa = db.scalars(
        select(ChartOfAccount).where(ChartOfAccount.company_id == company_id)
    ).all()
    code_to_coa = {a.account_code.strip(): a for a in existing_coa}

    valid_types = {t.value: t for t in ContactType}
    type_aliases = {
        "VENDOR": ContactType.SUPPLIER,
        "PAYEE": ContactType.SUPPLIER,
        "SUPPLIERS": ContactType.SUPPLIER,
        "CLIENT": ContactType.CUSTOMER,
        "CUSTOMERS": ContactType.CUSTOMER,
        "STAFF": ContactType.EMPLOYEE,
        "EMPLOYEES": ContactType.EMPLOYEE,
        "DIRECTORS": ContactType.DIRECTOR,
        "OWNER": ContactType.DIRECTOR,
        "MERCHANT": ContactType.OTHER,
        "GATEWAY": ContactType.OTHER,
        "BANK": ContactType.OTHER,
    }

    email_regex = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

    total_rows = len(raw_rows)
    imported = 0
    skipped = 0
    failed = 0
    errors = []
    created_contacts = []
    seen_in_file = set()

    for r in raw_rows:
        row_num = r.get("_row_number", 0)
        name = get_val(r, "name", "contact_name", "merchant_name")
        raw_type = get_val(r, "type", "contact_type").upper()
        email = get_val(r, "email", "email_address")
        phone = get_val(r, "phone", "phone_number", "telephone")
        tax_number = get_val(r, "tax_number", "tax_id", "vat_number")
        raw_coa = get_val(r, "default_coa_code", "default_account_code", "coa_code", "account_code")
        raw_status = get_val(r, "status", "state", "is_active").upper()

        if not name:
            failed += 1
            errors.append(ContactImportError(row=row_num, name="", reason="Contact name is required"))
            continue

        name_lower = name.lower()

        # Duplicate check against DB and current file
        if name_lower in existing_names or name_lower in seen_in_file:
            skipped += 1
            errors.append(ContactImportError(row=row_num, name=name, reason=f"Contact '{name}' already exists in company (skipped)"))
            continue

        seen_in_file.add(name_lower)

        # Contact Type validation
        contact_type = ContactType.OTHER
        if raw_type:
            if raw_type in valid_types:
                contact_type = valid_types[raw_type]
            elif raw_type in type_aliases:
                contact_type = type_aliases[raw_type]
            else:
                failed += 1
                errors.append(ContactImportError(
                    row=row_num,
                    name=name,
                    reason=f"Invalid contact type '{raw_type}'. Supported: CUSTOMER, SUPPLIER, EMPLOYEE, DIRECTOR, OTHER",
                ))
                continue

        # Email validation
        if email and not email_regex.match(email):
            failed += 1
            errors.append(ContactImportError(row=row_num, name=name, reason=f"Invalid email format: '{email}'"))
            continue

        # Status validation
        is_active = True
        if raw_status:
            if raw_status in ("ACTIVE", "TRUE", "1"):
                is_active = True
            elif raw_status in ("INACTIVE", "FALSE", "0"):
                is_active = False
            else:
                failed += 1
                errors.append(ContactImportError(row=row_num, name=name, reason=f"Invalid status '{raw_status}'. Must be ACTIVE or INACTIVE"))
                continue

        # Default COA code validation
        default_account_id = None
        if raw_coa:
            if raw_coa in code_to_coa:
                default_account_id = code_to_coa[raw_coa].id
            else:
                failed += 1
                errors.append(ContactImportError(
                    row=row_num,
                    name=name,
                    reason=f"Chart of Account code '{raw_coa}' not found for this company",
                ))
                continue

        # Valid row -> Create contact
        contact = Contact(
            company_id=company_id,
            name=name,
            type=contact_type,
            email=email or None,
            phone=phone or None,
            tax_number=tax_number or None,
            default_account_id=default_account_id,
            is_active=is_active,
        )
        db.add(contact)
        created_contacts.append(contact)
        existing_names[name_lower] = contact
        imported += 1

    if created_contacts:
        db.commit()
        for c in created_contacts:
            db.refresh(c)
            AuditService.log_event(
                db=db,
                company_id=company_id,
                user_id=current_user.id,
                entity_type="Contact",
                entity_id=c.id,
                action="CONTACT_IMPORTED",
                new_value={
                    "name": c.name,
                    "type": c.type.value,
                    "email": c.email,
                    "phone": c.phone,
                    "tax_number": c.tax_number,
                    "default_account_id": c.default_account_id,
                    "is_active": c.is_active,
                },
            )

    return ContactImportResponse(
        total_rows=total_rows,
        imported=imported,
        skipped=skipped,
        failed=failed,
        errors=errors,
    )


@router.get("/{id}", response_model=ContactResponse, summary="Get contact by ID")
def get_contact(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    if not verify_company_access(db, current_user, contact.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this contact.",
        )

    return enrich_contacts(db, [contact], contact.company_id)[0]


@router.put("/{id}", response_model=ContactResponse, summary="Update contact")
def update_contact(
    id: int,
    contact_in: ContactUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    if not verify_company_access(db, current_user, contact.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this contact.",
        )

    update_data = contact_in.model_dump(exclude_unset=True)

    # Prevent duplicate contact name within the same company
    if "name" in update_data and update_data["name"]:
        norm_name = update_data["name"].strip().lower()
        existing = db.scalar(
            select(Contact).where(
                Contact.company_id == contact.company_id,
                Contact.id != contact.id,
                func.lower(Contact.name) == norm_name,
            )
        )
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Contact with name '{update_data['name'].strip()}' already exists for this company.",
            )

    # Validate default_account_id if changed
    if "default_account_id" in update_data and update_data["default_account_id"] is not None:
        coa = db.get(ChartOfAccount, update_data["default_account_id"])
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", update_data["default_account_id"])
        if coa.company_id != contact.company_id:
            raise CrossCompanyViolationException(
                f"Default Chart of Account {update_data['default_account_id']} does not belong to company {contact.company_id}"
            )
        if not coa.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Selected Chart of Account '{coa.account_code}' is inactive.",
            )

    old_data = {k: getattr(contact, k) for k in update_data.keys() if hasattr(contact, k)}

    for key, value in update_data.items():
        setattr(contact, key, value)

    db.add(contact)
    db.commit()
    db.refresh(contact)

    action = "CONTACT_UPDATED"
    if "default_account_id" in update_data and update_data["default_account_id"] != old_data.get("default_account_id"):
        action = "DEFAULT_COA_CHANGED"

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        user_id=current_user.id,
        entity_type="Contact",
        entity_id=contact.id,
        action=action,
        old_value=old_data,
        new_value=update_data,
    )
    return enrich_contacts(db, [contact], contact.company_id)[0]


@router.patch("/{id}/activate", response_model=ContactResponse, summary="Activate contact")
def activate_contact(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    if not verify_company_access(db, current_user, contact.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this contact.",
        )

    contact.is_active = True
    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        user_id=current_user.id,
        entity_type="Contact",
        entity_id=contact.id,
        action="CONTACT_ACTIVATED",
        new_value={"is_active": True},
    )
    return enrich_contacts(db, [contact], contact.company_id)[0]


@router.patch("/{id}/deactivate", response_model=ContactResponse, summary="Deactivate contact")
def deactivate_contact(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    if not verify_company_access(db, current_user, contact.company_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this contact.",
        )

    contact.is_active = False
    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        user_id=current_user.id,
        entity_type="Contact",
        entity_id=contact.id,
        action="CONTACT_DEACTIVATED",
        new_value={"is_active": False},
    )
    return enrich_contacts(db, [contact], contact.company_id)[0]
