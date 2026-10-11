import logging
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select, and_

from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.core.security import get_password_hash
from app.core.enums import UserStatus
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.api.deps import get_current_user, require_super_admin, get_current_company_id
from app.schemas.company import (
    CompanyCreate,
    CompanyUpdate,
    CompanyResponse,
    CompanyModuleItem,
    CompanyModulesUpdateRequest,
    CompanyAssignAdminRequest,
)
from app.services.audit_service import AuditService
from app.services.module_access_service import ModuleAccessService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/companies", tags=["Companies"])


@router.post("", response_model=CompanyResponse, status_code=status.HTTP_201_CREATED, summary="Create company (Super Admin only)")
def create_company(
    company_in: CompanyCreate,
    super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """
    Create a new company entity.
    ONLY platform System / Super Administrator can perform this action.
    Atomically creates company, initializes module access, and optionally assigns initial company admin.
    """
    try:
        # 1. Create company record
        comp_data = company_in.model_dump(
            exclude={"enabled_modules", "admin_email", "admin_name", "admin_password", "admin_phone"}
        )
        company = Company(**comp_data)
        db.add(company)
        db.flush()

        # 2. Atomically initialize module access
        # If enabled_modules specified, use them; otherwise use minimum default
        ModuleAccessService.initialize_company_modules(
            db=db,
            company_id=company.id,
            enabled_modules=company_in.enabled_modules,
            actor_user_id=super_admin.id,
        )

        # 3. Optional: Create / assign initial company administrator
        created_admin_id = None
        if company_in.admin_email:
            existing_user = db.scalar(select(User).where(User.email == company_in.admin_email))
            admin_role = db.scalar(
                select(Role).where(
                    and_(Role.name == "Administrator", Role.company_id.is_(None))
                )
            )

            if not admin_role:
                # Fallback to any role named Administrator
                admin_role = db.scalar(select(Role).where(Role.name == "Administrator"))

            if existing_user:
                # Link user to new company
                if admin_role:
                    access = UserCompanyAccess(
                        user_id=existing_user.id,
                        company_id=company.id,
                        role_id=admin_role.id,
                        is_default_company=False,
                        is_active=True,
                    )
                    db.add(access)
                created_admin_id = existing_user.id
            else:
                raw_pwd = company_in.admin_password or "Admin123!"
                new_user = User(
                    name=company_in.admin_name or f"{company.name} Admin",
                    email=company_in.admin_email,
                    phone=company_in.admin_phone,
                    password_hash=get_password_hash(raw_pwd),
                    role="Administrator",
                    status=UserStatus.ACTIVE.value,
                    is_active=True,
                    is_super_admin=False,
                    company_id=company.id,
                    created_by=super_admin.id,
                )
                db.add(new_user)
                db.flush()

                if admin_role:
                    access = UserCompanyAccess(
                        user_id=new_user.id,
                        company_id=company.id,
                        role_id=admin_role.id,
                        is_default_company=True,
                        is_active=True,
                    )
                    db.add(access)
                created_admin_id = new_user.id

            AuditService.log_event(
                db=db,
                company_id=company.id,
                entity_type="Company",
                entity_id=company.id,
                action="COMPANY_ADMIN_ASSIGNED",
                actor_id=super_admin.id,
                new_value={"admin_email": company_in.admin_email, "user_id": created_admin_id},
            )

        # 4. Audit company creation
        AuditService.log_event(
            db=db,
            company_id=company.id,
            entity_type="Company",
            entity_id=company.id,
            action="COMPANY_CREATED",
            actor_id=super_admin.id,
            new_value={
                "name": company.name,
                "country": company.country,
                "base_currency": company.base_currency,
                "enabled_modules": company_in.enabled_modules,
            },
        )

        db.commit()
        db.refresh(company)

        # Attach enabled modules to response
        enabled_mods = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
        resp = CompanyResponse.model_validate(company)
        resp.enabled_modules = enabled_mods
        return resp

    except Exception as e:
        db.rollback()
        logger.error(f"Failed to create company: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create company: {str(e)}",
        )


@router.get("", response_model=List[CompanyResponse], summary="List companies")
def list_companies(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    is_active: Optional[bool] = None,
    current_user: User = Depends(get_current_user),
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    """
    List companies.
    Super Admins can see all platform companies.
    Non-super admins can only see their own active company.
    """
    if current_user.is_super_admin:
        query = select(Company)
        if is_active is not None:
            query = query.where(Company.is_active == is_active)
        query = query.offset(skip).limit(limit)
        companies = list(db.scalars(query).all())
    else:
        # Non-super admin is scoped to their accessible companies
        memberships = db.scalars(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == current_user.id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        ).all()
        cids = [m.company_id for m in memberships]
        if current_user.company_id and current_user.company_id not in cids:
            cids.append(current_user.company_id)

        if not cids:
            return []

        query = select(Company).where(Company.id.in_(cids))
        if is_active is not None:
            query = query.where(Company.is_active == is_active)
        query = query.offset(skip).limit(limit)
        companies = list(db.scalars(query).all())

    result = []
    for c in companies:
        resp = CompanyResponse.model_validate(c)
        resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, c.id)))
        result.append(resp)
    return result


