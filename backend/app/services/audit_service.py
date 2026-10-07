from typing import Any, Optional
from sqlalchemy.orm import Session
from app.models.audit_log import AuditLog


class AuditService:
    @staticmethod
    def log_event(
        db: Session,
        company_id: int,
        entity_type: str,
        entity_id: int,
        action: str,
        old_value: Optional[Any] = None,
        new_value: Optional[Any] = None,
        user_id: Optional[int] = None,
        actor_id: Optional[int] = None,
        ai_or_user: str = "USER",
    ) -> AuditLog:
        """Create an append-only audit trail record."""
        effective_user_id = user_id if user_id is not None else actor_id
        audit_entry = AuditLog(
            company_id=company_id,
            user_id=effective_user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            old_value=old_value,
            new_value=new_value,
            ai_or_user=ai_or_user,
        )
        db.add(audit_entry)
        db.commit()
        db.refresh(audit_entry)
        return audit_entry
