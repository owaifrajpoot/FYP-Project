"""Check 4: evidence verification.

The grader must quote the student's own words as evidence. If the quote cannot be found in the
transcript, the model may have invented it, which is the strongest hallucination signal we have.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from rapidfuzz import fuzz

_SPACE = re.compile(r"\s+")


def _normalise(text: str) -> str:
    return _SPACE.sub(" ", text.lower()).strip(" .,;:\"'")


@dataclass(frozen=True)
class EvidenceCheck:
    found: bool
    score: float  # 0-100


def verify_evidence(quote: str | None, transcript: str, threshold: float = 90.0) -> EvidenceCheck:
    """Is `quote` present in `transcript`? Tolerates case, spacing and small OCR-level changes."""
    if not quote or not quote.strip():
        return EvidenceCheck(found=False, score=0.0)
    q, t = _normalise(quote), _normalise(transcript)
    if not q:
        return EvidenceCheck(found=False, score=0.0)
    if q in t:
        return EvidenceCheck(found=True, score=100.0)
    score = float(fuzz.partial_ratio(q, t))
    return EvidenceCheck(found=score >= threshold, score=score)
