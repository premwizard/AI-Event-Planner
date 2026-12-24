"""Safe text extraction from uploaded files and pasted text.

PDFs come from strangers, so each is parsed in a separate process (document_reader.py) that is
stopped at the time limit. Memory is limited by the kernel and a watchdog thread on Linux, and
only by the watchdog on macOS and Windows, which polls and so can be overshot by a large allocation.
"""

import asyncio
import json
import math
import os
import re
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from typing import Literal

from app.services import document_reader
from app.services.document_reader import clean_text

# How a process ends when the system kills it (SIGKILL), which Linux does when memory runs out.
KILLED = -9
# A request to stop: a closed terminal, Ctrl+C and SIGTERM, then Windows' word for the first two.
STOPPED = (-1, -2, -15, 0xC000013A)
# How often a running reader is checked against its deadline.
CHECK_SECONDS = 0.1
# Characters that text does not have. Counted by a pattern, because a file can hold millions.
CONTROLS = re.compile(r"[\x00-\x08\x0e-\x1f\x7f-\x9f]")
# Enough of a text to see what it is.
SAMPLE = 100_000
CONTROL_BYTES = re.compile(rb"[\x00-\x08\x0e-\x1f\x7f]")

MESSAGES = {
    "empty": "This file has no text in it.",
    "unsupported_type": "Upload a PDF or a plain text file.",
    "old_encoding": "This text file is in an older format. Copy its text and paste it instead.",
    "too_large": "This file is too large. The limit is 10 MB.",
    "too_many_pages": "This PDF has too many pages. Upload only the pages with the quote.",
    "too_much_text": "There is too much text here. Keep only the part with the quote.",
    "too_slow": "This PDF took too long to read. Copy its text and paste it instead.",
    "too_complex": "This PDF is too heavy to read. Copy its text and paste it instead.",
    "encrypted": "This PDF is locked with a password. Upload a copy without one.",
    "damaged": "This PDF is damaged and cannot be read. Ask for it to be sent again.",
    "image_only": "This PDF is a picture of a page, so copy the quote and paste the text.",
}


class DocumentError(Exception):
    """A file we cannot read: a stable code for programs, a sentence for planners."""

    def __init__(self, code: str):
        self.code = code
        self.message = MESSAGES[code]
        super().__init__(self.message)


class Interrupted(Exception):
    """The reader was told to stop from outside. The file is fine, so it can be read again."""


@dataclass(frozen=True)
class Limits:
    max_bytes: int = 10 * 1024 * 1024
    max_pages: int = 100
    max_characters: int = 500_000
    timeout_seconds: float = 20
    # How much the reading process may grow while it works on a PDF.
    max_memory_bytes: int = 400_000_000


@dataclass(frozen=True)
class PageText:
    number: int
    text: str
    # A picture with little or no text.
    unread: bool = False


def _decode(data: bytes) -> str | None:
    """The text of a text file, or None when the bytes are something else."""
    encoding = "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig"
    try:
        text = data.decode(encoding)
    except UnicodeDecodeError:
        return None
    # A few stray ones happen in pasted text; many mean a binary file.
    controls = len(CONTROLS.findall(text[:SAMPLE]))
    return None if controls > max(4, min(len(text), SAMPLE) // 100) else text


def detect_kind(data: bytes) -> Literal["pdf", "text"]:
    """Decide from the content alone. Names and declared types can say anything."""
    return check_upload(data, Limits())


def check_upload(data: bytes, limits: Limits) -> Literal["pdf", "text"]:
    """The kind of file, or a DocumentError for one that needs no further look.

    Takes some milliseconds for a large file, so async code calls it in a thread.
    """
    if not data.strip():
        raise DocumentError("empty")
    if len(data) > limits.max_bytes:
        raise DocumentError("too_large")
    if data[:1024].removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"%PDF-"):
        return "pdf"
    text = _decode(data)
    if text is None:
        # Text from before UTF-8 has other letters, but no control characters at all.
        old_text = CONTROL_BYTES.search(data) is None
        raise DocumentError("old_encoding" if old_text else "unsupported_type")
    # Cleaning can make text shorter, but not by half.
    if len(text) > 2 * limits.max_characters:
        raise DocumentError("too_much_text")
    return "text"


