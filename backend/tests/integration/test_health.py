import json
import logging

from app.core.logging import JsonFormatter


async def test_allowed_origin(client):
    r = await client.get("/health", headers={"Origin": "http://allowed.test"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://allowed.test"
    assert r.headers["access-control-expose-headers"] == "x-request-id"
    assert r.headers["x-request-id"]


async def test_unknown_origin_gets_no_cors_header(client):
    r = await client.get("/health", headers={"Origin": "http://other.test"})
    assert "access-control-allow-origin" not in r.headers


async def test_preflight_allows_the_login_header(client):
    r = await client.options(
        "/health",
        headers={
            "Origin": "http://allowed.test",
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://allowed.test"


async def test_ready_when_database_answers(client):
    r = await client.get("/ready")
    assert (r.status_code, r.json()) == (200, {"status": "ok"})


async def test_ready_is_503_when_database_is_down(client_with_dead_database):
    r = await client_with_dead_database.get("/ready")
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "database_unavailable"


async def test_health_does_not_need_the_database(client_with_dead_database):
    r = await client_with_dead_database.get("/health")
    assert r.status_code == 200


async def test_request_log_is_one_json_line_without_secrets(client):
    lines = []
    handler = logging.Handler()
    handler.emit = lambda record: lines.append(JsonFormatter().format(record))
    logger = logging.getLogger("app")
    logger.addHandler(handler)
    try:
        r = await client.get("/health?token=secret", headers={"Authorization": "Bearer secret"})
    finally:
        logger.removeHandler(handler)

    [line] = lines
    entry = json.loads(line)
    assert entry["request_id"] == r.headers["x-request-id"]
    assert (entry["method"], entry["path"], entry["status"]) == ("GET", "/health", 200)
    assert entry["duration_ms"] >= 0
    assert "secret" not in line
