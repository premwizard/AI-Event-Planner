from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.overview import OverviewItem, Today
from app.services import overview

router = APIRouter(tags=["events"])


@router.get("/events/overview", response_model=Page[OverviewItem])
async def read_overview(
    today: Today,
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    items, next_cursor = await overview.list_overview(session, workspace.id, today, cursor, limit)
    return {"items": items, "next_cursor": next_cursor}
