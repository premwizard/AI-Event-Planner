import logging
from collections.abc import Mapping

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from starlette.exceptions import HTTPException

# The logger set up in core/logging.py, which imports this module and so cannot be imported here.
logger = logging.getLogger("app")

HTTP_CODES = {404: "not_found", 405: "method_not_allowed", 413: "request_too_large"}


class AppError(Exception):
    """An expected failure whose message is safe to show to the user."""

    def __init__(self, status: int, code: str, message: str, details: list | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or []


def error_response(
    status: int,
    code: str,
    message: str,
    details: list | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    """The one error shape every client can rely on."""
    body = {"error": {"code": code, "message": message, "details": details or []}}
    return JSONResponse(jsonable_encoder(body), status_code=status, headers=headers)


async def handle_app_error(request: Request, error: AppError) -> JSONResponse:
    if error.status >= 500:
        log_server_error(request, error)
    return error_response(error.status, error.code, error.message, error.details)


def log_server_error(request: Request, error: AppError) -> None:
    context = {
        "request_id": getattr(request.state, "request_id", None),
        "method": request.method,
        "path": request.url.path,
        "status": error.status,
    }
    # The cause's message can hold connection details or tokens, so only its type is logged.
    if cause := error.__cause__ or error.__context__:
        context["error"] = type(cause).__name__
    logger.error(error.code, extra=context)


async def handle_pool_timeout(request: Request, error: PoolTimeoutError) -> JSONResponse:
    # Every connection is in use. This is overload, not a fault, and the client may retry.
    busy = AppError(503, "server_busy", "The server is busy. Please try again")
    busy.__cause__ = error
    return await handle_app_error(request, busy)


async def handle_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    # Only the location and reason are returned; the rejected input may be private.
    details = [
        {"field": ".".join(str(part) for part in item["loc"]), "message": item["msg"]}
        for item in error.errors()
    ]
    return error_response(422, "validation_error", "Some values are not valid", details)


async def handle_http_error(request: Request, error: HTTPException) -> JSONResponse:
    code = HTTP_CODES.get(error.status_code, "http_error")
    return error_response(error.status_code, code, str(error.detail), headers=error.headers)


def register_error_handlers(app: FastAPI) -> None:
    # Unexpected exceptions are handled by the request middleware, inside CORS.
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(HTTPException, handle_http_error)
    app.add_exception_handler(PoolTimeoutError, handle_pool_timeout)
