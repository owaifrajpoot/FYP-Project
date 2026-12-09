import { Router, type Request } from "express";
import { z } from "zod";

import { HttpError, idParam, notFound, parseBody } from "../../lib/http.js";
import { currentUser } from "../../middleware/auth.js";
import type { AiGradeResult } from "../../services/aiClient.js";
import { audit } from "../audit/audit.js";
import { loadOwnedExam } from "../exams/access.js";
import { refreshScript } from "../pipeline/processors.js";
import { AnswerModel, ScriptModel } from "../scripts/script.models.js";
import { GradeModel, type GradeDoc } from "./grade.model.js";
import { effectiveMarks } from "./marks.js";

export { effectiveMarks } from "./marks.js";

const overrideSchema = z.object({
  pointId: z.string().min(1),
  marks: z
    .number()
    .min(0)
    .refine((m) => Number.isInteger(m * 2), "Marks must be in steps of 0.5"),
  reason: z.string().trim().max(1000).optional(),
});

async function loadOwnedGrade(req: Request): Promise<GradeDoc> {
  const grade = await GradeModel.findById(idParam(req, "gradeId"));
  if (!grade) throw notFound("Grade");
  await loadOwnedExam(req, grade.examId).catch(() => {
    throw notFound("Grade");
  });
  return grade;
}

/** Routes under /api/grades */
export const gradesRouter = Router();

gradesRouter.get("/:gradeId", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  res.json({ grade, effectiveMarks: effectiveMarks(grade) });
});

gradesRouter.post("/:gradeId/overrides", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  if (grade.status !== "ai_graded") throw new HttpError(409, "Reopen the approved script to change marks");
  const body = parseBody(overrideSchema, req);
  const point = (grade.aiResult as AiGradeResult).points.find((p) => p.point_id === body.pointId);
  if (!point) throw new HttpError(400, `Unknown rubric point '${body.pointId}'`);
  if (body.marks > point.max_marks) {
    throw new HttpError(400, `Marks cannot be more than ${point.max_marks} for this point`);
  }
  const user = currentUser(req);
  const before = effectiveMarks(grade)[body.pointId];
  grade.overrides.push({
    pointId: body.pointId,
    aiMarks: point.marks,
    teacherMarks: body.marks,
    reason: body.reason,
    by: user.id,
    at: new Date(),
  });
  await grade.save();
  await refreshScript(grade.scriptId);
  await audit(
    user.id,
    "grade.override",
    "Grade",
    grade._id,
    { pointId: body.pointId, aiMarks: point.marks, before, after: body.marks, reason: body.reason ?? null },
    grade.examId,
  );
  res.json({ grade, effectiveMarks: effectiveMarks(grade) });
});

/**
 * Marking the same answer again moved the marks a lot: the teacher decides which result stands.
 * Both AI results stay stored; only which one counts changes.
 */
gradesRouter.post("/:gradeId/regrade-check", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  const check = grade.regradeCheck;
  if (!check || check.resolution !== "open") throw new HttpError(409, "There is nothing to decide for this answer");
  const script = await ScriptModel.findById(grade.scriptId);
  if (script?.status === "approved") throw new HttpError(409, "Reopen the approved script first");
  const { keep } = parseBody(z.object({ keep: z.enum(["new", "previous"]) }), req);
  const user = currentUser(req);
  if (keep === "previous") {
    const previous = await GradeModel.findById(check.previousGradeId);
    if (!previous) throw notFound("Previous result");
    previous.status = "ai_graded";
    await previous.save();
    grade.status = "superseded";
    await AnswerModel.updateOne({ _id: grade.answerId }, { gradeId: previous._id });
  }
  grade.set("regradeCheck.resolution", keep === "new" ? "kept_new" : "restored_previous");
  grade.set("regradeCheck.resolvedBy", user.id);
  await grade.save();
  await refreshScript(grade.scriptId);
  await audit(
    user.id,
    "grade.regrade_decision",
    "Grade",
    grade._id,
    { keep, previousTotal: check.previousTotal, newTotal: check.newTotal },
    grade.examId,
  );
  res.json({ ok: true });
});
