from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select, and_, func

from app.core.database import get_db
from app.core.enums import OverrideEffect, UserStatus
from app.models.role import Role
from app.models.permission import Permission
from app.models.role_permission import RolePermission
from app.models.user import User
from app.models.user_company_access import UserCompanyAccess
from app.models.user_permission_override import UserPermissionOverride
from app.schemas.auth import (
    PermissionResponse,
    RoleResponse,
    RoleCreate,
    RoleUpdate,
    UserOverrideUpdate,
)
from app.services.permission_service import PermissionService
from app.api.deps import get_current_user, get_current_company_id, require_permission, require_company_module
from app.services.module_access_service import ModuleAccessService
from app.core.module_catalog import PERMISSION_REQUIRED_MODULES

router = APIRouter(
    prefix="/permissions",
    tags=["Permissions & Roles"],
    dependencies=[Depends(require_company_module("users_roles"))],
)


@router.get("", response_model=List[PermissionResponse], summary="List all permissions in catalog")
def list_permissions(
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("permissions.manage")),
):
    perms = db.scalars(select(Permission).where(Permission.is_active.is_(True)).order_by(Permission.module, Permission.key)).all()
    if current_user.is_super_admin:
        return list(perms)

    target_company_id = company_id or current_user.company_id
    if not target_company_id:
        return []

    enabled_modules = ModuleAccessService.get_company_enabled_modules(db, target_company_id)
    filtered = []
    for p in perms:
        req_mods = PERMISSION_REQUIRED_MODULES.get(p.key)
        if not req_mods or any(m in enabled_modules for m in req_mods):
            filtered.append(p)
    return filtered


@router.get("/roles", response_model=List[RoleResponse], summary="List roles with permissions")
def list_roles(
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("roles.manage")),
):
    query = select(Role).where(
        (Role.company_id.is_(None)) | (Role.company_id == company_id)
    ).order_by(Role.id)

    roles = db.scalars(query).all()
    res: List[RoleResponse] = []

    for r in roles:
        # Fetch associated permission keys
        rp_list = db.scalars(
            select(RolePermission).where(
                and_(RolePermission.role_id == r.id, RolePermission.allowed.is_(True))
            )
        ).all()
        perm_ids = [rp.permission_id for rp in rp_list]
        perms = db.scalars(select(Permission).where(Permission.id.in_(perm_ids))).all() if perm_ids else []
        res.append(
            RoleResponse(
                id=r.id,
                name=r.name,
                description=r.description,
                is_system_role=r.is_system_role,
                is_active=r.is_active,
                company_id=r.company_id,
                permission_keys=[p.key for p in perms],
            )
        )
    return res


@router.post("/roles", response_model=RoleResponse, status_code=status.HTTP_201_CREATED, summary="Create custom role")
def create_role(
    role_in: RoleCreate,
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("roles.manage")),
):
    target_company_id = role_in.company_id or company_id
    if not current_user.is_super_admin and role_in.permission_keys:
        enabled_modules = ModuleAccessService.get_company_enabled_modules(db, target_company_id)
        for key in role_in.permission_keys:
            req_mods = PERMISSION_REQUIRED_MODULES.get(key)
            if req_mods and not any(m in enabled_modules for m in req_mods):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Cannot assign permission '{key}': module '{req_mods[0]}' is not enabled for this company.",
                )

    role = Role(
        company_id=target_company_id,
        name=role_in.name,
        description=role_in.description,
        is_system_role=False,
        is_active=True,
    )
    db.add(role)
    db.flush()

    # Assign permissions
    if role_in.permission_keys:
        perms = db.scalars(select(Permission).where(Permission.key.in_(role_in.permission_keys))).all()
        for p in perms:
            db.add(RolePermission(role_id=role.id, permission_id=p.id, allowed=True))

    db.commit()
    db.refresh(role)

    return RoleResponse(
        id=role.id,
        name=role.name,
        description=role.description,
        is_system_role=role.is_system_role,
        is_active=role.is_active,
        company_id=role.company_id,
        permission_keys=role_in.permission_keys,
    )


@router.get("/roles/{role_id}", response_model=RoleResponse, summary="Get role by ID")
def get_role(
    role_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("roles.manage")),
):
    role = db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

    rp_list = db.scalars(
        select(RolePermission).where(
            and_(RolePermission.role_id == role.id, RolePermission.allowed.is_(True))
        )
    ).all()
    perm_ids = [rp.permission_id for rp in rp_list]
    perms = db.scalars(select(Permission).where(Permission.id.in_(perm_ids))).all() if perm_ids else []

    return RoleResponse(
        id=role.id,
        name=role.name,
        description=role.description,
        is_system_role=role.is_system_role,
        is_active=role.is_active,
        company_id=role.company_id,
        permission_keys=[p.key for p in perms],
    )


