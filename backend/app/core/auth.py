"""Who sent a request, and the reply when that is not known."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer

from app.core.errors import AppError, error_response

# auto_error is off so that a missing token gets the standard error body.
bearer_token = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Caller:
    """Who is asking, for requests that come before a login."""

    # As the server reports it. Behind a proxy, the server has to be told to trust that proxy.
    address: str
    # Returns once the caller has closed the connection.
    left: Callable[[], Awaitable[object]]


class LoginRequired(AppError):
    def __init__(self):
        super().__init__(401, "invalid_login", "Sign in again to continue")


async def handle_login_required(request: Request, error: LoginRequired) -> JSONResponse:
    headers = {"WWW-Authenticate": "Bearer"}
    return error_response(error.status, error.code, error.message, headers=headers)
