"""Rubric data model, shared by the rubric engine and the grading engine."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


class PointType(StrEnum):
    REQUIRED = "required"
    ANY_VALID_EXAMPLE = "any_valid_example"
    REASONABLE_ARGUMENT = "reasonable_argument"
    NUMERIC = "numeric"


class RubricPoint(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=3, max_length=1000)
    type: PointType = PointType.REQUIRED
    marks: float = Field(gt=0, le=100)
    allow_partial: bool = True
    acceptable_variants: list[str] = Field(default_factory=list)
    misconceptions: list[str] = Field(default_factory=list)
    # Numeric points only
    expected_value: float | None = None
    tolerance: float | None = Field(default=None, ge=0)
    unit: str | None = None


class Rubric(BaseModel):
    question_id: str | None = None
    max_marks: float = Field(gt=0, le=100)
    points: list[RubricPoint] = Field(min_length=1, max_length=30)
    version: int = Field(default=1, ge=1)


class Issue(BaseModel):
    severity: str  # "error" blocks locking, "warning" is shown to the teacher
    code: str
    message: str
    point_id: str | None = None


class DraftRequest(BaseModel):
    question_id: str | None = None
    question: str = Field(min_length=3, max_length=5000)
    model_answer: str = Field(min_length=3, max_length=20000)
    max_marks: float = Field(gt=0, le=100)


class DraftResponse(BaseModel):
    rubric: Rubric
    issues: list[Issue]
    provider: str
    model: str
    prompt_version: str


class ValidateResponse(BaseModel):
    valid: bool
    issues: list[Issue]
    hash: str
