"""Asks the assistant in tests, and reads its streamed answer."""

import json
import uuid

from langgraph.checkpoint.memory import InMemorySaver

from app.ai.assistant_answer import AssistantParts


def use_chat(app, chat, **changes) -> None:
    app.state.assistant = AssistantParts(chat, **{"checkpointer": InMemorySaver()} | changes)


def question(text="When is the deposit due?", request_id=None) -> dict:
    return {"question": text, "request_id": str(request_id or uuid.uuid4())}


def read_events(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.split("\n\n"):
        if block and not block.startswith(":"):
            name, data = block.split("\n")
            events.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return events


async def send(client, event_id, *args, **kwargs):
    url = f"/events/{event_id}/assistant/questions"
    return await client.post(url, json=question(*args, **kwargs))


async def ask(client, event_id, *args, **kwargs) -> list[tuple[str, dict]]:
    r = await send(client, event_id, *args, **kwargs)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/event-stream")
    return read_events(r.text)


async def look(client, event_id) -> dict:
    r = await client.get(f"/events/{event_id}/assistant")
    assert r.status_code == 200, r.text
    return r.json()
