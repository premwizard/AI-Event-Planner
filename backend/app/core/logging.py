import json
import logging
import sys
import time
import traceback
import uuid
from datetime import UTC, datetime

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import error_response

logger = logging.getLogger("app")

# They write a provider's messages into their logs, and those can quote the question.
TALKATIVE = ("google_genai", "langchain_google_genai", "langchain_core", "langgraph")

REQUEST_FIELDS = ("request_id", "method", "path", "status", "duration_ms", "error", "stack")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname.lower(),
            "message": record.getMessage(),
        }
        entry |= {name: getattr(record, name) for name in REQUEST_FIELDS if hasattr(record, name)}
        return json.dumps(entry)


def configure_logging() -> None:
    # The server's own access log prints query strings, which can carry secrets.
    logging.getLogger("uvicorn.access").disabled = True
    for name in TALKATIVE:
        # Loggers below take their level from here.
        logging.getLogger(name).setLevel(logging.CRITICAL + 1)
    if logger.handlers:
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


class ReplyBroken(Exception):
    """Tells the server to drop the connection. It says nothing about the cause, as it is logged."""


class RequestContextMiddleware:
    """Gives each request an id, logs it, and turns crashes into the standard 500.

    Written as plain ASGI so that streamed replies are not buffered.
    """

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid.uuid4().hex
        context = {"request_id": request_id, "method": scope["method"], "path": scope["path"]}
        # Lets error handlers name the request in their own log lines.
        scope.setdefault("state", {})["request_id"] = request_id
        started = time.perf_counter()
        status, broken = None, False

        async def send_with_id(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)["x-request-id"] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception as error:
            log_crash(context, error)
            broken = status is not None
            if not broken:
                response = error_response(500, "internal_error", "Something went wrong")
                await response(scope, receive, send_with_id)
        finally:
            duration = round((time.perf_counter() - started) * 1000, 2)
            # No status means the request died before any reply, for example on disconnect.
            logger.info("request", extra=context | {"status": status, "duration_ms": duration})
        if broken:
            # A half-sent reply cannot be replaced. Raised outside "except", because the server
            # would otherwise log the message of the first error too.
            raise ReplyBroken


def log_crash(context: dict, error: Exception) -> None:
    # Exception messages can quote tokens or request data, so only the type and code path are kept.
    stack = "".join(traceback.format_tb(error.__traceback__))
    logger.error("unhandled error", extra=context | {"error": type(error).__name__, "stack": stack})
