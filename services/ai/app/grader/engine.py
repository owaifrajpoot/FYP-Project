"""Grading engine (Module 5): the "AI brain".

One answer is marked against a locked rubric like this:

1. Several independent passes (default 3). Each pass judges every rubric point separately and
   quotes the student's words as evidence. The rubric order is shuffled per pass, with a fixed
   seed so results are reproducible, to cancel position bias.
2. Each pass is validated against hard rules; broken output is retried once.
3. Passes are combined per point: median marks, agreement between passes, self-confidence.
4. Cross-checks: quoted evidence must exist in the transcript, numeric answers are checked in
   code, prompt-injection attempts are flagged, and an optional second model reviews uncertain
   points.
5. Every problem becomes a named flag. Anything uncertain goes to the teacher for review.
"""

from __future__ import annotations

import asyncio
import json
import math
import random
import statistics
import time
from collections import Counter

from pydantic import ValidationError

from ..checks import check_numeric, detect_injection, fence_student_text, verify_evidence
from ..checks.similarity import cosine
from ..config import Settings
from ..prompts import load_prompt
from ..providers import (
    EmbeddingProvider,
    LLMProvider,
    LLMRequest,
    ProviderError,
    QuotaExceeded,
    parse_json_object,
)
from ..rubric.schemas import PointType, Rubric, RubricPoint
from ..rubric.validation import rubric_hash
from .schemas import (
    CalibrationExample,
    Flag,
    FlagCode,
    GradeRequest,
    GradeResult,
    JudgeVerdict,
    PassResult,
    PointResult,
    PointVerdict,
    Status,
)

EPS = 1e-6
MAX_ATTEMPTS_PER_PASS = 2
UNVERIFIED_EVIDENCE_CONFIDENCE_CAP = 0.4


def round_half(x: float) -> float:
    """Round to the nearest 0.5, with halves rounded up (not banker's rounding)."""
    return math.floor(x * 2 + 0.5) / 2


# ---------------------------------------------------------------- prompt building


def _point_payload(point: RubricPoint) -> dict:
    data = {
        "id": point.id,
        "description": point.description,
        "type": point.type.value,
        "marks": point.marks,
        "allow_partial": point.allow_partial,
        "acceptable_variants": point.acceptable_variants,
        "misconceptions": point.misconceptions,
    }
    if point.type == PointType.NUMERIC:
        data.update(expected_value=point.expected_value, tolerance=point.tolerance, unit=point.unit)
    return data


def _calibration_text(examples: list[CalibrationExample]) -> str:
    if not examples:
        return ""
    lines = [
        "",
        "Reference answers already marked by the teacher. Use them to understand the "
        "teacher's standard; do not copy their marks to this student.",
    ]
    for i, ex in enumerate(examples, start=1):
        lines.append(f'<reference_answer index="{i}">\n{fence_student_text(ex.answer)}\n</reference_answer>')
        lines.append(f"Teacher's marks: {json.dumps(ex.teacher_marks)}")
        if ex.comment:
            lines.append(f"Teacher's comment: {ex.comment}")
    return "\n".join(lines)


def pass_order(answer_id: str, r_hash: str, pass_index: int, ids: list[str]) -> list[str]:
    """Rubric point order for one pass: original order first, then seeded shuffles."""
    order = list(ids)
    if pass_index > 0 and len(order) > 1:
        random.Random(f"{answer_id}:{r_hash}:{pass_index}").shuffle(order)
    return order


# ---------------------------------------------------------------- validation of one pass


