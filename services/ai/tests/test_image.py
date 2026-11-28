from __future__ import annotations

import base64

import pytest

from app.devtools.synth import SAMPLE_STUDENTS, draw_answer_page, make_pdf, photograph, to_jpeg_bytes
from app.image import ImageError, PdfPagesRequest, decode_image, parse_cover_code, pdf_pages, process_image


@pytest.fixture(scope="module")
def cover_page():
    return draw_answer_page(
        SAMPLE_STUDENTS[0], [1], exam_id="exam42", cover=True, page_no=1, seed=3, font_name="Caveat.ttf"
    )


@pytest.fixture(scope="module")
def inner_page():
    return draw_answer_page(
        SAMPLE_STUDENTS[1], [2], exam_id="exam42", cover=False, page_no=2, seed=4, font_name="Kalam.ttf"
    )


def test_clean_scan_is_usable_and_identified(cover_page):
    result = process_image(to_jpeg_bytes(photograph(cover_page.image, 1, "scan")))
    assert result.quality.usable, result.quality.problems
    assert result.cover == {"exam_id": "exam42", "roll_no": "233101"}


def test_phone_photo_is_found_and_flattened(cover_page):
    result = process_image(to_jpeg_bytes(photograph(cover_page.image, 2, "normal")))
    assert result.quality.usable, result.quality.problems
    assert result.perspective_corrected
    assert result.cover is not None and result.cover["roll_no"] == "233101"
    cleaned = decode_image(base64.b64decode(result.cleaned_b64))
    assert cleaned.shape[0] > cleaned.shape[1]  # still a portrait page


def test_bad_photo_is_rejected_with_reasons(inner_page):
    result = process_image(to_jpeg_bytes(photograph(inner_page.image, 3, "bad")))
    assert not result.quality.usable
    assert "BLURRY" in result.quality.problems
    assert result.quality.messages


def test_page_without_qr_has_no_cover(inner_page):
    result = process_image(to_jpeg_bytes(photograph(inner_page.image, 4, "scan")))
    assert result.cover is None


def test_pdf_pages_are_rendered_in_chunks(cover_page, inner_page):
    pdf = make_pdf([cover_page.image, inner_page.image, cover_page.image])
    b64 = base64.b64encode(pdf).decode()
    first = pdf_pages(PdfPagesRequest(pdf_b64=b64, start=0, count=2, dpi=100))
    assert first.page_count == 3 and [p.index for p in first.pages] == [0, 1]
    rest = pdf_pages(PdfPagesRequest(pdf_b64=b64, start=2, count=2, dpi=100))
    assert [p.index for p in rest.pages] == [2]


def test_bad_inputs_raise_image_error():
    with pytest.raises(ImageError):
        process_image(b"not an image")
    with pytest.raises(ImageError):
        pdf_pages(PdfPagesRequest(pdf_b64=base64.b64encode(b"not a pdf at all").decode()))


@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        ("FYP|exam1|233101", {"exam_id": "exam1", "roll_no": "233101"}),
        ("https://example.com", None),
        ("FYP|exam1|", None),
    ],
)
def test_parse_cover_code(payload, expected):
    assert parse_cover_code(payload) == expected


def test_blurry_photo_inside_a_pdf_is_still_rejected(inner_page):
    """Regression: PDF re-rendering adds artifacts that once made blurry pages look sharp."""
    pdf = make_pdf([photograph(inner_page.image, 5, "bad"), photograph(inner_page.image, 6, "normal")])
    rendered = pdf_pages(PdfPagesRequest(pdf_b64=base64.b64encode(pdf).decode(), count=2))
    bad, good = (process_image(base64.b64decode(p.image_b64)).quality for p in rendered.pages)
    assert not bad.usable and "BLURRY" in bad.problems
    assert good.usable, good.problems
