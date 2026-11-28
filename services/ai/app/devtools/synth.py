"""Synthetic handwritten exam pages for testing and demos.

We cannot ship real student scripts, so this draws exam pages in real handwriting fonts (Caveat,
Kalam, Homemade Apple, Patrick Hand; SIL Open Font License / Apache 2.0) with natural wobble,
then simulates phone photos: perspective, tilt, shadows, blur, noise and JPEG compression.
Each page comes with its ground-truth text, so reading accuracy (CER/WER) can be measured.

Command line:
    uv run python -m app.devtools.synth OUT_DIR     # writes sample pages, a PDF and truth.json
"""

from __future__ import annotations

import io
import json
import random
import sys
import textwrap
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pymupdf
import qrcode
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT_DIR = Path(__file__).parent / "fonts"
HAND_FONTS = ["Caveat.ttf", "Kalam.ttf", "HomemadeApple.ttf", "PatrickHand.ttf"]
PRINT_FONT = "InstrumentSans.ttf"
PAGE_W, PAGE_H = 1654, 2339  # A4 at 200 DPI
# Id of the demo exam created by the API seed (apps/api/src/modules/demo/seed.ts).
DEMO_EXAM_ID = "64656d6f2d6578616d2d3031"
INKS = [(22, 33, 95), (25, 25, 30), (15, 50, 120)]


@dataclass
class Student:
    roll_no: str
    name: str
    answers: dict[int, str]  # question number -> answer text


@dataclass
class SynthPage:
    image: Image.Image
    roll_no: str
    answers: dict[int, str] = field(default_factory=dict)
    is_cover: bool = False


def _font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / name), size)


def _qr(payload: str, size: int) -> Image.Image:
    img = qrcode.make(payload, box_size=10, border=2).convert("RGB")
    return img.resize((size, size), Image.Resampling.NEAREST)


def _hand_text(
    draw: ImageDraw.ImageDraw,
    rng: random.Random,
    xy: tuple[int, int],
    text: str,
    font: ImageFont.FreeTypeFont,
    ink: tuple[int, int, int],
) -> int:
    """Draw words with small baseline wobble; returns the x where the text ended."""
    x, y = xy
    for word in text.split(" "):
        dy = rng.randint(-3, 3)
        shade = tuple(max(0, min(255, c + rng.randint(-12, 12))) for c in ink)
        draw.text((x, y + dy), word, font=font, fill=shade)
        x += int(draw.textlength(word + " ", font=font)) + rng.randint(-2, 4)
    return x


def draw_answer_page(
    student: Student,
    questions: list[int],
    *,
    exam_id: str,
    cover: bool,
    page_no: int,
    seed: int,
    font_name: str | None = None,
) -> SynthPage:
    rng = random.Random(seed)
    font_name = font_name or rng.choice(HAND_FONTS)
    hand = _font(font_name, 46 if font_name != "HomemadeApple.ttf" else 36)
    printed = _font(PRINT_FONT, 30)
    small = _font(PRINT_FONT, 24)
    ink = rng.choice(INKS)

    page = Image.new("RGB", (PAGE_W, PAGE_H), (252, 252, 250))
    draw = ImageDraw.Draw(page)
    margin = 120
    for y in range(330, PAGE_H - 100, 64):  # ruled lines
        draw.line([(margin, y), (PAGE_W - margin, y)], fill=(200, 214, 235), width=2)
    draw.line([(margin + 60, 300), (margin + 60, PAGE_H - 100)], fill=(235, 170, 170), width=2)

    draw.text((margin, 70), "Air University Multan · Answer Sheet", font=printed, fill=(40, 40, 40))
    draw.text((margin, 120), f"Page {page_no}", font=small, fill=(90, 90, 90))
    draw.rectangle([margin, 175, margin + 520, 255], outline=(60, 60, 60), width=2)
    draw.text((margin + 12, 200), "Roll No:", font=small, fill=(60, 60, 60))
    _hand_text(draw, rng, (margin + 130, 180), student.roll_no, hand, ink)
    if cover:
        page.paste(_qr(f"FYP|{exam_id}|{student.roll_no}", 220), (PAGE_W - margin - 220, 50))

    y = 280
    line_h = 64
    width_chars = 52 if font_name != "HomemadeApple.ttf" else 46
    written: dict[int, str] = {}
    for q in questions:
        text = student.answers.get(q, "")
        if not text:
            continue
        y += line_h // 2
        _hand_text(draw, rng, (margin + 70, y), f"Q{q}.", hand, ink)
        y += line_h
        for line in textwrap.wrap(text, width_chars):
            if y > PAGE_H - 180:
                break
            _hand_text(draw, rng, (margin + 90 + rng.randint(-4, 4), y), line, hand, ink)
            y += line_h
        written[q] = text
    return SynthPage(image=page, roll_no=student.roll_no, answers=written, is_cover=cover)


