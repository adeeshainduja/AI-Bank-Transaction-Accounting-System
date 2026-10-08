import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import select, and_
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.security import verify_password, get_password_hash, create_access_token
from app.core.enums import UserStatus
from app.models.user import User
from app.models.company import Company
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.models.refresh_session import RefreshSession
from app.models.audit_log import AuditLog

logger = logging.getLogger(__name__)

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
REFRESH_TOKEN_EXPIRE_DAYS = 7


def hash_token(token: str) -> str:
    """Generate SHA256 hash of refresh token for safe storage."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class AuthService:
    @staticmethod
    def authenticate_user(
        db: Session,
        email: str,
        password: str,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> User:
        """Authenticate user by email and password, handling failed attempts and lockouts."""
        user = db.scalar(select(User).where(User.email == email))
        now = datetime.now(timezone.utc).replace(tzinfo=None)

        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
            )

        # Check if user is locked
        if user.status == UserStatus.LOCKED.value:
            if user.locked_until and user.locked_until > now:
                remaining_minutes = max(1, int((user.locked_until - now).total_seconds() / 60))
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail=f"Account is temporarily locked due to excessive failed login attempts. Please try again in {remaining_minutes} minutes.",
                )
            else:
                # Lock expired, reset status
                user.status = UserStatus.ACTIVE.value
                user.failed_login_attempts = 0
                user.locked_until = None
                db.flush()

        # Check if user is inactive
        if not user.is_active or user.status == UserStatus.INACTIVE.value:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User account is deactivated. Contact your administrator.",
            )

        # Check if company is deactivated / suspended (unless super admin)
        if not user.is_super_admin and user.company_id:
            user_comp = db.get(Company, user.company_id)
            if user_comp and not user_comp.is_active:
                has_active_comp = db.scalar(
                    select(UserCompanyAccess)
                    .join(Company, Company.id == UserCompanyAccess.company_id)
                    .where(
                        and_(
                            UserCompanyAccess.user_id == user.id,
                            UserCompanyAccess.is_active.is_(True),
                            Company.is_active.is_(True),
                        )
                    )
                )
                if not has_active_comp:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: Company is inactive or suspended.",
                    )

        # Verify password
        if not verify_password(password, user.password_hash):
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= MAX_FAILED_ATTEMPTS:
                user.status = UserStatus.LOCKED.value
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail=f"Account has been locked for {LOCKOUT_MINUTES} minutes due to {MAX_FAILED_ATTEMPTS} consecutive failed login attempts.",
                )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
            )

        # Successful login
        user.failed_login_attempts = 0
        user.locked_until = None
        user.last_login_at = now
        db.commit()

        return user

    @staticmethod
    def create_user_tokens(
        db: Session,
        user: User,
        active_company_id: Optional[int] = None,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Tuple[str, str, Optional[int]]:
        """Create access token and refresh token session."""
        now = datetime.now(timezone.utc).replace(tzinfo=None)

        # Determine active company ID
        company_id = active_company_id
        if company_id is None:
            # Check default membership
            default_membership = db.scalar(
                select(UserCompanyAccess).where(
                    and_(
                        UserCompanyAccess.user_id == user.id,
                        UserCompanyAccess.is_active.is_(True),
                        UserCompanyAccess.is_default_company.is_(True),
                    )
                )
            )
            if default_membership:
                company_id = default_membership.company_id
            elif user.company_id:
                company_id = user.company_id
            else:
                # Any active company membership
                any_membership = db.scalar(
                    select(UserCompanyAccess).where(
                        and_(
                            UserCompanyAccess.user_id == user.id,
                            UserCompanyAccess.is_active.is_(True),
                        )
                    )
                )
                if any_membership:
                    company_id = any_membership.company_id

        # Verify company_id exists in DB; reset to None if stale/invalid
        if company_id is not None:
            comp_exists = db.get(Company, company_id)
            if not comp_exists:
                company_id = None

        # Access token claims
        import uuid
        access_payload = {
            "sub": str(user.id),
            "email": user.email,
            "company_id": company_id,
            "is_super_admin": user.is_super_admin,
            "token_type": "access",
            "jti": str(uuid.uuid4()),
        }
        access_token = create_access_token(
            access_payload,
            expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        )

        # Generate unique refresh token
        import uuid
        raw_refresh_token = create_access_token(
            {"sub": str(user.id), "token_type": "refresh", "jti": str(uuid.uuid4())},
            expires_delta=timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
        )
        refresh_hash = hash_token(raw_refresh_token)
        refresh_expires = now + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)

        # Persist session
        session = RefreshSession(
            user_id=user.id,
            token_hash=refresh_hash,
            expires_at=refresh_expires,
            ip_address=ip_address,
            user_agent=user_agent[:250] if user_agent else None,
        )
        db.add(session)
        db.commit()

        return access_token, raw_refresh_token, company_id

    @staticmethod
    def refresh_access_token(
        db: Session,
        refresh_token: str,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Tuple[str, str, Optional[int]]:
        """Validate refresh token session, rotate refresh token, and return new access token."""
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        token_hash = hash_token(refresh_token)

        session = db.scalar(
            select(RefreshSession).where(
                and_(
                    RefreshSession.token_hash == token_hash,
                    RefreshSession.revoked_at.is_(None),
                )
            )
        )
        if not session or session.expires_at < now:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Refresh token is invalid or expired. Please log in again.",
            )

        user = db.get(User, session.user_id)
        if not user or not user.is_active or user.status != UserStatus.ACTIVE.value:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User account is inactive or locked.",
            )

        # Revoke old session (token rotation)
        session.revoked_at = now
        db.flush()

        # Issue new token pair
        return AuthService.create_user_tokens(
            db=db,
            user=user,
            active_company_id=None,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    @staticmethod
    def revoke_refresh_token(db: Session, refresh_token: str) -> None:
        """Revoke a refresh token on logout."""
        token_hash = hash_token(refresh_token)
        session = db.scalar(select(RefreshSession).where(RefreshSession.token_hash == token_hash))
        if session:
            session.revoked_at = datetime.now(timezone.utc).replace(tzinfo=None)
            db.commit()
