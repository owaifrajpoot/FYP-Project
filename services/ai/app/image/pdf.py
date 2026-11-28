"""Render the pages of an uploaded PDF to images."""

from __future__ import annotations

import pymupdf

from .codec import ImageError

DEFAULT_DPI = 200
MAX_PAGES = 1000


def _open(data: bytes) -> pymupdf.Document:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ImageError("The file is not a readable PDF") from exc
    if doc.needs_pass:
        raise ImageError("The PDF is password-protected")
    if doc.page_count > MAX_PAGES:
        raise ImageError(f"The PDF has more than {MAX_PAGES} pages")
    return doc


def page_count(data: bytes) -> int:
    with _open(data) as doc:
        return doc.page_count


def render_pages(data: bytes, start: int = 0, count: int = 10, dpi: int = DEFAULT_DPI) -> list[bytes]:
    """PNG bytes for pages [start, start + count)."""
    with _open(data) as doc:
        end = min(doc.page_count, start + count)
        return [
            doc[i].get_pixmap(dpi=dpi, colorspace=pymupdf.csRGB).tobytes("png") for i in range(start, end)
        ]
