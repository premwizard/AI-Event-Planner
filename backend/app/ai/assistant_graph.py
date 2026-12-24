"""The steps of one answer: ask the model, run its tools, and wait when something was suggested.

While it runs, the graph writes small updates, which assistant_answer.py turns into the reply:
request (a new request starts), text, tool, result and waiting.
"""

import asyncio
from collections.abc import Sequence
from contextlib import aclosing
from typing import Annotated, TypedDict

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import (
    AIMessage,
    AnyMessage,
    SystemMessage,
    ToolMessage,
    message_chunk_to_message,
)
from langchain_core.tools import BaseTool
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph, add_messages
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import interrupt

from app.ai.assistant_prompts import LAST_REQUEST, SYSTEM
from app.ai.models import AIError, explain_failure
from app.core.logging import log_crash
from app.services.document_failures import AI_BUSY, AI_UNREADABLE

MAX_ROUNDS = 6
# In one round. More at once would only be a model that has lost its way.
MAX_CALLS = 5
RETRY_AFTER_SECONDS = 2
# The tools that store a suggestion are named like this.
PROPOSES = "propose_"


class AssistantState(TypedDict, total=False):
    messages: Annotated[list[AnyMessage], add_messages]
    rounds: int
    # A busy service gets one more try in each answer.
    retried: bool
    # Whether the last round stored a suggestion.
    proposed: bool


def build_graph(
    model: BaseChatModel | None,
    tools: Sequence[BaseTool],
    checkpointer: BaseCheckpointSaver | None,
) -> CompiledStateGraph:
    """Without a model and tools it can still finish an answer that waits for the planner."""
    by_name = {tool.name: tool for tool in tools}

    async def ask_model(state: AssistantState) -> AssistantState:
        last = state.get("rounds", 0) >= MAX_ROUNDS
        asked = model.bind_tools(tools) if tools and not last else model
        system = SystemMessage(SYSTEM + (LAST_REQUEST if last else ""))
        get_stream_writer()({"type": "request"})
        answer, retried = await _ask(
            asked, [system, *state["messages"]], state.get("retried", False)
        )
        return {"messages": [answer], "retried": retried}

    async def run_tools(state: AssistantState) -> AssistantState:
        write = get_stream_writer()
        results, proposed = [], False
        # One after the other, so that an answer never uses more than one database connection.
        for number, call in enumerate(state["messages"][-1].tool_calls):
            tool = by_name.get(call["name"])
            if tool is None or number >= MAX_CALLS:
                reason = "No such tool" if tool is None else "Too many tools at once. Ask again"
                results.append(_result(call, reason, worked=False))
                continue
            write({"type": "tool", "tool": tool.name})
            result = await _use(tool, call)
            worked = result.status == "success"
            write({"type": "result", "tool": tool.name, "worked": worked})
            proposed = proposed or (worked and tool.name.startswith(PROPOSES))
            results.append(result)
        return {"messages": results, "rounds": state.get("rounds", 0) + 1, "proposed": proposed}

    async def wait_for_planner(state: AssistantState) -> AssistantState:
        # Alone in its node, because the node runs again from its start after the decision.
        get_stream_writer()({"type": "waiting"})
        interrupt("decision")
        return {}

    def after_model(state: AssistantState) -> str:
        wants_tools = bool(state["messages"][-1].tool_calls)
        return "run_tools" if wants_tools and state.get("rounds", 0) < MAX_ROUNDS else END

    def after_tools(state: AssistantState) -> str:
        return "wait_for_planner" if state["proposed"] else "ask_model"

    graph = StateGraph(AssistantState)
    graph.add_node("ask_model", ask_model)
    graph.add_node("run_tools", run_tools)
    graph.add_node("wait_for_planner", wait_for_planner)
    graph.add_edge(START, "ask_model")
    graph.add_conditional_edges("ask_model", after_model, ["run_tools", END])
    graph.add_conditional_edges("run_tools", after_tools, ["wait_for_planner", "ask_model"])
    graph.add_edge("wait_for_planner", END)
    return graph.compile(checkpointer=checkpointer)


async def _ask(model, messages: list[AnyMessage], retried: bool) -> tuple[AIMessage, bool]:
    """The whole answer, and whether the one extra try is used up. Raises AIError."""
    write = get_stream_writer()
    while True:
        answer, shown = None, False
        try:
            async with aclosing(model.astream(messages)) as pieces:
                async for piece in pieces:
                    answer = piece if answer is None else answer + piece
                    if text := piece.text:
                        shown = True
                        write({"type": "text", "text": text})
            break
        except Exception as error:
            failure = explain_failure(error)
        # Raised out here, so that the provider's own message is not attached to it.
        if failure.code != AI_BUSY or shown or retried:
            raise failure
        retried = True
        await asyncio.sleep(RETRY_AFTER_SECONDS)
    if answer is None:
        raise AIError(AI_UNREADABLE)
    return message_chunk_to_message(answer), retried


async def _use(tool: BaseTool, call: dict) -> ToolMessage:
    try:
        result = await tool.ainvoke({**call, "type": "tool_call"})
    except Exception as error:
        # Our own tools answer their failures themselves, so this is the connection to them.
        log_crash({}, error)
        return _result(call, "This did not work", worked=False)
    # Only the text: the library adds ids that some services refuse.
    return _result(call, str(result.text), worked=result.status == "success")


def _result(call: dict, text: str, *, worked: bool) -> ToolMessage:
    status = "success" if worked else "error"
    return ToolMessage(text, name=call["name"], tool_call_id=call["id"] or "", status=status)
