"""Answers one question: runs the graph, turns its steps into events and saves the end."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from contextlib import aclosing
from dataclasses import dataclass
from typing import Any

from langchain_core.language_models import BaseChatModel
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.types import Command
from langsmith import tracing_context
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.assistant_graph import build_graph
from app.ai.assistant_prompts import NOT_FOUND, SUGGESTED, conversation
from app.ai.assistant_tools import open_tools
from app.ai.citations import CitedText
from app.ai.models import AIError
from app.core.answer_stream import StreamEvent
from app.core.logging import log_crash
from app.mcp_server.scope import ShownPassages, ToolScope
from app.models.assistant import AssistantRun
from app.models.enums import RunStatus
from app.schemas.assistant import RunOut
from app.services.assistant_runs import close_decided, end_run, is_decided
from app.services.assistant_views import (
    STOPPED,
    count_documents,
    earlier_runs,
    unsaved_failure,
)
from app.services.document_failures import AI_BUSY, AI_UNREADABLE
from app.services.document_reader import clean_text
from app.services.search import FoundPassage

SEARCH = "search_documents"
# The planner waits for work on the saved graph, and everything that matters is saved by then.
FINISH_SECONDS = 5


@dataclass(frozen=True)
class AssistantParts:
    """What tests and the demo replace. Without a model nothing can be asked."""

    model: BaseChatModel | None
    # Opened when the API starts.
    checkpointer: BaseCheckpointSaver | None = None
    timeout_seconds: float = 120


class Draft:
    """The answer while it is written, put together from the updates of the graph."""

    def __init__(self, passages: ShownPassages, documents: int):
        self.waiting = False
        self._passages = passages
        self._documents = documents
        self._cited = CitedText()
        self._searched = False
        self._other_results = False
        # Whether the screen shows text that the next request replaces.
        self._shown = False

    @property
    def _nothing_found(self) -> bool:
        """Every search was empty and nothing else was looked at, so there is nothing to say."""
        return self._searched and not self._other_results and not self._passages.shown()

    def take(self, update: dict) -> StreamEvent | None:
        """What the screen should hear about this update."""
        match update:
            case {"type": "request"}:
                # Text before a tool was only the model thinking aloud.
                self._cited = CitedText()
                # Only when no tool did it: the model asked for one that does not exist.
                return self._step("") if self._shown else None
            case {"type": "text", "text": text}:
                return self._show(self._cited.add(text))
            case {"type": "tool", "tool": tool}:
                return self._step(tool)
            case {"type": "result", "tool": tool, "worked": worked}:
                if tool == SEARCH and worked:
                    self._searched = True
                else:
                    self._other_results = True
            case {"type": "waiting"}:
                self.waiting = True
        return None

    def finish(self) -> StreamEvent | None:
        return self._show(self._cited.finish())

    def _step(self, tool: str) -> StreamEvent:
        """The screen drops the text shown so far."""
        self._shown = False
        return StreamEvent("step", {"tool": tool, "documents": self._documents})

    def _show(self, text: str) -> StreamEvent | None:
        # The fixed sentence will take the place of whatever the model writes now.
        if not text or self._nothing_found:
            return None
        self._shown = True
        return StreamEvent("text", {"text": text})

    def answer(self) -> str:
        if self._nothing_found:
            return NOT_FOUND
        answer = clean_text(self._cited.text).strip() or (SUGGESTED if self.waiting else "")
        if not answer:
            raise AIError(AI_UNREADABLE)
        return answer

    def sources(self) -> dict[int, FoundPassage]:
        """Only passages that were really shown to the model. Other numbers are made up."""
        shown = self._passages.shown()
        return {number: shown[number] for number in sorted(self._cited.cited) if number in shown}


async def answer_question(
    parts: AssistantParts, scope: ToolScope, run: AssistantRun
) -> AsyncIterator[StreamEvent]:
    """Always ends the run, also when nobody listens any more. No error leaves it."""
    try:
        yield StreamEvent("started", {"run_id": str(run.id)})
        # Tracing would send questions and documents to another service.
        with tracing_context(enabled=False):
            async with asyncio.timeout(parts.timeout_seconds):
                async with scope.sessions() as session:
                    documents = await count_documents(session, scope.workspace_id, scope.event_id)
                    earlier = await earlier_runs(session, run)
                draft = Draft(scope.passages, documents)
                messages = conversation(earlier, run.question)
                async with aclosing(_run_graph(parts, scope, messages)) as updates:
                    async for update in updates:
                        if event := draft.take(update):
                            yield event
                if event := draft.finish():
                    yield event
        ended = await end_run(
            scope.sessions,
            run,
            RunStatus.WAITING if draft.waiting else RunStatus.DONE,
            answer=draft.answer(),
            sources=draft.sources(),
        )
    except (asyncio.CancelledError, GeneratorExit):
        # The tab was closed or the server stops.
        await _fail(scope, run, STOPPED)
        await _forget_graph(parts, run.id)
        raise
    except Exception as error:
        ended = await _fail(scope, run, _code_of(error))
    if ended.status != RunStatus.WAITING:
        await _forget_graph(parts, run.id)
    name = "failed" if ended.status == RunStatus.FAILED else "done"
    yield StreamEvent(name, {"run": ended.model_dump(mode="json")})


async def _run_graph(
    parts: AssistantParts, scope: ToolScope, messages: list
) -> AsyncIterator[dict[str, Any]]:
    async with open_tools(scope) as tools:
        graph = build_graph(parts.model, tools, parts.checkpointer)
        updates = graph.astream(
            {"messages": messages},
            _config(scope.run_id),
            stream_mode="custom",
            # Saved once, at the end. An answer that breaks off is asked again, not continued.
            durability="exit",
        )
        async with aclosing(updates):
            finished = False
            try:
                async for update in updates:
                    finished = update["type"] == "finished"
                    yield update
            except Exception as error:
                # Only saving the graph comes after this, and nobody will continue it.
                if not finished:
                    raise
                log_crash({}, error)


def _config(run_id: uuid.UUID) -> dict:
    return {"configurable": {"thread_id": str(run_id)}}


def _code_of(error: Exception) -> str:
    if isinstance(error, AIError):
        return error.code
    if isinstance(error, TimeoutError):
        # The model took too long, which passes like any other rush.
        return AI_BUSY
    log_crash({}, error)
    return STOPPED


async def _fail(scope: ToolScope, run: AssistantRun, code: str) -> RunOut:
    try:
        return await _save_failure(scope, run, code)
    except asyncio.CancelledError:
        # The tab was closed in this very moment. Without a second try the run would stay
        # "running" and block the next question.
        await _save_failure(scope, run, code)
        raise


async def _save_failure(scope: ToolScope, run: AssistantRun, code: str) -> RunOut:
    try:
        return await end_run(scope.sessions, run, RunStatus.FAILED, failure=code)
    except Exception as error:
        log_crash({}, error)
        return unsaved_failure(run, code)


async def _forget_graph(parts: AssistantParts, run_id: uuid.UUID) -> None:
    """The cleanup does it when this fails."""
    try:
        async with asyncio.timeout(FINISH_SECONDS):
            await parts.checkpointer.adelete_thread(str(run_id))
    except Exception as error:
        log_crash({}, error)


async def finish_waiting_run(parts: AssistantParts, run_id: uuid.UUID) -> None:
    """Lets the graph go on after the last decision. It ends without asking the model."""
    graph = build_graph(None, [], parts.checkpointer)
    with tracing_context(enabled=False):
        # Another decision at the same moment may have ended it. Resuming would start it anew.
        if (await graph.aget_state(_config(run_id))).next:
            await graph.ainvoke(Command(resume=True), _config(run_id), durability="exit")


async def after_decision(
    sessions: async_sessionmaker[AsyncSession], parts: AssistantParts, run_id: uuid.UUID
) -> None:
    """Ends the run when nothing is left to decide. The decision is saved, so nothing that goes
    wrong here may reach the planner: the cleanup ends the run later."""
    try:
        async with asyncio.timeout(FINISH_SECONDS):
            async with sessions() as session:
                if not await is_decided(session, run_id):
                    return
            await finish_waiting_run(parts, run_id)
            async with sessions() as session:
                await close_decided(session, run_id)
        await _forget_graph(parts, run_id)
    except Exception as error:
        log_crash({}, error)
