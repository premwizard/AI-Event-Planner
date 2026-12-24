"""Guessing passwords is slowed down, without letting a stranger keep the owner out."""

import asyncio
import json
import uuid
from datetime import timedelta

import pytest
from anyio import CapacityLimiter
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.core import passwords, rate_limit
from app.core.rate_limit import PER_PAIR
from app.models.base import utc_now
from app.services.accounts import set_password

ANA = {"email": "ana@example.test", "password": "correct horse"}
WRONG = ANA | {"password": "wrong horse"}
HOME, STRANGER = "198.51.100.7", "203.0.113.5"


@pytest.fixture(autouse=True)
def quick_hashing(monkeypatch):
    """The real work factor would make every test here wait."""
    monkeypatch.setattr(passwords, "N", 2)
    monkeypatch.setattr(passwords, "P", 1)


@pytest.fixture
async def ana(client) -> None:
    (await client.post("/auth/sign-up", json=ANA)).raise_for_status()


@pytest.fixture
def sign_in(app):
    async def send(body: dict, address: str = HOME):
        transport = ASGITransport(app=app, client=(address, 50000))
        async with AsyncClient(transport=transport, base_url="http://api.test") as client:
            return await client.post("/auth/sign-in", json=body)

    return send


def assert_told_to_wait(reply, status=429, code="too_many_tries"):
    assert (reply.status_code, reply.json()["error"]["code"]) == (status, code)
    assert int(reply.headers["retry-after"]) >= 1


async def rows(session) -> list:
    found = (await session.execute(text("SELECT * FROM sign_in_tries"))).all()
    await session.commit()
    return found


async def test_unknown_addresses_are_limited_like_known_ones(ana, sign_in):
    seen = []
    for email in (ANA["email"], "nobody@example.test"):
        replies = [await sign_in(WRONG | {"email": email}) for _ in range(PER_PAIR + 1)]
        assert [reply.status_code for reply in replies] == [400] * PER_PAIR + [429]
        assert_told_to_wait(replies[-1])
        seen.append([reply.json() for reply in replies])
    assert seen[0] == seen[1]


async def test_a_stranger_cannot_keep_the_owner_out(ana, sign_in):
    for _ in range(PER_PAIR + 5):
        await sign_in(WRONG, STRANGER)
    # The stranger waits, even with the right password. The owner does not.
    assert_told_to_wait(await sign_in(ANA, STRANGER))
    assert (await sign_in(ANA, HOME)).status_code == 200


async def test_the_wait_ends(ana, sign_in, session):
    for _ in range(PER_PAIR + 1):
        reply = await sign_in(WRONG)
    assert_told_to_wait(reply)
    earlier = {"now": utc_now() - timedelta(seconds=1)}
    await session.execute(text("UPDATE sign_in_tries SET ends_at = :now"), earlier)
    await session.commit()
    assert (await sign_in(ANA)).status_code == 200


async def test_one_client_cannot_guess_across_many_accounts(ana, sign_in, monkeypatch):
    monkeypatch.setattr(rate_limit, "PER_CLIENT", 3)
    for number in range(3):
        reply = await sign_in(WRONG | {"email": f"{number}@example.test"}, STRANGER)
        assert reply.status_code == 400
    assert_told_to_wait(await sign_in(ANA, STRANGER))
    assert (await sign_in(ANA, HOME)).status_code == 200


async def test_one_ipv6_network_is_one_client(sign_in, monkeypatch):
    """A home gets a whole /64, so its owner could use a new address for every try."""
    monkeypatch.setattr(rate_limit, "PER_CLIENT", 1)
    assert (await sign_in(WRONG, "2001:db8:0:1::1")).status_code == 400
    assert_told_to_wait(await sign_in(WRONG, "2001:db8:0:1:ffff::2"))
    assert (await sign_in(WRONG, "2001:db8:0:2::1")).status_code == 400
    assert (await sign_in(WRONG, "::ffff:203.0.113.5")).status_code == 400
    assert_told_to_wait(await sign_in(WRONG, "203.0.113.5"))


async def test_many_clients_together_are_slowed_down(ana, sign_in, monkeypatch):
    monkeypatch.setattr(rate_limit, "PER_PAIR", 1)
    monkeypatch.setattr(rate_limit, "PER_ACCOUNT", 3)
    # Refused tries do not count, so one client alone cannot use up the account's limit.
    for _ in range(5):
        await sign_in(WRONG, STRANGER)
    for number in range(1, 3):
        assert (await sign_in(WRONG, f"203.0.113.{number + 5}")).status_code == 400
    assert_told_to_wait(await sign_in(WRONG, "203.0.113.99"))


@pytest.fixture
def used_up(monkeypatch, sign_in):
    """Lets strangers use up what an account may get from everywhere."""
    monkeypatch.setattr(rate_limit, "PER_ACCOUNT", 3)

    async def send(email: str) -> None:
        for number in range(3):
            reply = await sign_in(WRONG | {"email": email}, f"203.0.113.{number}")
            assert reply.status_code == 400

    return send


async def test_many_strangers_cannot_keep_the_owner_out(ana, sign_in, used_up):
    assert (await sign_in(ANA, HOME)).status_code == 200
    await used_up(ANA["email"])
    assert (await sign_in(ANA, HOME)).status_code == 200
    # Where the owner never signed in, a known account answers like an unknown one.
    replies = [await sign_in(ANA, STRANGER)]
    await used_up("nobody@example.test")
    replies.append(await sign_in(ANA | {"email": "nobody@example.test"}, STRANGER))
    for reply in replies:
        assert_told_to_wait(reply)
    assert replies[0].json() == replies[1].json()


