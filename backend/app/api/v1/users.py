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
from app.schemas.user import UserCreate, UserUpdate, UserResponse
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


@router.get("", response_model=List[UserResponse], summary="List users")
def list_users(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    active_comp_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.view")),
):
    target_comp = company_id or active_comp_id
    query = select(User)
    if target_comp is not None and not current_user.is_super_admin:
        # Filter users who belong to this company
        user_ids = db.scalars(
            select(UserCompanyAccess.user_id).where(
                and_(UserCompanyAccess.company_id == target_comp, UserCompanyAccess.is_active.is_(True))
            )
        ).all()
        query = query.where((User.company_id == target_comp) | (User.id.in_(user_ids)))

    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=UserResponse, summary="Get user by ID")
def get_user(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("users.view")),
):
    user = db.get(User, id)
    if not user:
        raise EntityNotFoundException("User", id)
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
