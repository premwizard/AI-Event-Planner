"""Planners who ask the assistant while the others work, each in a workspace of their own."""

import random
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.document import Document
from app.models.enums import DocumentKind, DocumentStatus
from app.models.passage import DocumentPassage
from app.models.user import User
from app.services.accounts import start_login
from tests.load.seed_data import build_workspace

EVENTS = 20
# The stand-in repeats it word by word, so its length decides how long an answer takes.
CLAUSE = "The deposit is half of the hire fee and is due on signing. " * 6


async def build_asker(session: AsyncSession, number: int, chooser: random.Random) -> dict:
    """A login and an event with a contract to ask about."""
    user = User(id=uuid.uuid4(), email=f"asker{number}@example.test", password_hash="none")
    session.add(user)
    await session.flush()
    login = await start_login(session, user)
    ids = await build_workspace(session, user.id, f"Asker {number}", EVENTS, chooser)
    workspace_id = ids["workspace_id"]
    event_id = uuid.UUID(ids["active_event_ids"][0])
    document = Document(
        id=uuid.uuid4(),
        workspace_id=workspace_id,
        event_id=event_id,
        kind=DocumentKind.CONTRACT,
        filename="contract.txt",
        content_type="text/plain",
        size=len(CLAUSE),
        content_hash=f"{number:064}",
        storage_key=f"load/{number}",
        status=DocumentStatus.READY,
        page_count=1,
    )
    session.add(document)
    await session.flush()
    session.add(
        DocumentPassage(
            workspace_id=workspace_id,
            event_id=event_id,
            document_id=document.id,
            page=1,
            position=0,
            text=CLAUSE.strip(),
            text_hash=f"{number:064}",
        )
    )
    await session.commit()
    return {"token": login.token, "event_id": str(event_id)}
