from __future__ import annotations

import pytest

from app.config import Settings
from app.rubric import Rubric, RubricPoint

PHOTOSYNTHESIS_ANSWER = (
    "Plants use sunlight to make their own food. The green pigment chlorophyll in the leaves "
    "traps the light energy. This energy is stored as chemical energy in glucose."
)


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        ai_service_token="",
        ai_provider="fake",
        grading_passes=3,
        review_threshold=0.75,
        judge_all_points=False,
    )


@pytest.fixture
def rubric() -> Rubric:
    return Rubric(
        question_id="Q1",
        max_marks=6,
        points=[
            RubricPoint(
                id="Q1-P1",
                description="Light energy is converted into chemical energy",
                marks=4,
                acceptable_variants=["sunlight is turned into stored food energy"],
                misconceptions=["chemical energy is converted into light energy"],
            ),
            RubricPoint(
                id="Q1-P2",
                description="Chlorophyll is the pigment that absorbs light",
                marks=2,
                allow_partial=False,
            ),
        ],
    )


def verdicts(
    p1: tuple[str, float, str | None], p2: tuple[str, float, str | None], confidence: float = 0.9
) -> dict:
    """Build one scripted grading-pass response."""
    return {
        "verdicts": [
            {
                "point_id": "Q1-P1",
                "status": p1[0],
                "marks": p1[1],
                "evidence": p1[2],
                "reason": "r",
                "confidence": confidence,
            },
            {
                "point_id": "Q1-P2",
                "status": p2[0],
                "marks": p2[1],
                "evidence": p2[2],
                "reason": "r",
                "confidence": confidence,
            },
        ]
    }
