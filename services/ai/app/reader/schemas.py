"""Handwriting reader data model."""

from __future__ import annotations

from pydantic import BaseModel, Field


class ReadPageRequest(BaseModel):
    page_id: str = Field(min_length=1)
    image_b64: str = Field(min_length=10)
    question_numbers: list[int] = Field(min_length=1, max_length=100)


class UncertainSpan(BaseModel):
    text: str
    reason: str  # model_unsure | readers_disagree | number_differs | illegible


class PageAnswer(BaseModel):
    """One question's text on one page. question_number None = continues the previous page."""

    question_number: int | None
    text: str
    uncertain: list[UncertainSpan] = Field(default_factory=list)
    illegible: bool = False
    has_diagram: bool = False
    agreement: float = 1.0  # word agreement between the two reads (1 = identical)
    needs_check: bool = False


class RawRead(BaseModel):
    provider: str
    model: str
    valid: bool
    output: str | None = None
    error: str | None = None


class ReadPageResponse(BaseModel):
    page_id: str
    roll_number: str | None
    answers: list[PageAnswer]
    needs_check: bool
    reads: list[RawRead]
    provider: str
    model: str
    second_reader: str | None
    prompt_version: str
    message: str | None = None
