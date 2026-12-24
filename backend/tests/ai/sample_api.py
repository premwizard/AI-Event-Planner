"""The real API with a stand-in for the assistant's model, for the browser tests and the demo:
no key and no internet. Start it like the API: uvicorn tests.ai.sample_api:create_app --factory

It reads only the question: "task" and "message" suggest one, "choose" suggests the first
catering quote, and "busy" fails as if the free requests had run out. Anything else is answered
with the first passage that is found.
SAMPLE_CHAT_SECONDS is the pause between two words.
"""

import asyncio
import json
import os
from dataclasses import replace

from langchain_core.exceptions import ModelRateLimitError
from langchain_core.messages import AIMessageChunk, HumanMessage, ToolMessage

from app import main
from tests.ai.fake_chat import calls


def _reply(messages: list) -> str | list[AIMessageChunk]:
    # Earlier suggestions stand before the question.
    question = next(m for m in reversed(messages) if isinstance(m, HumanMessage)).text
    question = question.split("</suggestions_so_far>")[-1].strip()
    last = messages[-1]
    if "busy" in question.lower():
        raise ModelRateLimitError("429")
    if isinstance(last, ToolMessage):
        if last.status == "error":
            return last.text
        result = json.loads(last.text)
        if quotes := result.get("quotes"):
            choice = json.dumps({"quote_id": quotes[0]["quote_id"]})
            return calls(("propose_quote", choice), text="I can choose this one.")
        found = result.get("passages")
        return f"{found[0]['text']} {found[0]['number']}" if found else "Nothing."
    if "task" in question.lower():
        task = json.dumps({"title": "Pay the deposit", "due_date": None})
        return calls(("propose_task", task), text="I can add this task.")
    if "message" in question.lower():
        body = "Hello,\n\ncould you confirm the final number of guests?\n\nThank you"
        message = json.dumps({"recipient": "The caterer", "body": body})
        return calls(("propose_message", message), text="Here is a draft.")
    if "choose" in question.lower():
        return calls(("compare_quotes", '{"category": "catering"}'))
    return calls(("search_documents", json.dumps({"query": question[:300]})))


class SampleChat:
    def bind_tools(self, tools):
        return self

    async def astream(self, messages):
        reply = _reply(messages)
        if isinstance(reply, str):
            reply = [AIMessageChunk(f"{word} ") for word in reply.split()]
        for piece in reply:
            await asyncio.sleep(float(os.environ.get("SAMPLE_CHAT_SECONDS", "0")))
            yield piece


def create_app():
    app = main.create_app()
    app.state.assistant = replace(app.state.assistant, model=SampleChat())
    return app
