"""The public keys that verify login tokens, fetched from the key service and cached."""

import asyncio
import logging
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import jwt

from app.core.errors import AppError

logger = logging.getLogger("app")

# Past this age keys are refreshed, behind requests that can still use them.
KEY_LIFETIME = 300
# Past this age they are not trusted at all, as one of them may have been withdrawn.
KEY_MAX_AGE = 3600
# Minimum gaps between the end of one request to the key service and the next.
REFRESH_GAP = 30
RETRY_GAP = 5
# Longest a whole fetch may take. The socket timeout only limits each read, so a
# service that sends a byte now and then would otherwise never be given up on.
FETCH_CAP = 10


class SigningKeys:
    """PyJWT's own cache does not hold back after a failed request, so during an outage
    every incoming token would cause another one. Timing is handled here instead.
    """

    def __init__(self, url: str, clock: Callable[[], float] = time.monotonic):
        # Caching is switched off so that this class alone decides when to fetch.
        self.client = jwt.PyJWKClient(url, cache_jwk_set=False, timeout=5)
        self.clock = clock
        self.keys: dict[str, jwt.PyJWK] = {}
        # Of the last successful fetch, and of the last attempt. Minus infinity means never.
        self.fetched_at = self.tried_at = float("-inf")
        # The last fetch error, or None while the key service is answering.
        self.failure: BaseException | None = None
        # Held here so the running refresh is not garbage collected.
        self.task: asyncio.Task | None = None
        self.fetch_cap = FETCH_CAP
        # A thread given up on cannot be stopped. Its own small pool keeps such
        # threads from using up the ones the rest of the application needs.
        self.threads = ThreadPoolExecutor(max_workers=2, thread_name_prefix="signing-keys")

    def is_trusted(self) -> bool:
        return self.clock() - self.fetched_at <= KEY_MAX_AGE

    async def get(self, key_id: str) -> jwt.PyJWK | None:
        """Return the key, or None if the service does not have it. 503 if that is unknown."""
        if key_id in self.keys and self.is_trusted():
            # A usable key is returned at once, whatever the key service is doing.
            if self.clock() - self.fetched_at > KEY_LIFETIME:
                self.start_refresh()
            return self.keys[key_id]

        if task := self.start_refresh():
            # Everyone who needs a fetch waits for the same one. Unlike awaiting the task,
            # wait() neither raises its error nor cancels it when a request is dropped.
            await asyncio.wait([task])

        trusted = self.is_trusted()
        if trusted and key_id in self.keys:
            return self.keys[key_id]
        if self.failure or not trusted:
            # Chained so that the server log names what went wrong with the key service.
            message = "Login cannot be checked right now"
            raise AppError(503, "login_unavailable", message) from self.failure
        return None

    def start_refresh(self) -> asyncio.Task | None:
        """Return the refresh in progress, start one, or None while holding off."""
        if self.task and not self.task.done():
            return self.task
        gap = RETRY_GAP if self.failure else REFRESH_GAP
        if self.clock() - self.tried_at < gap:
            return None
        self.task = asyncio.create_task(self.refresh())
        return self.task

    async def refresh(self) -> None:
        try:
            fetching = asyncio.get_running_loop().run_in_executor(self.threads, self.fetch)
            keys = await asyncio.wait_for(fetching, self.fetch_cap)
        except asyncio.CancelledError as error:
            # Only shutdown cancels a refresh, which is not a fault worth logging.
            self.failure = error
            raise
        except Exception as error:
            # Nobody awaits this task for a result, so errors stop here.
            self.failure = error
            # The type only: the message can quote the address or the reply.
            logger.error("signing key refresh failed", extra={"error": type(error).__name__})
        else:
            self.keys = keys
            self.fetched_at = self.clock()
            self.failure = None
        finally:
            # Set at the end, so a slow failure is still followed by a pause.
            self.tried_at = self.clock()

    def fetch(self) -> dict[str, jwt.PyJWK]:
        """Blocking, so it runs in a thread."""
        listed = self.client.fetch_data()["keys"]
        # An empty list means every key was withdrawn. PyJWT would report it as an error.
        if listed == []:
            return {}
        return {
            key.key_id: key
            for key in jwt.PyJWKSet(listed).keys
            if key.public_key_use in ("sig", None) and key.key_id
        }

    async def close(self) -> None:
        if self.task:
            self.task.cancel()
            await asyncio.wait([self.task])
        # Not waited for, so a hung fetch does not delay the rest of shutdown.
        self.threads.shutdown(wait=False, cancel_futures=True)
