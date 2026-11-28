"""Run scanned pages through the real image pipeline and handwriting reader; compare with the truth.

A page folder needs the page images plus a truth.json in the format written by
`app.devtools.synth` (see samples/truth.json): for each file, the roll number and the text of each
answer on that page. Real photographed scripts can use the same format.
"""

from __future__ import annotations

import base64
import json
import statistics
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.config import Settings
from app.image import process_image
from app.providers import build_provider
from app.providers.fake import FakeProvider
from app.reader.reader import HandwritingReader
from app.reader.schemas import ReadPageRequest

from .metrics import character_error_rate, word_error_rate


@dataclass
class PageResult:
    file: str
    severity: str
    usable: bool
    problems: list[str]
    qr_ok: bool | None
    cer: float | None = None
    wer: float | None = None
    needs_check: bool | None = None
    uncertain_spans: int = 0
    reading: dict[str, str] = field(default_factory=dict)
    note: str | None = None


def build_reader(settings: Settings) -> HandwritingReader:
    provider = build_provider(settings.ai_provider, settings)
    second_name = settings.ai_reader2_provider
    second = None if second_name in ("none", "same") else build_provider(second_name, settings)
    return HandwritingReader(provider, second, same_model_second=second_name == "same")


async def run(
    folder: Path, settings: Settings, limit: int | None = None, reader: HandwritingReader | None = None
) -> list[PageResult]:
    truth = json.loads((folder / "truth.json").read_text(encoding="utf-8"))
    reader = reader or build_reader(settings)
    can_read = not isinstance(reader.provider, FakeProvider)
    results: list[PageResult] = []
    for page in truth["pages"][:limit]:
        data = (folder / page["file"]).read_bytes()
        processed = process_image(data)
        expected_cover = page.get("cover")
        qr_ok = None
        if expected_cover:
            qr_ok = bool(processed.cover and processed.cover.get("roll_no") == page["roll_no"])
        res = PageResult(
            page["file"],
            page.get("severity", "real"),
            processed.quality.usable,
            processed.quality.problems,
            qr_ok,
        )
        if not can_read:
            res.note = "No vision model configured (AI_PROVIDER=fake): reading skipped."
        elif not processed.quality.usable:
            res.note = "Page rejected by the quality check, as the app would."
        else:
            numbers = [int(n) for n in page["answers"]] or [1]
            response = await reader.read_page(
                ReadPageRequest(
                    page_id=page["file"], image_b64=processed.cleaned_b64, question_numbers=numbers
                )
            )
            got: dict[str, str] = defaultdict(str)
            for ans in response.answers:
                key = str(ans.question_number if ans.question_number is not None else numbers[0])
                got[key] = (got[key] + "\n" + ans.text).strip()
                res.uncertain_spans += len(ans.uncertain)
            res.reading = dict(got)
            ref = " ".join(page["answers"][k] for k in sorted(page["answers"]))
            hyp = " ".join(got.get(k, "") for k in sorted(page["answers"]))
            res.cer = round(character_error_rate(ref, hyp), 4)
            res.wer = round(word_error_rate(ref, hyp), 4)
            res.needs_check = response.needs_check
        results.append(res)
    return results


def summarise(results: list[PageResult]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for sev in sorted({r.severity for r in results}):
        rs = [r for r in results if r.severity == sev]
        read = [r for r in rs if r.cer is not None]
        covers = [r for r in rs if r.qr_ok is not None]
        out[sev] = {
            "pages": len(rs),
            "usable": sum(r.usable for r in rs),
            "qr_found": f"{sum(bool(r.qr_ok) for r in covers)}/{len(covers)}",
            "mean_cer": round(statistics.mean(r.cer for r in read), 4) if read else None,
            "mean_wer": round(statistics.mean(r.wer for r in read), 4) if read else None,
            "sent_to_teacher": sum(bool(r.needs_check) for r in read),
        }
    return out


def image_b64(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode()


def to_markdown(summary: dict[str, Any], results: list[PageResult], provider: str, model: str) -> str:
    lines = ["# Reading (OCR) evaluation", "", f"Provider: `{provider}` · model: `{model}`", ""]
    lines += [
        "| Photo quality | Pages | Passed quality check | Cover QR read | Mean CER | Mean WER "
        "| Sent to teacher |",
        "|---|---|---|---|---|---|---|",
    ]
    for sev, s in summary.items():
        cer = "–" if s["mean_cer"] is None else f"{s['mean_cer']:.1%}"
        wer = "–" if s["mean_wer"] is None else f"{s['mean_wer']:.1%}"
        row = [sev, s["pages"], s["usable"], s["qr_found"], cer, wer, s["sent_to_teacher"]]
        lines.append("| " + " | ".join(str(v) for v in row) + " |")
    lines += [
        "",
        "CER/WER: character/word error rate against the true text (lower is better).",
        "",
        "## Pages",
        "",
    ]
    for r in results:
        detail = r.note or f"CER {r.cer:.1%}, WER {r.wer:.1%}, {r.uncertain_spans} uncertain spans"
        problems = f" (problems: {', '.join(r.problems)})" if r.problems else ""
        lines.append(f"- `{r.file}`: {'usable' if r.usable else 'rejected'}{problems}; {detail}")
    return "\n".join(lines) + "\n"
