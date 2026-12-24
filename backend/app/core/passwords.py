"""Password hashing with scrypt, which is slow on purpose and comes with Python."""

import hashlib
import hmac
import secrets
from collections import Counter
from collections.abc import Callable

from anyio import CapacityLimiter, create_task_group, to_thread

from app.core.auth import Caller
from app.core.errors import AppError
from app.core.rate_limit import TryLater, client_key

# Work factors. They are saved with each hash, so raising them keeps old passwords working.
N, R, P = 2**14, 8, 5
MEMORY = 64 * 1024 * 1024
# Each hash fills a processor core. A burst of sign-ins must leave some for other requests.
at_once = CapacityLimiter(2)
# Callers being served or waiting, in this process. A full queue takes about two seconds, and one
# client cannot take all of it.
MOST_PLACES, PLACES_PER_CLIENT = 20, 5
RETRY_SECONDS = 3
places: Counter[str] = Counter()


class CallerLeft(AppError):
    """Ends the work. Nobody is there to read this reply."""

    def __init__(self):
        super().__init__(499, "caller_left", "The request was cancelled")


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=MEMORY, dklen=32)


def _hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${N}${R}${P}${salt.hex()}${_scrypt(password, salt, N, R, P).hex()}"


def _matches(password: str, saved: str) -> bool:
    _, n, r, p, salt, expected = saved.split("$")
    actual = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
    return hmac.compare_digest(actual, bytes.fromhex(expected))


async def _in_turn[T](caller: Caller | None, work: Callable[..., T], *args: str) -> T:
    """Without a caller there is no limit, which is for our own scripts."""
    if caller is None:
        return await to_thread.run_sync(work, *args, limiter=at_once)
    # The same key as for the counts in Postgres, so one IPv6 network has one share.
    client = client_key(caller.address)
    if places.total() >= MOST_PLACES or places[client] >= PLACES_PER_CLIENT:
        message = "The server is busy. Please try again"
        raise TryLater(503, "server_busy", message, RETRY_SECONDS)
    places[client] += 1
    done: list[T] = []
    try:
        async with create_task_group() as group:

            async def stop_when_the_caller_leaves() -> None:
                await caller.left()
                group.cancel_scope.cancel()

            group.start_soon(stop_when_the_caller_leaves)
            # Cancelling ends the wait for a turn. A hash that has begun is finished.
            done.append(await to_thread.run_sync(work, *args, limiter=at_once))
            group.cancel_scope.cancel()
    finally:
        places[client] -= 1
        if not places[client]:
            del places[client]
    if not done:
        raise CallerLeft
    return done[0]


async def hash_password(password: str, caller: Caller | None = None) -> str:
    return await _in_turn(caller, _hash, password)


async def password_matches(password: str, saved: str, caller: Caller | None = None) -> bool:
    return await _in_turn(caller, _matches, password, saved)
