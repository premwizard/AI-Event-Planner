"""Hourly limits per workspace, counted in Postgres so that they hold across copies of the API."""

import uuid

from sqlalchemy import case
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.base import utc_now
from app.models.usage import UsageCount


async def count_use(
    session: AsyncSession, workspace_id: uuid.UUID, action: str, limit: int
) -> None:
    """Counts one use, or refuses it. The caller commits, so a use that fails is not counted."""
    hour = utc_now().replace(minute=0, second=0, microsecond=0)
    new = insert(UsageCount).values(
        id=uuid.uuid4(), workspace_id=workspace_id, action=action, hour=hour, count=1
    )
    # One statement, so two requests at the same moment cannot both take the last place.
    query = new.on_conflict_do_update(
        index_elements=["workspace_id", "action"],
        set_={
            "count": case((UsageCount.hour == hour, UsageCount.count + 1), else_=1),
            "hour": hour,
        },
    ).returning(UsageCount.count)
    if await session.scalar(query) > limit:
        message = f"You can do this {limit} times an hour. Please try again later"
        raise AppError(429, "hourly_limit", message)
