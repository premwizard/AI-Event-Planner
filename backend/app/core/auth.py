"""How a request shows who is signed in, and the reply when it does not."""

from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer

from app.core.errors import AppError, error_response

# auto_error is off so that a missing token gets the standard error body.
bearer_token = HTTPBearer(auto_error=False)


class LoginRequired(AppError):
    def __init__(self):
        super().__init__(401, "invalid_login", "Sign in again to continue")


async def handle_login_required(request: Request, error: LoginRequired) -> JSONResponse:
    headers = {"WWW-Authenticate": "Bearer"}
    return error_response(error.status, error.code, error.message, headers=headers)
