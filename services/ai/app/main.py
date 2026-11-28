"""FastAPI entry point of the AI service.

The service is stateless: it receives work from the Node API, returns results, and stores nothing.
Run locally with: uv run uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import asyncio
import secrets
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel

from . import __doc__ as service_doc
from .checks.consistency import ConsistencyRequest, ConsistencyResponse, check_consistency
from .config import Settings, get_settings
from .grader import GradeRequest, GradeResult, GradingEngine
from .image import (
    ImageError,
    PdfPagesRequest,
    PdfPagesResponse,
    ProcessImageRequest,
    ProcessImageResponse,
    b64_to_bytes,
    pdf_pages,
    process_image,
)
from .prompts import active_prompt_ids
from .providers import EmbeddingProvider, LLMProvider, ProviderError, build_embedder, build_provider
from .reader import HandwritingReader, ReadPageRequest, ReadPageResponse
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

app = FastAPI(title="FYP AI Service", version="0.2.0", description=service_doc or "")

SettingsDep = Annotated[Settings, Depends(get_settings)]


def require_token(
    settings: SettingsDep,
    x_service_token: Annotated[str | None, Header()] = None,
) -> None:
    """Only the Node API may call this service. Disabled when no token is configured (dev)."""
    expected = settings.ai_service_token
    if expected and not (x_service_token and secrets.compare_digest(x_service_token, expected)):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing service token")


def _build(name: str, settings: Settings) -> LLMProvider:
    try:
        return build_provider(name, settings)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


def get_provider(settings: SettingsDep) -> LLMProvider:
    return _build(settings.ai_provider, settings)


def get_judge(settings: SettingsDep) -> LLMProvider | None:
    return None if settings.ai_judge_provider == "none" else _build(settings.ai_judge_provider, settings)


def get_embedder(settings: SettingsDep) -> EmbeddingProvider | None:
    try:
        return build_embedder(settings)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


def get_reader(
    settings: SettingsDep, provider: Annotated[LLMProvider, Depends(get_provider)]
) -> HandwritingReader:
    second_name = settings.ai_reader2_provider
    second = None if second_name in ("none", "same") else _build(second_name, settings)
    return HandwritingReader(provider, second, same_model_second=second_name == "same")


Protected = [Depends(require_token)]


class Health(BaseModel):
    status: str
    provider: str
    model: str
    judge_provider: str
    second_reader: str
    embedding_provider: str
    grading_passes: int
    review_threshold: float
    prompts: dict[str, str]


@app.get("/health", response_model=Health)
def health(settings: SettingsDep) -> Health:
    models = {
        "fake": "fake-keyword-overlap-v1",
        "gemini": settings.gemini_model,
        "openai": settings.openai_model,
        "anthropic": settings.anthropic_model,
        "ollama": settings.ollama_model,
    }
    return Health(
        status="ok",
        provider=settings.ai_provider,
        model=models[settings.ai_provider],
        judge_provider=settings.ai_judge_provider,
        second_reader=settings.ai_reader2_provider,
        embedding_provider=settings.ai_embedding_provider,
        grading_passes=settings.grading_passes,
        review_threshold=settings.review_threshold,
        prompts=active_prompt_ids(),
    )


# ------------------------------------------------------------------ rubric and grading


@app.post("/v1/rubric/draft", response_model=DraftResponse, dependencies=Protected)
async def rubric_draft(
    body: DraftRequest, provider: Annotated[LLMProvider, Depends(get_provider)]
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
    embedder: Annotated[EmbeddingProvider | None, Depends(get_embedder)],
) -> GradeResult:
    if has_errors(validate_rubric(body.rubric)):
        raise HTTPException(422, "The rubric has errors and cannot be used for grading.")
    engine = GradingEngine(provider, settings, judge=judge, embedder=embedder)
    return await engine.grade(body)


# ------------------------------------------------------------------ scans and reading


@app.post("/v1/pdf/pages", response_model=PdfPagesResponse, dependencies=Protected)
async def pdf_render(body: PdfPagesRequest) -> PdfPagesResponse:
    try:
        return await asyncio.to_thread(pdf_pages, body)
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/v1/image/process", response_model=ProcessImageResponse, dependencies=Protected)
async def image_process(body: ProcessImageRequest) -> ProcessImageResponse:
    try:
        return await asyncio.to_thread(process_image, b64_to_bytes(body.image_b64))
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/v1/read/page", response_model=ReadPageResponse, dependencies=Protected)
async def read_page(
    body: ReadPageRequest, reader: Annotated[HandwritingReader, Depends(get_reader)]
) -> ReadPageResponse:
    try:
        return await reader.read_page(body)
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/v1/consistency", response_model=ConsistencyResponse, dependencies=Protected)
async def consistency(
    body: ConsistencyRequest,
    embedder: Annotated[EmbeddingProvider | None, Depends(get_embedder)],
) -> ConsistencyResponse:
    try:
        return await check_consistency(body, embedder)
    except ProviderError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
