"""Draft a rubric from the question and the teacher's model answer.

The draft is only a suggestion: the teacher edits it and locks it before any marking.
"""

from __future__ import annotations

from pydantic import ValidationError

from ..prompts import load_prompt
from ..providers import LLMProvider, LLMRequest, ProviderError, parse_json_object
from .schemas import DraftRequest, DraftResponse, Rubric, RubricPoint
from .validation import validate_rubric

MAX_ATTEMPTS = 2


async def draft_rubric(provider: LLMProvider, request: DraftRequest) -> DraftResponse:
    prompt = load_prompt("rubric_draft")
    system, user = prompt.render(
        question=request.question,
        model_answer=request.model_answer,
        max_marks=f"{request.max_marks:g}",
    )
    llm_request = LLMRequest(
        system=system,
        user=user,
        task="rubric_draft",
        context=request.model_dump(),
    )

    prefix = request.question_id or "Q"
    last_error: Exception | None = None
    for _ in range(MAX_ATTEMPTS):
        raw = await provider.generate_json(llm_request)
        try:
            data = parse_json_object(raw)
            points = [
                RubricPoint(**{**point, "id": f"{prefix}-P{i}"})
                for i, point in enumerate(data["points"], start=1)
            ]
            rubric = Rubric(question_id=request.question_id, max_marks=request.max_marks, points=points)
        except (ValueError, KeyError, TypeError, ValidationError) as exc:
            last_error = exc
            continue
        return DraftResponse(
            rubric=rubric,
            issues=validate_rubric(rubric),
            provider=provider.name,
            model=provider.model,
            prompt_version=prompt.id,
        )
    raise ProviderError(f"Model did not return a valid rubric after {MAX_ATTEMPTS} attempts: {last_error}")
