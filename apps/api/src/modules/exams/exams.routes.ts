import { Router } from "express";
import type { Types } from "mongoose";
import { z } from "zod";

import { HttpError, idParam, parseBody } from "../../lib/http.js";
import { JobModel } from "../../lib/jobs.js";
import { storage } from "../../lib/storage.js";
import { currentUser } from "../../middleware/auth.js";
import { audit } from "../audit/audit.js";
import { GradeModel } from "../grading/grade.model.js";
import { refreshExamStatus } from "../pipeline/processors.js";
import { RubricModel } from "../rubrics/rubric.model.js";
import {
  AnswerModel,
  BatchModel,
  FindingModel,
  PageModel,
  ScriptModel,
  StudentModel,
} from "../scripts/script.models.js";
import { loadOwnedExam, loadOwnedQuestion } from "./access.js";
import { ExamModel, QuestionModel } from "./exam.model.js";

const examSchema = z.object({
  title: z.string().trim().min(2, "Give the exam a title").max(200),
  course: z.string().trim().max(200).optional(),
  date: z.coerce.date().optional(),
});

const questionSchema = z.object({
  number: z.number().int().min(1).max(100),
  text: z.string().trim().min(3, "Write the question").max(5000),
  modelAnswer: z.string().trim().min(3, "Write your model answer").max(20000),
  maxMarks: z
    .number()
    .min(0.5)
    .max(100)
    .refine((m) => Number.isInteger(m * 2), "Marks must be in steps of 0.5"),
});

/** Progress numbers shown on exam cards. */
async function progressFor(examIds: Types.ObjectId[]) {
  const [questions, scripts, needsCheck] = await Promise.all([
    QuestionModel.aggregate<{ _id: Types.ObjectId; n: number; marks: number }>([
      { $match: { examId: { $in: examIds } } },
      { $group: { _id: "$examId", n: { $sum: 1 }, marks: { $sum: "$maxMarks" } } },
    ]),
    ScriptModel.aggregate<{ _id: { exam: Types.ObjectId; status: string }; n: number }>([
      { $match: { examId: { $in: examIds } } },
      { $group: { _id: { exam: "$examId", status: "$status" }, n: { $sum: 1 } } },
    ]),
    AnswerModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { examId: { $in: examIds }, transcriptStatus: "needs_check" } },
      { $group: { _id: "$examId", n: { $sum: 1 } } },
    ]),
  ]);
  type Progress = {
    questions: number;
    totalMarks: number;
    lockedRubrics: number;
    students: number;
    scripts: number;
    approved: number;
    graded: number;
    needsCheck: number;
    needsIdentity: number;
  };
  const result = new Map<string, Progress>();
  for (const id of examIds) {
    result.set(String(id), {
      questions: 0,
      totalMarks: 0,
      lockedRubrics: 0,
      students: 0,
      scripts: 0,
      approved: 0,
      graded: 0,
      needsCheck: 0,
      needsIdentity: 0,
    });
  }
  const [locked, students] = await Promise.all([
    RubricModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { locked: true } },
      { $group: { _id: "$questionId" } },
      { $lookup: { from: "questions", localField: "_id", foreignField: "_id", as: "q" } },
      { $unwind: "$q" },
      { $match: { "q.examId": { $in: examIds } } },
      { $group: { _id: "$q.examId", n: { $sum: 1 } } },
    ]),
    StudentModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { examId: { $in: examIds } } },
      { $group: { _id: "$examId", n: { $sum: 1 } } },
    ]),
  ]);
  for (const r of locked) result.get(String(r._id))!.lockedRubrics = r.n;
  for (const st of students) result.get(String(st._id))!.students = st.n;
  for (const q of questions) Object.assign(result.get(String(q._id))!, { questions: q.n, totalMarks: q.marks });
  for (const s of scripts) {
    const p = result.get(String(s._id.exam))!;
    p.scripts += s.n;
    if (s._id.status === "approved") p.approved += s.n;
    if (s._id.status === "graded") p.graded += s.n;
    if (s._id.status === "needs_identity") p.needsIdentity += s.n;
  }
  for (const a of needsCheck) result.get(String(a._id))!.needsCheck = a.n;
  return result;
}

