from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.routing import APIRoute

from app.core.auth import Caller
from app.core.errors import handle_app_error
from app.core.rate_limit import TryLater
from app.routers.dependencies import Session, Token
from app.schemas.account import LoginOut, SignIn, SignUp
from app.services import accounts


class TryLaterRoute(APIRoute):
    """Adds the Retry-After header to a refusal that knows how long the wait is."""

    def get_route_handler(self) -> Callable:
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                return await handler(request)
            except TryLater as error:
                reply = await handle_app_error(request, error)
                reply.headers["Retry-After"] = str(error.seconds)
                return reply

        return handle


async def current_caller(request: Request) -> Caller:
    async def left() -> None:
        # The body has been read by now, so the only news can be that the caller has gone.
        while (await request.receive())["type"] != "http.disconnect":
            pass

    # Forwarding headers are the server's business: anyone can send them. See Caller.
    return Caller(request.client.host if request.client else "", left)


From = Annotated[Caller, Depends(current_caller)]
router = APIRouter(prefix="/auth", tags=["accounts"], route_class=TryLaterRoute)


@router.post("/sign-up", status_code=201, response_model=LoginOut)
async def sign_up(data: SignUp, session: Session, caller: From):
    return await accounts.sign_up(session, data, caller)


@router.post("/sign-in", response_model=LoginOut)
async def sign_in(data: SignIn, session: Session, caller: From):
    return await accounts.sign_in(session, data, caller)


@router.post("/sign-out", status_code=204)
async def sign_out(token: Token, session: Session):
    await accounts.sign_out(session, token)
