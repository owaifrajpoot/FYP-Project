"""QR codes on printed cover sheets identify the student (format: FYP|<examId>|<rollNo>)."""

from __future__ import annotations

from typing import TYPE_CHECKING

import cv2

from .codec import to_gray

if TYPE_CHECKING:
    import numpy as np

QR_PREFIX = "FYP|"


def _detectors() -> list:
    found = []
    if hasattr(cv2, "QRCodeDetectorAruco"):  # more robust; OpenCV >= 4.8
        found.append(cv2.QRCodeDetectorAruco())
    found.append(cv2.QRCodeDetector())
    return found


def decode_qr(image: np.ndarray) -> list[str]:
    """All QR payloads on the page. Tries two detectors, the whole page and its top strip."""
    gray = to_gray(image)
    h, _ = gray.shape
    regions = [gray, gray[: h // 3]]
    for detector in _detectors():
        for region in regions:
            try:
                ok, texts, _, _ = detector.detectAndDecodeMulti(region)
                found = [t for t in (texts if ok else []) if t]
                if not found:
                    single = detector.detectAndDecode(region)[0]
                    found = [single] if single else []
            except cv2.error:
                continue
            if found:
                return list(dict.fromkeys(found))
    return []


def parse_cover_code(payload: str) -> dict[str, str] | None:
    """Parse our cover-sheet payload into {'exam_id', 'roll_no'}; None for any other QR."""
    if not payload.startswith(QR_PREFIX):
        return None
    parts = payload.split("|")
    if len(parts) != 3 or not parts[2]:
        return None
    return {"exam_id": parts[1], "roll_no": parts[2]}


def find_cover(image: np.ndarray) -> dict[str, str] | None:
    for payload in decode_qr(image):
        parsed = parse_cover_code(payload)
        if parsed:
            return parsed
    return None


__all__ = ["QR_PREFIX", "decode_qr", "find_cover", "parse_cover_code"]
