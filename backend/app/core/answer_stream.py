"""Sends an answer while it is written. The writing is a task of its own, so that it can save its
end in peace when the listener is gone."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import aclosing
from dataclasses import dataclass

from fastapi.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.core.errors import AppError
from app.core.logging import log_crash

# Something is sent at least this often, or proxies and the browser give the connection up.
KEEP_OPEN_SECONDS = 15


@dataclass(frozen=True)
class StreamEvent:
    name: str
    data: dict

    def encode(self) -> str:
        # JSON escapes line breaks, so the data is always one line.
        return f"event: {self.name}\ndata: {json.dumps(self.data)}\n\n"


def _end(work: asyncio.Task) -> None:
    """Once only: a second cancel would break off the saving that the first one started."""
    if not work.cancelling():
        work.cancel()


class AnswerStream(StreamingResponse):
    """Ends the work as soon as the client is gone, not only when the next piece is sent."""

    media_type = "text/event-stream"

    def __init__(self, work: asyncio.Task, events: asyncio.Queue):
        # Proxies must neither keep the answer nor collect it before they pass it on.
        headers = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
        super().__init__(_lines(events), headers=headers)
        self.work = work

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        gone = asyncio.create_task(self.listen_for_disconnect(receive))
        # The end of the work also ends the lines below.
        gone.add_done_callback(lambda _: _end(self.work))
        try:
            await self.stream_response(send)
        except OSError:
            # Some servers report a closed connection like this. It is not a fault.
            pass
        finally:
            _end(self.work)
            gone.cancel()


async def _lines(events: asyncio.Queue) -> AsyncIterator[str]:
    while True:
        try:
            event = await asyncio.wait_for(events.get(), KEEP_OPEN_SECONDS)
        except TimeoutError:
            yield ": still working\n\n"
            continue
        if event is None:
            return
        yield event.encode()


class RunningAnswers:
    """The answers this process is writing. Only so many at once."""

    def __init__(self, at_once: int):
        self._free = at_once
        self._work: set[asyncio.Task] = set()

    def take_place(self) -> None:
        """Followed by start(), or by give_back() when it does not come to that."""
        if self._free <= 0:
            raise AppError(503, "ai_busy", "The assistant is busy. Try again shortly.")
        self._free -= 1

    def give_back(self) -> None:
        self._free += 1

    def start(self, answer: AsyncIterator[StreamEvent]) -> AnswerStream:
        # Without a limit, because a slow reader must not hold up the work. An answer is small.
        events: asyncio.Queue[StreamEvent | None] = asyncio.Queue()
        work = asyncio.create_task(_collect(answer, events))
        self._work.add(work)

        def ended(_: asyncio.Task) -> None:
            self._work.discard(work)
            self.give_back()
            events.put_nowait(None)
            if not work.cancelled() and (error := work.exception()):
                log_crash({}, error)

        work.add_done_callback(ended)
        return AnswerStream(work, events)

    async def stop(self) -> None:
        """For when the server stops. Waits until each answer has saved its end."""
        for work in self._work:
            _end(work)
        await asyncio.gather(*self._work, return_exceptions=True)


async def _collect(answer: AsyncIterator[StreamEvent], events: asyncio.Queue) -> None:
    async with aclosing(answer):
        async for event in answer:
            events.put_nowait(event)
