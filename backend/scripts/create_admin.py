import argparse
import sys
import os

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from sqlalchemy import select
from app.core.database import SessionLocal
from app.core.security import get_password_hash
from app.core.enums import UserStatus
from app.models.user import User
from app.services.permission_seeder import seed_permissions_and_roles


def create_admin(email: str, password: str, name: str):
    """
    Bootstrap initial platform Super Administrator without creating or associating
    any companies, bank accounts, Chart of Accounts, or company memberships.
    The Super Administrator is a pure platform-level administrator.
    """
    with SessionLocal() as db:
        print("🌱 Seeding permissions and default system roles...")
        seed_permissions_and_roles(db)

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
            user.company_id = None
        else:
            user = User(
                company_id=None,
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
            print(f"👤 Created platform super administrator user: {user.name} ({user.email})")

        db.commit()
        print("✅ Super Administrator account ready for login (no company required)!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create or bootstrap super administrator account")
    parser.add_argument("--email", default="admin@example.com", help="Admin email address")
    parser.add_argument("--password", default="Admin@123456", help="Admin password")
    parser.add_argument("--name", default="Super Administrator", help="Admin display name")

    args = parser.parse_args()
    create_admin(args.email, args.password, args.name)
