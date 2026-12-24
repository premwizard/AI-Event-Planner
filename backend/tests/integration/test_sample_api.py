"""The stand-in for the browser tests and the demo goes through the real graph and tools."""

from tests.ai.sample_api import SampleChat
from tests.assistant_helpers import ask, use_chat
from tests.quote_helpers import add_contract, add_quote


async def test_the_sample_chat(app, planner_client, event):
    use_chat(app, SampleChat())
    text = "The deposit is half of the price."
    await add_contract(app, planner_client, event.id, text)

    async def run_of(question):
        return (await ask(planner_client, event.id, question))[-1][1]["run"]

    found = await run_of("When is the deposit due?")
    assert (found["answer"], found["sources"][0]["quote"]) == (text, text)
    assert (await run_of("Is there a helicopter?"))["answer"] == "Your documents do not say."
    for question, kind in (("Add a task", "add_task"), ("Write a message", "message_draft")):
        run = await run_of(question)
        assert [proposal["kind"] for proposal in run["proposals"]] == [kind]
    await add_quote(planner_client, event.id)
    run = await run_of("Help me choose a caterer")
    assert [proposal["kind"] for proposal in run["proposals"]] == ["select_quote"]
