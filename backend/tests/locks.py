"""Makes requests meet at a locked row, so a race runs the same way every time.

Needs the real_planner fixture: requests sharing one connection cannot wait on each other.
"""

import asyncio
import uuid

from sqlalchemy import select, text

from app.models.event import Event

# Sessions waiting for a lock in this test database, and in no other one.
WAITING = text(
    "SELECT count(*) FROM pg_stat_activity "
    "WHERE datname = current_database() AND wait_event_type = 'Lock'"
)


async def wait_for_waiters(app, count: int) -> None:
    async with asyncio.timeout(5), app.state.sessions() as observer:
        while await observer.scalar(WAITING) < count:
            # Postgres keeps showing the same activity until the transaction ends.
            await observer.rollback()
            await asyncio.sleep(0.01)


async def race(app, event_id: str, *requests):
    """Queue the requests behind the event's row, in this order, then let them all run."""
    async with app.state.sessions() as holder:
        query = select(Event.id).where(Event.id == uuid.UUID(event_id)).with_for_update()
        await holder.execute(query)
        tasks = []
        for request in requests:
            tasks.append(asyncio.create_task(request()))
            # Fails here if a request ever stops waiting for the row.
            await wait_for_waiters(app, len(tasks))
        await holder.commit()
    return await asyncio.gather(*tasks)
