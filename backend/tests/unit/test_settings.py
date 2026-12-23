import pytest
from pydantic import ValidationError

from app.core.settings import Settings


def test_missing_database_url_names_the_setting(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValidationError, match="database_url"):
        Settings(_env_file=None)


@pytest.mark.parametrize("origin", ["*", "https://*.example.test"])
def test_wildcard_origin_is_rejected(valid_env, origin):
    with pytest.raises(ValidationError, match="wildcard"):
        Settings(_env_file=None, cors_origins=[origin])


def test_origins_are_a_comma_separated_list(valid_env, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "http://one.test, http://two.test/ ,")
    assert Settings(_env_file=None).cors_origins == ["http://one.test", "http://two.test"]


def test_origins_cannot_be_empty(valid_env, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", " , ")
    with pytest.raises(ValidationError, match="cors_origins"):
        Settings(_env_file=None)


def test_defaults(valid_env):
    settings = Settings(_env_file=None)
    assert settings.auth_audience == "authenticated"
    assert (settings.db_pool_size, settings.db_max_overflow) == (10, 5)
    assert settings.statement_timeout_ms == 5000


def test_statement_timeout_cannot_be_switched_off(valid_env):
    with pytest.raises(ValidationError, match="statement_timeout_ms"):
        Settings(_env_file=None, statement_timeout_ms=0)


def test_plain_postgres_url_uses_the_async_driver(valid_env, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:secret@db.test:6543/postgres")
    url = Settings(_env_file=None).database_url
    assert url == "postgresql+psycopg://user:secret@db.test:6543/postgres"


@pytest.mark.parametrize("name", ["DATABASE_URL", "AUTH_ISSUER", "AUTH_JWKS_URL", "AUTH_AUDIENCE"])
def test_empty_values_are_rejected_by_name(valid_env, monkeypatch, name):
    monkeypatch.setenv(name, "  ")
    with pytest.raises(ValidationError, match=name.lower()):
        Settings(_env_file=None)


def test_startup_errors_do_not_print_values(valid_env, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:s3cret@h.test/d")
    monkeypatch.delenv("AUTH_ISSUER")
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None)
    assert "auth_issuer" in str(error.value)
    assert "s3cret" not in str(error.value)


def test_pool_wait_is_short_by_default(valid_env):
    assert Settings(_env_file=None).db_pool_timeout_seconds == 5
