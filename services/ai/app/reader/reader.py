"""Handwriting reader (Module 3): a vision model transcribes each page, twice.

The page is read by the main model and then independently by a second reader (another provider,
or the main model again with a different instruction). The reads are compared word by word;
disagreements, doubtful words, illegible parts and diagrams are flagged for the teacher's
transcription check. Nothing is ever guessed silently.
"""

from __future__ import annotations

import asyncio

from pydantic import BaseModel, Field, ValidationError

from ..image.codec import b64_to_bytes, decode_image, encode_jpeg
from ..prompts import load_prompt
from ..providers import LLMProvider, LLMRequest, ProviderError, QuotaExceeded, parse_json_object
from .merge import merge_answer
from .schemas import PageAnswer, PageIdentity, RawRead, ReadPageRequest, ReadPageResponse

SECOND_READ_NOTE = (
    "This is an independent second reading used to check the first. Read slowly, line by line, "
    "and copy exactly what is written, even where it looks wrong."
)


class _ModelAnswer(BaseModel):
    question_number: int | None = None
    text: str = ""
    has_diagram: bool = False


class _ModelPage(BaseModel):
    page_kind: str | None = None
    roll_number: str | None = None
    student_name: str | None = None
    extra_sheets: int | str | None = None
    answers: list[_ModelAnswer] = Field(default_factory=list)


_KINDS = {"cover", "extra_sheet", "continuation", "blank"}


def _clean_field(value: object) -> str | None:
    text = str(value).strip() if value is not None else ""
    return None if text.lower() in ("", "null", "none", "n/a", "-", "unknown") else text


def _sheet_count(value: object) -> int | None:
    text = _clean_field(value)
    if text is None:
        return None
    digits = "".join(ch for ch in text if ch.isdigit())
    return int(digits) if digits and len(digits) <= 2 else None


def page_identity(first: _ModelPage, second: _ModelPage | None) -> PageIdentity:
    """Combine what the two readers saw about whose page this is."""
    kind_a = (first.page_kind or "").strip().lower()
    kind = kind_a if kind_a in _KINDS else "unknown"
    rolls: list[str] = []
    for page in (first, second):
        roll = _clean_field(page.roll_number) if page else None
        if roll and roll.replace(" ", "") not in [r.replace(" ", "") for r in rolls]:
            rolls.append(roll)
    uncertain = len(rolls) > 1
    if second is not None:
        kind_b = (second.page_kind or "").strip().lower()
        if kind_b in _KINDS and kind in _KINDS and (kind_b == "cover") != (kind == "cover"):
            uncertain = True
        if kind == "unknown" and kind_b in _KINDS:
            kind = kind_b
    return PageIdentity(
        page_kind=kind,  # type: ignore[arg-type]
        roll_candidates=rolls,
        student_name=_clean_field(first.student_name)
        or (_clean_field(second.student_name) if second else None),
        extra_sheets=_sheet_count(first.extra_sheets)
        if _sheet_count(first.extra_sheets) is not None
        else (_sheet_count(second.extra_sheets) if second else None),
        uncertain=uncertain,
    )


class HandwritingReader:
    def __init__(self, provider: LLMProvider, second: LLMProvider | None, same_model_second: bool) -> None:
        self.provider = provider
        self.second = second
        self.same_model_second = same_model_second
        self.prompt = load_prompt("read_page")

    async def _read(
        self, provider: LLMProvider, req: ReadPageRequest, image: bytes, second_pass: bool
    ) -> tuple[_ModelPage | None, RawRead]:
        system, user = self.prompt.render(
            question_numbers=", ".join(str(q) for q in req.question_numbers),
            attempt_note=SECOND_READ_NOTE if second_pass else "",
        )
        request = LLMRequest(
            system=system,
            user=user,
            task="read_page",
            context={"question_numbers": req.question_numbers, "second": second_pass},
            temperature=0.2 if second_pass and self.same_model_second else 0.0,
            images=((image, "image/jpeg"),),
        )
        raw: str | None = None
        error = ""
        for _ in range(2):
            try:
                raw = await provider.generate_json(request)
                page = _ModelPage.model_validate(parse_json_object(raw))
            except QuotaExceeded:
                raise  # postpone: a limit is not an unreadable page
            except (ProviderError, ValueError, ValidationError) as exc:
                error = str(exc)
                continue
            return page, RawRead(provider=provider.name, model=provider.model, valid=True, output=raw)
        return None, RawRead(
            provider=provider.name, model=provider.model, valid=False, output=raw, error=error
        )

    async def read_page(self, req: ReadPageRequest) -> ReadPageResponse:
        # Send a compact JPEG of the (already cleaned) page.
        image = encode_jpeg(decode_image(b64_to_bytes(req.image_b64)), quality=88)
        second_provider = (
            self.second if self.second is not None else (self.provider if self.same_model_second else None)
        )

        jobs = [self._read(self.provider, req, image, second_pass=False)]
        if second_provider is not None:
            jobs.append(self._read(second_provider, req, image, second_pass=True))
        results = await asyncio.gather(*jobs)
        first, first_raw = results[0]
        second, second_raw = results[1] if len(results) > 1 else (None, None)
        reads = [first_raw] + ([second_raw] if second_raw else [])
        second_name = f"{second_provider.name}:{second_provider.model}" if second_provider else None

        if first is None and second is not None:  # fall back to the second read, flagged
            first, second = second, None
        if first is None or self.provider.name == "fake":
            fake = self.provider.name == "fake"
            return ReadPageResponse(
                page_id=req.page_id,
                roll_number=None,
                answers=[],
                needs_check=True,
                reads=reads,
                provider=self.provider.name,
                model=self.provider.model,
                second_reader=second_name,
                prompt_version=self.prompt.id,
                message=(
                    "No AI model is configured, so handwriting cannot be read yet. Type the "
                    "answers in the transcription check, or set AI_PROVIDER in .env."
                )
                if fake
                else "The page could not be read automatically. Type the answers in the transcription check.",
            )

        valid_numbers = set(req.question_numbers)
        second_by_q = {a.question_number: a.text for a in second.answers} if second else {}
        answers: list[PageAnswer] = []
        for ans in first.answers:
            q = ans.question_number if ans.question_number in valid_numbers else None
            if ans.question_number is not None and q is None and not ans.text.strip():
                continue
            other = second_by_q.get(ans.question_number) if second else None
            merged = merge_answer(q, ans.text, other if second else None, ans.has_diagram)
            if second is not None and ans.question_number not in second_by_q:
                merged.needs_check = True  # only one reader found this answer
            answers.append(merged)

        roll = first.roll_number if first.roll_number not in (None, "", "null") else None
        if second and second.roll_number and roll and second.roll_number.strip() != roll.strip():
            roll = None  # readers disagree on the roll number: let the teacher assign the script
        return ReadPageResponse(
            page_id=req.page_id,
            roll_number=roll,
            identity=page_identity(first, second),
            answers=answers,
            needs_check=any(a.needs_check for a in answers) or not answers or second is None,
            reads=reads,
            provider=self.provider.name,
            model=self.provider.model,
            second_reader=second_name,
            prompt_version=self.prompt.id,
        )
