import { Router, type Request } from "express";
import { Types } from "mongoose";
import { z } from "zod";

import { HttpError, idParam, notFound, parseBody } from "../../lib/http.js";
import { currentUser } from "../../middleware/auth.js";
import { aiClient, type AiGradeResult } from "../../services/aiClient.js";
import { audit } from "../audit/audit.js";
import { loadOwnedQuestion } from "../exams/access.js";
import { ExamModel } from "../exams/exam.model.js";
import { RubricModel, toAiRubric } from "../rubrics/rubric.model.js";
import { GradeModel, type GradeDoc } from "./grade.model.js";

const gradeSchema = z.object({
  studentLabel: z.string().trim().min(1).max(120),
  transcript: z.string().max(20000),
});

const overrideSchema = z.object({
  pointId: z.string().min(1),
  marks: z
    .number()
    .min(0)
    .refine((m) => Number.isInteger(m * 2), "Marks must be in steps of 0.5"),
  reason: z.string().trim().max(1000).optional(),
});

/** Marks per point after the teacher's overrides (the latest override for a point wins). */
export function effectiveMarks(grade: Pick<GradeDoc, "aiResult" | "overrides">): Record<string, number> {
  const result = grade.aiResult as AiGradeResult;
  const marks: Record<string, number> = {};
  for (const point of result.points) marks[point.point_id] = point.marks;
  for (const o of grade.overrides) marks[o.pointId] = o.teacherMarks;
  return marks;
}

async function loadOwnedGrade(req: Request): Promise<GradeDoc> {
  const user = currentUser(req);
  const grade = await GradeModel.findById(idParam(req, "gradeId"));
  if (!grade || (!grade.teacherId.equals(user.id) && user.role !== "admin")) throw notFound("Grade");
  return grade;
}

/** Routes under /api/questions/:questionId/grades */
export const questionGradesRouter = Router();

questionGradesRouter.post("/:questionId/grades", async (req, res) => {
  const { question, exam } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const body = parseBody(gradeSchema, req);
  const rubric = await RubricModel.findOne({ questionId: question._id }).sort({ version: -1 });
  if (!rubric?.locked) {
    throw new HttpError(409, "Lock the rubric before grading, so every answer is marked against the same standard");
  }

  const gradeId = new Types.ObjectId();
  const result = await aiClient.grade({
    answer_id: gradeId.toString(),
    question: question.text,
    rubric: toAiRubric(rubric, question.number),
    transcript: body.transcript,
  });
  if (result.rubric_hash !== rubric.hash) {
    throw new HttpError(500, "Rubric hash mismatch between the API and the AI service; grade not saved");
  }

  const user = currentUser(req);
  const grade = await GradeModel.create({
    _id: gradeId,
    examId: exam._id,
    questionId: question._id,
    teacherId: user.id,
    studentLabel: body.studentLabel,
    transcript: body.transcript,
    rubricId: rubric._id,
    rubricVersion: rubric.version,
    rubricHash: rubric.hash,
    aiResult: result,
    aiTotal: result.total,
    maxMarks: result.max_marks,
    needsReview: result.needs_review,
  });
  if (exam.status === "rubric_locked") await ExamModel.updateOne({ _id: exam._id }, { status: "grading" });
  await audit(user.id, "grade.ai", "Grade", grade._id, {
    total: result.total,
    needsReview: result.needs_review,
    provider: result.provider,
    model: result.model,
    promptVersion: result.prompt_version,
  });
  res.status(201).json({ grade });
});

questionGradesRouter.get("/:questionId/grades", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const grades = await GradeModel.find({ questionId: question._id })
    .sort({ needsReview: -1, createdAt: 1 })
    .select("-aiResult.passes");
  res.json({ grades });
});

/** Routes under /api/grades */
export const gradesRouter = Router();

gradesRouter.get("/:gradeId", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  res.json({ grade, effectiveMarks: effectiveMarks(grade) });
});

gradesRouter.post("/:gradeId/overrides", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  if (grade.status === "approved") throw new HttpError(409, "This grade is already approved");
  const body = parseBody(overrideSchema, req);
  const point = (grade.aiResult as AiGradeResult).points.find((p) => p.point_id === body.pointId);
  if (!point) throw new HttpError(400, `Unknown rubric point '${body.pointId}'`);
  if (body.marks > point.max_marks) {
    throw new HttpError(400, `Marks cannot exceed ${point.max_marks} for this point`);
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
  await audit(user.id, "grade.override", "Grade", grade._id, {
    pointId: body.pointId,
    aiMarks: point.marks,
    before,
    after: body.marks,
    reason: body.reason ?? null,
  });
  res.json({ grade, effectiveMarks: effectiveMarks(grade) });
});

gradesRouter.post("/:gradeId/approve", async (req, res) => {
  const grade = await loadOwnedGrade(req);
  if (grade.status === "approved") throw new HttpError(409, "This grade is already approved");
  const user = currentUser(req);
  const finalTotal = Object.values(effectiveMarks(grade)).reduce((sum, m) => sum + m, 0);
  grade.set({ status: "approved", finalTotal, approvedBy: user.id, approvedAt: new Date() });
  await grade.save();
  await audit(user.id, "grade.approve", "Grade", grade._id, {
    aiTotal: grade.aiTotal,
    finalTotal,
    overrides: grade.overrides.length,
  });
  res.json({ grade });
});
