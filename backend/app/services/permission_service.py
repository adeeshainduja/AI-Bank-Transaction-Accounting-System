import logging
from typing import Set, List, Dict, Any, Optional
from sqlalchemy.orm import Session
from sqlalchemy import select, and_, func
from fastapi import HTTPException, status

from app.core.enums import OverrideEffect, UserStatus
from app.models.user import User
from app.models.role import Role
from app.models.permission import Permission
from app.models.role_permission import RolePermission
from app.models.user_company_access import UserCompanyAccess
from app.models.user_permission_override import UserPermissionOverride

logger = logging.getLogger(__name__)


class PermissionService:
    @staticmethod
    def get_effective_permissions(
        db: Session,
        user: User,
        company_id: Optional[int],
    ) -> Set[str]:
        """
        Compute effective permissions for a user within a specific company context.
        Hierarchy:
        1. Super Admin: all active permissions in catalog.
        2. Verify active company membership.
        3. Fetch role assigned in this company (from UserCompanyAccess or user.company_id fallback).
        4. Gather base permissions from RolePermission.
        5. Apply UserPermissionOverride:
           - OverrideEffect.DENY -> explicitly removed.
           - OverrideEffect.ALLOW -> explicitly added.
        6. Default Deny.
        """
        all_perms = db.scalars(select(Permission).where(Permission.is_active.is_(True))).all()
        all_keys = {p.key for p in all_perms}

        # 1. Super admin has everything
        if user.is_super_admin:
            return all_keys

        if company_id is None:
            # Without company context, user has minimal global self-view capabilities
            return {"companies.switch"}

        # 2. Check company membership
        membership = db.scalar(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.user_id == user.id,
                    UserCompanyAccess.company_id == company_id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        )

        role: Optional[Role] = None
        if membership:
            role = db.get(Role, membership.role_id)
        elif user.company_id == company_id:
            # Fallback for legacy single-company assignment
            role = db.scalar(
                select(Role).where(
                    and_(
                        func.lower(Role.name) == func.lower(user.role),
                        Role.is_active.is_(True),
                    )
                )
            )
        else:
            # User has no membership in this company -> zero permissions
            return set()

        effective_keys: Set[str] = set()

        # 3. Base role permissions
        if role and role.is_active:
            role_perms = db.scalars(
                select(RolePermission).where(
                    and_(
                        RolePermission.role_id == role.id,
                        RolePermission.allowed.is_(True),
                    )
                )
            ).all()
            perm_ids = [rp.permission_id for rp in role_perms]
            if perm_ids:
                perms = db.scalars(
                    select(Permission).where(
                        and_(
                            Permission.id.in_(perm_ids),
                            Permission.is_active.is_(True),
                        )
                    )
                ).all()
                effective_keys = {p.key for p in perms}

        # 4. User permission overrides (per company)
        overrides = db.scalars(
            select(UserPermissionOverride).where(
                and_(
                    UserPermissionOverride.user_id == user.id,
                    UserPermissionOverride.company_id == company_id,
                )
            )
        ).all()

        for ovr in overrides:
            perm = db.get(Permission, ovr.permission_id)
            if not perm or not perm.is_active:
                continue
            if ovr.effect == OverrideEffect.ALLOW.value:
                effective_keys.add(perm.key)
            elif ovr.effect == OverrideEffect.DENY.value:
                effective_keys.discard(perm.key)

        # 5. Layer 1 Enforcment: Restrict effective permissions to company-enabled modules
        from app.core.module_catalog import PERMISSION_REQUIRED_MODULES
        from app.services.module_access_service import ModuleAccessService

        enabled_modules = ModuleAccessService.get_company_enabled_modules(db, company_id)
        filtered_keys: Set[str] = set()

        for key in effective_keys:
            required_mods = PERMISSION_REQUIRED_MODULES.get(key)
            if not required_mods:
                # Permission has no module restriction (e.g. global capabilities)
                filtered_keys.add(key)
            elif any(m in enabled_modules for m in required_mods):
                # At least one required module is enabled for this company
                filtered_keys.add(key)

        return filtered_keys

    @staticmethod
    def has_permission(
        db: Session,
        user: User,
        company_id: Optional[int],
        permission_key: str,
    ) -> bool:
        """Check if user has a specific permission in the specified company."""
        effective = PermissionService.get_effective_permissions(db, user, company_id)
        return permission_key in effective

    @staticmethod
    def validate_admin_self_lockout(
        db: Session,
        target_user_id: int,
        company_id: Optional[int],
        new_role_id: Optional[int] = None,
        override_permission_key: Optional[str] = None,
        override_effect: Optional[str] = None,
        deactivating_user: bool = False,
    ) -> None:
        """
        Prevent accidental lockout of the last administrator who can manage permissions.
        Ensures at least one active administrator with 'permissions.manage' remains in the company.
        """
        # Find all active users with access to this company
        memberships = db.scalars(
            select(UserCompanyAccess).where(
                and_(
                    UserCompanyAccess.company_id == company_id,
                    UserCompanyAccess.is_active.is_(True),
                )
            )
        ).all()

        admin_count = 0
        for m in memberships:
            u = db.get(User, m.user_id)
            if not u or not u.is_active or u.status != UserStatus.ACTIVE.value:
                continue
            # If target user is being deactivated or changing, skip them in the count
            if u.id == target_user_id and (deactivating_user or override_effect == OverrideEffect.DENY.value):
                continue
            if PermissionService.has_permission(db, u, company_id, "permissions.manage"):
                admin_count += 1

        if admin_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Safety check failed: Cannot remove or revoke administrative permissions from the last active administrator of this company.",
            )
