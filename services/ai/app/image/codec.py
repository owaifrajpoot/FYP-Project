"""Image encoding helpers. Images travel between Node and this service as base64 strings."""

from __future__ import annotations

import base64
import binascii
import io

import cv2
import numpy as np
from PIL import Image, ImageOps

MAX_SIDE = 2400  # larger photos are scaled down; enough detail for handwriting


class ImageError(ValueError):
    """The input could not be decoded as an image."""


def b64_to_bytes(data: str) -> bytes:
    if "," in data[:100] and data.lstrip().startswith("data:"):
        data = data.split(",", 1)[1]
    try:
        return base64.b64decode(data, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise ImageError("Invalid base64 data") from exc


def bytes_to_b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def decode_image(data: bytes) -> np.ndarray:
    """Decode image bytes to a BGR array, honouring phone EXIF rotation, scaled to MAX_SIDE."""
    try:
        pil = Image.open(io.BytesIO(data))
        pil = ImageOps.exif_transpose(pil).convert("RGB")
    except Exception as exc:  # PIL raises many types for bad input
        raise ImageError("The file is not a readable image") from exc
    image = cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR)
    h, w = image.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        image = cv2.resize(image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    return image


def encode_png(image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ImageError("Could not encode PNG")
    return buf.tobytes()


def encode_jpeg(image: np.ndarray, quality: int = 85) -> bytes:
    ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise ImageError("Could not encode JPEG")
    return buf.tobytes()


def to_gray(image: np.ndarray) -> np.ndarray:
    return image if image.ndim == 2 else cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
