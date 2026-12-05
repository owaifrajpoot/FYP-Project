"""Provider plumbing: quota handling, pacing, counting and the registry. No network calls."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.grader import GradeRequest, GradingEngine
from app.main import app, get_provider, get_reader
from app.providers import (
    LLMRequest,
    MeteredProvider,
    ProviderError,
    QuotaExceeded,
    ScriptedProvider,
    build_provider,
    classify_quota,
)
from app.providers.base import ai_calls
from app.providers.metered import seconds_until_pacific_midnight
from app.reader import HandwritingReader
from app.rubric.schemas import Rubric

REQ = LLMRequest(system="s", user="u", task="t")


class FlakyProvider:
    """Raises the given errors first, then answers."""

    name = "flaky"
    model = "flaky-1"

    def __init__(self, errors: list[Exception], answer: str = '{"ok": true}') -> None:
        self.errors = list(errors)
        self.answer = answer
        self.calls = 0

    async def generate_json(self, request: LLMRequest) -> str:
        self.calls += 1
        if self.errors:
            raise self.errors.pop(0)
        return self.answer


class StatusError(Exception):
    def __init__(self, message: str, status_code: int) -> None:
        super().__init__(message)
        self.status_code = status_code


async def _no_sleep(_: float) -> None:
    return None


class TestClassifyQuota:
    def test_ordinary_errors_are_not_quota(self):
        assert classify_quota(ProviderError("invalid API key")) is None
        assert classify_quota(ValueError("bad json")) is None

    def test_per_minute_limit_with_retry_hint(self):
        quota = classify_quota(StatusError("429 RESOURCE_EXHAUSTED. Please retry in 21.4s.", 429))
        assert quota is not None and not quota.daily and quota.retry_after == 22

    def test_daily_limit_waits_until_reset(self):
        exc = StatusError("429 quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier", 429)
        quota = classify_quota(exc)
        assert quota is not None and quota.daily and quota.retry_after > 60

    def test_openrouter_daily_limit(self):
        quota = classify_quota(StatusError("Rate limit exceeded: free-models-per-day", 429))
        assert quota is not None and quota.daily

    def test_wrapped_cause_is_inspected(self):
        try:
            try:
                raise StatusError("Too Many Requests", 429)
            except StatusError as inner:
                raise ProviderError("Gemini call failed") from inner
        except ProviderError as outer:
            quota = classify_quota(outer)
        assert quota is not None and quota.retry_after == 60

    def test_pacific_midnight(self):
        noon = datetime(2026, 12, 5, 12, 0, tzinfo=ZoneInfo("America/Los_Angeles"))
        assert seconds_until_pacific_midnight(noon) == 12 * 3600 + 60


class TestMeteredProvider:
    async def test_short_limits_are_retried(self):
        inner = FlakyProvider([StatusError("429 retry in 2s", 429)])
        provider = MeteredProvider(inner, sleep=_no_sleep)
        assert await provider.generate_json(REQ) == '{"ok": true}'
        assert inner.calls == 2

    async def test_daily_limit_is_raised_not_retried(self):
        inner = FlakyProvider([StatusError("429 quota PerDay", 429)])
        with pytest.raises(QuotaExceeded) as info:
            await MeteredProvider(inner, sleep=_no_sleep).generate_json(REQ)
        assert info.value.daily and inner.calls == 1

    async def test_gives_up_after_repeated_short_limits(self):
        inner = FlakyProvider([StatusError("429 retry in 1s", 429)] * 10)
        with pytest.raises(QuotaExceeded):
            await MeteredProvider(inner, sleep=_no_sleep).generate_json(REQ)
        assert inner.calls == 4

    async def test_other_errors_become_provider_errors(self):
        inner = FlakyProvider([RuntimeError("connection reset")])
        with pytest.raises(ProviderError) as info:
            await MeteredProvider(inner, sleep=_no_sleep).generate_json(REQ)
        assert not isinstance(info.value, QuotaExceeded)

    async def test_calls_are_counted(self):
        counter = [0]
        token = ai_calls.set(counter)
        try:
            provider = MeteredProvider(FlakyProvider([StatusError("429 retry in 1s", 429)]), sleep=_no_sleep)
            await provider.generate_json(REQ)
        finally:
            ai_calls.reset(token)
        assert counter[0] == 2  # the failed try counts too: it used quota

    def test_registry_meters_real_providers_only(self):
        assert build_provider("fake", Settings()).name == "fake"
        with pytest.raises(ProviderError, match="OPENROUTER_API_KEY"):
            build_provider("openrouter", Settings(openrouter_api_key=""))

    def test_model_lookup(self):
        settings = Settings(openrouter_model_2="some/model:free")
        assert settings.model_for("openrouter2") == "some/model:free"
        assert settings.model_for("gemini") == "gemini-3.1-flash-lite"


RUBRIC = Rubric.model_validate(
    {"question_id": "Q1", "max_marks": 2, "points": [{"id": "Q1-P1", "description": "Defines X", "marks": 2}]}
)


class QuotaProvider:
    name = "quota"
    model = "quota-1"

    async def generate_json(self, request: LLMRequest) -> str:
        raise QuotaExceeded("daily limit", retry_after=3600, daily=True)


async def test_grading_never_marks_when_the_limit_is_hit():
    engine = GradingEngine(QuotaProvider(), Settings(grading_passes=3))
    with pytest.raises(QuotaExceeded):
        await engine.grade(
            GradeRequest(answer_id="a", question="q", rubric=RUBRIC, transcript="X is a thing.")
        )


def test_api_returns_429_with_retry_time():
    app.dependency_overrides[get_provider] = lambda: QuotaProvider()
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token="")
    try:
        client = TestClient(app)
        body = {
            "answer_id": "a",
            "question": "q",
            "rubric": RUBRIC.model_dump(),
            "transcript": "X is a thing.",
        }
        response = client.post("/v1/grade", json=body)
        assert response.status_code == 429
        data = response.json()
        assert data["code"] == "AI_QUOTA" and data["daily"] is True and data["retry_after"] == 3600
        assert response.headers["Retry-After"] == "3600"
    finally:
        app.dependency_overrides.clear()


def test_api_reports_model_calls_in_header():
    scripted = ScriptedProvider({"read_page": [{"roll_number": None, "answers": []}] * 2})
    app.dependency_overrides[get_reader] = lambda: HandwritingReader(scripted, None, same_model_second=True)
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token="")
    try:
        import base64
        import io

        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", (40, 40), "white").save(buf, format="PNG")
        body = {
            "page_id": "p",
            "image_b64": base64.b64encode(buf.getvalue()).decode(),
            "question_numbers": [1],
        }
        response = TestClient(app).post("/v1/read/page", json=body)
        assert response.status_code == 200
        assert response.headers["X-AI-Calls"] == "0"  # scripted providers are not metered
    finally:
        app.dependency_overrides.clear()
