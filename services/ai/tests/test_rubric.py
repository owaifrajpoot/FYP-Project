from __future__ import annotations

import pytest

from app.providers import ProviderError, ScriptedProvider
from app.rubric import (
    DraftRequest,
    PointType,
    Rubric,
    RubricPoint,
    draft_rubric,
    has_errors,
    rubric_hash,
    validate_rubric,
)


def codes(rubric: Rubric) -> set[str]:
    return {i.code for i in validate_rubric(rubric)}


def test_valid_rubric_has_no_issues(rubric):
    assert validate_rubric(rubric) == []


def test_marks_must_add_up(rubric):
    rubric.max_marks = 10
    assert "MARKS_SUM_MISMATCH" in codes(rubric)
    assert has_errors(validate_rubric(rubric))


def test_duplicate_ids_and_half_mark_steps():
    r = Rubric(
        max_marks=2.3,
        points=[
            RubricPoint(id="A", description="First distinct idea here", marks=1.3),
            RubricPoint(id="A", description="Second unrelated concept", marks=1),
        ],
    )
    assert {"DUPLICATE_ID", "MARKS_STEP"} <= codes(r)


def test_numeric_point_needs_expected_value():
    r = Rubric(
        max_marks=2,
        points=[
            RubricPoint(id="N", description="Final velocity", type=PointType.NUMERIC, marks=2),
        ],
    )
    assert "NUMERIC_MISSING_VALUE" in codes(r)


def test_possible_duplicate_is_only_a_warning():
    r = Rubric(
        max_marks=2,
        points=[
            RubricPoint(id="A", description="Chlorophyll absorbs light energy", marks=1),
            RubricPoint(id="B", description="chlorophyll absorbs the light energy", marks=1),
        ],
    )
    issues = validate_rubric(r)
    assert [i.code for i in issues] == ["POSSIBLE_DUPLICATE"]
    assert not has_errors(issues)


def test_hash_is_stable_and_changes_with_content(rubric):
    same = Rubric.model_validate(rubric.model_dump())
    assert rubric_hash(rubric) == rubric_hash(same)
    same.points[0].marks = 3
    assert rubric_hash(rubric) != rubric_hash(same)


async def test_draft_assigns_ids_and_validates():
    provider = ScriptedProvider(
        {
            "rubric_draft": [
                {
                    "points": [
                        {
                            "description": "Light energy becomes chemical energy",
                            "type": "required",
                            "marks": 3,
                            "id": "ignored",
                        },
                        {"description": "Chlorophyll absorbs light", "type": "required", "marks": 2},
                    ]
                }
            ]
        }
    )
    req = DraftRequest(question_id="Q1", question="Explain photosynthesis.", model_answer="...", max_marks=5)
    result = await draft_rubric(provider, req)
    assert [p.id for p in result.rubric.points] == ["Q1-P1", "Q1-P2"]
    assert result.issues == []
    assert result.prompt_version == "rubric_draft.v1"


async def test_draft_retries_bad_output_then_fails():
    provider = ScriptedProvider({"rubric_draft": ["not json", '{"nope": 1}']})
    req = DraftRequest(question="Explain X.", model_answer="Because Y.", max_marks=2)
    with pytest.raises(ProviderError):
        await draft_rubric(provider, req)


async def test_draft_recovers_on_second_attempt():
    provider = ScriptedProvider(
        {
            "rubric_draft": [
                "garbage",
                '```json\n{"points": [{"description": "Because Y", "marks": 2}]}\n```',
            ]
        }
    )
    req = DraftRequest(question="Explain X.", model_answer="Because Y.", max_marks=2)
    result = await draft_rubric(provider, req)
    assert result.rubric.points[0].id == "Q-P1"
