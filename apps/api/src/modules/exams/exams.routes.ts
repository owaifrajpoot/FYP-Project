import { Router } from "express";
import { z } from "zod";

import { HttpError, idParam, parseBody } from "../../lib/http.js";
import { currentUser } from "../../middleware/auth.js";
import { audit } from "../audit/audit.js";
import { GradeModel } from "../grading/grade.model.js";
import { RubricModel } from "../rubrics/rubric.model.js";
import { loadOwnedExam, loadOwnedQuestion } from "./access.js";
import { ExamModel, QuestionModel } from "./exam.model.js";

const examSchema = z.object({
  title: z.string().trim().min(2).max(200),
  course: z.string().trim().max(200).optional(),
  date: z.coerce.date().optional(),
});

const questionSchema = z.object({
  number: z.number().int().min(1).max(100),
  text: z.string().trim().min(3).max(5000),
  modelAnswer: z.string().trim().min(3).max(20000),
  maxMarks: z
    .number()
    .min(0.5)
    .max(100)
    .refine((m) => Number.isInteger(m * 2), "Marks must be in steps of 0.5"),
});

export const examsRouter = Router();

examsRouter.get("/", async (req, res) => {
  const exams = await ExamModel.find({ teacherId: currentUser(req).id }).sort({ createdAt: -1 });
  res.json({ exams });
});

examsRouter.post("/", async (req, res) => {
  const body = parseBody(examSchema, req);
  const user = currentUser(req);
  const exam = await ExamModel.create({ ...body, teacherId: user.id });
  await audit(user.id, "exam.create", "Exam", exam._id, { title: exam.title });
  res.status(201).json({ exam });
});

examsRouter.get("/:examId", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const questions = await QuestionModel.find({ examId: exam._id }).sort({ number: 1 });
  const rubrics = await RubricModel.aggregate<{ _id: unknown; version: number; locked: boolean }>([
    { $match: { questionId: { $in: questions.map((q) => q._id) } } },
    { $sort: { version: -1 } },
    { $group: { _id: "$questionId", version: { $first: "$version" }, locked: { $first: "$locked" } } },
  ]);
  const rubricByQuestion = new Map(rubrics.map((r) => [String(r._id), r]));
  res.json({
    exam,
    questions: questions.map((q) => ({
      ...q.toObject(),
      rubric: rubricByQuestion.get(String(q._id)) ?? null,
    })),
  });
});

examsRouter.patch("/:examId", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const body = parseBody(examSchema.partial(), req);
  exam.set(body);
  await exam.save();
  res.json({ exam });
});

examsRouter.delete("/:examId", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  if (await GradeModel.exists({ examId: exam._id })) {
    throw new HttpError(409, "This exam already has graded answers and cannot be deleted");
  }
  const questionIds = (await QuestionModel.find({ examId: exam._id }, { _id: 1 })).map((q) => q._id);
  await RubricModel.deleteMany({ questionId: { $in: questionIds } });
  await QuestionModel.deleteMany({ examId: exam._id });
  await exam.deleteOne();
  await audit(currentUser(req).id, "exam.delete", "Exam", exam._id, { title: exam.title });
  res.status(204).end();
});

// ------------------------------------------------------------------ questions

examsRouter.post("/:examId/questions", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const body = parseBody(questionSchema, req);
  if (await QuestionModel.exists({ examId: exam._id, number: body.number })) {
    throw new HttpError(409, `Question ${body.number} already exists in this exam`);
  }
  const question = await QuestionModel.create({ ...body, examId: exam._id });
  res.status(201).json({ question });
});

export const questionsRouter = Router();

questionsRouter.patch("/:questionId", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  const body = parseBody(questionSchema.partial(), req);
  const locked = await RubricModel.exists({ questionId: question._id, locked: true });
  if (locked && (body.maxMarks !== undefined || body.modelAnswer !== undefined)) {
    throw new HttpError(
      409,
      "The rubric for this question is locked. Changing marks or the model answer needs a new rubric version.",
    );
  }
  question.set(body);
  await question.save();
  res.json({ question });
});

questionsRouter.delete("/:questionId", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  if (await GradeModel.exists({ questionId: question._id })) {
    throw new HttpError(409, "This question already has graded answers and cannot be deleted");
  }
  await RubricModel.deleteMany({ questionId: question._id });
  await question.deleteOne();
  res.status(204).end();
});
