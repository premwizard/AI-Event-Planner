import json
import logging
import uuid

import pytest

from app.core.errors import AppError
from app.core.logging import JsonFormatter


@pytest.fixture
def log_lines():
    """Log lines as they are really written, including the extra fields caplog.text omits."""
    lines = []
    handler = logging.Handler()
    handler.emit = lambda record: lines.append(JsonFormatter().format(record))
    logger = logging.getLogger("app")
    logger.addHandler(handler)
    yield lines
    logger.removeHandler(handler)


@pytest.fixture
def secret() -> str:
    # Made at run time: a literal would show up in the logged source lines of a traceback.
    return uuid.uuid4().hex


@pytest.fixture
def failing_routes(app, secret):
    @app.get("/test/app-error")
    async def app_error():
        raise AppError(409, "taken", "Already taken", [{"field": "name"}])

    @app.get("/test/validation")
    async def validation(count: int):
        return count

    @app.get("/test/crash")
    async def crash():
        message = f"password={secret}"
        raise RuntimeError(message)

    @app.get("/test/outage")
    async def outage():
        message = f"password={secret}"
        raise AppError(503, "unavailable", "Try again later") from ConnectionError(message)


async def test_app_error(client, failing_routes):
    r = await client.get("/test/app-error")
    assert r.status_code == 409
    assert r.json() == {
        "error": {"code": "taken", "message": "Already taken", "details": [{"field": "name"}]}
    }


async def test_validation_error_names_the_field_without_echoing_input(client, failing_routes):
    r = await client.get("/test/validation?count=private-value")
    assert r.status_code == 422
    error = r.json()["error"]
    assert error["code"] == "validation_error"
    assert error["details"][0]["field"] == "query.count"
    assert "private-value" not in r.text


@pytest.mark.parametrize(
    "method,path,status,code",
    [("GET", "/nowhere", 404, "not_found"), ("POST", "/health", 405, "method_not_allowed")],
)
async def test_routing_errors(client, method, path, status, code):
    r = await client.request(method, path)
    assert r.status_code == status
    assert r.json()["error"]["code"] == code
    assert r.json()["error"]["details"] == []


async def test_crash_is_a_generic_500_the_browser_can_read(
    client, failing_routes, log_lines, secret
):
    r = await client.get("/test/crash", headers={"Origin": "http://allowed.test"})
    assert r.status_code == 500
    assert r.json() == {
        "error": {"code": "internal_error", "message": "Something went wrong", "details": []}
    }
    assert r.headers["access-control-allow-origin"] == "http://allowed.test"
    assert r.headers["x-request-id"]
    entries = [json.loads(line) for line in log_lines]
    assert "RuntimeError" in [entry.get("error") for entry in entries]
    assert secret not in "".join(log_lines)


async def test_server_side_app_error_logs_the_type_of_its_cause(
    client, failing_routes, log_lines, secret
):
    r = await client.get("/test/outage")
    assert r.status_code == 503
    [entry] = [json.loads(line) for line in log_lines if json.loads(line)["level"] == "error"]
    assert (entry["error"], entry["path"]) == ("ConnectionError", "/test/outage")
    assert entry["request_id"] == r.headers["x-request-id"]
    assert secret not in "".join(log_lines)


async def test_expected_client_errors_are_not_logged_as_errors(client, failing_routes, log_lines):
    await client.get("/test/app-error")
    assert [json.loads(line)["level"] for line in log_lines] == ["info"]
