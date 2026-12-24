import asyncio
import subprocess
import time

import pytest

from app.services import document_reader, document_text
from app.services.document_text import (
    DocumentError,
    Limits,
    detect_kind,
    read_document,
    read_document_async,
)
from tests.unit.pdf_helpers import make_pdf, picture_pdf, rewrite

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


def test_neighbouring_numbers_are_not_joined():
    page = [(50, 700, "150"), (72, 700, "2,000"), (105, 700, "300,000")]
    assert read_document(make_pdf(page), Limits())[0].text.split() == ["150", "2,000", "300,000"]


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


def test_size_limits():
    assert refusal(QUOTE, max_bytes=100) == "too_large"
    assert refusal(QUOTE, max_pages=1) == "too_many_pages"
    assert refusal(QUOTE, max_characters=10) == "too_much_text"
    assert refusal(b"a long note", max_characters=5) == "too_much_text"


def test_memory_limit():
    assert refusal(QUOTE, max_memory_bytes=1) == "too_complex"


def test_slow_pdf_is_stopped(slow_reader):
    started = time.monotonic()
    assert refusal(QUOTE, timeout_seconds=0.5) == "too_slow"
    assert time.monotonic() - started < 5
    assert slow_reader[0].returncode is not None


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
    script.write_text("import sys, time\nsys.stdin.buffer.read()\ntime.sleep(60)\n")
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


def test_pasted_text_is_cleaned_without_joining_numbers():
    text = read_document(b"\n10\x0020  \r\nTotal\t30\n", Limits())[0].text
    assert text == "10 20\nTotal\t30"
    assert refusal(b" \n\t ") == "empty"
