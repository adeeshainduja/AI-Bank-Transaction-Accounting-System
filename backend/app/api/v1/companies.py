from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.company import Company
from app.schemas.company import CompanyCreate, CompanyUpdate, CompanyResponse
from app.services.audit_service import AuditService

router = APIRouter(prefix="/companies", tags=["Companies"])


@router.post("", response_model=CompanyResponse, status_code=status.HTTP_201_CREATED, summary="Create company")
def create_company(
    company_in: CompanyCreate,
    db: Session = Depends(get_db),
):
    company = Company(**company_in.model_dump())
    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="CREATE",
        new_value=company_in.model_dump(),
    )
    return company


@router.get("", response_model=List[CompanyResponse], summary="List companies")
def list_companies(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    is_active: Optional[bool] = None,
    db: Session = Depends(get_db),
):
    query = select(Company)
    if is_active is not None:
        query = query.where(Company.is_active == is_active)
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=CompanyResponse, summary="Get company by ID")
def get_company(
    id: int,
    db: Session = Depends(get_db),
):
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)
    return company


@router.put("/{id}", response_model=CompanyResponse, summary="Full update company")
def update_company(
    id: int,
    company_in: CompanyCreate,
    db: Session = Depends(get_db),
):
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    old_data = {
        "name": company.name,
        "display_name": company.display_name,
        "registration_number": company.registration_number,
        "tax_number": company.tax_number,
        "country": company.country,
        "base_currency": company.base_currency,
        "financial_year_start_month": company.financial_year_start_month,
        "financial_year_start_day": company.financial_year_start_day,
        "timezone": company.timezone,
    }

    for key, value in company_in.model_dump().items():
        setattr(company, key, value)

    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="PUT_UPDATE",
        old_value=old_data,
        new_value=company_in.model_dump(),
    )
    return company


@router.patch("/{id}", response_model=CompanyResponse, summary="Partial update company")
def partial_update_company(
    id: int,
    company_in: CompanyUpdate,
    db: Session = Depends(get_db),
):
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    update_data = company_in.model_dump(exclude_unset=True)
    old_data = {k: getattr(company, k) for k in update_data.keys() if hasattr(company, k)}

    for key, value in update_data.items():
        setattr(company, key, value)

    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="PATCH_UPDATE",
        old_value=old_data,
        new_value=update_data,
    )
    return company


@router.patch("/{id}/deactivate", response_model=CompanyResponse, summary="Deactivate company")
def deactivate_company(
    id: int,
    db: Session = Depends(get_db),
):
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    company.is_active = False
    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="DEACTIVATE",
        new_value={"is_active": False},
    )
    return company
