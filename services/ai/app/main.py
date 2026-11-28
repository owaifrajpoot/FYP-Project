"""FastAPI entry point of the AI service.

The service is stateless: it receives work from the Node API, returns results, and stores nothing.
Run locally with: uv run uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import secrets
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel

from . import __doc__ as service_doc
from .config import Settings, get_settings
from .grader import GradeRequest, GradeResult, GradingEngine
from .prompts import active_prompt_ids
from .providers import LLMProvider, ProviderError, build_provider
from .rubric import (
    DraftRequest,
    DraftResponse,
    Rubric,
    draft_rubric,
    has_errors,
    rubric_hash,
    validate_rubric,
)
from .rubric.schemas import ValidateResponse

app = FastAPI(
    title="FYP AI Service",
    version="0.1.0",
    description=service_doc or "",
)

SettingsDep = Annotated[Settings, Depends(get_settings)]


def require_token(
    settings: SettingsDep,
    x_service_token: Annotated[str | None, Header()] = None,
) -> None:
    """Only the Node API may call this service. Disabled when no token is configured (dev)."""
    expected = settings.ai_service_token
    if expected and not (x_service_token and secrets.compare_digest(x_service_token, expected)):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing service token")


def get_provider(settings: SettingsDep) -> LLMProvider:
    try:
        return build_provider(settings.ai_provider, settings)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


def get_judge(settings: SettingsDep) -> LLMProvider | None:
    if settings.ai_judge_provider == "none":
        return None
    try:
        return build_provider(settings.ai_judge_provider, settings)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


Protected = [Depends(require_token)]


class Health(BaseModel):
    status: str
    provider: str
    judge_provider: str
    grading_passes: int
    prompts: dict[str, str]


@app.get("/health", response_model=Health)
def health(settings: SettingsDep) -> Health:
    return Health(
        status="ok",
        provider=settings.ai_provider,
        judge_provider=settings.ai_judge_provider,
        grading_passes=settings.grading_passes,
        prompts=active_prompt_ids(),
    )


@app.post("/v1/rubric/draft", response_model=DraftResponse, dependencies=Protected)
async def rubric_draft(
    body: DraftRequest,
    provider: Annotated[LLMProvider, Depends(get_provider)],
) -> DraftResponse:
    try:
        return await draft_rubric(provider, body)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc


@app.post("/v1/rubric/validate", response_model=ValidateResponse, dependencies=Protected)
def rubric_validate(body: Rubric) -> ValidateResponse:
    issues = validate_rubric(body)
    return ValidateResponse(valid=not has_errors(issues), issues=issues, hash=rubric_hash(body))


@app.post("/v1/grade", response_model=GradeResult, dependencies=Protected)
async def grade(
    body: GradeRequest,
    settings: SettingsDep,
    provider: Annotated[LLMProvider, Depends(get_provider)],
    judge: Annotated[LLMProvider | None, Depends(get_judge)],
) -> GradeResult:
    if has_errors(validate_rubric(body.rubric)):
        raise HTTPException(422, "The rubric has errors and cannot be used for grading.")
    engine = GradingEngine(provider, settings, judge=judge)
    return await engine.grade(body)
