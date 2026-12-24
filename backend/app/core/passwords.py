"""Password hashing with scrypt, which is slow on purpose and comes with Python."""

import hashlib
import hmac
import secrets

from anyio import CapacityLimiter, to_thread

# Work factors. They are saved with each hash, so raising them keeps old passwords working.
N, R, P = 2**14, 8, 5
MEMORY = 64 * 1024 * 1024
# Each hash fills a processor core. A burst of sign-ins must leave some for other requests.
at_once = CapacityLimiter(2)


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=MEMORY, dklen=32)


def _hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${N}${R}${P}${salt.hex()}${_scrypt(password, salt, N, R, P).hex()}"


def _matches(password: str, saved: str) -> bool:
    _, n, r, p, salt, expected = saved.split("$")
    actual = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
    return hmac.compare_digest(actual, bytes.fromhex(expected))


async def hash_password(password: str) -> str:
    return await to_thread.run_sync(_hash, password, limiter=at_once)


async def password_matches(password: str, saved: str) -> bool:
    return await to_thread.run_sync(_matches, password, saved, limiter=at_once)
