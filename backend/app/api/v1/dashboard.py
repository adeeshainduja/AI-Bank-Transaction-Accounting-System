from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.dashboard import DashboardSummaryResponse
from app.services.dashboard_service import DashboardService

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
    dependencies=[Depends(require_company_module("dashboard"))],
)


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    summary="Get aggregated dashboard summary",
)
def get_dashboard_summary(
    company_id: int = Query(..., description="Target company ID"),
    start_date: date = Query(..., description="Start of reporting period (YYYY-MM-DD)"),
    end_date: date = Query(..., description="End of reporting period (YYYY-MM-DD)"),
    bank_account_id: Optional[int] = Query(None, description="Optional bank account filter"),
    db: Session = Depends(get_db),
):
    """
    Fetch comprehensive dashboard metrics, cash flow timeline, category breakdown,
    unresolved review items, bank accounts, imports, and recent transactions.
    """
    return DashboardService.get_summary(
        db=db,
        company_id=company_id,
        start_date=start_date,
        end_date=end_date,
        bank_account_id=bank_account_id,
    )
