"""Small PDFs made on the spot, so no sample files are stored."""

import io

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

SIZE = (600, 800)


def make_pdf(*pages: list[tuple[float, float, str]]) -> bytes:
    """One page per list. Each entry is a piece of text and where it stands."""

    def draw(canvas: Canvas) -> None:
        for page in pages:
            write(canvas, page)
            canvas.showPage()

    return draw_pdf(draw)


def draw_pdf(draw) -> bytes:
    """A PDF of whatever draw(canvas) puts on it."""
    file = io.BytesIO()
    canvas = Canvas(file, pagesize=SIZE)
    draw(canvas)
    canvas.save()
    return file.getvalue()


def write(canvas: Canvas, pieces) -> None:
    for x, y, text in pieces:
        canvas.drawString(x, y, text)


def rewrite(data: bytes, change) -> bytes:
    """The same PDF after change(writer), such as adding a password."""
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    change(writer)
    file = io.BytesIO()
    writer.write(file)
    return file.getvalue()


def content_pdf(content: str) -> bytes:
    """A page with exactly these drawing commands. /F1 is Helvetica."""
    writer = PdfWriter()
    page = writer.add_blank_page(*SIZE)
    font = {"/Type": "/Font", "/Subtype": "/Type1", "/BaseFont": "/Helvetica"}
    names = DictionaryObject({NameObject(k): NameObject(v) for k, v in font.items()})
    fonts = DictionaryObject({NameObject("/F1"): names})
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): fonts})
    stream = DecodedStreamObject()
    stream.set_data(content.encode())
    page[NameObject("/Contents")] = writer._add_object(stream)
    file = io.BytesIO()
    writer.write(file)
    return file.getvalue()


def picture() -> ImageReader:
    from PIL import Image

    return ImageReader(Image.new("RGB", (40, 40), "white"))


def picture_page(canvas: Canvas, pieces=(), size: tuple[float, float] = SIZE) -> None:
    """A page with a picture of this size, as a scanner makes, and perhaps some text."""
    canvas.drawImage(picture(), 0, 0, *size)
    write(canvas, pieces)
    canvas.showPage()


def picture_pdf() -> bytes:
    """A page holding only a picture."""
    return draw_pdf(picture_page)
