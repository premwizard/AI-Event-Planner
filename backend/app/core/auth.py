"""Turns a Supabase login token into the id of the signed-in user."""

import uuid
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import AppError, error_response
from app.core.settings import Settings
from app.core.signing_keys import SigningKeys

# Public-key algorithms only. Allowing a shared-secret one would let anyone who has
# read the public key sign their own tokens.
ALGORITHMS = ["ES256", "RS256"]
# How far this server's clock and the login service's may be apart, in seconds.
CLOCK_DIFFERENCE = 10


class LoginRequired(AppError):
    def __init__(self):
        super().__init__(401, "invalid_login", "Sign in again to continue")


async def handle_login_required(request: Request, error: LoginRequired) -> JSONResponse:
    headers = {"WWW-Authenticate": "Bearer"}
    return error_response(error.status, error.code, error.message, headers=headers)


async def verify_token(token: str, keys: SigningKeys, settings: Settings) -> uuid.UUID:
    try:
        header = jwt.get_unverified_header(token)
        key_id = header.get("kid")
        # Rejected before the key lookup, so junk never reaches the key service.
        if header.get("alg") not in ALGORITHMS or not isinstance(key_id, str):
            raise LoginRequired
        key = await keys.get(key_id)
        if key is None:
            raise LoginRequired
        claims = jwt.decode(
            token,
            key,
            algorithms=ALGORITHMS,
            audience=settings.auth_audience,
            issuer=settings.auth_issuer,
            leeway=CLOCK_DIFFERENCE,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
        return uuid.UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError) as error:
        # The reason is not passed on, as it can quote parts of the token.
        raise LoginRequired from error


# auto_error is off so that a missing token gets the standard error body.
bearer_token = HTTPBearer(auto_error=False)


async def current_user_id(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_token)],
) -> uuid.UUID:
    if credentials is None:
        raise LoginRequired
    state = request.app.state
    return await verify_token(credentials.credentials, state.signing_keys, state.settings)
