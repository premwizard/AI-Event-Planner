"""Refuses oversized requests before the application stores any of them.

The upload parser writes files to disk as they arrive, ahead of the login check, so the
size has to be capped here. Bytes are counted as they pass and are never collected.
"""

import re

from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import error_response

DEFAULT_LIMIT = 1024 * 1024
# Room for the boundaries and headers that a multipart upload puts around its file.
MULTIPART_OVERHEAD = 64 * 1024
MESSAGE = "What you are sending is too large."


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, path_limits: dict[str, int] | None = None):
        """path_limits maps a pattern for the whole path to its own limit in bytes."""
        self.app = app
        self.path_limits = [
            (re.compile(pattern), limit) for pattern, limit in (path_limits or {}).items()
        ]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        limit = self.limit_for(scope)
        claimed = Headers(scope=scope).get("content-length", "")
        # An honest header lets the request be refused without reading any of it.
        if claimed.isdecimal() and int(claimed) > limit:
            response = error_response(413, "request_too_large", MESSAGE)
            await response(scope, receive, send)
            return

        received = 0

        async def counting_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # FastAPI passes this kind of error on while reading a body, and the
                    # application's error handler turns it into the standard reply.
                    raise HTTPException(413, MESSAGE)
            return message

        await self.app(scope, counting_receive, send)

    def limit_for(self, scope: Scope) -> int:
        # The path still carries the prefix when the app is served below one.
        path = scope["path"].removeprefix(scope.get("root_path", ""))
        for pattern, limit in self.path_limits:
            if pattern.fullmatch(path):
                return limit
        return DEFAULT_LIMIT
