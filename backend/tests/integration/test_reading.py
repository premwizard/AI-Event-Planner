"""Reading a document: every way it can end, and that running a job twice changes nothing."""

import traceback
import uuid
from types import SimpleNamespace

import pytest
from langchain_core.exceptions import ModelAuthenticationError, ModelRateLimitError

from app.jobs import tasks
from app.models.enums import DocumentStatus
from app.services import document_processing
from app.services.document_processing import Tools, TryLater, set_state
from app.services.document_text import Interrupted
from tests.ai.fake_model import FakeModel, reading
from tests.quote_helpers import quote_data, read_with, upload
from tests.unit.pdf_helpers import draw_pdf, make_pdf, picture_page, picture_pdf


@pytest.fixture
async def document(planner_client, event):
    return (await upload(planner_client, event.id)).json()


def document_uuid(document) -> uuid.UUID:
    return uuid.UUID(document["id"])


async def look(client, document) -> dict:
    return (await client.get(f"/documents/{document['id']}")).json()


async def test_a_quote_becomes_a_draft_with_its_problems(planner_client, app, document):
    await read_with(app, FakeModel(), document["id"])
    after = await look(planner_client, document)
    assert (after["status"], after["page_count"], after["failure"]) == ("ready", 1, None)
    quote = (await planner_client.get(f"/vendor-quotes/{after['quote_id']}")).json()
    assert (quote["vendor_name"], quote["total"]) == ("Green Fork Kitchen", "6180.00")
    assert (quote["status"], quote["selected"]) == ("draft", False)
    assert [problem["code"] for problem in quote["problems"]] == ["tax_not_stated"]
    pages = (await planner_client.get(f"/documents/{document['id']}/pages")).json()
    assert quote["items"][0]["source"]["words"] in pages[0]["text"]


async def test_a_second_run_changes_nothing(planner_client, app, document, event):
    model = FakeModel()
    await read_with(app, model, document["id"])
    await read_with(app, model, document["id"])
    quotes = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    assert (len(quotes), len(model.prompts)) == (1, 1)


async def test_a_busy_service_keeps_the_upload_and_tries_again(planner_client, app, document):
    model = FakeModel(ModelRateLimitError("429"), reading())
    with pytest.raises(TryLater):
        await read_with(app, model, document["id"])
    waiting = await look(planner_client, document)
    assert (waiting["status"], waiting["failure"]["code"]) == ("queued", "ai_busy")
    assert "tried again by itself" in waiting["failure"]["message"]
    # The text is saved already, so the next try goes straight to the model.
    await read_with(app, model, document["id"])
    after = await look(planner_client, document)
    assert (after["status"], after["failure"]) == ("ready", None)


async def test_the_last_try_ends_in_a_plain_reason(planner_client, app, document):
    await read_with(app, FakeModel(ModelRateLimitError("429")), document["id"], last_try=True)
    after = await look(planner_client, document)
    assert (after["status"], after["failure"]["code"]) == ("failed", "ai_busy")
    assert "Try again later" in after["failure"]["message"]


async def test_a_refused_key_is_not_tried_again(planner_client, app, document):
    await read_with(app, FakeModel(ModelAuthenticationError("no")), document["id"])
    assert (await look(planner_client, document))["failure"]["code"] == "ai_refused"


async def test_without_a_key_the_quote_is_typed_beside_the_text(
    planner_client, app, document, event
):
    await read_with(app, None, document["id"])
    after = await look(planner_client, document)
    assert (after["status"], after["failure"]["code"]) == ("failed", "ai_not_set_up")
    assert (await planner_client.get(f"/documents/{document['id']}/pages")).json() != []
    path, body = f"/events/{event.id}/vendor-quotes", quote_data(document_id=document["id"])
    assert (await planner_client.post(path, json=body)).status_code == 201
    typed = await look(planner_client, document)
    assert (typed["status"], typed["failure"], typed["quote_id"] is None) == ("ready", None, False)
    r = await planner_client.post(path, json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "document_has_quote")


@pytest.mark.parametrize("data,code", [(picture_pdf, "image_only"), (None, "damaged")])
async def test_an_unreadable_pdf_says_why(planner_client, app, event, data, code):
    data = data() if data else make_pdf([(50, 700, "Quote")])[:-200]
    document = (await upload(planner_client, event.id, data)).json()
    model = FakeModel()
    await read_with(app, model, document["id"])
    assert (await look(planner_client, document))["failure"]["code"] == code
    assert model.prompts == []


async def test_a_contract_is_read_without_the_model(planner_client, app, event):
    document = (await upload(planner_client, event.id, kind="contract")).json()
    model = FakeModel()
    await read_with(app, model, document["id"])
    after = await look(planner_client, document)
    assert (after["status"], after["quote_id"], model.prompts) == ("ready", None, [])


