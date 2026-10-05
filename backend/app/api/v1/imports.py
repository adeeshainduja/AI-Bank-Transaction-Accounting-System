from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import select
from app.core.database import get_db
from app.core.exceptions import EntityNotFoundException
from app.models.bank_statement_import import BankStatementImport
from app.schemas.bank_statement_import import BankStatementImportResponse

router = APIRouter(prefix="/imports", tags=["Statement Imports"])


@router.get("", response_model=List[BankStatementImportResponse], summary="List statement imports (Placeholder)")
def list_imports(
    company_id: Optional[int] = Query(None, description="Filter by company ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = select(BankStatementImport)
    if company_id is not None:
        query = query.where(BankStatementImport.company_id == company_id)
    query = query.offset(skip).limit(limit)
    return list(db.scalars(query).all())


@router.get("/{id}", response_model=BankStatementImportResponse, summary="Get statement import by ID (Placeholder)")
def get_import(
    id: int,
    db: Session = Depends(get_db),
):
    stmt = db.get(BankStatementImport, id)
    if not stmt:
        raise EntityNotFoundException("BankStatementImport", id)
    return stmt
