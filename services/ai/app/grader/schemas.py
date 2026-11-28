"""Grading data model: what one pass returns and what the combined result looks like."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from ..rubric.schemas import Rubric


class Status(StrEnum):
    COVERED = "covered"
    PARTIAL = "partial"
    MISSING = "missing"
    CONTRADICTED = "contradicted"


class FlagCode(StrEnum):
    INVALID_OUTPUT = "INVALID_OUTPUT"  # a pass returned unusable output
    RULE_VIOLATION = "RULE_VIOLATION"  # verdict broke a rule (marks out of range, etc.)
    PASS_DISAGREEMENT = "PASS_DISAGREEMENT"  # passes gave different marks
    EVIDENCE_NOT_FOUND = "EVIDENCE_NOT_FOUND"  # quoted evidence is not in the transcript
    LOW_CONFIDENCE = "LOW_CONFIDENCE"
    JUDGE_DISAGREES = "JUDGE_DISAGREES"  # second model disagrees
    NUMERIC_OVERRIDE = "NUMERIC_OVERRIDE"  # code-checked numeric result replaced the model's
    UNIT_MISSING = "UNIT_MISSING"
    INJECTION_SUSPECTED = "INJECTION_SUSPECTED"
    EMPTY_ANSWER = "EMPTY_ANSWER"
    MEANING_MISMATCH = "MEANING_MISMATCH"  # evidence does not seem to express the rubric point


class Flag(BaseModel):
    code: FlagCode
    message: str
    needs_review: bool = True


class PointVerdict(BaseModel):
    """One point's verdict from one grading pass, as returned by the model."""

    point_id: str
    status: Status
    marks: float = Field(ge=0)
    evidence: str | None = None
    reason: str = ""
    confidence: float = Field(default=0.5, ge=0, le=1)


class PassResult(BaseModel):
    pass_index: int
    point_order: list[str]
    valid: bool
    verdicts: list[PointVerdict] = Field(default_factory=list)
    rule_violations: list[str] = Field(default_factory=list)
    error: str | None = None
    attempts: int = 1
    duration_ms: int = 0
    raw_output: str | None = None


class JudgeVerdict(BaseModel):
    agrees: bool
    suggested_marks: float | None = None
    reason: str = ""


class PointResult(BaseModel):
    point_id: str
    max_marks: float
    marks: float
    status: Status
    evidence: str | None
    evidence_verified: bool
    evidence_score: float
    reason: str
    confidence: float
    agreement: float
    pass_marks: list[float]
    judge: JudgeVerdict | None = None
    flags: list[Flag] = Field(default_factory=list)


class CalibrationExample(BaseModel):
    """A script the teacher marked by hand, given to the grader as a reference."""

    answer: str
    teacher_marks: dict[str, float]
    comment: str | None = None


class GradeRequest(BaseModel):
    answer_id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    rubric: Rubric
    transcript: str
    passes: int | None = Field(default=None, ge=1, le=7)
    review_threshold: float | None = Field(default=None, ge=0, le=1)
    calibration: list[CalibrationExample] = Field(default_factory=list)


class GradeResult(BaseModel):
    answer_id: str
    total: float
    max_marks: float
    confidence: float
    needs_review: bool
    flags: list[Flag]
    points: list[PointResult]
    passes: list[PassResult]
    provider: str
    model: str
    judge_provider: str | None
    prompt_version: str
    rubric_hash: str