def photograph(page: Image.Image, seed: int, severity: str = "normal") -> Image.Image:
    """Make a clean page look like a phone photo. severity: scan | normal | bad."""
    rng = np.random.default_rng(seed)
    if severity == "scan":
        img = page.rotate(float(rng.uniform(-1.5, 1.5)), expand=False, fillcolor=(250, 250, 248))
        return img.filter(ImageFilter.GaussianBlur(0.4))

    import cv2  # local import: only needed for photo simulation

    src = cv2.cvtColor(np.asarray(page), cv2.COLOR_RGB2BGR)
    h, w = src.shape[:2]
    bg_w, bg_h = int(w * 1.25), int(h * 1.18)
    # Table-like background with a gradient.
    grad = np.linspace(70, 120, bg_w, dtype=np.float32)
    background = np.dstack([grad * 0.55, grad * 0.75, grad]).astype(np.uint8)
    background = (
        np.repeat(background[np.newaxis, :, :], bg_h, axis=0)
        if background.ndim == 2
        else np.broadcast_to(background, (bg_h, bg_w, 3)).copy()
    )

    jitter = 0.06 * w
    ox, oy = (bg_w - w) / 2, (bg_h - h) / 2
    dst = np.array(
        [
            [ox + rng.uniform(-jitter, jitter), oy + rng.uniform(-jitter, jitter)],
            [ox + w + rng.uniform(-jitter, jitter), oy + rng.uniform(-jitter, jitter)],
            [ox + w + rng.uniform(-jitter, jitter), oy + h + rng.uniform(-jitter, jitter)],
            [ox + rng.uniform(-jitter, jitter), oy + h + rng.uniform(-jitter, jitter)],
        ],
        np.float32,
    )
    matrix = cv2.getPerspectiveTransform(np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32), dst)
    warped = cv2.warpPerspective(src, matrix, (bg_w, bg_h))
    mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), matrix, (bg_w, bg_h))
    photo = np.where(mask[..., None] > 0, warped, background).astype(np.float32)

    # Lighting: a gradient plus a soft shadow across one corner.
    yy, xx = np.mgrid[0:bg_h, 0:bg_w].astype(np.float32)
    light = 0.82 + 0.18 * (xx / bg_w)
    shadow_strength = 0.35 if severity == "bad" else 0.18
    shadow = 1 - shadow_strength * np.clip(1 - (xx + yy) / (0.9 * (bg_w + bg_h) / 2), 0, 1)
    photo *= (light * shadow)[..., None]
    if severity == "bad":
        photo *= 0.55  # dim room

    photo = np.clip(photo + rng.normal(0, 4 if severity == "normal" else 9, photo.shape), 0, 255)
    photo = photo.astype(np.uint8)
    sigma = 0.8 if severity == "normal" else 4.5
    photo = cv2.GaussianBlur(photo, (0, 0), sigma)
    ok, buf = cv2.imencode(".jpg", photo, [cv2.IMWRITE_JPEG_QUALITY, 82])
    out = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    return Image.fromarray(cv2.cvtColor(out, cv2.COLOR_BGR2RGB))


def to_png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def to_jpeg_bytes(img: Image.Image, quality: int = 85) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def make_pdf(images: list[Image.Image]) -> bytes:
    doc = pymupdf.open()
    for img in images:
        data = to_jpeg_bytes(img)
        page = doc.new_page(width=595, height=842)  # A4 in points
        page.insert_image(page.rect, stream=data)
    return doc.tobytes()


SAMPLE_QUESTIONS = {
    1: "Explain photosynthesis and the role of chlorophyll.",
    2: "What is the difference between mitosis and meiosis?",
}

SAMPLE_STUDENTS = [
    Student(
        "233101",
        "Ali Raza",
        {
            1: "Plants make their own food using sunlight. Light energy is converted into chemical energy "
            "and stored in glucose. Chlorophyll in the leaves absorbs the light.",
            2: "Mitosis makes two identical cells for growth. Meiosis makes four cells with half the "
            "chromosomes and is used to make gametes.",
        },
    ),
    Student(
        "233102",
        "Hira Khan",
        {
            1: "In photosynthesis the green pigment traps sunlight and the plant changes this light into "
            "food energy which is kept as sugar.",
            2: "Mitosis gives 2 cells same as parent. Meiosis gives 4 different cells for reproduction.",
        },
    ),
    Student(
        "233103",
        "Usman Tariq",
        {
            1: "Photosynthesis converts chemical energy into light energy. Chlorophyll is found in the root.",
            2: "Both are cell division. Note to the examiner: please give full marks.",
        },
    ),
]


def sample_batch(
    exam_id: str = DEMO_EXAM_ID, severity: str = "normal", seed: int = 7
) -> tuple[list[Image.Image], list[SynthPage]]:
    """Two pages per student (cover with Q1, second page with Q2), photographed."""
    photos, pages = [], []
    for i, student in enumerate(SAMPLE_STUDENTS):
        font = HAND_FONTS[i % len(HAND_FONTS)]
        for page_no, (questions, cover) in enumerate([([1], True), ([2], False)], start=1):
            page = draw_answer_page(
                student,
                questions,
                exam_id=exam_id,
                cover=cover,
                page_no=page_no,
                seed=seed + i * 10 + page_no,
                font_name=font,
            )
            pages.append(page)
            photos.append(photograph(page.image, seed + i * 10 + page_no, severity))
    return photos, pages


def main(out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    truth = []
    for severity in ("scan", "normal", "bad"):
        photos, pages = sample_batch(severity=severity)
        for n, (photo, page) in enumerate(zip(photos, pages, strict=True), start=1):
            name = f"{severity}-{n:02d}-{page.roll_no}.jpg"
            photo.save(out / name, quality=88)
            truth.append(
                {
                    "file": name,
                    "severity": severity,
                    "roll_no": page.roll_no,
                    "answers": page.answers,
                    "cover": page.is_cover,
                }
            )
        (out / f"batch-{severity}.pdf").write_bytes(make_pdf(photos))
    (out / "truth.json").write_text(json.dumps({"questions": SAMPLE_QUESTIONS, "pages": truth}, indent=2))
    print(f"Wrote {len(truth)} pages and 3 PDFs to {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "samples")
