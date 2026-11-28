"""Baselines the pipeline is compared against.

1. Keyword overlap: the "keyword-matching" approach the project argues against. A point earns its
   marks in proportion to how many of its content words appear in the answer.
2. Naive LLM: one prompt, whole answer, "give a mark out of N". No rubric lock, no evidence, no
   multiple passes, no checks. Needs a real provider.
"""

from __future__ import annotations

import json
import re

from app.providers.base import LLMProvider, LLMRequest, parse_json_object
from app.rubric.schemas import Rubric

_STOP_WORDS = (
    "a an the of to and or in on for is are be by with as that this it its from at into than then "
    "which who what how why when each one two all any some no not only also both should must can"
)
_STOP = set(_STOP_WORDS.split())


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9']+", text.lower()) if w not in _STOP and len(w) > 2}


def keyword_overlap_mark(rubric: Rubric, answer: str) -> float:
    answer_words = _words(answer)
    total = 0.0
    for point in rubric.points:
        keys = _words(" ".join([point.description, *point.acceptable_variants]))
        if not keys:
            continue
        share = len(keys & answer_words) / len(keys)
        total += point.marks * (share if point.allow_partial else float(share >= 0.6))
    return round(min(total, rubric.max_marks) * 2) / 2


NAIVE_PROMPT = """You are marking a student's exam answer.

Question: {question}
Model answer: {model_answer}
Maximum marks: {max_marks}

Student answer:
{answer}

Reply with JSON only: {{"marks": <number between 0 and {max_marks}>}}"""


async def naive_llm_mark(
    provider: LLMProvider, question: str, model_answer: str, max_marks: float, answer: str
) -> float:
    """Deliberately simple prompt, used only as a comparison point in the report."""
    prompt = NAIVE_PROMPT.format(
        question=question, model_answer=model_answer, max_marks=max_marks, answer=answer
    )
    raw = await provider.generate_json(
        LLMRequest(
            system="Mark exam answers.", user=prompt, task="naive_mark", context={"max_marks": max_marks}
        )
    )
    try:
        marks = float(parse_json_object(raw).get("marks", 0))
    except (ValueError, TypeError, json.JSONDecodeError):
        return 0.0
    return max(0.0, min(max_marks, marks))
