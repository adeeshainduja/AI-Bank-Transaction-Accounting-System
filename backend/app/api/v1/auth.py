import logging
from typing import Optional, List
from fastapi import APIRouter, Depends, Request, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select, and_

from app.core.database import get_db
from app.core.config import settings
from app.models.user import User
from app.models.company import Company
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.schemas.auth import (
    LoginRequest,
    SwitchCompanyRequest,
    RefreshRequest,
    TokenResponse,
    CurrentUserResponse,
    UserCompanyAccessInfo,
)
from app.services.auth_service import AuthService
from app.services.permission_service import PermissionService
from app.api.deps import get_current_user, get_current_company_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse, summary="User login")
def login(
    req: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip_address = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    try:
        user = AuthService.authenticate_user(
            db=db,
            email=req.email,
            password=req.password,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        access_token, refresh_token, company_id = AuthService.create_user_tokens(
            db=db,
            user=user,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        return TokenResponse(
            access_token=access_token,
            token_type="bearer",
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            refresh_token=refresh_token,
            company_id=company_id,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected error during login execution for user '%s': %s", req.email, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An unexpected error occurred during login.",
        )


@router.post("/refresh", response_model=TokenResponse, summary="Refresh access token")
def refresh_token(
    req: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip_address = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    access_token, new_refresh_token, company_id = AuthService.refresh_access_token(
        db=db,
        refresh_token=req.refresh_token,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        refresh_token=new_refresh_token,
        company_id=company_id,
    )


@router.post("/logout", status_code=status.HTTP_200_OK, summary="User logout")
def logout(
    req: RefreshRequest,
    db: Session = Depends(get_db),
):
    AuthService.revoke_refresh_token(db, req.refresh_token)
    return {"message": "Successfully logged out"}


@router.get("/me", response_model=CurrentUserResponse, summary="Get current logged in user and effective permissions")
def get_me(
    user: User = Depends(get_current_user),
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
):
    active_company_id = company_id or user.company_id
    effective_perms = sorted(list(PermissionService.get_effective_permissions(db, user, active_company_id)))

    # Gather accessible companies
    memberships = db.scalars(
        select(UserCompanyAccess).where(
            and_(
                UserCompanyAccess.user_id == user.id,
                UserCompanyAccess.is_active.is_(True),
            )
        )
    ).all()

    accessible: list[UserCompanyAccessInfo] = []
    current_company_name = None
    current_role_name = None

    if user.is_super_admin:
        all_comps = db.scalars(select(Company).where(Company.is_active.is_(True))).all()
        accessible = [
            UserCompanyAccessInfo(
                company_id=c.id,
                company_name=c.name,
                role_id=0,
                role_name="Platform Super Admin",
                is_default=(c.id == active_company_id),
            )
            for c in all_comps
        ]
    else:
        for m in memberships:
            c = db.get(Company, m.company_id)
            r = db.get(Role, m.role_id)
            if c and r and c.is_active:
                accessible.append(
                    UserCompanyAccessInfo(
                        company_id=c.id,
                        company_name=c.name,
                        role_id=r.id,
                        role_name=r.name,
                        is_default=m.is_default_company,
                    )
                )

    # Verify active_company_id actually exists and is active in database; if not, reset to None
    existing_comp = None
    if active_company_id:
        existing_comp = db.get(Company, active_company_id)
        is_valid = True
        if not existing_comp or not existing_comp.is_active:
            is_valid = False
        elif not user.is_super_admin:
            allowed_cids = {m.company_id for m in memberships}
            if user.company_id:
                allowed_cids.add(user.company_id)
            if active_company_id not in allowed_cids:
                is_valid = False

        if not is_valid:
            active_company_id = None
            current_company_name = None
            existing_comp = None
        else:
            current_company_name = existing_comp.name
            current_role_name = user.role or ("Administrator" if user.is_super_admin else None)

    # Fetch company enabled modules
    from app.services.module_access_service import ModuleAccessService
    from app.core.module_catalog import ALL_MODULE_KEYS

    # When Super Admin has no active company, company_modules is empty
    if user.is_super_admin:
        company_modules = sorted(list(ALL_MODULE_KEYS)) if active_company_id else []
    elif active_company_id:
        company_modules = sorted(list(ModuleAccessService.get_company_enabled_modules(db, active_company_id)))
    else:
        company_modules = []

    effective_role_name = current_role_name or user.role or ("Administrator" if user.is_super_admin else None)

    current_company_tz = existing_comp.timezone if (active_company_id and existing_comp and existing_comp.timezone) else "UTC"

    from app.schemas.auth import UserBasicInfo, CompanyBasicInfo, RoleBasicInfo
    user_basic = UserBasicInfo(id=user.id, name=user.name, email=user.email, phone=user.phone, company_id=user.company_id)
    current_company_obj = (
        CompanyBasicInfo(id=active_company_id, name=current_company_name, timezone=current_company_tz)
        if (active_company_id and current_company_name)
        else None
    )
    role_basic = RoleBasicInfo(name=effective_role_name) if effective_role_name else None

    return CurrentUserResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        is_super_admin=user.is_super_admin,
        status=user.status,
        company_id=active_company_id,
        company_name=current_company_name,
        company_timezone=current_company_tz if active_company_id else None,
        role_name=effective_role_name,
        company_modules=company_modules,
        permissions=effective_perms,
        accessible_companies=accessible,
        user=user_basic,
        current_company=current_company_obj,
        role=role_basic,
    )


@router.post("/switch-company", response_model=TokenResponse, summary="Switch active company context")
def switch_company(
    req: SwitchCompanyRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.company_id is None:
        if not user.is_super_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only platform super administrators can switch to platform mode.",
            )
        access_token, refresh_token, _ = AuthService.create_user_tokens(
            db=db,
            user=user,
            active_company_id=None,
        )
        return TokenResponse(
            access_token=access_token,
            token_type="bearer",
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            refresh_token=refresh_token,
            company_id=None,
        )

    target_company = db.get(Company, req.company_id)
    if not target_company:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Company not found",
        )

    if not target_company.is_active and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot switch to an inactive or suspended company.",
        )

    # Validate user access to target company unless super admin
    if not user.is_super_admin:
        membership = db.scalar(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == user.id,
                    UserCompanyAccess.company_id == req.company_id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        )
        if not membership and user.company_id != req.company_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this company",
            )

    access_token, refresh_token, _ = AuthService.create_user_tokens(
        db=db,
        user=user,
        active_company_id=req.company_id,
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        refresh_token=refresh_token,
        company_id=req.company_id,
    )
