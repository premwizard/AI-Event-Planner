"""Oversized requests are refused before anything is stored."""

import pytest
from starlette.responses import PlainTextResponse

from app.core.body_limit import DEFAULT_LIMIT, BodyLimitMiddleware
from app.services.csv_import import MAX_BYTES
from tests.conftest import client_for

ORIGIN = {"Origin": "http://allowed.test"}
JSON = {"Content-Type": "application/json"} | ORIGIN
CHUNK = b"x" * 64 * 1024


async def chunks(total: int, sent: list | None = None):
    """A body sent in pieces, which has no Content-Length."""
    for start in range(0, total, len(CHUNK)):
        if sent is not None:
            sent.append(start)
        yield CHUNK[: total - start]


def assert_too_large(response) -> None:
    assert response.status_code == 413, response.text
    assert response.json() == {
        "error": {
            "code": "request_too_large",
            "message": "What you are sending is too large.",
            "details": [],
        }
    }
    assert response.headers["access-control-allow-origin"] == ORIGIN["Origin"]
    assert response.headers["x-request-id"]


async def test_large_content_length_is_refused_without_reading(planner_client):
    sent = []
    headers = JSON | {"Content-Length": str(DEFAULT_LIMIT + 1)}
    body = chunks(DEFAULT_LIMIT + 1, sent)
    assert_too_large(await planner_client.post("/events", content=body, headers=headers))
    assert sent == []


@pytest.mark.parametrize("claimed", [{}, {"Content-Length": "10"}, {"Content-Length": "many"}])
async def test_bytes_are_counted_when_the_length_is_missing_or_wrong(planner_client, claimed):
    sent = []
    total = 5 * DEFAULT_LIMIT
    body = chunks(total, sent)
    assert_too_large(await planner_client.post("/events", content=body, headers=JSON | claimed))
    # Reading stops just past the limit instead of taking in the rest.
    assert len(sent) == DEFAULT_LIMIT // len(CHUNK) + 1


async def test_a_body_at_the_limit_is_read(planner_client):
    response = await planner_client.post("/events", content=chunks(DEFAULT_LIMIT), headers=JSON)
    assert response.status_code == 422


async def test_large_upload_without_length_is_refused(planner_client):
    head = b'--edge\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n\r\n'

    async def upload():
        yield head
        async for chunk in chunks(3 * MAX_BYTES):
            yield chunk

    headers = ORIGIN | {"Content-Type": "multipart/form-data; boundary=edge"}
    response = await planner_client.post("/past-events/import", content=upload(), headers=headers)
    assert_too_large(response)


async def test_import_allows_more_than_ordinary_requests(planner_client):
    # A file of the full 1 MB plus the multipart wrapping must reach the CSV reader.
    files = {"file": ("a.csv", b"x" * MAX_BYTES)}
    response = await planner_client.post("/past-events/import", files=files)
    assert response.json()["error"]["code"] == "invalid_csv"


@pytest.mark.parametrize("path,status", [("/events/7/documents", 200), ("/other", 413)])
async def test_limits_can_be_set_for_paths_with_ids(path, status):
    async def echo_size(scope, receive, send):
        message = await receive()
        await PlainTextResponse(str(len(message["body"])))(scope, receive, send)

    limited = BodyLimitMiddleware(echo_size, {r"/events/[^/]+/documents": DEFAULT_LIMIT * 2})
    async with client_for(limited) as client:
        response = await client.post(path, content=b"x" * (DEFAULT_LIMIT + 1))
    assert response.status_code == status
