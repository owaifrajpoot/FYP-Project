"""Rubric checks before locking, and the content hash that makes a locked rubric tamper-evident."""

from __future__ import annotations

import hashlib
import json

from rapidfuzz import fuzz

from .schemas import Issue, PointType, Rubric

MARKS_EPSILON = 1e-6
DUPLICATE_SIMILARITY = 90  # token_set_ratio above this means two points probably test one idea


def validate_rubric(rubric: Rubric) -> list[Issue]:
    issues: list[Issue] = []

    total = sum(p.marks for p in rubric.points)
    if abs(total - rubric.max_marks) > MARKS_EPSILON:
        issues.append(
            Issue(
                severity="error",
                code="MARKS_SUM_MISMATCH",
                message=f"Points add up to {total:g} marks but the question is worth {rubric.max_marks:g}.",
            )
        )

    seen: set[str] = set()
    for point in rubric.points:
        if point.id in seen:
            issues.append(
                Issue(
                    severity="error",
                    code="DUPLICATE_ID",
                    message="Point ids must be unique.",
                    point_id=point.id,
                )
            )
        seen.add(point.id)

        if (point.marks * 2) % 1 > MARKS_EPSILON:
            issues.append(
                Issue(
                    severity="error",
                    code="MARKS_STEP",
                    message="Marks must be in steps of 0.5.",
                    point_id=point.id,
                )
            )

        if point.type == PointType.NUMERIC and point.expected_value is None:
            issues.append(
                Issue(
                    severity="error",
                    code="NUMERIC_MISSING_VALUE",
                    message="A numeric point needs an expected value.",
                    point_id=point.id,
                )
            )

    for i, a in enumerate(rubric.points):
        for b in rubric.points[i + 1 :]:
            if fuzz.token_set_ratio(a.description, b.description) >= DUPLICATE_SIMILARITY:
                issues.append(
                    Issue(
                        severity="warning",
                        code="POSSIBLE_DUPLICATE",
                        message=f"Points {a.id} and {b.id} look like they test the same idea.",
                        point_id=b.id,
                    )
                )
    return issues


def has_errors(issues: list[Issue]) -> bool:
    return any(i.severity == "error" for i in issues)


def rubric_hash(rubric: Rubric) -> str:
    """SHA-256 of the rubric's content. Same content always gives the same hash."""
    canonical = json.dumps(
        {
            "max_marks": rubric.max_marks,
            "points": [p.model_dump(mode="json") for p in rubric.points],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
