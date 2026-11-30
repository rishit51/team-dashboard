from functools import lru_cache
from pathlib import Path

from pydantic import Field, PostgresDsn, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL, make_url

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Application configuration; environment variables override the root .env."""

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    postgres_host: str = Field(default="127.0.0.1", min_length=1)
    postgres_port: int = Field(default=8050, ge=1, le=65535)
    postgres_user: str = Field(default="postgres", min_length=1)
    postgres_password: SecretStr = SecretStr("postgres")
    postgres_db: str = Field(default="inventory", min_length=1)

    # Preserve the existing URL variables as optional overrides.
    dev_database: PostgresDsn | None = Field(default=None, repr=False)
    test_database: PostgresDsn | None = Field(default=None, repr=False)

    secret: SecretStr = SecretStr("SECRET")
    access_token_lifetime_seconds: int = Field(default=3600, gt=0)

    @property
    def async_database_url(self) -> URL:
        if self.dev_database is not None:
            return make_url(str(self.dev_database)).set(drivername="postgresql+asyncpg")
        return URL.create(
            drivername="postgresql+asyncpg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )

    @property
    def sync_database_url(self) -> URL:
        return self.async_database_url.set(drivername="postgresql+psycopg2")

    @property
    def test_database_url(self) -> URL:
        if self.test_database is None:
            raise ValueError("TEST_DATABASE must be configured to run database tests")
        return make_url(str(self.test_database)).set(drivername="postgresql+psycopg2")


@lru_cache
def get_settings() -> Settings:
    """Share one validated configuration across the application."""
    return Settings()
