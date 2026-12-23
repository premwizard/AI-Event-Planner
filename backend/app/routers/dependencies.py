"""What the endpoints ask FastAPI for, defined once so that they all get the same thing."""

import uuid
from typing import Annotated

from fastapi import Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import current_user_id
from app.core.database import get_session
from app.core.pagination import MAX_LIMIT
from app.models.workspace import Workspace
from app.services.workspaces import get_workspace

# "function" closes the session as soon as the endpoint returns. By default it would stay open
# until the reply is sent, so a client that reads slowly would hold a database connection.
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
UserId = Annotated[uuid.UUID, Depends(current_user_id)]


async def current_workspace(user_id: UserId, session: Session) -> Workspace:
    """The one workspace every query of this request must filter on."""
    return await get_workspace(session, user_id)


CurrentWorkspace = Annotated[Workspace, Depends(current_workspace)]
Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]
