"""Image pipeline (Module 2): quality checks, cleanup, QR identification, PDF rendering."""

from __future__ import annotations

from dataclasses import asdict

from pydantic import BaseModel, Field

from .clean import clean_page
from .codec import (
    ImageError,
    b64_to_bytes,
    bytes_to_b64,
    decode_image,
    encode_jpeg,
    encode_png,
)
from .pdf import page_count, render_pages
from .qr import decode_qr, find_cover, parse_cover_code
from .quality import PROBLEM_TEXT, Quality, assess


class ProcessImageRequest(BaseModel):
    image_b64: str = Field(min_length=10)


class QualityReport(BaseModel):
    width: int
    height: int
    sharpness: float
    edge_ratio: float
    paper_brightness: float
    ink_contrast: float
    lighting_spread: float
    ink_ratio: float
    problems: list[str]
    messages: list[str]
    usable: bool


class ProcessImageResponse(BaseModel):
    quality: QualityReport
    cleaned_b64: str  # PNG, grayscale
    qr_codes: list[str]
    cover: dict[str, str] | None
    perspective_corrected: bool
    rotation_degrees: float


class PdfPagesRequest(BaseModel):
    pdf_b64: str = Field(min_length=10)
    start: int = Field(default=0, ge=0)
    count: int = Field(default=10, ge=1, le=50)
    dpi: int = Field(default=200, ge=72, le=400)


class PdfPage(BaseModel):
    index: int
    image_b64: str  # PNG


class PdfPagesResponse(BaseModel):
    page_count: int
    pages: list[PdfPage]


def quality_report(q: Quality) -> QualityReport:
    return QualityReport(**asdict(q), messages=q.messages(), usable=q.usable)


def process_image(data: bytes) -> ProcessImageResponse:
    image = decode_image(data)
    cleaned = clean_page(image)
    quality = assess(image, cleaned.page)
    codes = decode_qr(image) or decode_qr(cleaned.image)
    cover = next((c for c in map(parse_cover_code, codes) if c), None)
    return ProcessImageResponse(
        quality=quality_report(quality),
        cleaned_b64=bytes_to_b64(encode_png(cleaned.image)),
        qr_codes=codes,
        cover=cover,
        perspective_corrected=cleaned.perspective_corrected,
        rotation_degrees=cleaned.rotation_degrees,
    )


def pdf_pages(req: PdfPagesRequest) -> PdfPagesResponse:
    data = b64_to_bytes(req.pdf_b64)
    total = page_count(data)
    images = render_pages(data, req.start, req.count, req.dpi) if req.start < total else []
    return PdfPagesResponse(
        page_count=total,
        pages=[PdfPage(index=req.start + i, image_b64=bytes_to_b64(img)) for i, img in enumerate(images)],
    )


__all__ = [
    "PROBLEM_TEXT",
    "ImageError",
    "PdfPagesRequest",
    "PdfPagesResponse",
    "ProcessImageRequest",
    "ProcessImageResponse",
    "assess",
    "b64_to_bytes",
    "bytes_to_b64",
    "clean_page",
    "decode_image",
    "decode_qr",
    "encode_jpeg",
    "encode_png",
    "find_cover",
    "pdf_pages",
    "process_image",
]
