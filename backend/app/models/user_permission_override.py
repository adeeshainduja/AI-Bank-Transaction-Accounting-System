from typing import TYPE_CHECKING
from sqlalchemy import Integer, String, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base import TimestampMixin
from app.core.enums import OverrideEffect

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.company import Company
    from app.models.permission import Permission


class UserPermissionOverride(Base, TimestampMixin):
    __tablename__ = "user_permission_overrides"
    __table_args__ = (
        UniqueConstraint("user_id", "company_id", "permission_id", name="uq_user_perm_override"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    company_id: Mapped[int] = mapped_column(Integer, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False, index=True)
    permission_id: Mapped[int] = mapped_column(Integer, ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False, index=True)
    effect: Mapped[str] = mapped_column(String(20), default=OverrideEffect.ALLOW.value, nullable=False)

    # Relationships
    user: Mapped["User"] = relationship("User", back_populates="permission_overrides")
    company: Mapped["Company"] = relationship("Company")
    permission: Mapped["Permission"] = relationship("Permission", back_populates="overrides")
