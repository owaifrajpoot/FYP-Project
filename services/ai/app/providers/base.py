"""The provider interface every AI model adapter implements.

The rest of the service only talks to `LLMProvider`, so switching between Gemini, OpenAI,
Claude, a local model or the fake provider is a configuration change, not a code change.
"""

from __future__ import annotations

import json
import re
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any, Protocol


class ProviderError(RuntimeError):
    """Raised when a provider call fails (network, auth, quota, empty response)."""


class QuotaExceeded(ProviderError):
    """The provider refused the call because a usage limit was reached (HTTP 429).

    This must never turn into a mark, a flag or an empty transcript: the work is not done, it is
    only postponed. The Node API pauses the AI queue and retries after `retry_after` seconds.
    """

    def __init__(self, message: str, retry_after: int = 60, daily: bool = False) -> None:
        super().__init__(message)
        self.retry_after = retry_after
        self.daily = daily


# Number of real model calls made while handling the current HTTP request. The API returns it in
# the X-AI-Calls header so the Node API can show how much of the daily quota has been used.
ai_calls: ContextVar[list[int] | None] = ContextVar("ai_calls", default=None)


def count_call() -> None:
    counter = ai_calls.get()
    if counter is not None:
        counter[0] += 1


@dataclass(frozen=True)
class LLMRequest:
    """One call to a language model that must answer with a single JSON object.

    `task` and `context` are not sent to real models. They let the fake provider produce
    sensible answers in development and let tests script exact responses.
    """

    system: str
    user: str
    task: str
    context: dict[str, Any] = field(default_factory=dict)
    temperature: float = 0.0
    # Images sent with the prompt, as (bytes, mime type), e.g. a scanned page for reading.
    images: tuple[tuple[bytes, str], ...] = ()


class LLMProvider(Protocol):
    name: str
    model: str

    async def generate_json(self, request: LLMRequest) -> str:
        """Return the model's raw text answer (expected to contain one JSON object)."""
        ...


class EmbeddingProvider(Protocol):
    name: str
    model: str

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """One embedding vector per input text."""
        ...


_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL)


def parse_json_object(text: str) -> dict[str, Any]:
    """Extract and parse the first JSON object in a model answer.

    Models sometimes wrap JSON in ``` fences or add a sentence before it. Raises ValueError if
    no valid JSON object can be found.
    """
    if not text or not text.strip():
        raise ValueError("empty model output")
    candidates = [m.group(1) for m in _FENCE.finditer(text)] + [text]
    for candidate in candidates:
        candidate = candidate.strip()
        start = candidate.find("{")
        end = candidate.rfind("}")
        if start == -1 or end <= start:
            continue
        try:
            value = json.loads(candidate[start : end + 1])
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    raise ValueError("no JSON object found in model output")
