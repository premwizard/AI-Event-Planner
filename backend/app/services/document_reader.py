"""Parses one PDF in its own process, and cleans extracted text.

Run as a script: PDF on standard input, one JSON answer on standard output. It imports nothing
from the app but its neighbours pdf_layout.py, pdf_drawing.py and quote_currency_lists.py, so it
starts without settings or secrets.
"""

import io
import json
import os
import re
import sys
import threading
import time
import unicodedata

# Exit statuses, so the parent can tell a limit from a crash.
OUT_OF_MEMORY = 77
OUT_OF_TIME = 78
# What programs fill the end of a file up with.
PADDING = b"\0\t\n\f\r \x1a"
# Other data after the end may be this long.
MAX_EXTRA = 1024
# How a correction begins, and words that only stand inside a PDF.
PART_OF_PDF = re.compile(
    rb"\A\d|\A%(?:[\x80-\xff]|PDF|PD?\Z|\Z)|\d\s+\d+\s+obj|xref|trailer|endstream|endobj"
)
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


def _is_damage(extra: bytes, data: bytes, end: int) -> bool:
    """Whether what follows the end of a PDF is a part of one, and not something harmless."""
    if len(extra) > MAX_EXTRA or PART_OF_PDF.search(extra) or b"xref".startswith(extra[:4]):
        return True
    # The end must be this file's own, and not that of a PDF attached to a cut-off one.
    place = re.search(rb"startxref\s+(\d+)\s+$", data[max(0, end - 100) : end])
    return place is None or not re.match(rb"\s*(xref|\d+\s+\d+\s+obj)", data[int(place[1]) :][:50])


def check_ending(data: bytes) -> None:
    """A cut-off file could be "repaired" into a quote with rows missing, or with the old price
    when what is missing is a correction, which PDF programs add at the end."""
    end = data.rfind(b"%%EOF")
    if end < 0 or b"startxref" not in data[max(0, end - 1024) : end]:
        raise Refused("damaged")
    # Web servers and mail programs sometimes add a little.
    extra = data[end + 5 :].strip(PADDING)
    if extra and _is_damage(extra, data, end):
        raise Refused("damaged")


def amount_pattern() -> re.Pattern:
    """An amount in a few words: with a currency or "/-", with thousands or decimals, or four
    digits or more that are not a year. Dates, times, page numbers and phone numbers are none."""
    from quote_currency_lists import CODES, NEVER_CODES, ONLY_IN_CAPITALS, USED_BY

    signs = "".join(sign for sign in USED_BY if len(sign) == 1 and not sign.isalpha())
    codes = "|".join(sorted(CODES - NEVER_CODES - ONLY_IN_CAPITALS))
    capitals = "|".join(sorted(ONLY_IN_CAPITALS))
    words = rf"(?:rs|{codes}|(?-i:{capitals}))"
    return re.compile(
        rf"""(?<![\w.,:/+-]) (?<!\d[ ])
        (?: (?:[{signs}]|{words}\.?) \s* \d
          | (?: \d{{1,3}} (?:[.,'\u2019 ]\d{{2,3}})* [.,'\u2019 ]\d{{3}} (?:[.,]\d{{1,2}})?
              | \d+ (?:[.,]\d{{1,2}})?
            ) (?: \s?[{signs}] | \s?{words}\b | \s?/-(?![\w/]) )
          | (?: [1-9]\d{{0,2}} (?:[.,'\u2019]\d{{2,3}})* [.,'\u2019]\d{{3}} (?:[.,]\d{{1,2}})?
              | [1-9]\d{{0,2}} (?:[ ]\d{{3}})+
              | \d+[.,]\d{{2}}
              | (?!(?:19|20)\d\d\b) \d{{4,}}
            ) (?![\w:/+-]|[.,]\d|[ ]\d)
        )""",
        re.VERBOSE | re.IGNORECASE,
    )


def read_pdf(data: bytes, max_pages: int, max_characters: int) -> dict:
    from pdf_layout import read_page
    from pypdf import PasswordType, PdfReader

    check_ending(data)
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted and reader.decrypt("") == PasswordType.NOT_DECRYPTED:
        raise Refused("encrypted")
    if len(reader.pages) > max_pages:
        raise Refused("too_many_pages")
    pages, unread, total = [], [], 0
    for number, page in enumerate(reader.pages, 1):
        content = read_page(page)
        pages.append(clean_text(content.text))
        if content.unread:
            unread.append(number)
        total += len(pages[-1])
        if total > max_characters:
            raise Refused("too_much_text")
    # Little text on a picture may be all there is, or a footer. An amount decides.
    amount = amount_pattern()
    if not any(
        text.strip() and (number not in unread or amount.search(text))
        for number, text in enumerate(pages, 1)
    ):
        raise Refused("image_only" if unread else "empty")
    return {"pages": pages, "unread": unread}


def answer(data: bytes, max_pages: int, max_characters: int) -> dict:
    from pypdf.errors import DependencyError, FileNotDecryptedError, LimitReachedError

    try:
        return read_pdf(data, max_pages, max_characters)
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
    # Last, so that no file next to this one can take the place of a library.
    sys.path.append(os.path.dirname(os.path.abspath(__file__)))
    import pdf_layout  # noqa: F401  (loaded first so the limit covers the file, not the library)

    limit_memory(max_memory)
    sys.stdout.write(json.dumps(answer(data, max_pages, max_characters)))


if __name__ == "__main__":
    main()
