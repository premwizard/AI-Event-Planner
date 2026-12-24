from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import Field, SecretStr, StringConstraints, field_validator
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
    db_pool_size: int = Field(10, ge=1)
    db_max_overflow: int = Field(5, ge=0)
    # How long a request waits for a free connection before it is told the server is busy.
    db_pool_timeout_seconds: float = Field(5, gt=0)
    # Postgres treats zero as "no limit", which would defeat the purpose.
    statement_timeout_ms: int = Field(5000, gt=0)

    # Uploaded files. Outside the source tree, so they cannot end up in git. A full path, because
    # the API and the worker may start in different folders.
    storage_folder: Path = Path.home() / ".event-planner" / "files"
    uploads_per_hour: int = Field(20, ge=1)

    # Both empty means that quotes are typed in by hand. Written as provider:model.
    ai_model: str = ""
    ai_api_key: SecretStr = SecretStr("")
    ai_timeout_seconds: float = Field(90, gt=0)
    # Documents read at the same time by one worker.
    worker_jobs: int = Field(2, ge=1)

    # Finds passages by meaning. Empty means that search uses keywords only.
    embedding_model: str = ""
    # The model is downloaded here once. The API and the worker need the same folder.
    embedding_folder: Path = Path.home() / ".event-planner" / "models"
    questions_per_hour: int = Field(30, ge=1)
    # Answers that one API process writes at the same time.
    answers_at_once: int = Field(20, ge=1)
    answer_timeout_seconds: float = Field(120, gt=0)

    @field_validator("database_url")
    @classmethod
    def use_async_driver(cls, url: str) -> str:
        # Hosting dashboards hand out "postgresql://", which SQLAlchemy maps to another driver.
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    @field_validator("storage_folder", "embedding_folder")
    @classmethod
    def use_a_full_path(cls, folder: Path) -> Path:
        if folder.parts[:1] == ("~",):
            folder = Path.home().joinpath(*folder.parts[1:])
        # An empty value arrives as the current folder, so this refuses it too.
        if not folder.is_absolute():
            raise ValueError("write the full path of the folder, or start it with ~/")
        return folder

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
