from functools import lru_cache
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import Field, StringConstraints, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# An empty line in an env file must stop startup, not surface later as a strange failure.
RequiredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Settings(BaseSettings):
    """Everything that differs between machines. Values come from the environment or .env."""

    # .env also holds values for other tools, such as TEST_DATABASE_URL.
    # Startup errors must not print values: the database URL contains a password.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    database_url: RequiredText
    # NoDecode lets the env file say "a,b" instead of a JSON list.
    cors_origins: Annotated[list[str], NoDecode, Field(min_length=1)]
    auth_issuer: RequiredText
    auth_jwks_url: RequiredText
    auth_audience: RequiredText = "authenticated"
    db_pool_size: int = Field(10, ge=1)
    db_max_overflow: int = Field(5, ge=0)
    # How long a request waits for a free connection before it is told the server is busy.
    db_pool_timeout_seconds: float = Field(5, gt=0)
    # Postgres treats zero as "no limit", which would defeat the purpose.
    statement_timeout_ms: int = Field(5000, gt=0)

    @field_validator("database_url")
    @classmethod
    def use_async_driver(cls, url: str) -> str:
        # Hosting dashboards hand out "postgresql://", which SQLAlchemy maps to another driver.
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    @field_validator("auth_jwks_url")
    @classmethod
    def require_https_for_keys(cls, url: str) -> str:
        # Over plain HTTP anyone on the path could swap in their own keys and sign logins.
        parts = urlsplit(url)
        host = parts.hostname or ""
        local = host in ("localhost", "127.0.0.1") or host.endswith(".test")
        # HTTP clients read these differently, so the host checked here might not be called.
        unclear = "\\" in parts.netloc or "%" in parts.netloc
        if host and not unclear and (parts.scheme == "https" or (parts.scheme == "http" and local)):
            return url
        raise ValueError("must be an https address (http only for local and .test hosts)")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.split(",")
        if isinstance(value, list):
            # Browsers send origins without a trailing slash, so one would never match.
            return [item.strip().rstrip("/") for item in value if item.strip()]
        return value

    @field_validator("cors_origins")
    @classmethod
    def refuse_wildcards(cls, origins: list[str]) -> list[str]:
        if any("*" in origin for origin in origins):
            raise ValueError("wildcard origins are not allowed; list each origin")
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
