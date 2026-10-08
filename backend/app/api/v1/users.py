from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select, and_, func

from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException, DuplicateResourceException
from app.core.security import get_password_hash
from app.core.enums import UserStatus
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.schemas.user import UserCreate, UserUpdate, UserResponse, UserListResponse, UserListItem
from app.api.deps import get_current_user, get_current_company_id, require_permission, require_company_module
from app.services.permission_service import PermissionService

router = APIRouter(
    prefix="/users",
    tags=["Users"],
    dependencies=[Depends(require_company_module("users_roles"))],
)


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED, summary="Create user")
def create_user(
    user_in: UserCreate,
    current_company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.manage")),
):
    target_company_id = user_in.company_id or current_company_id
    if target_company_id:
        company = db.get(Company, target_company_id)
        if not company:
            raise EntityNotFoundException("Company", target_company_id)

    existing = db.scalar(select(User).where(User.email == user_in.email))
    if existing:
        raise DuplicateResourceException(f"User with email '{user_in.email}' already exists")

    user_data = user_in.model_dump()
    password = user_data.pop("password")
    role_id = user_data.pop("role_id", None)
    phone = user_data.pop("phone", None)

    # Non-super admin can NEVER create a Super Admin user
    if not current_user.is_super_admin:
        user_data["is_super_admin"] = False

    user = User(
        **user_data,
        phone=phone,
        company_id=target_company_id,
        status=UserStatus.ACTIVE.value,
        is_active=True,
        password_hash=get_password_hash(password),
        created_by=current_user.id if current_user else None,
    )
    db.add(user)
    db.flush()

    # If role_id or target_company_id provided, create UserCompanyAccess
    if target_company_id:
        matched_role = None
        if role_id:
            matched_role = db.get(Role, role_id)
        if not matched_role:
            matched_role = db.scalar(select(Role).where(func.lower(Role.name) == func.lower(user_in.role)))
        if not matched_role:
            matched_role = db.scalar(select(Role).where(Role.name == "Accountant"))

        if matched_role:
            db.add(
                UserCompanyAccess(
                    user_id=user.id,
                    company_id=target_company_id,
                    role_id=matched_role.id,
                    is_default_company=True,
                    is_active=True,
                )
            )

    db.commit()
    db.refresh(user)
    return user


@router.get("", response_model=UserListResponse, summary="List users")
def list_users(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    active_comp_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.view")),
):
    companies = {c.id: c.name for c in db.scalars(select(Company)).all()}

    # If company_id is explicitly requested, filter strictly to that company
    if company_id is not None:
        user_ids = db.scalars(
            select(UserCompanyAccess.user_id).where(
                and_(UserCompanyAccess.company_id == company_id, UserCompanyAccess.is_active.is_(True))
            )
        ).all()
        # Find users who have membership or primary company_id == company_id
        # Super Admin without explicit company_id == company_id or membership is NOT a company user
        query = select(User).where(
            (User.company_id == company_id) | (User.id.in_(user_ids))
        )
        total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
        users = list(db.scalars(query.offset(skip).limit(limit)).all())
        items = []
        for u in users:
            comp_name = companies.get(company_id)
            items.append(
                UserListItem(
                    id=u.id,
                    name=u.name,
                    email=u.email,
                    phone=u.phone,
                    role=u.role,
                    status=u.status,
                    is_active=u.is_active,
                    is_super_admin=u.is_super_admin,
                    scope="COMPANY",
                    company_id=company_id,
                    company=comp_name,
                    company_name=comp_name,
                    mfa_required=u.mfa_required,
                    failed_login_attempts=u.failed_login_attempts,
                    locked_until=u.locked_until,
                    last_login_at=u.last_login_at,
                    created_at=u.created_at,
                    updated_at=u.updated_at,
                )
            )
        return UserListResponse(items=items, total=total)

    # When company_id is not specified:
    if current_user.is_super_admin:
        # Platform Super Admin viewing system Users & Roles:
        # Return ALL users (both Platform Super Admin and Company users)
        query = select(User)
        total = db.scalar(select(func.count(User.id))) or 0
        users = list(db.scalars(query.offset(skip).limit(limit)).all())
        items = []
        for u in users:
            if u.is_super_admin:
                items.append(
                    UserListItem(
                        id=u.id,
                        name=u.name,
                        email=u.email,
                        phone=u.phone,
                        role="Super Administrator",
                        status=u.status,
                        is_active=u.is_active,
                        is_super_admin=True,
                        scope="PLATFORM",
                        company_id=None,
                        company=None,
                        company_name=None,
                        mfa_required=u.mfa_required,
                        failed_login_attempts=u.failed_login_attempts,
                        locked_until=u.locked_until,
                        last_login_at=u.last_login_at,
                        created_at=u.created_at,
                        updated_at=u.updated_at,
                    )
                )
            else:
                cid = u.company_id
                comp_name = companies.get(cid) if cid else None
                items.append(
                    UserListItem(
                        id=u.id,
                        name=u.name,
                        email=u.email,
                        phone=u.phone,
                        role=u.role,
                        status=u.status,
                        is_active=u.is_active,
                        is_super_admin=False,
                        scope="COMPANY",
                        company_id=cid,
                        company=comp_name,
                        company_name=comp_name,
                        mfa_required=u.mfa_required,
                        failed_login_attempts=u.failed_login_attempts,
                        locked_until=u.locked_until,
                        last_login_at=u.last_login_at,
                        created_at=u.created_at,
                        updated_at=u.updated_at,
                    )
                )
        return UserListResponse(items=items, total=total)
    else:
        # Scoped to non-superadmin's active company
        target_comp = active_comp_id or current_user.company_id
        if not target_comp:
            return UserListResponse(items=[], total=0)
        user_ids = db.scalars(
            select(UserCompanyAccess.user_id).where(
                and_(UserCompanyAccess.company_id == target_comp, UserCompanyAccess.is_active.is_(True))
            )
        ).all()
        query = select(User).where(
            (User.company_id == target_comp) | (User.id.in_(user_ids))
        )
        total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
        users = list(db.scalars(query.offset(skip).limit(limit)).all())
        items = []
        for u in users:
            comp_name = companies.get(target_comp)
            items.append(
                UserListItem(
                    id=u.id,
                    name=u.name,
                    email=u.email,
                    phone=u.phone,
                    role=u.role,
                    status=u.status,
                    is_active=u.is_active,
                    is_super_admin=u.is_super_admin,
                    scope="COMPANY",
                    company_id=target_comp,
                    company=comp_name,
                    company_name=comp_name,
                    mfa_required=u.mfa_required,
                    failed_login_attempts=u.failed_login_attempts,
                    locked_until=u.locked_until,
                    last_login_at=u.last_login_at,
                    created_at=u.created_at,
                    updated_at=u.updated_at,
                )
            )
        return UserListResponse(items=items, total=total)


