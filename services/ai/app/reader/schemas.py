"""Handwriting reader data model."""

from __future__ import annotations

from typing import Literal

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


PageKind = Literal["cover", "extra_sheet", "continuation", "blank", "unknown"]


class PageIdentity(BaseModel):
    """Who a page belongs to, as read from the page itself (used to split a batch by student)."""

    page_kind: PageKind = "unknown"
    # Every distinct roll number the readers saw; one entry when both agree.
    roll_candidates: list[str] = Field(default_factory=list)
    student_name: str | None = None
    extra_sheets: int | None = None
    # The two readers disagreed about the page kind or the roll number.
    uncertain: bool = False


class ReadPageResponse(BaseModel):
    page_id: str
    # The roll number both readers agree on, else None (see identity for the candidates).
    roll_number: str | None
    identity: PageIdentity = Field(default_factory=PageIdentity)
    answers: list[PageAnswer]
    needs_check: bool
    reads: list[RawRead]
    provider: str
    model: str
    second_reader: str | None
    prompt_version: str
    message: str | None = None
