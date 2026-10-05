from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException, DuplicateResourceException
from app.core.security import get_password_hash
from app.models.company import Company
from app.models.user import User
from app.schemas.user import UserCreate, UserResponse

router = APIRouter(prefix="/users", tags=["Users"])


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED, summary="Create user")
def create_user(
    user_in: UserCreate,
    db: Session = Depends(get_db),
):
    company = db.get(Company, user_in.company_id)
    if not company:
        raise EntityNotFoundException("Company", user_in.company_id)

    existing = db.scalar(select(User).where(User.email == user_in.email))
    if existing:
        raise DuplicateResourceException(f"User with email '{user_in.email}' already exists")

    user_data = user_in.model_dump()
    password = user_data.pop("password")
    user = User(**user_data, password_hash=get_password_hash(password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.get("", response_model=List[UserResponse], summary="List users")
def list_users(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(User)
    if company_id is not None:
        query = query.where(User.company_id == company_id)
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=UserResponse, summary="Get user by ID")
def get_user(
    id: int,
    db: Session = Depends(get_db),
):
    user = db.get(User, id)
    if not user:
        raise EntityNotFoundException("User", id)
    return user