@router.get("/{id}", response_model=CompanyResponse, summary="Get company by ID")
def get_company(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Get company details.
    Super Admin can view any company. Normal users can only view their active company.
    """
    if not current_user.is_super_admin and current_user.company_id != id:
        # Check membership
        has_access = db.scalar(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == current_user.id,
                    UserCompanyAccess.company_id == id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        )
        if not has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this company.",
            )

    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    resp = CompanyResponse.model_validate(company)
    resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
    return resp


@router.put("/{id}", response_model=CompanyResponse, summary="Full update company (Super Admin only)")
def update_company(
    id: int,
    company_in: CompanyCreate,
    super_admin: User = Depends(require_super_admin),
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

    update_fields = company_in.model_dump(
        exclude={"enabled_modules", "admin_email", "admin_name", "admin_password", "admin_phone"}
    )
    for key, value in update_fields.items():
        setattr(company, key, value)

    # If enabled_modules specified, update them too
    if company_in.enabled_modules is not None:
        ModuleAccessService.set_company_modules(
            db=db,
            company_id=company.id,
            enabled_modules=company_in.enabled_modules,
            actor_user_id=super_admin.id,
        )

    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="COMPANY_UPDATED",
        actor_id=super_admin.id,
        old_value=old_data,
        new_value=update_fields,
    )

    resp = CompanyResponse.model_validate(company)
    resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
    return resp


@router.patch("/{id}", response_model=CompanyResponse, summary="Partial update company")
def partial_update_company(
    id: int,
    company_in: CompanyUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user.is_super_admin:
        from app.api.deps import verify_company_access
        if not verify_company_access(db, current_user, id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this company.",
            )
        if not PermissionService.has_permission(db, current_user, id, "companies.manage"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Missing 'companies.manage' permission.",
            )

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
        action="COMPANY_UPDATED",
        actor_id=super_admin.id,
        old_value=old_data,
        new_value=update_data,
    )

    resp = CompanyResponse.model_validate(company)
    resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
    return resp


@router.patch("/{id}/activate", response_model=CompanyResponse, summary="Activate company (Super Admin only)")
def activate_company(
    id: int,
    super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    company.is_active = True
    db.add(company)
    db.commit()
    db.refresh(company)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="COMPANY_ACTIVATED",
        actor_id=super_admin.id,
        new_value={"is_active": True},
    )

    resp = CompanyResponse.model_validate(company)
    resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
    return resp


@router.patch("/{id}/deactivate", response_model=CompanyResponse, summary="Deactivate company (Super Admin only)")
def deactivate_company(
    id: int,
    super_admin: User = Depends(require_super_admin),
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
        action="COMPANY_DEACTIVATED",
        actor_id=super_admin.id,
        new_value={"is_active": False},
    )

    resp = CompanyResponse.model_validate(company)
    resp.enabled_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, company.id)))
    return resp


# =========================================================================
# MODULE ACCESS CONTROL ENDPOINTS (REQUIREMENT 8 & 9)
# =========================================================================

@router.get("/{id}/modules", response_model=List[CompanyModuleItem], summary="Get company module access status")
def get_company_modules(
    id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Get detailed module access catalog and enablement state for a company.
    Super Admins can view any company. Company users can only view their own company.
    """
    if not current_user.is_super_admin and current_user.company_id != id:
        # Check membership
        has_access = db.scalar(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == current_user.id,
                    UserCompanyAccess.company_id == id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        )
        if not has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this company.",
            )

    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    return ModuleAccessService.get_company_modules_detailed(db, id)


