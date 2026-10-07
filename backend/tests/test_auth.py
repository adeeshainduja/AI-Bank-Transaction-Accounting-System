import pytest
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.core.security import get_password_hash
from app.core.enums import UserStatus
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.services.permission_seeder import seed_permissions_and_roles


@pytest.fixture
def auth_setup(db_session: Session):
    # Seed permissions and roles
    seed_permissions_and_roles(db_session)

    # Create company
    company = Company(name="Acme Corp", display_name="Acme Corp", country="US", is_active=True)
    db_session.add(company)
    db_session.flush()

    # Create active user
    admin_role = db_session.scalar(select(Role).where(Role.name == "Administrator"))
    user = User(
        company_id=company.id,
        name="Jane Admin",
        email="jane.admin@acme.com",
        password_hash=get_password_hash("Password123!"),
        role="Administrator",
        status=UserStatus.ACTIVE.value,
        is_active=True,
        is_super_admin=True,
    )
    db_session.add(user)
    db_session.flush()

    access = UserCompanyAccess(
        user_id=user.id,
        company_id=company.id,
        role_id=admin_role.id,
        is_default_company=True,
        is_active=True,
    )
    db_session.add(access)
    db_session.commit()

    return {"company": company, "user": user, "role": admin_role}


def test_login_success(client: TestClient, auth_setup: dict):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "jane.admin@acme.com", "password": "Password123!"},
    )
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert "refresh_token" in data
    assert data["company_id"] == auth_setup["company"].id


def test_login_invalid_password_and_lockout(client: TestClient, auth_setup: dict, db_session: Session):
    # 4 invalid attempts
    for _ in range(4):
        res = client.post(
            "/api/v1/auth/login",
            json={"email": "jane.admin@acme.com", "password": "WrongPassword"},
        )
        assert res.status_code == 401

    # 5th attempt locks the account
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "jane.admin@acme.com", "password": "WrongPassword"},
    )
    assert res.status_code == 423
    assert "locked" in res.json()["message"].lower()

    # Even with correct password, now locked
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "jane.admin@acme.com", "password": "Password123!"},
    )
    assert res.status_code == 423


def test_auth_me_and_refresh(client: TestClient, auth_setup: dict):
    # Login
    login_res = client.post(
        "/api/v1/auth/login",
        json={"email": "jane.admin@acme.com", "password": "Password123!"},
    )
    tokens = login_res.json()
    access_token = tokens["access_token"]
    refresh_token = tokens["refresh_token"]

    # Call /me with Bearer token
    headers = {"Authorization": f"Bearer {access_token}"}
    me_res = client.get("/api/v1/auth/me", headers=headers)
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["email"] == "jane.admin@acme.com"
    assert "permissions" in me_data
    assert "dashboard.view" in me_data["permissions"]

    # Refresh token
    refresh_res = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert refresh_res.status_code == 200
    new_tokens = refresh_res.json()
    assert "access_token" in new_tokens
    assert new_tokens["access_token"] != access_token

    # Logout
    logout_res = client.post("/api/v1/auth/logout", json={"refresh_token": new_tokens["refresh_token"]})
    assert logout_res.status_code == 200

    # Old refresh token invalid
    retry_refresh = client.post("/api/v1/auth/refresh", json={"refresh_token": new_tokens["refresh_token"]})
    assert retry_refresh.status_code == 401
