import { Router } from "express";
import { z } from "zod";

import { HttpError, idParam, parseBody } from "../../lib/http.js";
import { currentUser } from "../../middleware/auth.js";
import { aiClient } from "../../services/aiClient.js";
import { audit } from "../audit/audit.js";
import { loadOwnedQuestion } from "../exams/access.js";
import { queueGrade, refreshExamStatus } from "../pipeline/processors.js";
import { AnswerModel } from "../scripts/script.models.js";
import { RubricModel, toAiRubric, type RubricDoc } from "./rubric.model.js";

const pointSchema = z.object({
  id: z.string().trim().min(1).max(40),
  description: z.string().trim().min(3).max(1000),
  type: z.enum(["required", "any_valid_example", "reasonable_argument", "numeric"]),
  marks: z
    .number()
    .positive()
    .max(100)
    .refine((m) => Number.isInteger(m * 2), "Marks must be in steps of 0.5"),
  allow_partial: z.boolean().default(true),
  acceptable_variants: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  misconceptions: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  expected_value: z.number().nullable().default(null),
  tolerance: z.number().min(0).nullable().default(null),
  unit: z.string().trim().max(40).nullable().default(null),
});

const saveSchema = z.object({ points: z.array(pointSchema).min(1).max(30) });

async function latestRubric(questionId: unknown): Promise<RubricDoc | null> {
  return RubricModel.findOne({ questionId }).sort({ version: -1 });
}

/** The editable version: the latest one if unlocked, otherwise a new version after it. */
async function editableRubric(questionId: unknown, maxMarks: number): Promise<RubricDoc> {
  const latest = await latestRubric(questionId);
  if (latest && !latest.locked) return latest;
  return new RubricModel({
    questionId,
    version: (latest?.version ?? 0) + 1,
    maxMarks,
    points: latest?.points ?? [],
  });
}

export const rubricsRouter = Router();

rubricsRouter.get("/:questionId/rubric", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const versions = await RubricModel.find({ questionId: question._id })
    .sort({ version: -1 })
    .select("version locked lockedAt hash createdAt");
  res.json({ rubric: await latestRubric(question._id), versions });
});

rubricsRouter.post("/:questionId/rubric/draft", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const draft = await aiClient.draftRubric({
    question_id: `Q${question.number}`,
    question: question.text,
    model_answer: question.modelAnswer,
    max_marks: question.maxMarks,
  });
  const rubric = await editableRubric(question._id, question.maxMarks);
  rubric.set({
    maxMarks: question.maxMarks,
    points: draft.rubric.points,
    issues: draft.issues,
    draftedBy: { provider: draft.provider, model: draft.model, promptVersion: draft.prompt_version },
  });
  await rubric.save();
  await audit(currentUser(req).id, "rubric.draft", "Rubric", rubric._id, {
    version: rubric.version,
    provider: draft.provider,
  }, question.examId);
  res.status(201).json({ rubric, issues: draft.issues });
});

rubricsRouter.put("/:questionId/rubric", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const body = parseBody(saveSchema, req);
  const ids = body.points.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, "Point ids must be unique");

  const rubric = await editableRubric(question._id, question.maxMarks);
  rubric.set({ maxMarks: question.maxMarks, points: body.points });
  const check = await aiClient.validateRubric(toAiRubric(rubric, question.number));
  rubric.set({ issues: check.issues });
  await rubric.save();
  res.json({ rubric, issues: check.issues, valid: check.valid });
});

rubricsRouter.post("/:questionId/rubric/lock", async (req, res) => {
  const { question, exam } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const rubric = await latestRubric(question._id);
  if (!rubric) throw new HttpError(409, "There is no rubric to lock yet; draft or write one first");
  if (rubric.locked) throw new HttpError(409, `Version ${rubric.version} is already locked`);

  const check = await aiClient.validateRubric(toAiRubric(rubric, question.number));
  if (!check.valid) {
    rubric.set({ issues: check.issues });
    await rubric.save();
    throw new HttpError(422, "Fix the rubric's errors before locking it", { issues: check.issues });
  }
  const user = currentUser(req);
  rubric.set({ locked: true, lockedAt: new Date(), lockedBy: user.id, hash: check.hash, issues: check.issues });
  await rubric.save();
  await audit(user.id, "rubric.lock", "Rubric", rubric._id, { version: rubric.version, hash: check.hash }, exam._id);

  // Answers that were waiting for this rubric can be graded now.
  const waiting = await AnswerModel.find({ questionId: question._id, gradeStatus: "waiting_rubric" });
  for (const answer of waiting) await queueGrade(answer);
  await refreshExamStatus(exam._id);
  res.json({ rubric });
});