@router.get("/{id}", response_model=UserResponse, summary="Get user by ID")
def get_user(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.view")),
):
    user = db.get(User, id)
    if not user:
        raise EntityNotFoundException("User", id)
    user.scope = "PLATFORM" if user.is_super_admin else "COMPANY"
    if user.company_id:
        c = db.get(Company, user.company_id)
        user.company = c.name if c else None
        user.company_name = c.name if c else None
    else:
        user.company = None
        user.company_name = None
    return user


@router.put("/{id}", response_model=UserResponse, summary="Update user details, status, and role")
def update_user(
    id: int,
    user_in: UserUpdate,
    active_company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.manage")),
):
    user = db.get(User, id)
    if not user:
        raise EntityNotFoundException("User", id)

    target_company_id = active_company_id or user.company_id

    # Admin safety check if user deactivation or status change
    if user_in.status in [UserStatus.INACTIVE.value, UserStatus.LOCKED.value] or user_in.is_active is False:
        PermissionService.validate_admin_self_lockout(
            db=db,
            target_user_id=user.id,
            company_id=target_company_id,
            deactivating_user=True,
        )

    if user_in.name is not None:
        user.name = user_in.name
    if user_in.email is not None:
        user.email = user_in.email
    if user_in.phone is not None:
        user.phone = user_in.phone
    if user_in.status is not None:
        user.status = user_in.status
        if user_in.status == UserStatus.ACTIVE.value:
            user.failed_login_attempts = 0
            user.locked_until = None
    if user_in.is_active is not None:
        user.is_active = user_in.is_active
    if user_in.role is not None:
        user.role = user_in.role
    if user_in.password:
        user.password_hash = get_password_hash(user_in.password)

    # If role_id is provided, update or create UserCompanyAccess
    if user_in.role_id is not None and target_company_id:
        membership = db.scalar(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == user.id,
                    UserCompanyAccess.company_id == target_company_id,
                )
            )
        )
        if membership:
            membership.role_id = user_in.role_id
        else:
            db.add(
                UserCompanyAccess(
                    user_id=user.id,
                    company_id=target_company_id,
                    role_id=user_in.role_id,
                    is_default_company=True,
                    is_active=True,
                )
            )

    user.updated_by = current_user.id
    db.commit()
    db.refresh(user)
    return user
