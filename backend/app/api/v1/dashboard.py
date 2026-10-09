from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.dashboard import DashboardSummaryResponse, DashboardPeriodsResponse
from app.services.dashboard_service import DashboardService, _get_month_end

from app.api.deps import require_company_module

router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
    dependencies=[Depends(require_company_module("dashboard"))],
)


@router.get(
    "/periods",
    response_model=DashboardPeriodsResponse,
    summary="Get available reporting periods for a company",
)
def get_dashboard_periods(
    company_id: int = Query(..., description="Target company ID"),
    db: Session = Depends(get_db),
):
    """
    Fetch all available reporting periods (months/years) that have transactions or statements for the company,
    along with the default period selection.
    """
    return DashboardService.get_available_periods(db=db, company_id=company_id)


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    summary="Get aggregated dashboard summary",
)
def get_dashboard_summary(
    company_id: int = Query(..., description="Target company ID"),
    start_date: Optional[date] = Query(None, description="Start of reporting period (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="End of reporting period (YYYY-MM-DD)"),
    year: Optional[int] = Query(None, description="Optional reporting year (e.g. 2026)"),
    month: Optional[int] = Query(None, description="Optional reporting month (1-12)"),
    bank_account_id: Optional[int] = Query(None, description="Optional bank account filter"),
    db: Session = Depends(get_db),
):
    """
    Fetch comprehensive dashboard metrics, cash flow timeline, category breakdown,
    unresolved review items, bank accounts, imports, and recent transactions.
    """
    if year is not None and month is not None:
        start_date = date(year, month, 1)
        end_date = _get_month_end(year, month)
    elif start_date is None or end_date is None:
        start_date, end_date = DashboardService.get_default_period_dates(db, company_id)

    return DashboardService.get_summary(
        db=db,
        company_id=company_id,
        start_date=start_date,
        end_date=end_date,
        bank_account_id=bank_account_id,
    )
