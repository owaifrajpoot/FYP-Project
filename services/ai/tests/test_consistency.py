from __future__ import annotations

from app.checks.consistency import ConsistencyRequest, check_consistency
from app.checks.similarity import tfidf_cosine_matrix
from app.grader import FlagCode, GradeRequest, GradingEngine
from app.providers import ScriptedProvider

from .conftest import PHOTOSYNTHESIS_ANSWER, verdicts


class FakeEmbedder:
    """Maps texts to fixed vectors so similarity is controlled by the test."""

    name = "fake-embed"
    model = "fake-embed-1"

    def __init__(self, related: bool) -> None:
        self.related = related

    async def embed(self, texts: list[str]) -> list[list[float]]:
        out = []
        for i, _ in enumerate(texts):
            if self.related or i % 2 == 0:
                out.append([1.0, 0.0])
            else:
                out.append([0.0, 1.0])
        return out


def test_tfidf_similarity_ranks_near_duplicates_highest():
    m = tfidf_cosine_matrix(
        [
            "Mitosis makes two identical cells for growth.",
            "Mitosis makes two identical cells for growth and repair.",
            "Photosynthesis happens in chloroplasts.",
        ]
    )
    assert m[0][1] > 0.6 > m[0][2]


async def test_similar_answers_with_different_marks_are_found():
    req = ConsistencyRequest(
        max_marks=6,
        items=[
            {"id": "a", "text": "Mitosis makes two identical cells for growth.", "marks": 6},
            {"id": "b", "text": "Mitosis makes two identical cells for growth", "marks": 2},
            {"id": "c", "text": "Photosynthesis happens in chloroplasts.", "marks": 1},
            {"id": "d", "text": "Mitosis makes two identical cells for growth!", "marks": 5.5},
        ],
    )
    result = await check_consistency(req, None)
    pairs = {(f.a, f.b) for f in result.findings}
    assert ("a", "b") in pairs and ("b", "d") in pairs
    assert ("a", "d") not in pairs  # same marks within the gap
    assert result.method == "word-tfidf"


async def test_too_few_answers():
    result = await check_consistency(
        ConsistencyRequest(max_marks=2, items=[{"id": "a", "text": "x", "marks": 1}]), None
    )
    assert result.findings == []


GOOD = verdicts(
    ("covered", 4, "Plants use sunlight to make their own food"),
    ("covered", 2, "chlorophyll in the leaves traps the light energy"),
)


async def test_meaning_check_flags_unrelated_evidence(settings, rubric):
    req = GradeRequest(answer_id="x", question="Q", rubric=rubric, transcript=PHOTOSYNTHESIS_ANSWER)
    engine = GradingEngine(
        ScriptedProvider({"grade_points": [GOOD] * 3}), settings, embedder=FakeEmbedder(related=False)
    )
    result = await engine.grade(req)
    assert all(FlagCode.MEANING_MISMATCH in {f.code for f in p.flags} for p in result.points)
    assert result.needs_review


async def test_meaning_check_passes_related_evidence(settings, rubric):
    req = GradeRequest(answer_id="x", question="Q", rubric=rubric, transcript=PHOTOSYNTHESIS_ANSWER)
    engine = GradingEngine(
        ScriptedProvider({"grade_points": [GOOD] * 3}), settings, embedder=FakeEmbedder(related=True)
    )
    result = await engine.grade(req)
    assert not result.needs_review
