"""Test the scan pipeline and handwriting reader on a folder of pages with known text.

    cd services/ai
    uv run python ../../evaluation/run_ocr.py                 # makes synthetic pages first if needed
    uv run python ../../evaluation/run_ocr.py ../../evaluation/data/real_pages

The folder needs a truth.json (same format as samples/truth.json). Quality checks and QR codes are
tested without any AI model; reading needs a vision model (AI_PROVIDER=gemini, openai, ...).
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

from fairmark_eval import ocr_eval  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.devtools import synth  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("folder", nargs="?", default=str(HERE / "data" / "synthetic_pages"))
    parser.add_argument("--limit", type=int, default=None, help="only the first N pages (saves API calls)")
    parser.add_argument("--out", default=str(HERE / "data" / "results"))
    args = parser.parse_args()

    folder = Path(args.folder)
    if not (folder / "truth.json").exists():
        print(f"No truth.json in {folder}; generating synthetic handwritten pages there.")
        synth.main(str(folder))

    settings = get_settings()
    results = asyncio.run(ocr_eval.run(folder, settings, args.limit))
    summary = ocr_eval.summarise(results)
    model = {
        "gemini": settings.gemini_model,
        "openai": settings.openai_model,
        "anthropic": settings.anthropic_model,
    }.get(settings.ai_provider, settings.ai_provider)
    report = ocr_eval.to_markdown(summary, results, settings.ai_provider, model)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    (out / f"ocr-{stamp}.md").write_text(report, encoding="utf-8")
    (out / f"ocr-{stamp}.json").write_text(
        json.dumps({"summary": summary, "pages": [asdict(r) for r in results]}, indent=2), encoding="utf-8"
    )
    print(report)
    print(f"Saved to {out}")


if __name__ == "__main__":
    main()
