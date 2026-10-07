import logging
from datetime import datetime, timezone
from typing import Set, List, Dict, Any, Optional
from sqlalchemy.orm import Session
from sqlalchemy import select, and_
from fastapi import HTTPException, status

from app.core.module_catalog import MODULE_CATALOG, ALL_MODULE_KEYS
from app.models.company_module_access import CompanyModuleAccess
from app.models.company import Company
from app.models.user import User
from app.services.audit_service import AuditService

logger = logging.getLogger(__name__)


class ModuleAccessService:
    @staticmethod
    def get_company_enabled_modules(db: Session, company_id: int) -> Set[str]:
        """Return the set of enabled module keys for the specified company."""
        if not company_id:
            return set()

        records = db.scalars(
            select(CompanyModuleAccess).where(
                and_(
                    CompanyModuleAccess.company_id == company_id,
                    CompanyModuleAccess.enabled.is_(True),
                )
            )
        ).all()
        return {r.module_key for r in records}

    @staticmethod
    def is_module_enabled_for_company(db: Session, company_id: int, module_key: str) -> bool:
        """Check if a specific module is enabled for the specified company."""
        enabled_modules = ModuleAccessService.get_company_enabled_modules(db, company_id)
        return module_key in enabled_modules

    @staticmethod
    def get_company_modules_detailed(db: Session, company_id: int) -> List[Dict[str, Any]]:
        """
        Return all catalog modules with current enabled status and audit metadata
        for the specified company.
        """
        access_map = {
            r.module_key: r
            for r in db.scalars(
                select(CompanyModuleAccess).where(CompanyModuleAccess.company_id == company_id)
            ).all()
        }

        result = []
        for mod in MODULE_CATALOG:
            key = mod["key"]
            rec = access_map.get(key)
            is_enabled = rec.enabled if rec else False

            updater_email = None
            if rec and rec.updated_by:
                updater = db.get(User, rec.updated_by)
                if updater:
                    updater_email = updater.email

            result.append(
                {
                    "key": key,
                    "name": mod["name"],
                    "description": mod["description"],
                    "category": mod["category"],
                    "enabled": is_enabled,
                    "updated_at": rec.updated_at if rec else None,
                    "updated_by": updater_email,
                }
            )
        return result

    @staticmethod
    def set_company_modules(
        db: Session,
        company_id: int,
        enabled_modules: List[str],
        actor_user_id: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        """
        Atomically set module access for a company.
        Strictly validated against ALL_MODULE_KEYS.
        Audits every enable/disable state change.
        """
        company = db.get(Company, company_id)
        if not company:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Company with ID {company_id} not found.",
            )

        # Validate module keys
        invalid_keys = [k for k in enabled_modules if k not in ALL_MODULE_KEYS]
        if invalid_keys:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid module key(s): {', '.join(invalid_keys)}.",
            )

        enabled_set = set(enabled_modules)
        now_utc = datetime.now(timezone.utc)

        existing_records = {
            r.module_key: r
            for r in db.scalars(
                select(CompanyModuleAccess).where(CompanyModuleAccess.company_id == company_id)
            ).all()
        }

        for mod in MODULE_CATALOG:
            key = mod["key"]
            should_be_enabled = key in enabled_set
            rec = existing_records.get(key)

            if rec:
                prev_state = rec.enabled
                if prev_state != should_be_enabled:
                    rec.enabled = should_be_enabled
                    rec.updated_at = now_utc
                    rec.updated_by = actor_user_id

                    # Audit event
                    action = "COMPANY_MODULE_ENABLED" if should_be_enabled else "COMPANY_MODULE_DISABLED"
                    AuditService.log_event(
                        db=db,
                        company_id=company_id,
                        entity_type="CompanyModuleAccess",
                        entity_id=rec.id,
                        action=action,
                        actor_id=actor_user_id,
                        old_value={"module_key": key, "enabled": prev_state},
                        new_value={"module_key": key, "enabled": should_be_enabled},
                    )
            else:
                new_rec = CompanyModuleAccess(
                    company_id=company_id,
                    module_key=key,
                    enabled=should_be_enabled,
                    created_at=now_utc,
                    updated_at=now_utc,
                    created_by=actor_user_id,
                    updated_by=actor_user_id,
                )
                db.add(new_rec)
                db.flush()

                action = "COMPANY_MODULE_ENABLED" if should_be_enabled else "COMPANY_MODULE_DISABLED"
                AuditService.log_event(
                    db=db,
                    company_id=company_id,
                    entity_type="CompanyModuleAccess",
                    entity_id=new_rec.id,
                    action=action,
                    actor_id=actor_user_id,
                    new_value={"module_key": key, "enabled": should_be_enabled},
                )

        db.commit()
        return ModuleAccessService.get_company_modules_detailed(db, company_id)

    @staticmethod
    def initialize_company_modules(
        db: Session,
        company_id: int,
        enabled_modules: Optional[List[str]] = None,
        actor_user_id: Optional[int] = None,
    ) -> None:
        """
        Seed initial module records during company creation.
        If enabled_modules is None or empty, applies minimum secure default:
        ['dashboard', 'bank_accounts'].
        """
        if enabled_modules is None or len(enabled_modules) == 0:
            target_enabled = {"dashboard", "bank_accounts"}
        else:
            target_enabled = set(enabled_modules)

        now_utc = datetime.now(timezone.utc)
        for mod in MODULE_CATALOG:
            key = mod["key"]
            is_enabled = key in target_enabled
            access = CompanyModuleAccess(
                company_id=company_id,
                module_key=key,
                enabled=is_enabled,
                created_at=now_utc,
                updated_at=now_utc,
                created_by=actor_user_id,
                updated_by=actor_user_id,
            )
            db.add(access)

        db.flush()
