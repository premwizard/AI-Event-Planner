"""What a client is told when the database fails, and what is written to the log."""

import json
import logging

import pytest
from sqlalchemy import text

from app.core.logging import JsonFormatter
from app.main import create_app
from app.routers.dependencies import Session
from tests.conftest import JWKS, client_for

# Runs with the statement, so it would be quoted by any message that repeats the statement.
SECRET = "private-value"

FAILURES = {
    "cancelled": ["SELECT pg_sleep(5)"],
    "lock_timeout": ["SET LOCAL lock_timeout = 20", "LOCK TABLE events IN ACCESS EXCLUSIVE MODE"],
    "lost": ["SELECT pg_terminate_backend(pg_backend_pid())"],
    "data": ["SELECT CAST(:secret AS int)"],
    "query": ["SELECT * FROM no_such_table"],
}


@pytest.fixture
def log_entries():
    entries = []
    handler = logging.Handler()
    handler.emit = lambda record: entries.append(json.loads(JsonFormatter().format(record)))
    logger = logging.getLogger("app")
    logger.addHandler(handler)
    yield entries
    logger.removeHandler(handler)


@pytest.fixture
async def failing_client(settings):
    """A client for an app with a route that runs each kind of failing statement."""
    app = create_app(settings.model_copy(update={"statement_timeout_ms": 300}))

    @app.get("/test/{kind}")
    async def fail(kind: str, session: Session):
        for statement in FAILURES[kind]:
            values = {"secret": SECRET} if ":secret" in statement else {}
            await session.execute(text(statement), values)

    async with client_for(app) as client:
        yield client
    await app.state.engine.dispose()


@pytest.mark.parametrize(
    "kind,status,code,error",
    [
        ("cancelled", 503, "server_busy", "QueryCanceled"),
        ("lock_timeout", 503, "server_busy", "LockNotAvailable"),
        ("lost", 503, "database_unavailable", "AdminShutdown"),
        # These are mistakes in the application, and trying again would not help.
        ("data", 500, "internal_error", "DataError"),
        ("query", 500, "internal_error", "ProgrammingError"),
    ],
)
async def test_failed_statement(failing_client, session, log_entries, kind, status, code, error):
    if kind == "lock_timeout":
        await session.execute(text("LOCK TABLE events IN ROW SHARE MODE"))
    r = await failing_client.get(f"/test/{kind}")
    assert (r.status_code, r.json()["error"]["code"]) == (status, code)
    assert r.json()["error"]["details"] == []

    [entry] = [entry for entry in log_entries if entry["level"] == "error"]
    assert (entry["error"], entry["request_id"]) == (error, r.headers["x-request-id"])
    for line in (r.text, json.dumps(log_entries)):
        assert SECRET not in line


async def test_the_next_request_after_a_lost_connection_works(failing_client):
    await failing_client.get("/test/lost")
    assert (await failing_client.get("/ready")).status_code == 200


async def test_unreachable_database_is_503_everywhere(
    client_with_dead_database, good_auth, log_entries, monkeypatch
):
    keys = client_with_dead_database._transport.app.state.signing_keys
    monkeypatch.setattr(keys.client, "fetch_data", lambda: JWKS)
    for path in ("/events", "/workspaces/me", "/ready"):
        r = await client_with_dead_database.get(path, headers=good_auth)
        assert (r.status_code, r.json()["error"]["code"]) == (503, "database_unavailable")
    errors = [entry["error"] for entry in log_entries if entry["level"] == "error"]
    assert errors == ["OperationalError"] * 3
    assert "database.test" not in json.dumps(log_entries)
