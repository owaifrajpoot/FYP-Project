"""Mark a dataset with several systems and compare each with the teacher.

Dataset format: see evaluation/datasets/os_sample.json. Each answer has a `teacher` mark and
optionally `teacher2` (a second teacher, which gives the human baseline).
"""

from __future__ import annotations

import json
import statistics
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.config import Settings
from app.grader.engine import GradingEngine
from app.grader.schemas import GradeRequest
from app.providers import build_embedder, build_provider
from app.providers.fake import FakeProvider
from app.rubric.schemas import Rubric

from .baselines import keyword_overlap_mark, naive_llm_mark
from .metrics import summarise_marks


@dataclass
class Row:
    question: str
    answer_id: str
    kind: str
    max_marks: float
    teacher: float
    teacher2: float | None
    marks: dict[str, float] = field(default_factory=dict)
    needs_review: bool = False
    flags: list[str] = field(default_factory=list)
    confidence: float | None = None


def load_dataset(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    for q in data["questions"]:
        Rubric.model_validate(q["rubric"])
    return data


def build_engine(settings: Settings, passes: int | None) -> tuple[GradingEngine, Any]:
    provider = build_provider(settings.ai_provider, settings)
    judge = (
        None
        if settings.ai_judge_provider == "none" or passes == 1
        else build_provider(settings.ai_judge_provider, settings)
    )
    embedder = build_embedder(settings)
    return GradingEngine(provider, settings, judge=judge, embedder=embedder), provider


async def run(dataset: dict[str, Any], settings: Settings, include_naive: bool = True) -> list[Row]:
    full, provider = build_engine(settings, None)
    single, _ = build_engine(settings, 1)
    use_naive = include_naive and not isinstance(provider, FakeProvider)
    rows: list[Row] = []
    for q in dataset["questions"]:
        rubric = Rubric.model_validate(q["rubric"])
        for a in q["answers"]:
            row = Row(
                q["id"], a["id"], a.get("kind", ""), rubric.max_marks, float(a["teacher"]), a.get("teacher2")
            )
            req = GradeRequest(answer_id=a["id"], question=q["question"], rubric=rubric, transcript=a["text"])
            result = await full.grade(req)
            row.marks["pipeline"] = result.total
            row.needs_review = result.needs_review
            row.confidence = result.confidence
            row.flags = sorted(
                {f.code for f in result.flags} | {f.code for p in result.points for f in p.flags}
            )
            single_result = await single.grade(req.model_copy(update={"passes": 1}))
            row.marks["single_pass"] = single_result.total
            row.marks["keyword_overlap"] = keyword_overlap_mark(rubric, a["text"])
            if use_naive:
                row.marks["naive_llm"] = await naive_llm_mark(
                    provider, q["question"], q["model_answer"], rubric.max_marks, a["text"]
                )
            rows.append(row)
    return rows


def summarise(rows: list[Row]) -> dict[str, Any]:
    systems = sorted({s for r in rows for s in r.marks})
    by_q: dict[str, list[Row]] = defaultdict(list)
    for r in rows:
        by_q[r.question].append(r)

    def block(subset: list[Row], system: str) -> dict[str, float]:
        out: dict[str, list[float]] = defaultdict(list)
        for q_rows in _group(subset).values():
            s = summarise_marks(
                [r.teacher for r in q_rows], [r.marks[system] for r in q_rows], q_rows[0].max_marks
            )
            for k, v in s.items():
                out[k].append(v)
        # Average per-question metrics, weighting by answer count (QWK is per question scale).
        counts = [len(v) for v in _group(subset).values()]
        return {
            k: (
                sum(counts)
                if k == "n"
                else round(sum(v * c for v, c in zip(vals, counts, strict=True)) / sum(counts), 3)
            )
            for k, vals in out.items()
        }

    summary: dict[str, Any] = {"systems": {s: block(rows, s) for s in systems}}
    with_second = [r for r in rows if r.teacher2 is not None]
    if with_second:
        human = [
            Row(
                r.question, r.answer_id, r.kind, r.max_marks, r.teacher, None, {"teacher2": float(r.teacher2)}
            )
            for r in with_second
        ]
        summary["systems"]["second_teacher"] = block(human, "teacher2")
    auto = [r for r in rows if not r.needs_review]
    summary["deferral_rate"] = round(1 - len(auto) / len(rows), 3)
    if auto:
        summary["pipeline_on_auto_accepted"] = block(auto, "pipeline")
    kinds: dict[str, dict[str, float]] = {}
    for kind in sorted({r.kind for r in rows}):
        k_rows = [r for r in rows if r.kind == kind]
        kinds[kind] = {
            s: round(statistics.mean(abs(r.marks[s] - r.teacher) for r in k_rows), 2) for s in systems
        }
        kinds[kind]["flagged_share"] = round(sum(r.needs_review for r in k_rows) / len(k_rows), 2)
    summary["mae_by_answer_kind"] = kinds
    return summary


def _group(rows: list[Row]) -> dict[str, list[Row]]:
    g: dict[str, list[Row]] = defaultdict(list)
    for r in rows:
        g[r.question].append(r)
    return g


def to_markdown(summary: dict[str, Any], rows: list[Row], provider: str, model: str) -> str:
    lines = [
        "# Grading evaluation",
        "",
        f"Provider: `{provider}` · model: `{model}` · answers: {len(rows)}",
        "",
    ]
    if provider == "fake":
        lines += [
            "> These numbers come from the offline stand-in model (word overlap), not a real AI model.",
            "> They prove the harness runs; add an API key in `.env` and run again for real results.",
            "",
        ]
    lines += [
        "## Agreement with the teacher",
        "",
        "| System | QWK | MAE | Exact | Within 1 | Pearson |",
        "|---|---|---|---|---|---|",
    ]
    for name, s in summary["systems"].items():
        lines.append(
            f"| {name} | {s['qwk']} | {s['mae']} | {s['exact']} | {s['within_1']} | {s['pearson']} |"
        )
    lines += ["", f"Sent to the teacher (deferral rate): {summary['deferral_rate']:.0%}"]
    if "pipeline_on_auto_accepted" in summary:
        s = summary["pipeline_on_auto_accepted"]
        lines.append(f"On the answers it did not defer: QWK {s['qwk']}, MAE {s['mae']}, n = {s['n']}")
    lines += ["", "## Mean absolute error by kind of answer", ""]
    kinds = summary["mae_by_answer_kind"]
    cols = list(next(iter(kinds.values())))
    lines += ["| Kind | " + " | ".join(cols) + " |", "|---" * (len(cols) + 1) + "|"]
    for kind, vals in kinds.items():
        lines.append(f"| {kind} | " + " | ".join(str(vals[c]) for c in cols) + " |")
    lines += [
        "",
        "## Every answer",
        "",
        "| Answer | Kind | Teacher | " + " | ".join(rows[0].marks) + " | Review | Flags |",
    ]
    lines.append("|---" * (len(rows[0].marks) + 5) + "|")
    for r in rows:
        marks = " | ".join(f"{v:g}" for v in r.marks.values())
        review = "yes" if r.needs_review else ""
        lines.append(
            f"| {r.answer_id} | {r.kind} | {r.teacher:g} | {marks} | {review} | {', '.join(r.flags)} |"
        )
    return "\n".join(lines) + "\n"
