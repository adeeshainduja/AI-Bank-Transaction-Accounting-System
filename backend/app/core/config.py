from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AI Bank Transaction Accounting System"
    APP_ENV: str = "development"
    DEBUG: bool = True

    DB_HOST: str = "127.0.0.1"
    DB_PORT: int = 3306
    DB_NAME: str = "ai_bank_accounting"
    DB_USER: str = "root"
    DB_PASSWORD: str = ""

    SECRET_KEY: str = "change-this-secret-key-super-secret-key-must-be-long"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    ALGORITHM: str = "HS256"

    UPLOAD_DIR: str = "uploads"
    ALLOWED_ORIGINS: Union[str, List[str]] = "http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000"

    # Gemini AI configuration
    GEMINI_API_KEY: str | None = None
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GEMINI_CLASSIFICATION_ENABLED: bool = True
    GEMINI_TIMEOUT_SECONDS: int = 60
    GEMINI_MAX_REQUESTS_PER_MINUTE: int = 5
    # Classification memory and rule learning configuration
    CONFIRMED_MAPPING_PROMOTION_COUNT: int = 3

    @property
    def gemini_api_key(self) -> str | None:
        return self.GEMINI_API_KEY

    @property
    def gemini_model(self) -> str:
        return self.GEMINI_MODEL

    @property
    def gemini_classification_enabled(self) -> bool:
        return self.GEMINI_CLASSIFICATION_ENABLED

    @property
    def gemini_timeout_seconds(self) -> int:
        return self.GEMINI_TIMEOUT_SECONDS

    @property
    def gemini_max_requests_per_minute(self) -> int:
        return self.GEMINI_MAX_REQUESTS_PER_MINUTE

    @property
    def confirmed_mapping_promotion_count(self) -> int:
        return self.CONFIRMED_MAPPING_PROMOTION_COUNT

    @property
    def allowed_origins(self) -> List[str]:
        if isinstance(self.ALLOWED_ORIGINS, list):
            return self.ALLOWED_ORIGINS
        if isinstance(self.ALLOWED_ORIGINS, str):
            return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]
        return []

    @property
    def database_url(self) -> str:
        # PyMySQL connection string
        password_part = f":{self.DB_PASSWORD}" if self.DB_PASSWORD else ""
        return (
            f"mysql+pymysql://{self.DB_USER}{password_part}@"
            f"{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}?charset=utf8mb4"
        )

    @field_validator("ALLOWED_ORIGINS", mode="after")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            return [origin.strip() for origin in v.split(",") if origin.strip()]
        return v

    @field_validator("SECRET_KEY", mode="after")
    @classmethod
    def validate_secret_key(cls, v: str) -> str:
        import os
        env = os.getenv("APP_ENV", "development").lower()
        if env == "production" and ("change-this-secret-key" in v or len(v) < 32):
            raise ValueError("In production, SECRET_KEY must be set securely and contain at least 32 characters.")
        return v


settings = Settings()
