"""Page quality checks: catch pages that cannot be read reliably before any AI sees them.

Resolution is measured on the photo as taken; everything else (sharpness, paper brightness, ink
contrast, lighting) on the page itself, after the sheet has been found and straightened. Measuring
sharpness on the whole photo is misleading: the sharp edge between the page and the table, or
compression artifacts after a photo is embedded in a PDF, can make a blurry page look sharp.
Two independent blur measures are used: the variance of the Laplacian, and the strength of the
strongest ink edges relative to the ink contrast (edge_ratio).

Thresholds are starting values calibrated on our synthetic scans and photos; tune them on real
scans (Iteration 5) and record the final values in the report.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

from .codec import to_gray

MIN_SIDE_PX = 900  # an A4 page below ~110 DPI loses small handwriting
BLUR_MIN = 25.0  # variance of the Laplacian on the page, measured at WORK_SIDE
EDGE_RATIO_MIN = 2.0  # 99.9th-percentile gradient / ink contrast; blurry pages fall near 1
PAPER_DARK_MAX = 110.0  # 90th-percentile brightness of the page: below this the paper is too dark
INK_CONTRAST_MIN = 70.0  # paper brightness minus darkest-ink brightness
UNEVEN_LIGHT_MAX = 60.0  # brightness spread of the paper background
BLANK_INK_RATIO = 0.002  # share of ink pixels below which the page is treated as blank

WORK_SIDE = 1600  # measure at one size so thresholds do not depend on resolution

PROBLEM_TEXT = {
    "LOW_RESOLUTION": "The image is too small to read handwriting. Scan at 200–300 DPI.",
    "BLURRY": "The page is blurry. Rescan it, holding the camera still.",
    "TOO_DARK": "The page is too dark. Rescan it in better light.",
    "LOW_CONTRAST": "The writing is very faint or washed out. Rescan with better contrast.",
    "UNEVEN_LIGHTING": "Part of the page is in shadow. It was corrected, but check the reading.",
    "BLANK": "The page looks blank.",
}

# Problems that make a page unusable; the rest are warnings.
BLOCKING = {"LOW_RESOLUTION", "BLURRY", "TOO_DARK", "LOW_CONTRAST"}


@dataclass
class Quality:
    width: int
    height: int
    sharpness: float
    edge_ratio: float
    paper_brightness: float
    ink_contrast: float
    lighting_spread: float
    ink_ratio: float
    problems: list[str] = field(default_factory=list)

    @property
    def usable(self) -> bool:
        return not any(p in BLOCKING for p in self.problems)

    def messages(self) -> list[str]:
        return [PROBLEM_TEXT[p] for p in self.problems]


def _work(gray: np.ndarray) -> np.ndarray:
    h, w = gray.shape
    scale = WORK_SIDE / max(h, w)
    return cv2.resize(gray, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)


def assess(photo: np.ndarray, page: np.ndarray | None = None) -> Quality:
    """`photo` is the image as taken; `page` the found, straightened sheet (defaults to photo)."""
    gray = to_gray(photo)
    h, w = gray.shape
    sheet = _work(to_gray(page) if page is not None else gray)
    sharpness = float(cv2.Laplacian(sheet, cv2.CV_64F).var())
    # Ignore a thin border, where warping can leave background.
    bh, bw = sheet.shape
    sheet = sheet[int(bh * 0.03) : int(bh * 0.97), int(bw * 0.03) : int(bw * 0.97)]
    paper = float(np.percentile(sheet, 90))
    ink = float(np.percentile(sheet, 0.5))
    background = cv2.GaussianBlur(
        cv2.morphologyEx(sheet, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)), (0, 0), 25
    )
    spread = float(np.percentile(background, 95) - np.percentile(background, 5))
    gradient = np.hypot(cv2.Sobel(sheet, cv2.CV_64F, 1, 0), cv2.Sobel(sheet, cv2.CV_64F, 0, 1))
    edge_ratio = float(np.percentile(gradient, 99.9) / max(paper - ink, 1.0))
    ink_mask = cv2.adaptiveThreshold(sheet, 1, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 31, 25)
    ink_ratio = float(ink_mask.mean())

    problems: list[str] = []
    if min(h, w) < MIN_SIDE_PX:
        problems.append("LOW_RESOLUTION")
    if sharpness < BLUR_MIN or edge_ratio < EDGE_RATIO_MIN:
        problems.append("BLURRY")
    if paper < PAPER_DARK_MAX:
        problems.append("TOO_DARK")
    if paper - ink < INK_CONTRAST_MIN:
        problems.append("LOW_CONTRAST")
    if spread > UNEVEN_LIGHT_MAX:
        problems.append("UNEVEN_LIGHTING")
    if ink_ratio < BLANK_INK_RATIO and "BLURRY" not in problems:
        problems.append("BLANK")

    return Quality(
        width=w,
        height=h,
        sharpness=round(sharpness, 1),
        edge_ratio=round(edge_ratio, 2),
        paper_brightness=round(paper, 1),
        ink_contrast=round(paper - ink, 1),
        lighting_spread=round(spread, 1),
        ink_ratio=round(ink_ratio, 4),
        problems=problems,
    )
