"""Parses one PDF in its own process, and cleans extracted text.

Run as a script: PDF on standard input, one JSON answer on standard output. It imports
nothing from the app, so it starts without settings or secrets.
"""

import io
import json
import os
import sys
import threading
import time
import unicodedata
from collections import Counter

# Exit statuses, so the parent can tell a limit from a crash.
OUT_OF_MEMORY = 77
OUT_OF_TIME = 78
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
        from pypdf import PdfWriter

        # Only a page that belongs to a writer can be turned.
        page = PdfWriter().add_page(page)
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


def _windows_memory() -> int:
    """The peak memory Windows has set aside for this process, in bytes."""
    import ctypes
    from ctypes import wintypes

    class Counters(ctypes.Structure):
        # PROCESS_MEMORY_COUNTERS: two 32-bit numbers, then eight sizes. The last is the peak.
        _fields_ = [("head", wintypes.DWORD * 2), ("sizes", ctypes.c_size_t * 8)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    ask = kernel.K32GetProcessMemoryInfo
    ask.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
    counters = Counters()
    if not ask(kernel.GetCurrentProcess(), ctypes.byref(counters), ctypes.sizeof(counters)):
        raise ctypes.WinError(ctypes.get_last_error())
    return counters.sizes[7]


def _memory_used() -> int:
    resident = _statm(1)
    if resident is not None:
        return resident
    if sys.platform == "win32":
        return _windows_memory()
    import resource

    # macOS reports the peak, in bytes.
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


def limit_memory(allowed_growth: int) -> None:
    """Linux also gets a kernel limit. Elsewhere only a thread watches."""
    size = _statm(0)
    if size is not None:
        import resource

        # Room for the watchdog thread's stack and allocator arena.
        ceiling = size + allowed_growth + 100_000_000
        resource.setrlimit(resource.RLIMIT_AS, (ceiling, ceiling))
    start = _memory_used()

    def watch() -> None:
        while _memory_used() - start <= allowed_growth:
            time.sleep(0.01)
        os._exit(OUT_OF_MEMORY)

    threading.Thread(target=watch, daemon=True).start()


def limit_time(seconds: int) -> None:
    """If the parent is killed, nobody is left to stop this process, so it stops itself."""
    timer = threading.Timer(seconds, os._exit, (OUT_OF_TIME,))
    timer.daemon = True
    timer.start()


def main() -> None:
    max_pages, max_characters, max_memory, lifetime = (int(value) for value in sys.argv[1:])
    limit_time(lifetime)
    data = sys.stdin.buffer.read()
    import pypdf  # noqa: F401  (loaded first so the limit covers the file, not the library)

    limit_memory(max_memory)
    sys.stdout.write(json.dumps(answer(data, max_pages, max_characters)))


if __name__ == "__main__":
    main()
