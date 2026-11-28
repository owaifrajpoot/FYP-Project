"""Numeric answers are checked in code, not by the language model.

LLMs are unreliable at comparing numbers and tolerances, so for "numeric" rubric points the final
value is extracted from the transcript and compared to the expected value here.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_NUMBER = re.compile(r"(?<![\w.])[-−]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?")


@dataclass(frozen=True)
class NumericCheck:
    matched: bool
    value: float | None
    snippet: str | None
    unit_ok: bool


def _parse(token: str) -> float | None:
    token = token.replace("−", "-")
    if "," in token:
        whole, _, frac = token.partition(",")
        # "1,000" is a thousands separator; "9,8" is a decimal comma.
        token = whole + frac if len(frac) == 3 else f"{whole}.{frac}"
    try:
        return float(token)
    except ValueError:
        return None


def check_numeric(
    transcript: str,
    expected: float,
    tolerance: float | None = None,
    unit: str | None = None,
) -> NumericCheck:
    """Find a number in the transcript within tolerance of `expected`.

    The last matching number wins, because students usually end with their final answer.
    If a unit is given, it must appear right after the number for `unit_ok` to be True.
    """
    tol = tolerance if tolerance is not None else max(abs(expected) * 1e-6, 1e-9)
    found: NumericCheck | None = None
    for match in _NUMBER.finditer(transcript):
        value = _parse(match.group())
        if value is None or abs(value - expected) > tol:
            continue
        after = transcript[match.end() : match.end() + 12].strip().lower()
        unit_ok = unit is None or after.startswith(unit.strip().lower())
        start = max(0, match.start() - 30)
        snippet = transcript[start : match.end() + 12].strip()
        found = NumericCheck(matched=True, value=value, snippet=snippet, unit_ok=unit_ok)
    return found or NumericCheck(matched=False, value=None, snippet=None, unit_ok=False)
