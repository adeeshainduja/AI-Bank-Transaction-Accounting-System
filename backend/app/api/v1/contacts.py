from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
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
from app.schemas.contact import ContactCreate, ContactUpdate, ContactResponse
from app.services.audit_service import AuditService

from app.api.deps import require_company_module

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
