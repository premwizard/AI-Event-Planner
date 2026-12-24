import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request

from app.routers.dependencies import CurrentWorkspace, Session, Sessions
from app.schemas.search import SearchOut, SearchText, SourceOut
from app.services.search import search_passages

router = APIRouter(tags=["search"])


@router.get("/events/{event_id}/search", response_model=SearchOut)
async def search(
    event_id: uuid.UUID,
    q: Annotated[SearchText, Query()],
    request: Request,
    workspace: CurrentWorkspace,
    session: Session,
    sessions: Sessions,
):
    # The connection that checked the login goes back before the question is embedded.
    await session.commit()
    found = await search_passages(sessions, request.app.state.embedder, workspace.id, event_id, q)
    return SearchOut(
        passages=[
            SourceOut(
                document_id=passage.document_id,
                filename=passage.filename,
                page=passage.page,
                heading=passage.heading,
                quote=passage.text,
            )
            for passage in found
        ]
    )
