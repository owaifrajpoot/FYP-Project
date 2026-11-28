"""Page cleanup: what CamScanner-style apps do, in our own code.

1. Find the sheet of paper in a phone photo and correct its perspective.
2. Straighten (deskew) the page using the direction of the text lines.
3. Even out the lighting (remove shadows) and boost contrast.

The original image is always kept by the caller; this only produces the cleaned copy that is
shown to the reader model and the teacher.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .codec import to_gray

MIN_PAGE_AREA = 0.25  # the detected sheet must cover at least this share of the photo
MAX_PAGE_AREA = 0.98  # a contour this large is the image border, not a sheet in a photo
MAX_DESKEW_DEGREES = 15.0


@dataclass
class CleanResult:
    image: np.ndarray  # cleaned grayscale page (lighting evened out)
    page: np.ndarray  # the found, straightened page before lighting correction
    perspective_corrected: bool
    rotation_degrees: float


def _order_corners(pts: np.ndarray) -> np.ndarray:
    pts = pts.reshape(4, 2).astype(np.float32)
    s, d = pts.sum(axis=1), np.diff(pts, axis=1).ravel()
    return np.array(
        [pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]], dtype=np.float32
    )


def find_page(image: np.ndarray) -> np.ndarray | None:
    """Corners (tl, tr, br, bl) of the sheet of paper in a photo, or None if not found."""
    gray = to_gray(image)
    h, w = gray.shape
    small_scale = 800 / max(h, w)
    small = cv2.resize(gray, (round(w * small_scale), round(h * small_scale)))
    blurred = cv2.GaussianBlur(small, (5, 5), 0)
    # Paper is the large bright region: Otsu threshold, then close the text away.
    _, mask = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    area_total = small.shape[0] * small.shape[1]
    contour = max(contours, key=cv2.contourArea)
    area = cv2.contourArea(contour) / area_total
    if not (MIN_PAGE_AREA <= area <= MAX_PAGE_AREA):
        return None
    peri = cv2.arcLength(contour, True)
    approx = cv2.approxPolyDP(contour, 0.02 * peri, True)
    if len(approx) != 4 or not cv2.isContourConvex(approx):
        return None
    return _order_corners(approx / small_scale)


def warp_page(image: np.ndarray, corners: np.ndarray) -> np.ndarray:
    tl, tr, br, bl = corners
    width = int(max(np.linalg.norm(br - bl), np.linalg.norm(tr - tl)))
    height = int(max(np.linalg.norm(tr - br), np.linalg.norm(tl - bl)))
    target = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]], np.float32)
    matrix = cv2.getPerspectiveTransform(corners, target)
    return cv2.warpPerspective(
        image, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )


def estimate_skew(gray: np.ndarray) -> float:
    """Angle (degrees) of the text lines; positive = page rotated counter-clockwise."""
    h, w = gray.shape
    scale = 1000 / max(h, w)
    small = cv2.resize(gray, (round(w * scale), round(h * scale)))
    ink = cv2.adaptiveThreshold(small, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 25, 15)
    # Smear words horizontally into line blobs, then measure the blobs' angle.
    lines = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (40, 3)))
    contours, _ = cv2.findContours(lines, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    angles, weights = [], []
    for c in contours:
        (_, _), (cw, ch), angle = cv2.minAreaRect(c)
        if max(cw, ch) < 60 or min(cw, ch) < 2:
            continue
        if cw < ch:
            angle -= 90
        if abs(angle) > MAX_DESKEW_DEGREES:
            continue
        angles.append(angle)
        weights.append(max(cw, ch))
    if not angles:
        return 0.0
    order = np.argsort(angles)
    a, wts = np.array(angles)[order], np.array(weights)[order]
    median = a[np.searchsorted(np.cumsum(wts), wts.sum() / 2)]  # weighted median
    return float(median)


def rotate(image: np.ndarray, degrees: float) -> np.ndarray:
    h, w = image.shape[:2]
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), degrees, 1.0)
    return cv2.warpAffine(image, matrix, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def normalise_lighting(gray: np.ndarray) -> np.ndarray:
    """Divide by the estimated background so shadows and gradients disappear, keep the ink."""
    kernel = max(15, (min(gray.shape) // 40) | 1)
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, np.ones((kernel, kernel), np.uint8))
    background = cv2.GaussianBlur(background, (0, 0), kernel / 2)
    flat = cv2.divide(gray, background, scale=255)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(flat)


def clean_page(image: np.ndarray) -> CleanResult:
    corners = find_page(image)
    page = warp_page(image, corners) if corners is not None else image
    gray = to_gray(page)
    angle = estimate_skew(gray)
    if abs(angle) >= 0.3:
        gray = rotate(gray, angle)
    return CleanResult(
        image=normalise_lighting(gray),
        page=gray,
        perspective_corrected=corners is not None,
        rotation_degrees=round(angle, 2),
    )