@router.put("/roles/{role_id}", response_model=RoleResponse, summary="Update role permissions")
def update_role(
    role_id: int,
    role_in: RoleUpdate,
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("roles.manage")),
):
    role = db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

    target_company_id = role.company_id or company_id or current_user.company_id
    if not current_user.is_super_admin and role_in.permission_keys:
        enabled_modules = ModuleAccessService.get_company_enabled_modules(db, target_company_id)
        for key in role_in.permission_keys:
            req_mods = PERMISSION_REQUIRED_MODULES.get(key)
            if req_mods and not any(m in enabled_modules for m in req_mods):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Cannot assign permission '{key}': module '{req_mods[0]}' is not enabled for this company.",
                )

    if role_in.name is not None:
        role.name = role_in.name
    if role_in.description is not None:
        role.description = role_in.description
    if role_in.is_active is not None:
        role.is_active = role_in.is_active

    if role_in.permission_keys is not None:
        # Clear existing
        db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
        perms = db.scalars(select(Permission).where(Permission.key.in_(role_in.permission_keys))).all()
        for p in perms:
            db.add(RolePermission(role_id=role.id, permission_id=p.id, allowed=True))

    db.commit()
    db.refresh(role)

    rp_list = db.scalars(select(RolePermission).where(and_(RolePermission.role_id == role.id, RolePermission.allowed.is_(True)))).all()
    perm_ids = [rp.permission_id for rp in rp_list]
    perms = db.scalars(select(Permission).where(Permission.id.in_(perm_ids))).all() if perm_ids else []

    return RoleResponse(
        id=role.id,
        name=role.name,
        description=role.description,
        is_system_role=role.is_system_role,
        is_active=role.is_active,
        company_id=role.company_id,
        permission_keys=[p.key for p in perms],
    )


@router.get("/users/{user_id}/permissions", summary="Get user role, overrides, and effective permissions")
def get_user_permissions_matrix(
    user_id: int,
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("permissions.manage")),
):
    target_user = db.get(User, user_id)
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    target_company_id = company_id or target_user.company_id

    # 1. Effective permissions
    effective_keys = PermissionService.get_effective_permissions(db, target_user, target_company_id)

    # 2. Assigned role in this company
    membership = db.scalar(
        select(UserCompanyAccess).where(
            and_(
                UserCompanyAccess.user_id == target_user.id,
                UserCompanyAccess.company_id == target_company_id,
            )
        )
    )
    role_name = None
    role_perm_keys = set()
    if membership:
        role = db.get(Role, membership.role_id)
        if role:
            role_name = role.name
            rps = db.scalars(select(RolePermission).where(and_(RolePermission.role_id == role.id, RolePermission.allowed.is_(True)))).all()
            p_ids = [rp.permission_id for rp in rps]
            if p_ids:
                p_objs = db.scalars(select(Permission).where(Permission.id.in_(p_ids))).all()
                role_perm_keys = {p.key for p in p_objs}

    # 3. User overrides
    overrides = db.scalars(
        select(UserPermissionOverride).where(
            and_(
                UserPermissionOverride.user_id == target_user.id,
                UserPermissionOverride.company_id == target_company_id,
            )
        )
    ).all()
    override_dict = {}
    for o in overrides:
        p = db.get(Permission, o.permission_id)
        if p:
            override_dict[p.key] = o.effect

    # 4. Catalog comparison
    all_perms = db.scalars(select(Permission).where(Permission.is_active.is_(True)).order_by(Permission.module, Permission.key)).all()
    matrix = []
    for p in all_perms:
        role_allowed = p.key in role_perm_keys
        override_effect = override_dict.get(p.key, "INHERIT")
        is_effective = p.key in effective_keys

        matrix.append({
            "permission_id": p.id,
            "key": p.key,
            "module": p.module,
            "action": p.action,
            "description": p.description,
            "role_allowed": role_allowed,
            "override_effect": override_effect,
            "is_effective": is_effective,
        })

    return {
        "user_id": target_user.id,
        "user_name": target_user.name,
        "company_id": target_company_id,
        "role_name": role_name,
        "is_super_admin": target_user.is_super_admin,
        "matrix": matrix,
    }


@router.put("/users/{user_id}/overrides", summary="Set user permission overrides")
def update_user_overrides(
    user_id: int,
    overrides: List[UserOverrideUpdate],
    company_id: Optional[int] = Depends(get_current_company_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("permissions.manage")),
):
    target_user = db.get(User, user_id)
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    target_company_id = company_id or target_user.company_id

    for ovr in overrides:
        perm = db.get(Permission, ovr.permission_id)
        if not perm:
            continue

        if not current_user.is_super_admin and ovr.effect == "ALLOW":
            enabled_modules = ModuleAccessService.get_company_enabled_modules(db, target_company_id)
            req_mods = PERMISSION_REQUIRED_MODULES.get(perm.key)
            if req_mods and not any(m in enabled_modules for m in req_mods):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Cannot grant permission override '{perm.key}': module '{req_mods[0]}' is not enabled for this company.",
                )

        # Prevent removing last admin's permissions.manage
        if perm.key == "permissions.manage" and ovr.effect == "DENY":
            PermissionService.validate_admin_self_lockout(
                db=db,
                target_user_id=target_user.id,
                company_id=target_company_id,
                override_permission_key="permissions.manage",
                override_effect="DENY",
            )

        existing = db.scalar(
            select(UserPermissionOverride).where(
                and_(
                    UserPermissionOverride.user_id == target_user.id,
                    UserPermissionOverride.company_id == target_company_id,
                    UserPermissionOverride.permission_id == ovr.permission_id,
                )
            )
        )

        if ovr.effect == "INHERIT":
            if existing:
                db.delete(existing)
        else:
            if existing:
                existing.effect = ovr.effect
            else:
                db.add(
                    UserPermissionOverride(
                        user_id=target_user.id,
                        company_id=target_company_id,
                        permission_id=ovr.permission_id,
                        effect=ovr.effect,
                    )
                )

    db.commit()
    return {"message": "User overrides updated successfully"}