def rule_problem(v: PointVerdict, p: RubricPoint) -> str | None:
    """Hard rules every verdict must follow. Returns a description of the first broken rule."""
    if v.marks > p.marks + EPS:
        return f"marks {v.marks:g} above maximum {p.marks:g}"
    if abs(v.marks * 2 - round(v.marks * 2)) > EPS:
        return "marks not in steps of 0.5"
    if v.status in (Status.MISSING, Status.CONTRADICTED) and v.marks > EPS:
        return f"status '{v.status}' must have 0 marks"
    if v.status == Status.COVERED and abs(v.marks - p.marks) > EPS:
        return "status 'covered' must have full marks"
    if v.status == Status.PARTIAL:
        if not p.allow_partial:
            return "partial marks are not allowed for this point"
        if not (EPS < v.marks < p.marks - EPS):
            return "partial marks must be between 0 and full marks"
    if v.marks > EPS and not (v.evidence and v.evidence.strip()):
        return "evidence is required when marks are awarded"
    return None


def parse_pass(raw: str, rubric: Rubric) -> tuple[dict[str, PointVerdict], list[str], list[str]]:
    """Parse one pass. Returns (valid verdicts by point id, rule violations, point ids missing)."""
    data = parse_json_object(raw)
    items = data.get("verdicts")
    if not isinstance(items, list):
        raise ValueError("output has no 'verdicts' list")
    points = {p.id: p for p in rubric.points}
    verdicts: dict[str, PointVerdict] = {}
    violations: list[str] = []
    answered: set[str] = set()
    for item in items:
        try:
            v = PointVerdict.model_validate(item)
        except ValidationError as exc:
            violations.append(f"malformed verdict: {exc.errors()[0]['msg']}")
            continue
        point = points.get(v.point_id)
        if point is None:
            violations.append(f"verdict for unknown point '{v.point_id}'")
            continue
        if v.point_id in answered:
            violations.append(f"{v.point_id}: duplicate verdict")
            continue
        answered.add(v.point_id)
        problem = rule_problem(v, point)
        if problem:
            violations.append(f"{v.point_id}: {problem}")
            continue
        verdicts[v.point_id] = v
    missing = [pid for pid in points if pid not in answered]
    return verdicts, violations, missing


# ---------------------------------------------------------------- the engine


