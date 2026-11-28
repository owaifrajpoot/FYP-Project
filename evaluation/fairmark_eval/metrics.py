"""Agreement and reading-accuracy metrics for the results chapter.

Everything here is plain Python so the numbers can be checked by hand.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence


def _round_marks(values: Sequence[float], step: float) -> list[int]:
    return [int(math.floor(v / step + 0.5)) for v in values]


def quadratic_weighted_kappa(
    a: Sequence[float], b: Sequence[float], max_marks: float, step: float = 1.0
) -> float:
    """Cohen's kappa with quadratic weights (the standard ASAP/AES metric).

    Marks are bucketed into `step`-sized categories from 0 to max_marks. 1.0 is perfect agreement,
    0 is chance level. Returns 1.0 when both raters give every answer the same single mark.
    """
    if len(a) != len(b):
        raise ValueError("Both raters must mark the same answers")
    if not a:
        raise ValueError("No marks to compare")
    n_cat = int(round(max_marks / step)) + 1
    ra, rb = _round_marks(a, step), _round_marks(b, step)
    for r in (*ra, *rb):
        if not 0 <= r < n_cat:
            raise ValueError(f"Mark outside 0..{max_marks}")
    observed = [[0.0] * n_cat for _ in range(n_cat)]
    for x, y in zip(ra, rb, strict=True):
        observed[x][y] += 1
    hist_a = [sum(row) for row in observed]
    hist_b = [sum(observed[i][j] for i in range(n_cat)) for j in range(n_cat)]
    total = len(ra)
    num = den = 0.0
    for i in range(n_cat):
        for j in range(n_cat):
            w = ((i - j) ** 2) / ((n_cat - 1) ** 2) if n_cat > 1 else 0.0
            expected = hist_a[i] * hist_b[j] / total
            num += w * observed[i][j]
            den += w * expected
    return 1.0 if den == 0 else 1.0 - num / den


def mean_absolute_error(a: Sequence[float], b: Sequence[float]) -> float:
    if len(a) != len(b) or not a:
        raise ValueError("Need two equal, non-empty lists")
    return sum(abs(x - y) for x, y in zip(a, b, strict=True)) / len(a)


def agreement(a: Sequence[float], b: Sequence[float], within: float = 0.0) -> float:
    """Share of answers where the two marks differ by at most `within` (0 = exact agreement)."""
    if len(a) != len(b) or not a:
        raise ValueError("Need two equal, non-empty lists")
    return sum(abs(x - y) <= within + 1e-9 for x, y in zip(a, b, strict=True)) / len(a)


def pearson(a: Sequence[float], b: Sequence[float]) -> float:
    n = len(a)
    if n != len(b) or n < 2:
        raise ValueError("Need two equal lists with at least two values")
    ma, mb = sum(a) / n, sum(b) / n
    cov = sum((x - ma) * (y - mb) for x, y in zip(a, b, strict=True))
    va = math.sqrt(sum((x - ma) ** 2 for x in a))
    vb = math.sqrt(sum((y - mb) ** 2 for y in b))
    return 0.0 if va == 0 or vb == 0 else cov / (va * vb)


def _edit_distance(a: Sequence[str], b: Sequence[str]) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, start=1):
        cur = [i] + [0] * len(b)
        for j, y in enumerate(b, start=1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y))
        prev = cur
    return prev[-1]


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def character_error_rate(reference: str, hypothesis: str) -> float:
    """Edits needed to turn the reading into the truth, per character of truth (lower is better)."""
    ref, hyp = _normalise(reference), _normalise(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return _edit_distance(list(ref), list(hyp)) / len(ref)


def word_error_rate(reference: str, hypothesis: str) -> float:
    ref = re.findall(r"[\w'.-]+", _normalise(reference))
    hyp = re.findall(r"[\w'.-]+", _normalise(hypothesis))
    if not ref:
        return 0.0 if not hyp else 1.0
    return _edit_distance(ref, hyp) / len(ref)


def summarise_marks(teacher: Sequence[float], system: Sequence[float], max_marks: float) -> dict[str, float]:
    """The standard block of agreement numbers reported for one system against the teacher."""
    return {
        "n": len(teacher),
        "qwk": round(quadratic_weighted_kappa(teacher, system, max_marks), 3),
        "mae": round(mean_absolute_error(teacher, system), 3),
        "exact": round(agreement(teacher, system), 3),
        "within_1": round(agreement(teacher, system, within=1), 3),
        "pearson": round(pearson(teacher, system), 3) if len(teacher) > 1 else 0.0,
    }
