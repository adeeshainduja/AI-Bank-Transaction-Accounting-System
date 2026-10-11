from typing import Optional, Callable
from fastapi import Depends, HTTPException, Header, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.core.database import get_db
from app.core.security import decode_access_token
from app.core.enums import UserStatus
from app.models.user import User
from app.models.company import Company
from app.services.permission_service import PermissionService

security = HTTPBearer(auto_error=False)


def get_current_user_optional(
    auth: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Extract authenticated user if Bearer token present, else return None."""
    if not auth or not auth.credentials:
        return None

    payload = decode_access_token(auth.credentials)
    if not payload or payload.get("token_type") != "access":
        return None

    user_id = payload.get("sub")
    if not user_id:
        return None

    try:
        user = db.get(User, int(user_id))
    except (ValueError, TypeError):
        return None

    if not user or not user.is_active or user.status != UserStatus.ACTIVE.value:
        return None

    return user


def get_current_user(
    auth: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    """Strictly require authenticated user with valid Bearer token."""
    user = get_current_user_optional(auth, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please provide a valid Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def get_current_company_id(
    request: Request,
    auth: Optional[HTTPAuthorizationCredentials] = Depends(security),
    x_company_id: Optional[str] = Header(None, alias="X-Company-ID"),
    db: Session = Depends(get_db),
) -> Optional[int]:
    """
    Extract active company ID.
    Priority:
    1. Header 'X-Company-ID' if supplied and valid.
    2. Query parameter 'company_id' if supplied and valid.
    3. JWT token claims 'company_id'.
    """
    if x_company_id:
        try:
            return int(x_company_id)
        except ValueError:
            pass

    # Fallback to query parameter if provided
    query_cid = request.query_params.get("company_id")
    if query_cid:
        try:
            return int(query_cid)
        except ValueError:
            pass

    if auth and auth.credentials:
        payload = decode_access_token(auth.credentials)
        if payload and payload.get("company_id"):
            try:
                return int(payload["company_id"])
            except ValueError:
                pass

    return None


def require_super_admin(
    user: User = Depends(get_current_user),
) -> User:
    """Strictly require platform System / Super Administrator."""
    if not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Platform System Administrator privileges required.",
        )
    return user


def verify_company_access(db: Session, user: User, target_company_id: int) -> bool:
    """Check if the user is authorized to access target_company_id."""
    if user.is_super_admin:
        return True
    if user.company_id == target_company_id:
        return True
    from app.models.user_company_access import UserCompanyAccess
    membership = db.scalar(
        select(UserCompanyAccess).where(
            UserCompanyAccess.user_id == user.id,
            UserCompanyAccess.company_id == target_company_id,
            UserCompanyAccess.is_active.is_(True),
        )
    )
    return membership is not None


def get_authorized_company_context(
    user: User = Depends(get_current_user),
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
) -> int:
    """Resolve and enforce authorized company context for the authenticated user."""
    effective_cid = company_id or user.company_id
    if not effective_cid:
        if user.is_super_admin:
            first_comp = db.scalar(select(Company.id).where(Company.is_active.is_(True)).order_by(Company.id.asc()))
            if first_comp:
                return first_comp
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: No active company context specified.",
        )

    if not verify_company_access(db, user, effective_cid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this company.",
        )
    return effective_cid


def require_company_module(module_key: str) -> Callable:
    """
    Dependency factory checking if the target module is enabled for the active company.
    Super Admins bypass module check, but company access is strictly validated for non-superadmins.
    """
    def _module_checker(
        user: User = Depends(get_current_user),
        company_id: Optional[int] = Depends(get_current_company_id),
        db: Session = Depends(get_db),
    ) -> User:
        if user.is_super_admin:
            return user

        effective_cid = company_id or user.company_id
        if not effective_cid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: No active company context specified.",
            )

        if not verify_company_access(db, user, effective_cid):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You do not have access to this company.",
            )

        comp = db.get(Company, effective_cid)
        if not comp or not comp.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Company is inactive or suspended.",
            )

        from app.services.module_access_service import ModuleAccessService
        if not ModuleAccessService.is_module_enabled_for_company(db, effective_cid, module_key):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Module '{module_key}' is not enabled for this company.",
            )
        return user

    return _module_checker


def require_permission(permission_key: str) -> Callable:
    """
    Dependency factory checking if the authenticated user has the required permission
    within the active company context.
    """
    def _permission_checker(
        user: User = Depends(get_current_user),
        company_id: Optional[int] = Depends(get_current_company_id),
        db: Session = Depends(get_db),
    ) -> User:
        has_perm = PermissionService.has_permission(
            db=db,
            user=user,
            company_id=company_id or user.company_id,
            permission_key=permission_key,
        )
        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: Missing required permission '{permission_key}'.",
            )
        return user

    return _permission_checker

