import argparse
import sys
import os

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from sqlalchemy import select
from app.core.database import SessionLocal
from app.core.security import get_password_hash
from app.core.enums import UserStatus
from app.models.company import Company
from app.models.user import User
from app.models.role import Role
from app.models.user_company_access import UserCompanyAccess
from app.services.permission_seeder import seed_permissions_and_roles


def create_admin(email: str, password: str, name: str, company_name: str = "Default Company"):
    with SessionLocal() as db:
        print("🌱 Seeding permissions and default system roles...")
        seed_permissions_and_roles(db)

        # Check or create default company
        company = db.scalar(select(Company).where(Company.name == company_name))
        if not company:
            company = Company(
                name=company_name,
                display_name=company_name,
                country="US",
                is_active=True,
            )
            db.add(company)
            db.flush()
            print(f"🏢 Created company: {company.name} (ID: {company.id})")

        # Check existing user
        user = db.scalar(select(User).where(User.email == email))
        if user:
            print(f"⚠️ User with email {email} already exists. Updating credentials and superadmin status...")
            user.password_hash = get_password_hash(password)
            user.is_super_admin = True
            user.status = UserStatus.ACTIVE.value
            user.is_active = True
            user.failed_login_attempts = 0
            user.locked_until = None
        else:
            user = User(
                company_id=company.id,
                name=name,
                email=email,
                password_hash=get_password_hash(password),
                role="Administrator",
                status=UserStatus.ACTIVE.value,
                is_active=True,
                is_super_admin=True,
                failed_login_attempts=0,
            )
            db.add(user)
            db.flush()
            print(f"👤 Created administrator user: {user.name} ({user.email})")

        # Assign Administrator role in Company Access
        admin_role = db.scalar(select(Role).where(Role.name == "Administrator"))
        if admin_role:
            access = db.scalar(
                select(UserCompanyAccess).where(
                    UserCompanyAccess.user_id == user.id,
                    UserCompanyAccess.company_id == company.id,
                )
            )
            if not access:
                access = UserCompanyAccess(
                    user_id=user.id,
                    company_id=company.id,
                    role_id=admin_role.id,
                    is_default_company=True,
                    is_active=True,
                )
                db.add(access)

        db.commit()
        print("✅ Super Administrator account ready for login!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create or bootstrap super administrator account")
    parser.add_argument("--email", default="admin@example.com", help="Admin email address")
    parser.add_argument("--password", default="Admin@123456", help="Admin password")
    parser.add_argument("--name", default="Super Administrator", help="Admin display name")
    parser.add_argument("--company", default="Global Financial Corp", help="Company name")

    args = parser.parse_args()
    create_admin(args.email, args.password, args.name, args.company)
