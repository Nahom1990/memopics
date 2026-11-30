from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-driven settings. No secrets are logged."""

    model_config = SettingsConfigDict(extra="ignore", case_sensitive=False)

    app_name: str = "photobook-ai"
    environment: str = Field(
        default="development",
        validation_alias=AliasChoices("ENVIRONMENT", "APP_ENV", "NODE_ENV"),
    )
    log_level: str = Field(default="info", validation_alias=AliasChoices("LOG_LEVEL"))
    sentry_dsn: str | None = Field(default=None, validation_alias=AliasChoices("SENTRY_DSN"))


@lru_cache
def get_settings() -> Settings:
    return Settings()