class GradingEngine:
    def __init__(
        self,
        provider: LLMProvider,
        settings: Settings,
        judge: LLMProvider | None = None,
        embedder: EmbeddingProvider | None = None,
    ) -> None:
        self.provider = provider
        self.judge = judge
        self.embedder = embedder
        self.settings = settings
        self.prompt = load_prompt("grade_points")
        self.judge_prompt = load_prompt("judge_point")

    async def grade(self, req: GradeRequest) -> GradeResult:
        r_hash = rubric_hash(req.rubric)
        n_passes = req.passes or self.settings.grading_passes
        answer_flags: list[Flag] = []

        if not req.transcript.strip():
            return self._empty_answer(req, r_hash)

        if detect_injection(req.transcript):
            answer_flags.append(
                Flag(
                    code=FlagCode.INJECTION_SUSPECTED,
                    message="The answer contains text addressed to the examiner or asking for marks. "
                    "It is never marked automatically: read it and confirm the marks yourself.",
                )
            )

        ids = [p.id for p in req.rubric.points]
        passes = await asyncio.gather(
            *[self._run_pass(req, i, pass_order(req.answer_id, r_hash, i, ids)) for i in range(n_passes)]
        )
        if not any(p.valid for p in passes):
            answer_flags.append(
                Flag(code=FlagCode.INVALID_OUTPUT, message="No grading pass produced usable output.")
            )

        points = [self._combine_point(req, point, passes) for point in req.rubric.points]
        if self.embedder is not None:
            await self._meaning_check(req, points)
        if self.judge is not None:
            await self._apply_judge(req, points, req.review_threshold)

        threshold = req.review_threshold or self.settings.review_threshold
        for pr in points:
            if pr.confidence < threshold and not any(f.code == FlagCode.LOW_CONFIDENCE for f in pr.flags):
                pr.flags.append(
                    Flag(
                        code=FlagCode.LOW_CONFIDENCE,
                        message=f"Confidence {pr.confidence:.2f} is below {threshold:.2f}.",
                    )
                )

        confidence = min((p.confidence for p in points), default=0.0)
        needs_review = (
            confidence < threshold
            or any(f.needs_review for f in answer_flags)
            or any(f.needs_review for p in points for f in p.flags)
        )
        return GradeResult(
            answer_id=req.answer_id,
            total=sum(p.marks for p in points),
            max_marks=req.rubric.max_marks,
            confidence=round(confidence, 4),
            needs_review=needs_review,
            flags=answer_flags,
            points=points,
            passes=list(passes),
            provider=self.provider.name,
            model=self.provider.model,
            judge_provider=self.judge.name if self.judge else None,
            prompt_version=self.prompt.id,
            rubric_hash=r_hash,
        )

    # ------------------------------------------------------------ one pass

    async def _run_pass(self, req: GradeRequest, index: int, order: list[str]) -> PassResult:
        by_id = {p.id: p for p in req.rubric.points}
        ordered = [by_id[pid] for pid in order]
        system, user = self.prompt.render(
            question=req.question,
            points_json=json.dumps([_point_payload(p) for p in ordered], indent=2),
            calibration=_calibration_text(req.calibration),
            transcript=fence_student_text(req.transcript),
        )
        request = LLMRequest(
            system=system,
            user=user,
            task="grade_points",
            context={
                "points": [_point_payload(p) for p in ordered],
                "transcript": req.transcript,
                "pass_index": index,
            },
        )
        started = time.perf_counter()
        raw: str | None = None
        error: str | None = None
        result: tuple[dict[str, PointVerdict], list[str], list[str]] | None = None
        attempt = 0
        for attempt in range(1, MAX_ATTEMPTS_PER_PASS + 1):
            try:
                raw = await self.provider.generate_json(request)
                result = parse_pass(raw, req.rubric)
            except QuotaExceeded:
                raise  # postpone the whole answer; never mark with missing passes
            except (ProviderError, ValueError) as exc:
                error, result = str(exc), None
                continue
            if result[2] and attempt < MAX_ATTEMPTS_PER_PASS:
                error = f"missing verdicts for {', '.join(result[2])}"
                continue
            break
        duration = int((time.perf_counter() - started) * 1000)
        if result is None:
            return PassResult(
                pass_index=index,
                point_order=order,
                valid=False,
                error=error,
                attempts=attempt,
                duration_ms=duration,
                raw_output=raw,
            )
        verdicts, violations, missing = result
        violations += [f"{pid}: no verdict returned" for pid in missing]
        return PassResult(
            pass_index=index,
            point_order=order,
            valid=bool(verdicts),
            verdicts=[verdicts[pid] for pid in order if pid in verdicts],
            rule_violations=violations,
            error=None if verdicts else "no valid verdicts",
            attempts=attempt,
            duration_ms=duration,
            raw_output=raw,
        )

    # ------------------------------------------------------------ combining passes

    def _combine_point(self, req: GradeRequest, point: RubricPoint, passes: list[PassResult]) -> PointResult:
        settings = self.settings
        full = point.marks
        verdicts = [v for p in passes if p.valid for v in p.verdicts if v.point_id == point.id]
        flags: list[Flag] = []
        violations = [msg for p in passes for msg in p.rule_violations if msg.startswith(f"{point.id}:")]
        if violations:
            flags.append(
                Flag(code=FlagCode.RULE_VIOLATION, needs_review=not verdicts, message="; ".join(violations))
            )

        if not verdicts:
            flags.append(
                Flag(code=FlagCode.INVALID_OUTPUT, message="No pass produced a valid verdict for this point.")
            )
            return PointResult(
                point_id=point.id,
                max_marks=full,
                marks=0.0,
                status=Status.MISSING,
                evidence=None,
                evidence_verified=False,
                evidence_score=0.0,
                reason="Not graded: the AI output for this point was invalid.",
                confidence=0.0,
                agreement=0.0,
                pass_marks=[],
                flags=flags,
            )

        pass_marks = [v.marks for v in verdicts]
        marks = min(full, max(0.0, round_half(statistics.median(pass_marks))))
        if not point.allow_partial and EPS < marks < full - EPS:
            got_full = sum(1 for m in pass_marks if abs(m - full) < EPS)
            marks = full if got_full > len(pass_marks) / 2 else 0.0

        if marks >= full - EPS:
            status = Status.COVERED
        elif marks <= EPS:
            zero = Counter(v.status for v in verdicts if v.marks <= EPS)
            status = (
                Status.CONTRADICTED if zero[Status.CONTRADICTED] > zero[Status.MISSING] else Status.MISSING
            )
        else:
            status = Status.PARTIAL

        rep = min(verdicts, key=lambda v: abs(v.marks - marks))
        spread = max(pass_marks) - min(pass_marks)
        agreement = 1.0 - spread / full if len(pass_marks) > 1 else 1.0
        self_conf = statistics.fmean(v.confidence for v in verdicts)
        if len(verdicts) < len(passes):
            agreement *= len(verdicts) / len(passes)
        if spread > EPS:
            flags.append(
                Flag(
                    code=FlagCode.PASS_DISAGREEMENT,
                    needs_review=spread > 0.5 + EPS,
                    message=f"Passes gave {', '.join(f'{m:g}' for m in pass_marks)} marks.",
                )
            )

        evidence, verified, score = rep.evidence, False, 0.0
        if marks > EPS:
            candidates = [rep] + [v for v in verdicts if v is not rep and v.marks > EPS]
            for cand in candidates:
                check = verify_evidence(cand.evidence, req.transcript, settings.evidence_match_threshold)
                if check.score > score:
                    evidence, score = cand.evidence, check.score
                if check.found:
                    evidence, verified, score = cand.evidence, True, check.score
                    break
            if not verified:
                flags.append(
                    Flag(
                        code=FlagCode.EVIDENCE_NOT_FOUND,
                        message="The quoted evidence does not appear in the student's answer.",
                    )
                )
        confidence = min(agreement, self_conf)
        if marks > EPS and not verified:
            confidence = min(confidence, UNVERIFIED_EVIDENCE_CONFIDENCE_CAP)

        reason = rep.reason
        if point.type == PointType.NUMERIC and point.expected_value is not None:
            num = check_numeric(req.transcript, point.expected_value, point.tolerance, point.unit)
            code_marks = full if num.matched else 0.0
            if abs(code_marks - marks) > EPS:
                flags.append(
                    Flag(
                        code=FlagCode.NUMERIC_OVERRIDE,
                        message=f"The model gave {marks:g}; the numeric check gives {code_marks:g} "
                        f"(expected {point.expected_value:g}).",
                    )
                )
            marks = code_marks
            status = Status.COVERED if num.matched else Status.MISSING
            if num.matched:
                evidence, verified, score = num.snippet, True, 100.0
                reason = f"Final value {num.value:g} matches the expected value."
            else:
                reason = f"No value matching {point.expected_value:g} was found."
            if num.matched and not num.unit_ok:
                flags.append(
                    Flag(
                        code=FlagCode.UNIT_MISSING,
                        message=f"The value is correct but the unit '{point.unit}' was not found next to it.",
                    )
                )

        return PointResult(
            point_id=point.id,
            max_marks=full,
            marks=marks,
            status=status,
            evidence=evidence,
            evidence_verified=verified,
            evidence_score=round(score, 1),
            reason=reason,
            confidence=round(confidence, 4),
            agreement=round(agreement, 4),
            pass_marks=pass_marks,
            flags=flags,
        )

    # ------------------------------------------------------------ second-model judge

    async def _meaning_check(self, req: GradeRequest, points: list[PointResult]) -> None:
        """Check 5: awarded evidence should be semantically close to its rubric point."""
        assert self.embedder is not None
        by_id = {p.id: p for p in req.rubric.points}
        targets = [
            pr
            for pr in points
            if pr.marks > EPS and pr.evidence and by_id[pr.point_id].type != PointType.NUMERIC
        ]
        if not targets:
            return
        texts: list[str] = []
        for pr in targets:
            point = by_id[pr.point_id]
            texts += [" ".join([point.description, *point.acceptable_variants]), pr.evidence or ""]
        try:
            vectors = await self.embedder.embed(texts)
        except QuotaExceeded:
            raise
        except ProviderError:
            return
        for i, pr in enumerate(targets):
            similarity = cosine(vectors[2 * i], vectors[2 * i + 1])
            if similarity < self.settings.meaning_min_similarity:
                pr.flags.append(
                    Flag(
                        code=FlagCode.MEANING_MISMATCH,
                        message=f"The quoted evidence seems unrelated to this point "
                        f"(similarity {similarity:.2f}).",
                    )
                )
                pr.confidence = min(pr.confidence, UNVERIFIED_EVIDENCE_CONFIDENCE_CAP)

    async def _apply_judge(
        self, req: GradeRequest, points: list[PointResult], threshold: float | None = None
    ) -> None:
        by_id = {p.id: p for p in req.rubric.points}
        limit = threshold or self.settings.review_threshold
        targets = [p for p in points if self.settings.judge_all_points or p.confidence < limit]
        verdicts = await asyncio.gather(*[self._judge_point(req, by_id[p.point_id], p) for p in targets])
        for pr, judged in zip(targets, verdicts, strict=True):
            pr.judge = judged
            if judged is None:
                continue
            differs = (
                judged.suggested_marks is not None and abs(judged.suggested_marks - pr.marks) > 0.5 + EPS
            )
            if not judged.agrees or differs:
                suggestion = (
                    f" and suggests {judged.suggested_marks:g}" if judged.suggested_marks is not None else ""
                )
                pr.flags.append(
                    Flag(
                        code=FlagCode.JUDGE_DISAGREES,
                        message=f"The second model disagrees{suggestion}: {judged.reason}",
                    )
                )

    async def _judge_point(
        self, req: GradeRequest, point: RubricPoint, pr: PointResult
    ) -> JudgeVerdict | None:
        assert self.judge is not None
        verdict = {"status": pr.status.value, "marks": pr.marks, "evidence": pr.evidence, "reason": pr.reason}
        system, user = self.judge_prompt.render(
            question=req.question,
            point_json=json.dumps(_point_payload(point), indent=2),
            transcript=fence_student_text(req.transcript),
            verdict_json=json.dumps(verdict, indent=2),
        )
        request = LLMRequest(
            system=system,
            user=user,
            task="judge_point",
            context={"point": _point_payload(point), "verdict": verdict, "transcript": req.transcript},
        )
        try:
            return JudgeVerdict.model_validate(parse_json_object(await self.judge.generate_json(request)))
        except QuotaExceeded:
            raise
        except (ProviderError, ValueError, ValidationError):
            return None

    # ------------------------------------------------------------ blank answers

    def _empty_answer(self, req: GradeRequest, r_hash: str) -> GradeResult:
        points = [
            PointResult(
                point_id=p.id,
                max_marks=p.marks,
                marks=0.0,
                status=Status.MISSING,
                evidence=None,
                evidence_verified=False,
                evidence_score=0.0,
                reason="No answer was written (or none could be read).",
                confidence=1.0,
                agreement=1.0,
                pass_marks=[],
            )
            for p in req.rubric.points
        ]
        return GradeResult(
            answer_id=req.answer_id,
            total=0.0,
            max_marks=req.rubric.max_marks,
            confidence=1.0,
            needs_review=True,
            flags=[
                Flag(
                    code=FlagCode.EMPTY_ANSWER,
                    message="The transcript is empty. Confirm the student wrote nothing and "
                    "that the page was read correctly.",
                )
            ],
            points=points,
            passes=[],
            provider=self.provider.name,
            model=self.provider.model,
            judge_provider=self.judge.name if self.judge else None,
            prompt_version=self.prompt.id,
            rubric_hash=r_hash,
        )
