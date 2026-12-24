import asyncio
import threading

import pytest

from app.core import passwords
from app.core.auth import Caller
from app.core.passwords import hash_password, password_matches
from app.core.rate_limit import TryLater


async def test_only_the_right_password_matches():
    saved = await hash_password("pässword one")
    assert await password_matches("pässword one", saved)
    assert not await password_matches("password one", saved)


async def test_equal_passwords_have_different_hashes():
    assert await hash_password("same") != await hash_password("same")


@pytest.fixture
def held(monkeypatch):
    """Hashes that run until the test lets them finish, and the passwords that got that far."""
    finish, started = threading.Event(), []

    def slow_hash(password: str) -> str:
        started.append(password)
        assert finish.wait(5)
        return "hash"

    monkeypatch.setattr(passwords, "_hash", slow_hash)
    yield finish, started
    finish.set()


def caller(address: str, left: asyncio.Event | None = None) -> Caller:
    return Caller(address, (left or asyncio.Event()).wait)


async def ask(count: int, address: str, left=None) -> list[asyncio.Task]:
    tasks = [
        asyncio.create_task(hash_password(f"{address} {number}", caller(address, left)))
        for number in range(count)
    ]
    await asyncio.sleep(0.05)
    return tasks


async def test_one_client_cannot_fill_the_queue(held):
    finish, _ = held
    tasks = await ask(passwords.PLACES_PER_CLIENT, "a")
    with pytest.raises(TryLater) as error:
        await hash_password("one more", caller("a"))
    assert (error.value.status, error.value.code) == (503, "server_busy")
    tasks += await ask(1, "b")
    finish.set()
    assert await asyncio.gather(*tasks) == ["hash"] * (passwords.PLACES_PER_CLIENT + 1)
    assert not passwords.places


async def test_one_ipv6_network_has_one_share_of_the_queue(held):
    finish, _ = held
    tasks = []
    for number in range(passwords.PLACES_PER_CLIENT):
        tasks += await ask(1, f"2001:db8:0:1::{number + 1}")
    # A task that is refused is done at once. One that got a place is waiting.
    [refused] = await ask(1, "2001:db8:0:1:ffff::1")
    [other_network] = await ask(1, "2001:db8:0:2::1")
    assert refused.done() and not other_network.done()
    assert refused.exception().code == "server_busy"
    finish.set()
    await asyncio.gather(*tasks, other_network)


async def test_the_queue_has_an_end(held):
    finish, _ = held
    tasks = []
    for number in range(passwords.MOST_PLACES):
        tasks += await ask(1, str(number))
    with pytest.raises(TryLater):
        await hash_password("one more", caller("new"))
    finish.set()
    await asyncio.gather(*tasks)


async def test_callers_who_left_give_up_their_place(held):
    finish, started = held
    first = await ask(2, "a")
    left = asyncio.Event()
    waiting = await ask(3, "b", left)
    left.set()
    replies = await asyncio.wait_for(asyncio.gather(*waiting, return_exceptions=True), 1)
    assert [reply.code for reply in replies] == ["caller_left"] * 3
    # Only the two of the first client are left.
    assert list(passwords.places.values()) == [2]
    finish.set()
    await asyncio.gather(*first)
    # Nobody worked on the passwords of the ones who left. The two threads start in any order.
    assert sorted(started) == ["a 0", "a 1"]