async def test_a_document_deleted_while_it_is_read_stays_deleted(
    planner_client, app, document, event
):
    class DeletesFirst(FakeModel):
        async def ainvoke(self, messages):
            await planner_client.delete(f"/documents/{document['id']}")
            return await super().ainvoke(messages)

    await read_with(app, DeletesFirst(), document["id"])
    assert (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"] == []


async def test_nothing_goes_to_the_ai_service_after_a_delete(
    planner_client, app, document, monkeypatch
):
    read = document_processing.read_document_async

    async def deleted_meanwhile(*args):
        await planner_client.delete(f"/documents/{document['id']}")
        return await read(*args)

    monkeypatch.setattr(document_processing, "read_document_async", deleted_meanwhile)
    model = FakeModel()
    await read_with(app, model, document["id"])
    assert model.prompts == []


async def test_an_interrupted_reader_is_tried_again(planner_client, app, document, monkeypatch):
    async def interrupted(*_):
        raise Interrupted

    with monkeypatch.context() as patch:
        patch.setattr(document_processing, "read_document_async", interrupted)
        with pytest.raises(TryLater):
            await read_with(app, FakeModel(), document["id"])
        waiting = await look(planner_client, document)
        assert (waiting["status"], waiting["failure"]) == ("queued", None)
        await read_with(app, FakeModel(), document["id"], last_try=True)
    assert (await look(planner_client, document))["failure"]["code"] == "interrupted"


async def test_pages_that_are_pictures_are_named(planner_client, app, event):
    letter = [(50, 700 - 20 * n, "Thank you for asking us to cater the wedding.") for n in range(4)]

    def draw(canvas):
        picture_page(canvas, letter, (80, 60))
        picture_page(canvas, [(50, 20, "Scanned by CamScanner")])

    document = (await upload(planner_client, event.id, draw_pdf(draw))).json()
    assert document["unread_pages"] == []
    model = FakeModel()
    await read_with(app, model, document["id"])
    after = await look(planner_client, document)
    assert (after["status"], after["page_count"], after["unread_pages"]) == ("ready", 2, [2])
    assert len(model.prompts) == 1


async def test_what_the_provider_said_is_not_kept(app, document):
    model = FakeModel(ModelRateLimitError("the key and the quote"))
    with pytest.raises(TryLater) as caught:
        await read_with(app, model, document["id"])
    error, seen = caught.value, []
    while error is not None:
        seen.append(error)
        # The hidden one too: a logger may follow it.
        error = error.__cause__ or error.__context__
    assert seen == [caught.value]
    assert "the key" not in "".join(traceback.format_exception(caught.value))


async def test_the_last_try_waits_for_the_database(planner_client, app, document, monkeypatch):
    """Otherwise the document says "reading" for ever, and cannot be tried again."""
    away = True

    async def save(*args):
        if away:
            raise ConnectionError("no database")
        return await set_state(*args)

    monkeypatch.setattr(tasks, "set_state", save)
    monkeypatch.setattr(document_processing, "set_state", save)
    tools = Tools(app.state.test_sessions, app.state.storage, FakeModel())
    await set_state(tools, document_id := document_uuid(document), DocumentStatus.READING)
    job = SimpleNamespace(attempts=tasks.MAX_TRIES - 1)
    context = SimpleNamespace(additional_context={"tools": tools}, job=job)
    with pytest.raises(ConnectionError) as caught:
        await tasks.read_document(context, str(document_id))
    # The queue is asked what to do with the error, and has to run the job once more.
    assert tasks.read_document.retry_strategy.get_retry_decision(exception=caught.value, job=job)
    away, job.attempts = False, tasks.MAX_TRIES
    await tasks.read_document(context, str(document_id))
    after = await look(planner_client, document)
    assert (after["status"], after["failure"]["code"]) == ("failed", "interrupted")


async def test_a_closed_events_quote_is_not_sent_to_the_model(planner_client, app, event, document):
    model = FakeModel()
    await planner_client.post(f"/events/{event.id}/stage", json={"stage": "cancelled"})
    await read_with(app, model, document["id"])
    after = await look(planner_client, document)
    assert (after["failure"]["code"], after["quote_id"], model.prompts) == (
        "event_closed",
        None,
        [],
    )


async def test_no_draft_is_kept_when_the_event_closes_meanwhile(
    planner_client, app, event, document
):
    class Cancelling(FakeModel):
        async def ainvoke(self, messages):
            await planner_client.post(f"/events/{event.id}/stage", json={"stage": "cancelled"})
            return await super().ainvoke(messages)

    await read_with(app, Cancelling(), document["id"])
    after = await look(planner_client, document)
    assert (after["failure"]["code"], after["quote_id"]) == ("event_closed", None)
