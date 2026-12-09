"""Wraps a real model adapter with what free tiers need: pacing, counting and quota handling.

- Pacing: calls start at most `requests_per_minute` times a minute (shared by every request this
  process handles), so a busy batch does not trip the provider's per-minute limit.
- Counting: every real call is counted for the X-AI-Calls header.
- Quota: a "too many requests" error is retried a few times when the provider asks for a short
  wait (per-minute limits). A daily limit, or a long wait, becomes `QuotaExceeded`, which the
  service returns as HTTP 429 so the Node API can pause and resume later. It is never turned into
  an empty reading or a zero mark.
"""

from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .base import LLMRequest, ProviderError, QuotaExceeded, count_call

SHORT_WAIT_MAX = 65  # seconds we are willing to wait inside one request
MAX_SHORT_RETRIES = 3

_QUOTA_HINTS = (
    "429",
    "resource_exhausted",
    "rate limit",
    "rate-limit",
    "ratelimit",
    "quota",
    "too many requests",
)
_DAILY_HINTS = ("perday", "per day", "per-day", "daily", "free-models-per-day", "requests per day")
_RETRY_IN = re.compile(r"retry(?:[ _-]?(?:in|after|delay))?['\":\s]*([0-9]+(?:\.[0-9]+)?)\s*s", re.IGNORECASE)


def _error_text(exc: BaseException) -> str:
    parts: list[str] = []
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        parts.append(f"{type(current).__name__} {current}")
        for attr in ("status_code", "code", "status"):
            value = getattr(current, attr, None)
            if value is not None:
                parts.append(f"{attr}={value}")
        current = current.__cause__ or current.__context__
    return " ".join(parts)


def seconds_until_pacific_midnight(now: datetime | None = None) -> int:
    """Gemini's daily quotas reset at midnight Pacific time."""
    tz = ZoneInfo("America/Los_Angeles")
    now = now.astimezone(tz) if now else datetime.now(tz)
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return int((midnight - now).total_seconds()) + 60


def classify_quota(exc: BaseException) -> QuotaExceeded | None:
    """Return a QuotaExceeded if this provider error means "limit reached", else None."""
    if isinstance(exc, QuotaExceeded):
        return exc
    text = _error_text(exc)
    lower = text.lower()
    if not any(hint in lower for hint in _QUOTA_HINTS):
        return None
    normalised = lower.replace("_", " ")
    if any(hint in lower or hint in normalised for hint in _DAILY_HINTS):
        return QuotaExceeded(
            "The AI provider's daily limit has been reached.", seconds_until_pacific_midnight(), daily=True
        )
    match = _RETRY_IN.search(text)
    wait = int(float(match.group(1))) + 1 if match else 60
    return QuotaExceeded("The AI provider is busy or its per-minute limit was reached.", max(wait, 5))


class _Pacer:
    """Spaces out call start times across the whole process."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._next = 0.0

    async def wait(self, per_minute: int) -> None:
        if per_minute <= 0:
            return
        async with self._lock:
            now = time.monotonic()
            start = max(now, self._next)
            self._next = start + 60.0 / per_minute
        delay = start - time.monotonic()
        if delay > 0:
            await asyncio.sleep(delay)


_pacer = _Pacer()


class MeteredProvider:
    """Same interface as the wrapped provider (`name`, `model`, `generate_json`, maybe `embed`)."""

    def __init__(self, inner, requests_per_minute: int = 0, sleep=asyncio.sleep) -> None:
        self.inner = inner
        self.name = inner.name
        self.model = inner.model
        self._rpm = requests_per_minute
        self._sleep = sleep
        if hasattr(inner, "embed"):
            self.embed = self._embed

    async def _call(self, fn):
        for attempt in range(MAX_SHORT_RETRIES + 1):
            await _pacer.wait(self._rpm)
            count_call()
            try:
                return await fn()
            except Exception as exc:  # noqa: BLE001 - classify, then re-raise
                quota = classify_quota(exc)
                if quota is None:
                    if isinstance(exc, ProviderError):
                        raise
                    raise ProviderError(f"{self.name} call failed: {exc}") from exc
                if quota.daily or quota.retry_after > SHORT_WAIT_MAX or attempt == MAX_SHORT_RETRIES:
                    raise quota from exc
                await self._sleep(quota.retry_after)
        raise ProviderError("unreachable")  # pragma: no cover

    async def generate_json(self, request: LLMRequest) -> str:
        return await self._call(lambda: self.inner.generate_json(request))

    async def _embed(self, texts: list[str]) -> list[list[float]]:
        return await self._call(lambda: self.inner.embed(texts))
