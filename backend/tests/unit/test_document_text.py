import asyncio
import io
import os
import signal
import subprocess
import sys
import threading
import time

import pytest
from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject

from app.services import document_reader, document_text
from app.services.document_text import (
    DocumentError,
    Limits,
    detect_kind,
    read_document,
    read_document_async,
)
from tests.unit.pdf_helpers import content_pdf, make_pdf, picture_pdf, rewrite

QUOTE = make_pdf([(50, 700, "Hall hire"), (400, 700, "120,000")], [(50, 700, "Deposit 20%")])


def refusal(data: bytes, **limits) -> str:
    with pytest.raises(DocumentError) as caught:
        read_document(data, Limits(**limits))
    assert caught.value.message == document_text.MESSAGES[caught.value.code]
    return caught.value.code


def test_pdf_text_keeps_its_pages_and_columns():
    pages = read_document(QUOTE, Limits())
    assert [page.number for page in pages] == [1, 2]
    assert pages[0].text.split() == ["Hall", "hire", "120,000"]
    assert "hire  " in pages[0].text  # the gap between columns stays visible
    assert pages[1].text.strip() == "Deposit 20%"


def test_turned_page_is_read():
    turned = rewrite(QUOTE, lambda writer: writer.pages[0].rotate(90))
    assert "120,000" in read_document(turned, Limits())[0].text


async def test_async_gives_the_same_answer():
    assert await read_document_async(QUOTE, Limits()) == read_document(QUOTE, Limits())
    assert (await read_document_async(b"Hall 500", Limits()))[0].text == "Hall 500"


def test_pdf_locked_with_a_password():
    locked = rewrite(QUOTE, lambda writer: writer.encrypt("secret", algorithm="RC4-128"))
    assert refusal(locked) == "encrypted"


def test_pdf_that_only_forbids_copying_is_read():
    marked = rewrite(QUOTE, lambda writer: writer.encrypt("", "owner", algorithm="RC4-128"))
    assert "Hall" in read_document(marked, Limits())[0].text


def test_unreadable_pdfs():
    assert refusal(QUOTE[: len(QUOTE) // 2]) == "damaged"
    assert refusal(b"%PDF-1.7\nnothing here\n%%EOF") == "damaged"
    assert refusal(picture_pdf()) == "image_only"
    assert refusal(make_pdf([])) == "empty"


@pytest.mark.parametrize("missing", [1, 5, 60, 400])
def test_a_cut_off_pdf_is_never_repaired(missing):
    assert refusal(QUOTE.rstrip()[:-missing]) == "damaged"


def corrected() -> tuple[bytes, bytes]:
    """A quote, and the same file with a new price added at its end."""
    first = make_pdf([(50, 700, "Total 100,000")])
    writer = PdfWriter(io.BytesIO(first), incremental=True)
    new = PdfReader(io.BytesIO(make_pdf([(50, 700, "Total 250,000")]))).pages[0]
    content = new["/Contents"].get_object().clone(writer)
    writer.pages[0][NameObject("/Contents")] = writer._add_object(content)
    file = io.BytesIO()
    writer.write(file)
    return first, file.getvalue()


def test_a_cut_off_correction_does_not_show_the_old_price():
    first, revised = corrected()
    assert "250,000" in read_document(revised, Limits())[0].text
    assert refusal(revised[:-60]) == "damaged"
    start, end = len(first.rstrip()) + 1, len(revised.rstrip())
    assert revised.startswith(first.rstrip())
    for cut in range(start, end):
        # What is left may still be the whole first file, but never with a part of the second.
        if revised[start - 1 : cut].strip():
            with pytest.raises(document_reader.Refused):
                document_reader.check_ending(revised[:cut])


@pytest.mark.parametrize(
    "extra", [b"\r\n" + bytes(5000), b"\n<!-- served in 12 ms -->\n", b"\n% sent by mail", b"\nZ"]
)
def test_a_little_data_after_the_end_is_no_damage(extra):
    assert "250,000" in read_document(corrected()[1] + extra, Limits())[0].text


@pytest.mark.parametrize(
    "extra",
    [
        b"\n7 0 obj",
        b"\n7",
        b"\nxref\n0 1",
        b"\nx",
        b"\n% new\n7 0 obj <<",
        b"\n%\xe2\xe3",
        b"\n%",
        b"\n" + b"z" * 1025,
    ],
)
def test_the_start_of_a_correction_after_the_end_is_damage(extra):
    assert refusal(QUOTE + extra) == "damaged"


def test_the_end_of_an_attached_pdf_is_not_the_end_of_the_file():
    cut_off = QUOTE.rstrip()[:-100] + b"\n9 0 obj <<>> stream\n" + make_pdf([(9, 9, "Menu")])
    assert refusal(cut_off + b"\nendst") == "damaged"


def test_size_limits():
    assert refusal(QUOTE, max_bytes=100) == "too_large"
    assert refusal(QUOTE, max_pages=1) == "too_many_pages"
    assert refusal(QUOTE, max_characters=10) == "too_much_text"
    assert refusal(b"a long note", max_characters=5) == "too_much_text"


def test_memory_limit():
    # Long enough to read that the watchdog, which looks every 10 ms, cannot miss it.
    words = " ".join(f"1 0 0 1 50 {place % 700} Tm (Hall) Tj" for place in range(20_000))
    heavy = content_pdf(f"BT /F1 12 Tf {words} ET")
    assert refusal(heavy, max_memory_bytes=1) == "too_complex"


def test_slow_pdf_is_stopped(slow_reader):
    started = time.monotonic()
    assert refusal(QUOTE, timeout_seconds=0.5) == "too_slow"
    assert time.monotonic() - started < 5
    assert slow_reader[0].returncode is not None


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no such signals")
@pytest.mark.parametrize("name", ["SIGINT", "SIGTERM", "SIGHUP"])
def test_a_stopped_reader_does_not_blame_the_file(slow_reader, name):
    """These come from outside: a restart, a deploy, a closed terminal."""

    def stop() -> None:
        while not slow_reader:
            time.sleep(0.01)
        # Until Python runs in it, the signal could be lost.
        time.sleep(0.5)
        slow_reader[0].send_signal(getattr(signal, name))

    thread = threading.Thread(target=stop, daemon=True)
    thread.start()
    with pytest.raises(document_text.Interrupted):
        read_document(QUOTE, Limits(timeout_seconds=10))
    thread.join()


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no process groups to compare")
async def test_ctrl_c_does_not_reach_the_reader(slow_reader):
    """A terminal and most service managers signal the whole group of the worker."""
    reading = asyncio.create_task(read_document_async(QUOTE, Limits()))
    async with asyncio.timeout(10):
        while not slow_reader:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    assert os.getpgid(slow_reader[0].pid) != os.getpgid(0)
    reading.cancel()
    with pytest.raises(asyncio.CancelledError):
        await reading


async def test_cancelling_ends_the_process(slow_reader):
    reading = asyncio.create_task(read_document_async(QUOTE, Limits()))
    async with asyncio.timeout(10):
        while not slow_reader:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
        reading.cancel()
        with pytest.raises(asyncio.CancelledError):
            await reading
        while slow_reader[0].returncode is None:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


@pytest.fixture
def slow_reader(monkeypatch, tmp_path):
    """A reader that never answers. Gives the list of processes started."""
    script = tmp_path / "slow.py"
    # Ctrl+C is ignored in what a shell script starts with "&", so it is switched on again.
    script.write_text(
        "import signal, sys, time\n"
        "signal.signal(signal.SIGINT, signal.default_int_handler)\n"
        "sys.stdin.buffer.read()\ntime.sleep(60)\n"
    )
    monkeypatch.setattr(document_reader, "__file__", str(script))
    started = []
    real = subprocess.Popen

    def popen(*args, **kwargs):
        started.append(real(*args, **kwargs))
        return started[-1]

    monkeypatch.setattr(document_text.subprocess, "Popen", popen)
    return started


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (77, "too_complex"),
        (-9, "too_complex"),
        (78, "too_slow"),
        (-11, "damaged"),
        (0xC0000005, "damaged"),
    ],
)
def test_exit_statuses(status, code):
    with pytest.raises(DocumentError) as caught:
        document_text._pages(status, b"")
    assert caught.value.code == code


