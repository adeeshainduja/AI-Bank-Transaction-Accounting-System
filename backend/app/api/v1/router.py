from fastapi import APIRouter
from app.api.v1.health import router as health_router
from app.api.v1.auth import router as auth_router
from app.api.v1.permissions import router as permissions_router
from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.companies import router as companies_router
from app.api.v1.users import router as users_router
from app.api.v1.bank_accounts import router as bank_accounts_router
from app.api.v1.chart_of_accounts import router as chart_of_accounts_router, coa_router
from app.api.v1.contacts import router as contacts_router
from app.api.v1.imports import router as imports_router
from app.api.v1.transactions import router as transactions_router
from app.api.v1.reviews import router as reviews_router
from app.api.v1.rules import router as rules_router
from app.api.v1.audit_logs import router as audit_logs_router
from app.api.v1.ai import router as ai_router

api_v1_router = APIRouter()

api_v1_router.include_router(health_router)
api_v1_router.include_router(auth_router)
api_v1_router.include_router(permissions_router)
api_v1_router.include_router(dashboard_router)
api_v1_router.include_router(companies_router)
api_v1_router.include_router(users_router)
api_v1_router.include_router(bank_accounts_router)
api_v1_router.include_router(chart_of_accounts_router)
api_v1_router.include_router(coa_router)
api_v1_router.include_router(contacts_router)
api_v1_router.include_router(imports_router)
api_v1_router.include_router(transactions_router)
api_v1_router.include_router(reviews_router)
api_v1_router.include_router(rules_router)
api_v1_router.include_router(audit_logs_router)
api_v1_router.include_router(ai_router)
