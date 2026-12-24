from datetime import timedelta

import pytest
from sqlalchemy import func, select, update

from app.core import passwords
from app.models.base import utc_now
from app.models.user import LoginSession, User
from app.services import accounts
from app.services.accounts import set_password
from tests.conftest import bearer, client_for, log_in

ANA = {"email": "ana@example.test", "password": "correct horse"}


@pytest.fixture(autouse=True)
def quick_hashing(monkeypatch):
    """The real work factor would make every test here wait."""
    monkeypatch.setattr(passwords, "N", 2)
    monkeypatch.setattr(passwords, "P", 1)


@pytest.fixture
async def ana(client) -> dict:
    return (await client.post("/auth/sign-up", json=ANA)).raise_for_status().json()


async def get_me(client, headers):
    return await client.get("/workspaces/me", headers=headers)


def assert_refused(response):
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_login"
    assert response.headers["www-authenticate"] == "Bearer"


async def test_signing_up_signs_in(client, ana):
    assert set(ana) == {"token", "expires_at", "user_id", "email"}
    reply = await get_me(client, bearer(ana["token"]))
    assert reply.json()["error"]["code"] == "workspace_required"


async def test_signing_in_reaches_the_same_workspace(client, ana):
    body = {"business_name": "Asha Events", "currency": "INR"}
    await client.post("/workspaces", json=body, headers=bearer(ana["token"]))
    # Capitals and spaces around an address do not make it another one.
    login = await client.post("/auth/sign-in", json=ANA | {"email": " Ana@Example.test "})
    assert login.json()["user_id"] == ana["user_id"]
    reply = await get_me(client, bearer(login.json()["token"]))
    assert reply.json()["business_name"] == "Asha Events"


@pytest.mark.parametrize("change", [{"password": "wrong horse"}, {"email": "ben@example.test"}])
async def test_wrong_credentials_get_one_answer(client, ana, change):
    reply = await client.post("/auth/sign-in", json=ANA | change)
    assert (reply.status_code, reply.json()["error"]["code"]) == (400, "wrong_credentials")


async def test_an_email_has_one_account(client, ana):
    reply = await client.post("/auth/sign-up", json=ANA | {"email": "ANA@example.test"})
    assert (reply.status_code, reply.json()["error"]["code"]) == (409, "email_taken")


@pytest.mark.parametrize(
    ("change", "field", "message"),
    [
        ({"password": "short"}, "password", "Use at least 8 characters."),
        ({"email": "ana"}, "email", "Enter a valid email address."),
        ({"email": "a\u0000b@example.test"}, "email", "Enter a valid email address."),
        ({"password": "a" * 201}, "password", None),
        ({"password": "PassWord123"}, "password", "This password is too common. Choose another."),
        # Each of these letters becomes two in lower case, which is what gets saved.
        ({"email": "\u0130" * 240 + "@x.test"}, "email", None),
    ],
)
async def test_bad_sign_up_is_422(client, change, field, message):
    reply = await client.post("/auth/sign-up", json=ANA | change)
    assert reply.status_code == 422
    [detail] = reply.json()["error"]["details"]
    assert detail["field"] == f"body.{field}"
    assert message is None or detail["message"] == message


async def test_signing_out_ends_only_this_login(client, ana):
    other = (await client.post("/auth/sign-in", json=ANA)).json()["token"]
    reply = await client.post("/auth/sign-out", headers=bearer(ana["token"]))
    assert reply.status_code == 204
    assert_refused(await get_me(client, bearer(ana["token"])))
    assert (await get_me(client, bearer(other))).status_code == 404


async def test_a_login_expires(app, session_factory):
    expired = await log_in(session_factory, lasts=timedelta(seconds=-1))
    async with client_for(app, expired) as client:
        assert_refused(await client.get("/workspaces/me"))
    await app.state.engine.dispose()


async def test_new_password_signs_out_everywhere(client, ana, session):
    assert await set_password(session, ANA["email"], "battery staple")
    assert_refused(await get_me(client, bearer(ana["token"])))
    assert (await client.post("/auth/sign-in", json=ANA)).status_code == 400
    changed = ANA | {"password": "battery staple"}
    assert (await client.post("/auth/sign-in", json=changed)).status_code == 200
    assert not await set_password(session, "nobody@example.test", "battery staple")


@pytest.mark.parametrize("header", [None, "Bearer not-a-token", "Bearer", "Basic abc"])
async def test_bad_login_is_401(client, header):
    assert_refused(await get_me(client, {"Authorization": header} if header else {}))


async def test_secrets_are_not_stored_or_logged(client, ana, session, caplog, capsys):
    user = await session.scalar(select(User))
    login = await session.scalar(select(LoginSession))
    assert ANA["password"] not in user.password_hash
    assert ana["token"] != login.token_hash
    await client.post("/auth/sign-in", json=ANA | {"password": "tiny secret"})
    written = capsys.readouterr()
    logs = written.out + written.err + caplog.text
    assert ana["token"] not in logs and "tiny secret" not in logs


async def test_expired_logins_are_cleared_at_the_next_sign_in(client, ana, session):
    await session.execute(update(LoginSession).values(expires_at=utc_now()))
    await session.commit()
    await client.post("/auth/sign-in", json=ANA)
    assert await session.scalar(select(func.count()).select_from(LoginSession)) == 1


async def test_both_ways_to_write_an_accent_are_the_same(client):
    one = {"email": "jos\u00e9@example.test", "password": "caf\u00e9 au lait"}
    other = {"email": "jose\u0301@example.test", "password": "cafe\u0301 au lait"}
    assert (await client.post("/auth/sign-up", json=one)).status_code == 201
    assert (await client.post("/auth/sign-up", json=other)).status_code == 409
    assert (await client.post("/auth/sign-in", json=other)).status_code == 200


async def test_a_sign_in_under_way_does_not_survive_a_new_password(
    client, ana, session, monkeypatch
):
    check = accounts.password_matches

    async def slow_check(*args):
        """The old password is found right, and only then does the account get a new one."""
        right = await check(*args)
        assert await set_password(session, ANA["email"], "battery staple")
        return right

    monkeypatch.setattr(accounts, "password_matches", slow_check)
    reply = await client.post("/auth/sign-in", json=ANA)
    assert (reply.status_code, reply.json()["error"]["code"]) == (400, "wrong_credentials")
    assert await session.scalar(select(func.count()).select_from(LoginSession)) == 0