export const examsRouter = Router();

examsRouter.get("/", async (req, res) => {
  const exams = await ExamModel.find({ teacherId: currentUser(req).id }).sort({ createdAt: -1 });
  const progress = await progressFor(exams.map((e) => e._id));
  res.json({ exams: exams.map((e) => ({ ...e.toObject(), progress: progress.get(String(e._id)) })) });
});

examsRouter.post("/", async (req, res) => {
  const body = parseBody(examSchema, req);
  const user = currentUser(req);
  const exam = await ExamModel.create({ ...body, teacherId: user.id });
  await audit(user.id, "exam.create", "Exam", exam._id, { title: exam.title }, exam._id);
  res.status(201).json({ exam });
});

examsRouter.get("/:examId", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const questions = await QuestionModel.find({ examId: exam._id }).sort({ number: 1 });
  const rubrics = await RubricModel.aggregate<{ _id: unknown; version: number; locked: boolean; points: number }>([
    { $match: { questionId: { $in: questions.map((q) => q._id) } } },
    { $sort: { version: -1 } },
    {
      $group: {
        _id: "$questionId",
        version: { $first: "$version" },
        locked: { $first: "$locked" },
        points: { $first: { $size: "$points" } },
      },
    },
  ]);
  const rubricByQuestion = new Map(rubrics.map((r) => [String(r._id), r]));
  const progress = (await progressFor([exam._id])).get(String(exam._id));
  res.json({
    exam: { ...exam.toObject(), progress },
    questions: questions.map((q) => ({
      ...q.toObject(),
      rubric: rubricByQuestion.has(String(q._id))
        ? { version: rubricByQuestion.get(String(q._id))!.version, locked: rubricByQuestion.get(String(q._id))!.locked, points: rubricByQuestion.get(String(q._id))!.points }
        : null,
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
  if (await ScriptModel.exists({ examId: exam._id, status: "approved" })) {
    throw new HttpError(409, "This exam has approved marks and cannot be deleted");
  }
  const questionIds = (await QuestionModel.find({ examId: exam._id }, { _id: 1 })).map((q) => q._id);
  await Promise.all([
    RubricModel.deleteMany({ questionId: { $in: questionIds } }),
    QuestionModel.deleteMany({ examId: exam._id }),
    GradeModel.deleteMany({ examId: exam._id }),
    AnswerModel.deleteMany({ examId: exam._id }),
    ScriptModel.deleteMany({ examId: exam._id }),
    PageModel.deleteMany({ examId: exam._id }),
    BatchModel.deleteMany({ examId: exam._id }),
    StudentModel.deleteMany({ examId: exam._id }),
    FindingModel.deleteMany({ examId: exam._id }),
    JobModel.deleteMany({ examId: exam._id, status: { $in: ["queued", "failed"] } }),
  ]);
  await storage.remove(`exams/${exam.id}`);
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
  if (await ScriptModel.exists({ examId: exam._id })) {
    throw new HttpError(409, "Scripts are already uploaded for this exam. Questions can't be added now.");
  }
  const question = await QuestionModel.create({ ...body, examId: exam._id });
  await refreshExamStatus(exam._id);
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
      "This question's rubric is locked. Changing marks or the model answer needs a new rubric version.",
    );
  }
  question.set(body);
  await question.save();
  res.json({ question });
});

questionsRouter.delete("/:questionId", async (req, res) => {
  const { question } = await loadOwnedQuestion(req, idParam(req, "questionId"));
  if (await AnswerModel.exists({ questionId: question._id })) {
    throw new HttpError(409, "Students' answers already exist for this question, so it can't be deleted");
  }
  await RubricModel.deleteMany({ questionId: question._id });
  await question.deleteOne();
  await refreshExamStatus(question.examId);
  res.status(204).end();
});