@pytest.mark.parametrize("status", [-1, -2, -15, 0xC000013A])
def test_a_request_to_stop_is_not_a_damaged_file(status):
    # The last one is how Windows reports Ctrl+C and a closed console.
    with pytest.raises(document_text.Interrupted):
        document_text._pages(status, b"")


def test_our_own_failure_does_not_blame_the_file():
    with pytest.raises(RuntimeError):
        document_text._pages(1, b"")


def test_kind_comes_from_the_content():
    assert detect_kind(b"\xef\xbb\xbf \n%PDF-1.7") == "pdf"
    assert detect_kind("Décor 500".encode()) == "text"
    assert detect_kind("Décor 500".encode("utf-16")) == "text"
    for data, code in [
        (b"", "empty"),
        (b"PK\x03\x04\xff\xfe", "unsupported_type"),
        (bytes(100), "unsupported_type"),
    ]:
        with pytest.raises(DocumentError) as caught:
            detect_kind(data)
        assert caught.value.code == code


def test_older_text_files_are_told_to_paste():
    with pytest.raises(DocumentError) as caught:
        detect_kind("Café £450\r\nTotal £900".encode("cp1252"))
    assert caught.value.code == "old_encoding"
    assert "paste" in caught.value.message


def test_text_far_above_the_limit_is_refused_before_it_is_stored():
    limits = Limits(max_characters=100)
    assert document_text.check_upload(b"a" * 100, limits) == "text"
    with pytest.raises(DocumentError) as caught:
        document_text.check_upload(b"a" * 201, limits)
    assert caught.value.code == "too_much_text"
    # A large binary file is still called what it is.
    with pytest.raises(DocumentError) as caught:
        document_text.check_upload(bytes(201), limits)
    assert caught.value.code == "unsupported_type"


def test_pasted_text_is_cleaned_without_joining_numbers():
    text = read_document(b"\n10\x0020  \r\nTotal\t30\n", Limits())[0].text
    assert text == "10 20\nTotal\t30"
    assert refusal(b" \n\t ") == "empty"
