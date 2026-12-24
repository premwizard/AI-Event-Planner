"""What the tools of one question may touch. The model neither sees nor chooses any of it."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.embedding import Embedder
from app.core.errors import AppError
from app.models.workspace import Workspace
from app.services.search import FoundPassage


class ShownPassages:
    """The passages the model was given during one question, by their number: 1 for [1]."""

    def __init__(self):
        self._numbers: dict[uuid.UUID, int] = {}
        self._passages: dict[int, FoundPassage] = {}

    def number(self, passage: FoundPassage) -> int:
        """One that an earlier search found keeps its number."""
        number = self._numbers.setdefault(passage.id, len(self._numbers) + 1)
        self._passages.setdefault(number, passage)
        return number

    def shown(self) -> dict[int, FoundPassage]:
        """In the order of their numbers."""
        return dict(self._passages)


@dataclass(frozen=True)
class ToolScope:
    sessions: async_sessionmaker[AsyncSession]
    embedder: Embedder | None
    workspace_id: uuid.UUID
    event_id: uuid.UUID
    run_id: uuid.UUID
    # Filled by the searches, and read afterwards for the sources of the answer.
    passages: ShownPassages = field(default_factory=ShownPassages)

    @asynccontextmanager
    async def open(self) -> AsyncIterator[tuple[AsyncSession, Workspace]]:
        """A session for one tool call, and the workspace the services ask for."""
        async with self.sessions() as session:
            workspace = await session.get(Workspace, self.workspace_id)
            if workspace is None:
                raise AppError(404, "workspace_required", "Workspace not found")
            yield session, workspace
