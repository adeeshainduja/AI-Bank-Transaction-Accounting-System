import csv
import io
import re
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status, UploadFile, File, Form, HTTPException, Response
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import (
    EntityNotFoundException,
    CrossCompanyViolationException,
)
from app.core.enums import ContactType
from app.models.company import Company
from app.models.contact import Contact
from app.models.chart_of_account import ChartOfAccount
from app.models.user import User
from app.schemas.contact import (
    ContactCreate,
    ContactUpdate,
    ContactResponse,
    ContactImportResponse,
    ContactImportError,
)
from app.services.audit_service import AuditService
from app.services.permission_service import PermissionService
from app.services.module_access_service import ModuleAccessService

from app.api.deps import require_company_module, get_current_user

router = APIRouter(
    prefix="/contacts",
    tags=["Contacts"],
    dependencies=[Depends(require_company_module("contacts_merchants"))],
)


@router.post("", response_model=ContactResponse, status_code=status.HTTP_201_CREATED, summary="Create contact")
def create_contact(
    contact_in: ContactCreate,
    db: Session = Depends(get_db),
):
    # Verify company exists
    company = db.get(Company, contact_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", contact_in.company_id)

    # Validate default_account_id if specified (must belong to same company)
    if contact_in.default_account_id is not None:
        coa = db.get(ChartOfAccount, contact_in.default_account_id)
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", contact_in.default_account_id)
        if coa.company_id != contact_in.company_id:
            raise CrossCompanyViolationException(
                f"Default Chart of Account {contact_in.default_account_id} does not belong to company {contact_in.company_id}"
            )

    contact = Contact(**contact_in.model_dump())
    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        entity_type="Contact",
        entity_id=contact.id,
        action="CREATE",
        new_value=contact_in.model_dump(),
    )
    return contact


@router.get("", response_model=List[ContactResponse], summary="List contacts")
def list_contacts(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    type: Optional[ContactType] = Query(None, description="Filter by contact type"),
    is_active: Optional[bool] = Query(None, description="Filter by active state"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(Contact)
    if company_id is not None:
        query = query.where(Contact.company_id == company_id)
    if type is not None:
        query = query.where(Contact.type == type)
    if is_active is not None:
        query = query.where(Contact.is_active == is_active)

    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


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
        # Excel handling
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
                action="IMPORT",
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
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)
    return contact


@router.put("/{id}", response_model=ContactResponse, summary="Update contact")
def update_contact(
    id: int,
    contact_in: ContactUpdate,
    db: Session = Depends(get_db),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    update_data = contact_in.model_dump(exclude_unset=True)

    # Validate default_account_id if changed
    if "default_account_id" in update_data and update_data["default_account_id"] is not None:
        coa = db.get(ChartOfAccount, update_data["default_account_id"])
        if not coa:
            raise EntityNotFoundException("ChartOfAccount", update_data["default_account_id"])
        if coa.company_id != contact.company_id:
            raise CrossCompanyViolationException(
                f"Default Chart of Account {update_data['default_account_id']} does not belong to company {contact.company_id}"
            )

    old_data = {k: getattr(contact, k) for k in update_data.keys() if hasattr(contact, k)}

    for key, value in update_data.items():
        setattr(contact, key, value)

    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        entity_type="Contact",
        entity_id=contact.id,
        action="UPDATE",
        old_value=old_data,
        new_value=update_data,
    )
    return contact


@router.patch("/{id}/deactivate", response_model=ContactResponse, summary="Deactivate contact")
def deactivate_contact(
    id: int,
    db: Session = Depends(get_db),
):
    contact = db.get(Contact, id)
    if not contact:
        raise EntityNotFoundException("Contact", id)

    contact.is_active = False
    db.add(contact)
    db.commit()
    db.refresh(contact)

    AuditService.log_event(
        db=db,
        company_id=contact.company_id,
        entity_type="Contact",
        entity_id=contact.id,
        action="DEACTIVATE",
        new_value={"is_active": False},
    )
    return contact
