"""Stands in for the assistant's model: it streams prepared answers and remembers its prompts."""

import asyncio

from langchain_core.messages import AIMessageChunk
from langchain_core.messages.tool import tool_call_chunk


def calls(*tools: tuple[str, str], text: str = "") -> list[AIMessageChunk]:
    """An answer that asks for tools, each given by its name and its arguments as JSON."""
    chunks = [
        tool_call_chunk(name=name, args=args, id=f"call-{number}", index=number)
        for number, (name, args) in enumerate(tools)
    ]
    return [AIMessageChunk(text), AIMessageChunk("", tool_call_chunks=chunks)]


SEARCH = ("search_documents", '{"query": "deposit"}')
SUMMARY = ("event_summary", "{}")
TASK = ("propose_task", '{"title": "Pay the deposit", "due_date": "2027-03-01"}')


class Hang:
    """The model stops writing here, until the request is ended from outside."""


class FakeChat:
    """Gives its answers one after the other, and repeats the last.

    An answer is a text, or a list of pieces: texts, chunks, Hang, and errors, which are raised.
    """

    def __init__(self, *answers):
        self.answers = list(answers)
        self.prompts: list = []
        # The names of the tools that came with each request.
        self.tools: list[list[str]] = []
        self.hanging = asyncio.Event()
        self.ended = asyncio.Event()

    def bind_tools(self, tools):
        return _WithTools(self, [tool.name for tool in tools])

    def astream(self, messages):
        return self.stream(messages, [])

    async def stream(self, messages, tools):
        self.prompts.append(messages)
        self.tools.append(tools)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        try:
            for piece in answer if isinstance(answer, list) else [answer]:
                if isinstance(piece, Exception):
                    raise piece
                if piece is Hang:
                    self.hanging.set()
                    await asyncio.Event().wait()
                piece = AIMessageChunk(piece) if isinstance(piece, str) else piece
                # As a real model does: one id for each answer.
                yield piece.model_copy(update={"id": f"answer-{len(self.prompts)}"})
        finally:
            self.ended.set()


class _WithTools:
    def __init__(self, chat: FakeChat, tools: list[str]):
        self.chat, self.tools = chat, tools

    def astream(self, messages):
        return self.chat.stream(messages, self.tools)
