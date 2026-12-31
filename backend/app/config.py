from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", extra="ignore"
    )
    app_env: str = "development"
    database_url: str = "postgresql+psycopg://mailpilot:mailpilot@localhost:5432/mailpilot"
    database_maintenance: bool = False
    redis_url: str = "redis://localhost:6379/0"
    secret_key: str = ""
    frontend_url: str = "http://localhost:3000"
    additional_frontend_url: str = ""
    backend_url: str = "http://127.0.0.1:8000"
    mail_sandbox: bool = True
    embedded_jobs: bool = False
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = ""
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""
    microsoft_tenant_id: str = "common"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    groq_no_training_confirmed: bool = False
    gemini_paid_no_training_confirmed: bool = False
    openai_no_training_confirmed: bool = False
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"
    openclaw_gateway_token: str = ""
    openclaw_gateway_port: int = Field(default=18789, ge=1, le=65535)
    storage_path: Path = Path("storage")
    storage_in_database: bool = False
    storage_bucket: str = ""
    storage_access_key: str = ""
    storage_secret_key: str = ""
    storage_endpoint: str | None = None
    storage_region: str = "us-east-1"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @field_validator("database_url")
    @classmethod
    def select_postgres_driver(cls, url: str) -> str:
        scheme, separator, address = url.partition("://")
        if separator and scheme in {"postgres", "postgresql"}:
            return "postgresql+psycopg://" + address
        return url

    def ai_provider_ready(self, provider: str) -> bool:
        if provider == "openclaw":
            return self.app_env == "development" and bool(self.openclaw_gateway_token.strip())
        if provider == "groq":
            return bool(self.groq_api_key and self.groq_no_training_confirmed)
        if provider == "gemini":
            return bool(self.gemini_api_key and self.gemini_paid_no_training_confirmed)
        return bool(provider == "openai" and self.openai_api_key and self.openai_no_training_confirmed)

    @property
    def frontend_origins(self) -> tuple[str, ...]:
        return tuple(url.rstrip("/") for url in (self.frontend_url, self.additional_frontend_url) if url)

    @property
    def production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def settings() -> Settings:
    return Settings()
