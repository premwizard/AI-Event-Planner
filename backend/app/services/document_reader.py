"""Parses one PDF in its own process, and cleans extracted text.

Run as a script: PDF on standard input, one JSON answer on standard output. It imports
nothing from the app, so it starts without settings or secrets.
"""

import io
import json
import os
import resource
import signal
import sys
import threading
import time
import unicodedata
from collections import Counter

# The watchdog's exit status, so the parent can tell "out of memory" from a crash.
OUT_OF_MEMORY = 77
# Columns further apart than this share of the text height are separate words.
TOUCHING = 0.1
LINE_BREAKS = str.maketrans({"\r": "\n", "\f": "\n", "\v": "\n", "\u2028": "\n", "\u2029": "\n"})


class Refused(Exception):
    """The file cannot be read; the message is the error code."""


def clean_text(text: str) -> str:
    """Remove characters that cannot be stored or shown, and change nothing else."""
    text = text.replace("\r\n", "\n").translate(LINE_BREAKS)
    # A space, not nothing: deleting a character could join two numbers into one.
    text = "".join(
        " " if c not in "\n\t" and unicodedata.category(c) in ("Cc", "Cs") else c for c in text
    )
    return "\n".join(line.rstrip() for line in text.split("\n")).strip("\n")


def join_columns(ty_groups, char_width, *_unused) -> str:
    """Replaces pypdf's line builder, which can glue neighbouring numbers together."""
    lines = []
    for groups in ty_groups.values():
        line, end = "", None
        for group in groups:
            if end is not None and abs(group["tx"] - end) > group["font_height"] * TOUCHING:
                column = int(group["tx"] // char_width) if char_width > 0 else 0
                line += " " * max(1, min(column - len(line), 200))
            line += group["text"]
            end = group["displaced_tx"]
        lines.append(line)
    return "\n".join(lines)


def page_text(page) -> str:
    plain = page.extract_text()
    if not plain.strip():
        return ""
    if page.rotation:
        page.transfer_rotation_to_content()
    arranged = page.extract_text(extraction_mode="layout", layout_mode_strip_rotated=False)
    # The arranged version skips some kinds of embedded text. Never lose any of it.
    if Counter("".join(plain.split())) - Counter("".join(arranged.split())):
        return plain
    return arranged


def read_pdf(data: bytes, max_pages: int, max_characters: int) -> list[str]:
    from pypdf import PasswordType, PdfReader
    from pypdf._text_extraction import _layout_mode

    _layout_mode.fixed_width_page = join_columns
    # A cut-off file can otherwise be "repaired" into a quote with rows missing.
    if b"%%EOF" not in data[-4096:]:
        raise Refused("damaged")
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted and reader.decrypt("") == PasswordType.NOT_DECRYPTED:
        raise Refused("encrypted")
    if len(reader.pages) > max_pages:
        raise Refused("too_many_pages")
    pages, total = [], 0
    for page in reader.pages:
        pages.append(clean_text(page_text(page)))
        total += len(pages[-1])
        if total > max_characters:
            raise Refused("too_much_text")
    if not any(page.strip() for page in pages):
        raise Refused("image_only" if any(len(page.images) for page in reader.pages) else "empty")
    return pages


def answer(data: bytes, max_pages: int, max_characters: int) -> dict:
    from pypdf.errors import DependencyError, FileNotDecryptedError, LimitReachedError

    try:
        return {"pages": read_pdf(data, max_pages, max_characters)}
    except Refused as refused:
        return {"error": str(refused)}
    except (MemoryError, LimitReachedError):
        return {"error": "too_complex"}
    except (FileNotDecryptedError, DependencyError):
        return {"error": "encrypted"}
    except Exception:
        # A stranger's file can make the parser fail in any way at all.
        return {"error": "damaged"}


def _statm(field: int) -> int | None:
    """Linux: current size (0) or resident size (1) of this process in bytes."""
    try:
        with open("/proc/self/statm") as file:
            return int(file.read().split()[field]) * os.sysconf("SC_PAGE_SIZE")
    except OSError:
        return None


def _memory_used() -> int:
    resident = _statm(1)
    if resident is not None:
        return resident
    # macOS reports the peak, in bytes.
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


def limit_memory(allowed_growth: int) -> None:
    """Linux also gets a kernel limit. macOS ignores that, so a thread watches instead."""
    size = _statm(0)
    if size is not None:
        # Room for the watchdog thread's stack and allocator arena.
        ceiling = size + allowed_growth + 100_000_000
        resource.setrlimit(resource.RLIMIT_AS, (ceiling, ceiling))
    start = _memory_used()

    def watch() -> None:
        while _memory_used() - start <= allowed_growth:
            time.sleep(0.01)
        os._exit(OUT_OF_MEMORY)

    threading.Thread(target=watch, daemon=True).start()


def main() -> None:
    max_pages, max_characters, max_memory, lifetime = (int(value) for value in sys.argv[1:])
    # If the parent is killed, nobody is left to stop us; the alarm does.
    signal.alarm(lifetime)
    data = sys.stdin.buffer.read()
    import pypdf  # noqa: F401  (loaded first so the limit covers the file, not the library)

    limit_memory(max_memory)
    sys.stdout.write(json.dumps(answer(data, max_pages, max_characters)))


if __name__ == "__main__":
    main()
