import asyncio
import logging
import threading

import pytest
from jwt import PyJWKClientConnectionError

from app.core.errors import AppError
from app.core.signing_keys import SigningKeys
from tests.conftest import JWKS

ROTATED = {"keys": [JWKS["keys"][0] | {"kid": "new-key"}]}


class Service:
    """A stand-in key service and clock. Tests move time by hand instead of sleeping."""

    def __init__(self):
        self.now = 1000.0
        self.reply = JWKS
        self.calls = 0
        # Cleared to make the service hang until the test sets it again.
        self.answering = threading.Event()
        self.answering.set()
        self.asked = threading.Event()
        self.keys = SigningKeys("http://keys.test/jwks", clock=lambda: self.now)
        self.keys.client.fetch_data = self.fetch

    def fetch(self):
        self.calls += 1
        self.asked.set()
        # The limit only stops a broken implementation from hanging the test run.
        self.answering.wait(2)
        if isinstance(self.reply, BaseException):
            raise self.reply
        return self.reply

    async def get(self, key_id="test-key"):
        return await self.keys.get(key_id)

    async def status(self, key_id="test-key") -> int:
        try:
            return 200 if await self.get(key_id) else 401
        except AppError as error:
            return error.status

    async def settle(self):
        """Wait for a refresh that runs behind a request."""
        if self.keys.task:
            await asyncio.wait([self.keys.task])


@pytest.fixture
async def service():
    service = Service()
    yield service
    service.answering.set()
    await service.keys.close()


DOWN = PyJWKClientConnectionError("down")


async def test_hanging_service_is_asked_once_and_does_not_delay_cached_keys(service):
    assert await service.status() == 200
    service.now += 600
    service.answering.clear()
    service.asked.clear()
    service.reply = DOWN

    waiting = [asyncio.create_task(service.status(f"unknown-{n}")) for n in range(4)]
    for _ in range(3):
        assert await asyncio.wait_for(service.status(), timeout=0.5) == 200
    assert not any(task.done() for task in waiting)
    # The clock may only move once the fetch is really under way.
    assert await asyncio.to_thread(service.asked.wait, 1)

    service.now += 6  # The attempt itself outlasts the retry gap.
    service.answering.set()
    assert await asyncio.gather(*waiting) == [503] * 4
    # The gap counts from the end of the attempt, so this does not fetch either.
    assert await service.status("unknown-4") == 503
    assert service.calls == 2


async def test_first_requests_share_one_fetch(service):
    assert await asyncio.gather(*[service.status() for _ in range(5)]) == [200] * 5
    assert service.calls == 1


async def test_cached_keys_expire_an_hour_after_the_last_success(service):
    await service.get()
    service.reply = DOWN
    service.now += 3599
    assert await service.status() == 200
    await service.settle()
    service.now += 2
    assert await service.status() == 503


async def test_each_failed_refresh_is_logged_by_type_only(service, caplog):
    service.reply = PyJWKClientConnectionError("private detail")
    for _ in range(2):
        await service.status()
        service.now += 6
    records = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert [r.error for r in records] == ["PyJWKClientConnectionError"] * 2
    assert "private detail" not in str([vars(r) for r in records])


async def test_empty_key_list_withdraws_every_key(service):
    await service.get()
    service.reply = {"keys": []}
    service.now += 600
    await service.status()
    await service.settle()
    assert await service.status() == 401
    assert service.keys.failure is None


@pytest.mark.parametrize("reply", [{}, {"keys": "no"}, RuntimeError("boom"), ValueError("html")])
async def test_broken_first_fetch_is_503(service, reply):
    service.reply = reply
    assert await service.status() == 503
    # Still 503 while holding off, because nothing has ever been fetched.
    assert await service.status() == 503
    assert service.calls == 1


async def test_interrupted_first_fetch_is_503(service):
    service.answering.clear()
    waiting = asyncio.create_task(service.status())
    assert await asyncio.to_thread(service.asked.wait, 1)
    service.keys.task.cancel()
    assert await waiting == 503
    assert await service.status() == 503


async def test_close_stops_a_refresh_in_progress(service):
    service.answering.clear()
    waiting = asyncio.create_task(service.status())
    assert await asyncio.to_thread(service.asked.wait, 1)
    await service.keys.close()
    assert service.keys.task.done()
    assert await waiting == 503


async def test_rotated_in_key_is_accepted_after_the_retry_gap(service):
    await service.get()
    service.reply = ROTATED
    assert await service.status("new-key") == 401
    service.now += 30
    assert await service.status("new-key") == 200


@pytest.mark.parametrize("use,status", [("sig", 200), (None, 200), ("enc", 401)])
async def test_only_keys_meant_for_signatures_are_used(service, use, status):
    key = {name: value for name, value in JWKS["keys"][0].items() if name != "use"}
    service.reply = {"keys": [key if use is None else key | {"use": use}]}
    assert await service.status() == status


async def test_removed_key_is_refused_after_a_successful_refresh(service):
    await service.get()
    service.reply = ROTATED
    service.now += 301
    # This request is served from the cache while the refresh runs behind it.
    assert await service.status() == 200
    await service.settle()
    assert await service.status() == 401


async def test_dripping_fetch_is_cut_off_and_retried_later(service, caplog):
    service.keys.fetch_cap = 0.05
    service.answering.clear()
    assert await service.status() == 503
    assert [r.error for r in caplog.records if r.levelno == logging.ERROR] == ["TimeoutError"]
    service.answering.set()
    service.now += 6
    assert await service.status() == 200


async def test_hung_fetches_cannot_pile_up_threads(service):
    service.keys.fetch_cap = 0.05
    service.answering.clear()
    for _ in range(4):
        assert await service.status() == 503
        service.now += 6
    assert service.calls == 2


async def test_shutdown_during_a_refresh_logs_no_error(service, caplog):
    service.answering.clear()
    waiting = asyncio.create_task(service.status())
    assert await asyncio.to_thread(service.asked.wait, 1)
    await service.keys.close()
    await waiting
    assert [r for r in caplog.records if r.levelno >= logging.ERROR] == []
