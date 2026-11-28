"""Providers that need no API key.

`FakeProvider` gives plausible answers so the whole system can be developed and demoed without
any paid API. It uses simple word overlap, which is exactly the keyword matching this project
argues against: it is a development stand-in, never the real grader.

`ScriptedProvider` returns pre-written answers and is used by the tests.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict, deque
from collections.abc import Callable, Iterable
from typing import Any

from .base import LLMRequest, ProviderError

_WORD = re.compile(r"[a-z0-9]+")
_STOP = {
    "the",
    "a",
    "an",
    "and",
    "or",
    "of",
    "to",
    "in",
    "is",
    "are",
    "it",
    "that",
    "this",
    "for",
    "on",
    "with",
    "as",
    "by",
    "be",
    "its",
    "into",
    "which",
    "from",
    "at",
    "their",
    "they",
}


def _words(text: str) -> set[str]:
    return {w for w in _WORD.findall(text.lower()) if w not in _STOP and len(w) > 2}


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", text.strip())
    return [p.strip() for p in parts if p.strip()]


class FakeProvider:
    name = "fake"
    model = "fake-keyword-overlap-v1"

    async def generate_json(self, request: LLMRequest) -> str:
        handler = {
            "rubric_draft": self._draft,
            "grade_points": self._grade,
            "judge_point": self._judge,
            "read_page": self._read,
        }.get(request.task)
        if handler is None:
            raise ProviderError(f"FakeProvider does not support task '{request.task}'")
        return json.dumps(handler(request.context))

    @staticmethod
    def _draft(ctx: dict[str, Any]) -> dict[str, Any]:
        sentences = _sentences(ctx["model_answer"])[:6] or [ctx["model_answer"]]
        max_marks = float(ctx["max_marks"])
        each = round((max_marks / len(sentences)) * 2) / 2 or 0.5
        marks = [each] * len(sentences)
        marks[-1] = max(0.5, round((max_marks - each * (len(sentences) - 1)) * 2) / 2)
        return {
            "points": [
                {
                    "description": s,
                    "type": "required",
                    "marks": m,
                    "allow_partial": True,
                    "acceptable_variants": [],
                    "misconceptions": [],
                }
                for s, m in zip(sentences, marks, strict=True)
            ]
        }

    @staticmethod
    def _grade(ctx: dict[str, Any]) -> dict[str, Any]:
        sentences = _sentences(ctx["transcript"]) or [ctx["transcript"]]
        verdicts = []
        for point in ctx["points"]:
            target = _words(" ".join([point["description"], *point.get("acceptable_variants", [])]))
            best, best_score = "", 0.0
            for sentence in sentences:
                score = len(target & _words(sentence)) / max(1, len(target))
                if score > best_score:
                    best, best_score = sentence, score
            full = float(point["marks"])
            if best_score >= 0.5:
                status, marks = "covered", full
            elif best_score >= 0.25 and point.get("allow_partial", True):
                status, marks = "partial", round(full / 2 * 2) / 2
            else:
                status, marks, best = "missing", 0.0, ""
            verdicts.append(
                {
                    "point_id": point["id"],
                    "status": status,
                    "marks": marks,
                    "evidence": best or None,
                    "reason": f"Fake provider: {best_score:.0%} word overlap with the rubric point.",
                    "confidence": 0.9 if status != "partial" else 0.6,
                }
            )
        return {"verdicts": verdicts}

    @staticmethod
    def _read(ctx: dict[str, Any]) -> dict[str, Any]:
        # The fake provider cannot see images; the reader reports that to the teacher.
        return {"roll_number": None, "answers": []}

    @staticmethod
    def _judge(ctx: dict[str, Any]) -> dict[str, Any]:
        return {
            "agrees": True,
            "suggested_marks": ctx["verdict"]["marks"],
            "reason": "Fake judge always agrees.",
        }


Responder = str | dict[str, Any] | Callable[[LLMRequest], str | dict[str, Any]]


class ScriptedProvider:
    """Returns scripted answers per task, in order. Records every request it receives."""

    name = "scripted"
    model = "scripted-test"

    def __init__(self, script: dict[str, Iterable[Responder]] | None = None) -> None:
        self._queues: dict[str, deque[Responder]] = defaultdict(deque)
        for task, responses in (script or {}).items():
            self._queues[task].extend(responses)
        self.requests: list[LLMRequest] = []

    def add(self, task: str, *responses: Responder) -> None:
        self._queues[task].extend(responses)

    async def generate_json(self, request: LLMRequest) -> str:
        self.requests.append(request)
        queue = self._queues[request.task]
        if not queue:
            raise ProviderError(f"ScriptedProvider has no response left for task '{request.task}'")
        response = queue.popleft()
        if callable(response):
            response = response(request)
        if isinstance(response, Exception):
            raise response
        return response if isinstance(response, str) else json.dumps(response)
