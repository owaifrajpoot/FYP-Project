"""Tests for the evaluation toolkit. No paid APIs: FakeProvider and ScriptedProvider only.

cd services/ai && uv run pytest ../../evaluation/tests
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fairmark_eval import grading_eval, ocr_eval, stability  # noqa: E402
from fairmark_eval.baselines import keyword_overlap_mark  # noqa: E402
from fairmark_eval.metrics import (  # noqa: E402
    agreement,
    character_error_rate,
    mean_absolute_error,
    quadratic_weighted_kappa,
    word_error_rate,
)

from app.config import Settings  # noqa: E402
from app.devtools import synth  # noqa: E402
from app.providers import ScriptedProvider  # noqa: E402
from app.reader import HandwritingReader  # noqa: E402
from app.rubric.schemas import Rubric  # noqa: E402

DATASET = Path(__file__).resolve().parents[1] / "datasets" / "os_sample.json"


class TestMetrics:
    def test_qwk_perfect_and_reversed(self):
        assert quadratic_weighted_kappa([0, 1, 2, 3], [0, 1, 2, 3], 3) == pytest.approx(1.0)
        assert quadratic_weighted_kappa([0, 1, 2, 3], [3, 2, 1, 0], 3) == pytest.approx(-1.0)

    def test_qwk_known_value(self):
        # Hand-checked: observed weighted disagreement 1/16, expected 85/80, so 1 - 0.0625/1.0625.
        assert quadratic_weighted_kappa([0, 1, 2, 3, 4], [0, 1, 2, 3, 3], 4) == pytest.approx(
            0.9412, abs=1e-3
        )

    def test_qwk_rejects_out_of_range(self):
        with pytest.raises(ValueError):
            quadratic_weighted_kappa([5], [1], 4)

    def test_mae_and_agreement(self):
        assert mean_absolute_error([1, 2, 3], [1, 3, 5]) == pytest.approx(1.0)
        assert agreement([1, 2, 3], [1, 3, 5]) == pytest.approx(1 / 3)
        assert agreement([1, 2, 3], [1, 3, 5], within=1) == pytest.approx(2 / 3)

    def test_error_rates(self):
        assert character_error_rate("light energy", "light energy") == 0
        assert character_error_rate("abcd", "abce") == pytest.approx(0.25)
        assert word_error_rate("light is converted to energy", "light is convert to energy") == pytest.approx(
            0.2
        )
        assert word_error_rate("Light  Energy", "light energy") == 0


def test_keyword_baseline_rewards_keyword_lists():
    """The weakness the project is built to fix: a bare list of keywords scores well."""
    rubric = Rubric.model_validate(
        {
            "max_marks": 4,
            "points": [{"id": "P1", "description": "Chlorophyll absorbs light energy", "marks": 4}],
        }
    )
    assert keyword_overlap_mark(rubric, "chlorophyll absorbs light energy") == 4
    assert keyword_overlap_mark(rubric, "The green pigment traps sunlight") == 0


async def test_grading_harness_runs_offline():
    settings = Settings(
        ai_provider="fake", ai_judge_provider="none", ai_embedding_provider="none", grading_passes=3
    )
    dataset = grading_eval.load_dataset(DATASET)
    rows = await grading_eval.run(dataset, settings)
    assert len(rows) == sum(len(q["answers"]) for q in dataset["questions"])
    assert "naive_llm" not in rows[0].marks  # needs a real model
    summary = grading_eval.summarise(rows)
    assert {"pipeline", "single_pass", "keyword_overlap", "second_teacher"} <= set(summary["systems"])
    by_id = {r.answer_id: r for r in rows}
    assert by_id["Q1-a10"].needs_review and "INJECTION_SUSPECTED" in by_id["Q1-a10"].flags
    assert by_id["Q1-a12"].needs_review  # an empty answer is never silently scored
    report = grading_eval.to_markdown(summary, rows, "fake", "fake")
    assert "offline stand-in" in report and "| pipeline |" in report


async def test_stability_harness_runs_offline():
    settings = Settings(
        ai_provider="fake", ai_judge_provider="none", ai_embedding_provider="none", grading_passes=3
    )
    dataset = grading_eval.load_dataset(DATASET)
    rows = await stability.run(dataset, settings, 2)
    assert all(len(r.totals) == 2 for r in rows)
    summary = stability.summarise(rows)
    assert summary["identical_share"] == 1.0  # the stand-in model is deterministic
    assert summary["big_swing_share"] == 0
    report = stability.to_markdown(summary, rows, "fake", "fake")
    assert "Re-marking stability" in report and "offline stand-in" in report
    with pytest.raises(ValueError):
        await stability.run(dataset, settings, 1)


def test_stability_summary_finds_the_big_swing():
    rows = [
        stability.StabilityRow("Q1", "a", 10, [8, 8, 8], [False, False, False]),
        stability.StabilityRow("Q1", "b", 10, [9, 4, 7], [False, True, False]),
        stability.StabilityRow("Q2", "c", 50, [45, 41, 44], [False, False, False]),
    ]
    s = stability.summarise(rows)
    assert s["max_swing"] == 5 and s["max_swing_answer"] == "b"
    assert s["identical_share"] == round(1 / 3, 3)
    # b moved 5 of 10 (big); c moved 4 of 50 (under 10% of 50, so not big)
    assert [r.big for r in rows] == [False, True, False]
    assert s["review_changed_share"] == round(1 / 3, 3)
    assert s["max_swing_by_question"] == {"Q1": 5, "Q2": 4}


@pytest.fixture(scope="module")
def pages(tmp_path_factory) -> Path:
    folder = tmp_path_factory.mktemp("pages")
    synth.main(str(folder))
    return folder


async def test_ocr_harness_quality_and_qr(pages):
    settings = Settings(ai_provider="fake")
    results = await ocr_eval.run(pages, settings)
    summary = ocr_eval.summarise(results)
    assert summary["scan"]["usable"] == 6 and summary["bad"]["usable"] == 0
    assert summary["scan"]["qr_found"] == "3/3"
    assert all(r.cer is None for r in results)  # no vision model, nothing read


async def test_ocr_harness_scores_a_scripted_reading(pages):
    import json

    truth = json.loads((pages / "truth.json").read_text())["pages"][0]
    perfect = {
        "roll_number": truth["roll_no"],
        "answers": [{"question_number": int(k), "text": v} for k, v in truth["answers"].items()],
    }
    reader = HandwritingReader(
        ScriptedProvider({"read_page": [perfect, perfect]}), None, same_model_second=True
    )
    results = await ocr_eval.run(pages, Settings(ai_provider="fake"), limit=1, reader=reader)
    assert results[0].cer == 0 and results[0].wer == 0 and results[0].needs_check is False
