"""The model that turns text into vectors, so that passages are found by meaning.

It runs on this computer, in a thread. Nothing is sent anywhere.
"""

import asyncio
import logging
import math
import threading
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from app.core.settings import Settings
from app.models.passage import EMBEDDING_SIZE

logger = logging.getLogger("app")

# The model takes over half a gigabyte, so it is dropped when nobody has used it for a while.
IDLE_SECONDS = 600
# Small batches need less memory, and are no slower on a processor.
BATCH = 16


class EmbeddingUnavailable(Exception):
    """There are no vectors now: the model is not downloaded yet, or does not work."""


def _open_model(name: str, folder: Path, may_download: bool) -> Any:
    # Imported here, because it is slow and many installations never use it.
    from fastembed import TextEmbedding
    from loguru import logger as package_logger

    # Its messages can hold file paths and addresses. Ours says what matters.
    package_logger.disable("fastembed")
    logging.getLogger("huggingface_hub").setLevel(logging.CRITICAL)
    # Asked first, so that a model of the wrong size is not downloaded.
    if TextEmbedding.get_embedding_size(name) != EMBEDDING_SIZE:
        raise ValueError("The model's vectors do not fit the database column")
    return TextEmbedding(name, cache_dir=str(folder), local_files_only=not may_download)


def _length_one(vector: Sequence[float]) -> list[float]:
    values = [float(value) for value in vector]
    length = math.sqrt(sum(value * value for value in values))
    return [value / length for value in values] if length else values


class Embedder:
    """Loads the model on first use. Can be shared by everything in one process."""

    def __init__(self, model_name: str, folder: Path, *, may_download: bool):
        self.model_name = model_name
        self._folder = folder
        self._may_download = may_download
        self._model: Any = None
        self._last_use = 0.0
        self._warned = False
        # Guards the loading and dropping, not the use.
        self._lock = threading.Lock()
        # One thread, so one call at a time: each already uses several processor cores.
        self._thread = ThreadPoolExecutor(max_workers=1, thread_name_prefix="embedding")

    async def passages(self, texts: Sequence[str]) -> list[list[float]]:
        return await self._in_thread(self._embed, list(texts)) if texts else []

    async def question(self, text: str) -> list[float]:
        return (await self.passages([text]))[0]

    def count_tokens(self, text: str) -> int:
        """Waits for the model, so call it in a thread. Counts no further than the model reads."""
        return self._attempt(lambda model: model.token_count(text))

    async def _in_thread(self, work: Callable, *values: Any) -> Any:
        return await asyncio.get_running_loop().run_in_executor(self._thread, work, *values)

    def _embed(self, texts: list[str]) -> list[list[float]]:
        return self._attempt(
            lambda model: [_length_one(vector) for vector in model.embed(texts, batch_size=BATCH)]
        )

    def _attempt(self, work: Callable[[Any], Any]) -> Any:
        try:
            result = work(self._loaded())
            self._last_use = time.monotonic()
            return result
        except Exception as error:
            kind = type(error).__name__
        # Once per process, because every search would say it again.
        if not self._warned:
            self._warned = True
            logger.warning("embedding_unavailable", extra={"error": kind})
        # Raised here and not above, so that the package's own message does not come along.
        raise EmbeddingUnavailable

    def _loaded(self) -> Any:
        with self._lock:
            self._last_use = time.monotonic()
            if self._model is None:
                self._model = _open_model(self.model_name, self._folder, self._may_download)
                self._check_later(IDLE_SECONDS)
            return self._model

    def _check_later(self, seconds: float) -> None:
        timer = threading.Timer(seconds, self._drop_if_idle)
        # It must not keep the process from ending.
        timer.daemon = True
        timer.start()

    def _drop_if_idle(self) -> None:
        with self._lock:
            left = self._last_use + IDLE_SECONDS - time.monotonic()
            if left > 0:
                self._check_later(left)
            else:
                # A call that is still running keeps its own reference.
                self._model = None


def build_embedder(settings: Settings, *, may_download: bool) -> Embedder | None:
    """None when no model is set. Search then uses keywords only."""
    name = settings.embedding_model.strip()
    if not name:
        return None
    return Embedder(name, settings.embedding_folder, may_download=may_download)
