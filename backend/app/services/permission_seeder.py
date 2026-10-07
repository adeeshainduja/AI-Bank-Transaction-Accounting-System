import logging
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.models.permission import Permission
from app.models.role import Role
from app.models.role_permission import RolePermission
from app.core.permissions_catalog import PERMISSION_CATALOG, SYSTEM_ROLES_CONFIG

logger = logging.getLogger(__name__)


def seed_permissions_and_roles(db: Session) -> None:
    """Ensure all 48 permissions and 5 system roles are populated in the database."""
    # 1. Seed / sync permissions
    existing_perms = {p.key: p for p in db.scalars(select(Permission)).all()}
    created_perms_count = 0

    for item in PERMISSION_CATALOG:
        key = item["key"]
        if key not in existing_perms:
            perm = Permission(
                key=key,
                module=item["module"],
                action=item["action"],
                description=item.get("description"),
                is_active=True,
            )
            db.add(perm)
            existing_perms[key] = perm
            created_perms_count += 1
        else:
            # Update description or module if modified
            perm = existing_perms[key]
            perm.module = item["module"]
            perm.action = item["action"]
            perm.description = item.get("description")

    db.flush()

    # 2. Seed / sync system roles
    existing_roles = {r.name: r for r in db.scalars(select(Role).where(Role.company_id.is_(None))).all()}

    for role_name, config in SYSTEM_ROLES_CONFIG.items():
        if role_name not in existing_roles:
            role = Role(
                company_id=None,
                name=role_name,
                description=config["description"],
                is_system_role=config["is_system_role"],
                is_active=True,
            )
            db.add(role)
            db.flush()
            existing_roles[role_name] = role
        else:
            role = existing_roles[role_name]
            role.description = config["description"]
            role.is_system_role = True

        # Assign permissions to role
        assigned_keys = set()
        if config.get("wildcard"):
            # Exclude specified keys, e.g. journals.post
            exclude_keys = set(config.get("exclude", []))
            assigned_keys = {k for k in existing_perms.keys() if k not in exclude_keys}
        else:
            assigned_keys = set(config.get("permissions", []))

        # Fetch current role permissions
        current_rp = {rp.permission_id: rp for rp in db.scalars(select(RolePermission).where(RolePermission.role_id == role.id)).all()}

        for key in assigned_keys:
            perm = existing_perms.get(key)
            if not perm:
                continue
            if perm.id not in current_rp:
                rp = RolePermission(role_id=role.id, permission_id=perm.id, allowed=True)
                db.add(rp)
            else:
                current_rp[perm.id].allowed = True

    db.commit()
    logger.info("Permissions and system roles seeded successfully.")
