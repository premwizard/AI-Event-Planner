import asyncio
import uuid

import pytest
from sqlalchemy import delete, select

from app.main import create_app
from app.models.workspace import Workspace
from tests.conftest import JWKS, bearer, client_for, make_token
from tests.locks import wait_for_waiters

NEW = {"business_name": "Asha Events", "currency": "INR"}


async def test_new_workspace_defaults(new_user_client):
    r = await new_user_client.post("/workspaces", json=NEW)
    assert r.status_code == 201
    body = r.json()
    assert (body["business_name"], body["currency"]) == ("Asha Events", "INR")
    assert (body["charge_kind"], body["charge_value"]) == ("markup", "20.00")
    assert (body["yearly_increase"], body["client_tax_rate"]) == ("0.00", "0.00")
    assert "owner_user_id" not in body


async def test_business_name_is_trimmed(new_user_client):
    r = await new_user_client.post("/workspaces", json=NEW | {"business_name": "  Asha  "})
    assert r.json()["business_name"] == "Asha"


@pytest.mark.parametrize("name", ["Asha\nEvents", "Asha\u2028Events", "\u200b\u200d"])
async def test_business_name_must_be_readable(new_user_client, name):
    r = await new_user_client.post("/workspaces", json=NEW | {"business_name": name})
    assert r.status_code == 422
    [detail] = r.json()["error"]["details"]
    assert detail == {
        "field": "body.business_name",
        "message": "This needs readable text, without line breaks or hidden characters.",
    }


async def test_business_name_in_any_script(new_user_client):
    # The joiner in the middle is part of the spelling.
    name = "\u0915\u094d\u200d\u0937 Events"
    r = await new_user_client.post("/workspaces", json=NEW | {"business_name": name})
    assert (r.status_code, r.json()["business_name"]) == (201, name)


@pytest.mark.parametrize(
    "changes",
    [
        {"business_name": "   "},
        {"business_name": "a" * 121},
        {"business_name": "a\u0000b"},
        {"currency": "inr"},
        {"currency": "RUPEE"},
        {"owner_user_id": "00000000-0000-0000-0000-000000000000"},
        {"charge_value": "-1"},
        {"charge_value": "1000.01"},
        {"charge_value": "1.005"},
        {"charge_value": "NaN"},
        {"charge_kind": "percent_fee", "charge_value": "101"},
        {"yearly_increase": "101"},
        {"client_tax_rate": "101"},
    ],
)
async def test_bad_new_workspace_is_422(new_user_client, changes):
    r = await new_user_client.post("/workspaces", json=NEW | changes)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"


async def test_flat_fee_may_be_a_large_amount(new_user_client):
    body = NEW | {"charge_kind": "flat_fee", "charge_value": "50000"}
    r = await new_user_client.post("/workspaces", json=body)
    assert (r.status_code, r.json()["charge_value"]) == (201, "50000.00")


async def test_second_workspace_is_409(planner_client):
    r = await planner_client.post("/workspaces", json={"business_name": "B", "currency": "USD"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "workspace_exists")
    # The failed insert must not leave the session unusable or change the first row.
    assert (await planner_client.get("/workspaces/me")).json()["business_name"] == "Asha Events"


@pytest.mark.parametrize("method", ["get", "patch"])
async def test_no_workspace_yet_is_404(new_user_client, method):
    arguments = {"json": {}} if method == "patch" else {}
    r = await new_user_client.request(method, "/workspaces/me", **arguments)
    assert (r.status_code, r.json()["error"]["code"]) == (404, "workspace_required")


async def test_each_login_sees_only_its_own_workspace(planner_client, other_planner_client):
    await planner_client.patch("/workspaces/me", json={"business_name": "Renamed"})
    r = await other_planner_client.get("/workspaces/me")
    assert r.json()["business_name"] == "Bright Occasions"


async def test_patch_changes_only_what_is_sent(planner_client):
    r = await planner_client.patch("/workspaces/me", json={"client_tax_rate": "18"})
    assert r.status_code == 200
    saved = (await planner_client.get("/workspaces/me")).json()
    assert saved == r.json()
    assert (saved["client_tax_rate"], saved["charge_value"]) == ("18.00", "20.00")


@pytest.mark.parametrize(
    "changes",
    [
        {"currency": "USD"},
        {"charge_value": "-1"},
        {"yearly_increase": "-0.01"},
        {"client_tax_rate": "-5"},
        {"business_name": None},
        {"charge_kind": "free"},
    ],
)
async def test_bad_patch_is_422(planner_client, changes):
    r = await planner_client.patch("/workspaces/me", json=changes)
    assert r.status_code == 422


async def test_new_value_is_checked_against_the_saved_kind(planner_client):
    flat = {"charge_kind": "flat_fee", "charge_value": "5000"}
    assert (await planner_client.patch("/workspaces/me", json=flat)).status_code == 200
    r = await planner_client.patch("/workspaces/me", json={"charge_value": "7000"})
    assert r.json()["charge_value"] == "7000.00"


async def test_new_kind_is_checked_against_the_saved_value(planner_client):
    flat = {"charge_kind": "flat_fee", "charge_value": "5000"}
    await planner_client.patch("/workspaces/me", json=flat)
    r = await planner_client.patch("/workspaces/me", json={"charge_kind": "markup"})
    assert r.status_code == 422
    assert r.json()["error"]["details"][0]["field"] == "body.charge_value"
    assert (await planner_client.get("/workspaces/me")).json()["charge_kind"] == "flat_fee"


async def test_a_change_is_checked_against_one_saved_just_before(app, real_planner):
    query = select(Workspace).where(Workspace.business_name == "Race").with_for_update()
    async with app.state.sessions() as holder:
        workspace = await holder.scalar(query)
        # Allowed for the 20 percent saved now, but not for the amount about to be saved.
        body = {"charge_kind": "percent_fee"}
        change = asyncio.create_task(real_planner.patch("/workspaces/me", json=body))
        await wait_for_waiters(app, 1)
        workspace.charge_kind, workspace.charge_value = "flat_fee", 5000
        await holder.commit()
    assert (await change).status_code == 422
    saved = (await real_planner.get("/workspaces/me")).json()
    assert (saved["charge_kind"], saved["charge_value"]) == ("flat_fee", "5000.00")


async def test_concurrent_duplicate_gives_one_201_and_one_409(settings):
    # A real engine, not the rolled-back session, so two connections compete and commit.
    app = create_app(settings)
    app.state.signing_keys.client.fetch_data = lambda: JWKS
    user = uuid.uuid4()
    try:
        async with client_for(app, bearer(make_token(user))) as client:
            replies = await asyncio.gather(*[client.post("/workspaces", json=NEW) for _ in "ab"])
        assert sorted(reply.status_code for reply in replies) == [201, 409]
    finally:
        async with app.state.sessions() as session:
            await session.execute(delete(Workspace).where(Workspace.owner_user_id == user))
            await session.commit()
        await app.state.signing_keys.close()
        await app.state.engine.dispose()