@router.put("/{id}/modules", response_model=List[CompanyModuleItem], summary="Set company modules (Super Admin only)")
def update_company_modules(
    id: int,
    req: CompanyModulesUpdateRequest,
    super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """
    Update enabled modules for a company.
    ONLY platform System / Super Administrator can perform this action.
    Company Administrators CANNOT enable or disable modules.
    """
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    return ModuleAccessService.set_company_modules(
        db=db,
        company_id=id,
        enabled_modules=req.modules,
        actor_user_id=super_admin.id,
    )


@router.post("/{id}/assign-admin", response_model=Dict[str, Any], summary="Assign initial company admin (Super Admin only)")
def assign_company_admin(
    id: int,
    req: CompanyAssignAdminRequest,
    super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """
    Assign or create a Company Administrator for this company.
    ONLY platform System / Super Administrator can perform this action.
    """
    company = db.get(Company, id)
    if not company:
        raise EntityNotFoundException("Company", id)

    admin_role = db.scalar(
        select(Role).where(
            and_(Role.name == "Administrator", Role.company_id.is_(None))
        )
    )
    if not admin_role:
        admin_role = db.scalar(select(Role).where(Role.name == "Administrator"))

    target_user: Optional[User] = None
    if req.user_id:
        target_user = db.get(User, req.user_id)
        if not target_user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"User with ID {req.user_id} not found.",
            )
    elif req.email:
        target_user = db.scalar(select(User).where(User.email == req.email))
        if not target_user:
            raw_pwd = req.password or "Admin123!"
            target_user = User(
                name=req.name or f"{company.name} Admin",
                email=req.email,
                phone=req.phone,
                password_hash=get_password_hash(raw_pwd),
                role="Administrator",
                status=UserStatus.ACTIVE.value,
                is_active=True,
                is_super_admin=False,
                company_id=company.id,
                created_by=super_admin.id,
            )
            db.add(target_user)
            db.flush()
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Must provide either user_id or email for Company Administrator assignment.",
        )

    # Link user to company in UserCompanyAccess
    existing_access = db.scalar(
        select(UserCompanyAccess).where(
            and_(
                UserCompanyAccess.user_id == target_user.id,
                UserCompanyAccess.company_id == company.id,
            )
        )
    )

    if existing_access:
        if admin_role:
            existing_access.role_id = admin_role.id
        existing_access.is_active = True
    else:
        if admin_role:
            access = UserCompanyAccess(
                user_id=target_user.id,
                company_id=company.id,
                role_id=admin_role.id,
                is_default_company=True,
                is_active=True,
            )
            db.add(access)

    AuditService.log_event(
        db=db,
        company_id=company.id,
        entity_type="Company",
        entity_id=company.id,
        action="COMPANY_ADMIN_ASSIGNED",
        actor_id=super_admin.id,
        new_value={"user_id": target_user.id, "email": target_user.email},
    )

    db.commit()
    return {
        "success": True,
        "company_id": company.id,
        "user_id": target_user.id,
        "email": target_user.email,
        "role": "Administrator",
    }
