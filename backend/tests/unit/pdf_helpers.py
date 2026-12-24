"""Small PDFs made on the spot, so no sample files are stored."""

import io

from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen.canvas import Canvas


def make_pdf(*pages: list[tuple[int, int, str]]) -> bytes:
    """One page per list. Each entry is a piece of text and where it stands."""
    file = io.BytesIO()
    canvas = Canvas(file, pagesize=(600, 800))
    for page in pages:
        for x, y, text in page:
            canvas.drawString(x, y, text)
        canvas.showPage()
    canvas.save()
    return file.getvalue()


def rewrite(data: bytes, change) -> bytes:
    """The same PDF after change(writer), such as adding a password."""
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    change(writer)
    file = io.BytesIO()
    writer.write(file)
    return file.getvalue()


def picture_pdf() -> bytes:
    """A page holding only a picture, as a scanner makes."""
    from PIL import Image

    file = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(file, format="PDF")
    return file.getvalue()
