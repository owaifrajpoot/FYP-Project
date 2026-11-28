"""Compare the marking pipeline with baselines and with the teacher.

Run from services/ai so the AI settings and .env are picked up:

    cd services/ai
    uv run python ../../evaluation/run_grading.py                       # sample dataset
    uv run python ../../evaluation/run_grading.py ../../evaluation/data/my_scripts.json

Writes a Markdown report and the raw JSON to evaluation/data/results/ (git-ignored).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from fairmark_eval import grading_eval  # noqa: E402

from app.config import get_settings  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("dataset", nargs="?", default=str(HERE / "datasets" / "os_sample.json"))
    parser.add_argument("--out", default=str(HERE / "data" / "results"))
    parser.add_argument("--no-naive", action="store_true", help="skip the naive single-prompt LLM baseline")
    args = parser.parse_args()

    settings = get_settings()
    dataset = grading_eval.load_dataset(Path(args.dataset))
    rows = asyncio.run(grading_eval.run(dataset, settings, include_naive=not args.no_naive))
    summary = grading_eval.summarise(rows)
    model = {
        "gemini": settings.gemini_model,
        "openai": settings.openai_model,
        "anthropic": settings.anthropic_model,
    }.get(settings.ai_provider, settings.ai_provider)
    report = grading_eval.to_markdown(summary, rows, settings.ai_provider, model)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    (out / f"grading-{stamp}.md").write_text(report, encoding="utf-8")
    (out / f"grading-{stamp}.json").write_text(
        json.dumps({"summary": summary, "rows": [asdict(r) for r in rows]}, indent=2), encoding="utf-8"
    )
    print(report)
    print(f"Saved to {out}")


if __name__ == "__main__":
    main()
