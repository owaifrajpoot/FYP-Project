"""Combine two independent reads of the same page (cross-check 1: double reading).

Where the two reads agree we trust the text. Words the model marked as unsure, words the two
reads disagree on, and any differing number become uncertain spans that the teacher checks.
"""

from __future__ import annotations

import re
from difflib import SequenceMatcher

from .schemas import PageAnswer, UncertainSpan

UNSURE = re.compile(r"\[\?(.+?)\?\]")
ILLEGIBLE = "[illegible]"
DIAGRAM = "[diagram]"
_TOKEN = re.compile(r"\S+")
_NORMAL = re.compile(r"[^\w.]")
AGREEMENT_CHECK_BELOW = 0.92


def clean_text(text: str) -> str:
    """Remove the [?...?] markers but keep the guessed word."""
    return UNSURE.sub(r"\1", text).strip()


def _norm(token: str) -> str:
    return _NORMAL.sub("", token.lower()).strip(".")


def _has_digit(tokens: list[str]) -> bool:
    return any(any(ch.isdigit() for ch in t) for t in tokens)


def compare_reads(first: str, second: str) -> tuple[float, list[UncertainSpan]]:
    """Word-level agreement between two reads and the spans where they differ."""
    a_tokens = _TOKEN.findall(clean_text(first))
    b_tokens = _TOKEN.findall(clean_text(second))
    a_norm, b_norm = [_norm(t) for t in a_tokens], [_norm(t) for t in b_tokens]
    matcher = SequenceMatcher(a=a_norm, b=b_norm, autojunk=False)
    spans: list[UncertainSpan] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue
        ours, theirs = a_tokens[i1:i2], b_tokens[j1:j2]
        if not ours:  # the second read saw words the first did not
            continue
        reason = "number_differs" if _has_digit(ours) or _has_digit(theirs) else "readers_disagree"
        spans.append(UncertainSpan(text=" ".join(ours), reason=reason))
    if not a_norm and not b_norm:
        return 1.0, []
    return round(matcher.ratio(), 4), spans


def merge_answer(
    question_number: int | None, first: str, second: str | None, has_diagram: bool
) -> PageAnswer:
    uncertain = [UncertainSpan(text=m.group(1), reason="model_unsure") for m in UNSURE.finditer(first)]
    agreement = 1.0
    if second is not None:
        agreement, differences = compare_reads(first, second)
        seen = {u.text for u in uncertain}
        uncertain += [d for d in differences if d.text not in seen]
    illegible = ILLEGIBLE in first
    if illegible:
        uncertain.append(UncertainSpan(text=ILLEGIBLE, reason="illegible"))
    has_diagram = has_diagram or DIAGRAM in first
    text = clean_text(first)
    needs_check = bool(uncertain) or illegible or has_diagram or not text or agreement < AGREEMENT_CHECK_BELOW
    return PageAnswer(
        question_number=question_number,
        text=text,
        uncertain=uncertain,
        illegible=illegible,
        has_diagram=has_diagram,
        agreement=agreement,
        needs_check=needs_check,
    )
