import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.core.security import get_password_hash, create_access_token
from app.core.enums import UserStatus, OverrideEffect
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.permission import Permission
from app.models.user_company_access import UserCompanyAccess
from app.models.user_permission_override import UserPermissionOverride
from app.services.permission_seeder import seed_permissions_and_roles
from app.services.permission_service import PermissionService


@pytest.fixture
def permissions_setup(db_session: Session):
    seed_permissions_and_roles(db_session)
    company = Company(name="Test FinTech", display_name="Test FinTech", country="US", is_active=True)
    db_session.add(company)
    db_session.flush()

    reviewer_role = db_session.scalar(select(Role).where(Role.name == "Reviewer"))
    user = User(
        company_id=company.id,
        name="Bob Reviewer",
        email="bob@fintech.test",
        password_hash=get_password_hash("Secret123!"),
        role="Reviewer",
        status=UserStatus.ACTIVE.value,
        is_active=True,
        is_super_admin=False,
    )
    db_session.add(user)
    db_session.flush()

    access = UserCompanyAccess(
        user_id=user.id,
        company_id=company.id,
        role_id=reviewer_role.id,
        is_default_company=True,
        is_active=True,
    )
    db_session.add(access)
    db_session.commit()

    return {"company": company, "user": user, "role": reviewer_role}


def test_effective_permissions_role_inheritance(permissions_setup: dict, db_session: Session):
    user = permissions_setup["user"]
    company = permissions_setup["company"]

    effective = PermissionService.get_effective_permissions(db_session, user, company.id)

    # Reviewer has reviews.view, reviews.resolve, but NOT journals.post or users.manage
    assert "reviews.view" in effective
    assert "reviews.resolve" in effective
    assert "journals.post" not in effective
    assert "users.manage" not in effective


def test_permission_user_override_allow_and_deny(permissions_setup: dict, db_session: Session):
    user = permissions_setup["user"]
    company = permissions_setup["company"]

    perm_override_allow = db_session.scalar(select(Permission).where(Permission.key == "rules.create"))
    perm_override_deny = db_session.scalar(select(Permission).where(Permission.key == "reviews.resolve"))

    # Add ALLOW override for rules.create
    db_session.add(
        UserPermissionOverride(
            user_id=user.id,
            company_id=company.id,
            permission_id=perm_override_allow.id,
            effect=OverrideEffect.ALLOW.value,
        )
    )

    # Add DENY override for reviews.resolve
    db_session.add(
        UserPermissionOverride(
            user_id=user.id,
            company_id=company.id,
            permission_id=perm_override_deny.id,
            effect=OverrideEffect.DENY.value,
        )
    )
    db_session.commit()

    effective = PermissionService.get_effective_permissions(db_session, user, company.id)

    # Explicit ALLOW added rules.create
    assert "rules.create" in effective
    # Explicit DENY revoked reviews.resolve even though role has it
    assert "reviews.resolve" not in effective


def test_journals_post_independent_control(permissions_setup: dict, db_session: Session):
    # Ensure journals.post is strictly NOT in default Administrator role
    admin_role = db_session.scalar(select(Role).where(Role.name == "Administrator"))
    role_perms = [rp.permission.key for rp in admin_role.role_permissions if rp.allowed]
    assert "journals.post" not in role_perms
