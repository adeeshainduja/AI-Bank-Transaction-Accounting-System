import os
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.exceptions import AppException
from app.api.v1.router import api_v1_router


from app.core.database import SessionLocal
from app.services.permission_seeder import seed_permissions_and_roles

from app.core.schema_check import verify_db_schema_version

logger = logging.getLogger("app.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure upload directory exists
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    # Safe check of database schema revision
    verify_db_schema_version()
    # Automatically seed permission catalog and default roles
    try:
        with SessionLocal() as db:
            seed_permissions_and_roles(db)
    except Exception as e:
        # If database connection is not up or tables not yet migrated, do not crash lifespan
        pass
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Production-oriented Backend Foundation for AI Bank Transaction Classification & Accounting System",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS Middleware configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)


def get_cors_headers(request: Request) -> dict:
    origin = request.headers.get("origin")
    allowed = settings.allowed_origins
    if origin and ("*" in allowed or origin in allowed or origin.rstrip("/") in [o.rstrip("/") for o in allowed]):
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "*",
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Expose-Headers": "*",
        }
    return {}


@app.middleware("http")
async def ensure_cors_headers(request: Request, call_next):
    origin = request.headers.get("origin")
    allowed = settings.allowed_origins
    is_allowed = origin and ("*" in allowed or origin in allowed or origin.rstrip("/") in [o.rstrip("/") for o in allowed])

    try:
        response = await call_next(request)
    except Exception as exc:
        logger.exception("Unhandled error processing request %s %s: %s", request.method, request.url.path, exc)
        headers = {}
        if is_allowed:
            headers = {
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Credentials": "true",
                "Access-Control-Allow-Methods": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Expose-Headers": "*",
            }
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": "An internal server error occurred",
                "details": str(exc) if settings.DEBUG else None,
            },
            headers=headers,
        )

    if is_allowed and "access-control-allow-origin" not in response.headers:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Methods"] = "*"
        response.headers["Access-Control-Allow-Headers"] = "*"
        response.headers["Access-Control-Expose-Headers"] = "*"

    return response


# Exception Handlers
@app.exception_handler(AppException)
async def app_exception_handler(request: Request, exc: AppException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.message,
            "details": exc.details,
        },
        headers=get_cors_headers(request),
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    errors = []
    for error in exc.errors():
        field = " -> ".join(str(loc) for loc in error.get("loc", []))
        errors.append({
            "field": field,
            "message": error.get("msg"),
            "type": error.get("type"),
        })
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "success": False,
            "message": "Request validation failed",
            "details": errors,
        },
        headers=get_cors_headers(request),
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail,
            "details": None,
        },
        headers=get_cors_headers(request),
    )


@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled server exception on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "success": False,
            "message": "An internal server error occurred",
            "details": str(exc) if settings.DEBUG else None,
        },
        headers=get_cors_headers(request),
    )


# Register API Router
app.include_router(api_v1_router, prefix="/api/v1")


@app.get("/", summary="Root index")
def root_index():
    return {
        "app": settings.APP_NAME,
        "environment": settings.APP_ENV,
        "docs": "/docs",
        "api_v1": "/api/v1",
    }
