"""What the endpoints ask FastAPI for, defined once so that they all get the same thing."""

import uuid
from typing import Annotated

from fastapi import Depends, Query
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import LoginRequired, bearer_token
from app.core.database import get_session, get_sessions
from app.core.pagination import MAX_LIMIT
from app.models.workspace import Workspace
from app.services.accounts import find_user_id
from app.services.workspaces import get_workspace

# "function" closes the session as soon as the endpoint returns. By default it would stay open
# until the reply is sent, so a client that reads slowly would hold a database connection.
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Sessions = Annotated[async_sessionmaker[AsyncSession], Depends(get_sessions)]


async def current_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_token)],
) -> str:
    if credentials is None:
        raise LoginRequired
    return credentials.credentials


Token = Annotated[str, Depends(current_token)]


async def current_user_id(token: Token, session: Session) -> uuid.UUID:
    return await find_user_id(session, token)


UserId = Annotated[uuid.UUID, Depends(current_user_id)]


async def current_workspace(user_id: UserId, session: Session) -> Workspace:
    """The one workspace every query of this request must filter on."""
    return await get_workspace(session, user_id)


CurrentWorkspace = Annotated[Workspace, Depends(current_workspace)]
Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]