def _read_text(data: bytes, limits: Limits) -> list[PageText]:
    text = clean_text(_decode(data) or "")
    if not text.strip():
        raise DocumentError("empty")
    if len(text) > limits.max_characters:
        raise DocumentError("too_much_text")
    return [PageText(1, text)]


def _command(limits: Limits) -> list[str]:
    numbers = (
        limits.max_pages,
        limits.max_characters,
        limits.max_memory_bytes,
        math.ceil(limits.timeout_seconds) + 5,
    )
    # -I ignores the environment and keeps the script's folder off the import path.
    return [sys.executable, "-I", document_reader.__file__, *map(str, numbers)]


def _pages(status: int, output: bytes) -> list[PageText]:
    if status in (document_reader.OUT_OF_MEMORY, KILLED):
        raise DocumentError("too_complex")
    if status == document_reader.OUT_OF_TIME:
        raise DocumentError("too_slow")
    if status in STOPPED:
        raise Interrupted
    # A crash: a signal is a negative number, and Windows uses very large ones.
    if status < 0 or status >= 0x80000000:
        raise DocumentError("damaged")
    if status != 0:
        # Our own fault (a broken install, say), so do not blame the planner's file.
        raise RuntimeError(f"The PDF reader failed to run (exit status {status}).")
    result = json.loads(output)
    if "error" in result:
        raise DocumentError(result["error"])
    unread = result["unread"]
    return [
        PageText(number, text, number in unread) for number, text in enumerate(result["pages"], 1)
    ]


def _environment() -> dict[str, str]:
    """No settings or secrets. Windows programs cannot start without this one value."""
    return {name: os.environ[name] for name in ("SYSTEMROOT",) if name in os.environ}


def _own_group() -> dict:
    """Ctrl+C and most service managers signal the worker's whole group. The reader is kept out
    of it, so that the worker can finish the document first."""
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
    return {"start_new_session": True}


def _read_pdf(data: bytes, limits: Limits, stopped: threading.Event) -> list[PageText]:
    """Runs the reader until it answers, its time is up, or the caller no longer wants it."""
    deadline = time.monotonic() + limits.timeout_seconds
    process = subprocess.Popen(
        _command(limits),
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env=_environment(),
        **_own_group(),
    )
    try:
        waiting_input: bytes | None = data
        while True:
            try:
                output, _ = process.communicate(waiting_input, timeout=CHECK_SECONDS)
                return _pages(process.returncode, output)
            except subprocess.TimeoutExpired:
                # The input may be given only once; later calls carry on where this one stopped.
                waiting_input = None
            if stopped.is_set() or time.monotonic() >= deadline:
                raise DocumentError("too_slow")
    finally:
        # Draining the pipe lets the process be collected.
        if process.returncode is None:
            process.kill()
            process.communicate()


def _read(data: bytes, limits: Limits, stopped: threading.Event) -> list[PageText]:
    if check_upload(data, limits) == "text":
        return _read_text(data, limits)
    return _read_pdf(data, limits, stopped)


def read_document(data: bytes, limits: Limits) -> list[PageText]:
    """Read a PDF or text upload into pages. Blocks; async code uses read_document_async."""
    return _read(data, limits, threading.Event())


async def read_document_async(data: bytes, limits: Limits) -> list[PageText]:
    """The same as read_document without holding up the event loop.

    A thread waits for the process, because the loop the database needs on Windows cannot.
    """
    stopped = threading.Event()
    try:
        return await asyncio.to_thread(_read, data, limits, stopped)
    finally:
        # On cancel the thread is still running; this makes it end the process.
        stopped.set()