async def test_signing_up_makes_the_client_known(ana, sign_in, used_up):
    await used_up(ANA["email"])
    # The address from which the fixture signed up.
    assert (await sign_in(ANA, "127.0.0.1")).status_code == 200


async def test_a_known_client_keeps_its_own_limits(ana, sign_in, used_up):
    await sign_in(ANA, HOME)
    await used_up(ANA["email"])
    replies = [await sign_in(WRONG, HOME) for _ in range(PER_PAIR + 1)]
    assert [reply.status_code for reply in replies] == [400] * PER_PAIR + [429]


async def test_a_client_is_known_for_one_account_only(ana, sign_in, used_up):
    await sign_in(ANA, HOME)
    await used_up("ben@example.test")
    assert_told_to_wait(await sign_in(WRONG | {"email": "ben@example.test"}, HOME))


async def test_a_new_password_forgets_the_known_clients(ana, sign_in, used_up, session):
    await sign_in(ANA, HOME)
    await set_password(session, ANA["email"], "battery staple")
    await used_up(ANA["email"])
    assert_told_to_wait(await sign_in(ANA | {"password": "battery staple"}, HOME))


async def test_known_clients_are_hashed_and_forgotten_in_time(ana, sign_in, used_up, session):
    await sign_in(ANA, HOME)
    known = (await session.execute(text("SELECT * FROM known_clients"))).all()
    assert len(known) == 2
    assert ANA["email"] not in str(known) and HOME not in str(known)

    earlier = {"now": utc_now() - timedelta(seconds=1)}
    await session.execute(text("UPDATE known_clients SET ends_at = :now"), earlier)
    await session.commit()
    await used_up(ANA["email"])
    assert_told_to_wait(await sign_in(ANA, HOME))
    assert await session.scalar(text("SELECT count(*) FROM known_clients")) == 0


async def test_success_clears_earlier_mistakes(ana, sign_in, session):
    for _ in range(2):
        for _ in range(PER_PAIR - 1):
            assert (await sign_in(WRONG)).status_code == 400
        assert (await sign_in(ANA)).status_code == 200
    # The wider limits keep the mistakes and get back only the tries that succeeded.
    assert [row.count for row in await rows(session)] == [2 * (PER_PAIR - 1)] * 2


async def test_a_new_password_from_the_operator_ends_the_wait(ana, sign_in, session):
    for _ in range(PER_PAIR + 1):
        await sign_in(WRONG)
    await set_password(session, ANA["email"], "battery staple")
    assert (await sign_in(ANA | {"password": "battery staple"})).status_code == 200


async def test_counts_hold_no_addresses_and_old_ones_go(ana, sign_in, session):
    await sign_in(WRONG)
    kept = await rows(session)
    assert len(kept) == 3
    assert ANA["email"] not in str(kept) and HOME not in str(kept)

    earlier = {"now": utc_now() - timedelta(seconds=1)}
    await session.execute(text("UPDATE sign_in_tries SET ends_at = :now"), earlier)
    await session.commit()
    await sign_in(WRONG | {"email": "ben@example.test"}, STRANGER)
    assert len(await rows(session)) == 3


async def test_a_full_queue_answers_at_once_and_counts_nothing(ana, sign_in, session, monkeypatch):
    monkeypatch.setattr(passwords, "MOST_PLACES", 0)
    for email in (ANA["email"], "nobody@example.test"):
        assert_told_to_wait(await sign_in(ANA | {"email": email}), 503, "server_busy")
    assert all(row.count == 0 for row in await rows(session))


async def test_a_closed_connection_ends_the_wait(app, monkeypatch):
    turns = CapacityLimiter(1)
    monkeypatch.setattr(passwords, "at_once", turns)
    body = json.dumps(WRONG).encode()
    news = iter([{"type": "http.request", "body": body}, {"type": "http.disconnect"}])
    statuses = []

    async def receive():
        return next(news)

    async def send(message):
        if message["type"] == "http.response.start":
            statuses.append(message["status"])

    headers = [(b"content-type", b"application/json")]
    scope = {"type": "http", "method": "POST", "path": "/auth/sign-in", "query_string": b""}
    scope |= {"headers": headers, "client": (HOME, 50000)}
    # Somebody else has the only turn and keeps it.
    async with turns, asyncio.timeout(2):
        await app(scope, receive, send)
    assert statuses == [499]
    await app.state.engine.dispose()


async def test_tries_sent_together_all_count(app, sign_in, monkeypatch):
    """On separate connections, as in real use. What they save is removed afterwards."""
    app.dependency_overrides.clear()
    monkeypatch.setattr(passwords, "PLACES_PER_CLIENT", PER_PAIR * 2)
    body = WRONG | {"email": f"{uuid.uuid4()}@example.test"}
    try:
        replies = await asyncio.gather(*(sign_in(body) for _ in range(PER_PAIR * 2)))
        codes = sorted(reply.status_code for reply in replies)
        assert codes == [400] * PER_PAIR + [429] * PER_PAIR
    finally:
        async with app.state.sessions() as session:
            await session.execute(text("DELETE FROM sign_in_tries"))
            await session.commit()
        await app.state.engine.dispose()
