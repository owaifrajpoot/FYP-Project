"""Re-marking stability: mark the same answers several times and measure how much the marks move.

This is the "45 one day, 25 the next" check. In the app, Node caches AI answers and flags
REGRADE_DIFFERS; here we deliberately call the model fresh every time to see the raw swing.

A swing is the biggest minus the smallest total an answer got across the runs. The same rule as
the app's re-mark check is used to call a swing "big": more than 1 mark, or more than 10% of the
question's marks.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings
from app.grader.schemas import GradeRequest
from app.rubric.schemas import Rubric

from .grading_eval import build_engine


@dataclass
class StabilityRow:
    question: str
    answer_id: str
    max_marks: float
    totals: list[float] = field(default_factory=list)
    review: list[bool] = field(default_factory=list)

    @property
    def swing(self) -> float:
        return round(max(self.totals) - min(self.totals), 2) if self.totals else 0.0

    @property
    def big(self) -> bool:
        return is_big_swing(self.swing, self.max_marks)

    @property
    def review_changed(self) -> bool:
        return len(set(self.review)) > 1


def is_big_swing(swing: float, max_marks: float) -> bool:
    return swing > max(1.0, 0.1 * max_marks)


async def run(dataset: dict[str, Any], settings: Settings, times: int) -> list[StabilityRow]:
    if times < 2:
        raise ValueError("Stability needs at least 2 runs")
    engine, _ = build_engine(settings, None)
    rows: list[StabilityRow] = []
    for q in dataset["questions"]:
        rubric = Rubric.model_validate(q["rubric"])
        for a in q["answers"]:
            row = StabilityRow(q["id"], a["id"], rubric.max_marks)
            req = GradeRequest(answer_id=a["id"], question=q["question"], rubric=rubric, transcript=a["text"])
            for _ in range(times):
                result = await engine.grade(req)
                row.totals.append(result.total)
                row.review.append(result.needs_review)
            rows.append(row)
    return rows


def summarise(rows: list[StabilityRow]) -> dict[str, Any]:
    if not rows:
        return {"answers": 0}
    swings = [r.swing for r in rows]
    worst = max(rows, key=lambda r: (r.swing, r.answer_id))
    # A whole script is several answers; the worst case is all of them moving the same way.
    by_q: dict[str, list[StabilityRow]] = {}
    for r in rows:
        by_q.setdefault(r.question, []).append(r)
    return {
        "answers": len(rows),
        "runs": len(rows[0].totals),
        "identical_share": round(sum(s == 0 for s in swings) / len(rows), 3),
        "mean_swing": round(statistics.mean(swings), 2),
        "max_swing": worst.swing,
        "max_swing_answer": worst.answer_id,
        "big_swing_share": round(sum(r.big for r in rows) / len(rows), 3),
        "review_changed_share": round(sum(r.review_changed for r in rows) / len(rows), 3),
        "max_swing_by_question": {q: max(r.swing for r in rs) for q, rs in by_q.items()},
    }


def to_markdown(summary: dict[str, Any], rows: list[StabilityRow], provider: str, model: str) -> str:
    lines = [
        "# Re-marking stability",
        "",
        f"Provider: `{provider}` · model: `{model}` · answers: {summary['answers']} · "
        f"each marked {summary.get('runs', 0)} times, fresh each time (no cache)",
        "",
    ]
    if provider == "fake":
        lines += [
            "> The offline stand-in model always gives the same result, so this only proves the",
            "> harness runs. Use a real model for the numbers that go in the report.",
            "",
        ]
    if not rows:
        return "\n".join(lines + ["No answers."]) + "\n"
    lines += [
        "## Summary",
        "",
        f"- Same total every time: {summary['identical_share']:.0%} of answers",
        f"- Average swing: {summary['mean_swing']:g} marks",
        (
            f"- Biggest swing: {summary['max_swing']:g} marks (answer {summary['max_swing_answer']})"
            if summary["max_swing"]
            else "- Biggest swing: none"
        ),
        f"- Big swings (more than 1 mark or 10% of the question): {summary['big_swing_share']:.0%}"
        " (the app would flag these as REGRADE_DIFFERS)",
        f"- Sent to the teacher on some runs but not others: {summary['review_changed_share']:.0%}",
        "",
        "## Every answer",
        "",
        "| Answer | Max | Totals | Swing | Big | Review changed |",
        "|---|---|---|---|---|---|",
    ]
    for r in rows:
        totals = ", ".join(f"{t:g}" for t in r.totals)
        lines.append(
            f"| {r.answer_id} | {r.max_marks:g} | {totals} | {r.swing:g} | "
            f"{'yes' if r.big else ''} | {'yes' if r.review_changed else ''} |"
        )
    return "\n".join(lines) + "\n"
