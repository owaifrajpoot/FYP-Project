import { createHash } from "node:crypto";

import { Router, type Request } from "express";
import multer from "multer";
import { Types } from "mongoose";
import { z } from "zod";

import { config } from "../../config.js";
import { HttpError, idParam, notFound, objectIdString, parseBody } from "../../lib/http.js";
import { enqueue } from "../../lib/jobs.js";
import { aiClient } from "../../services/aiClient.js";
import { storage } from "../../lib/storage.js";
import { currentUser } from "../../middleware/auth.js";
import { audit } from "../audit/audit.js";
import { loadOwnedExam } from "../exams/access.js";
import { QuestionModel } from "../exams/exam.model.js";
import { GradeModel } from "../grading/grade.model.js";
import { effectiveMarks, effectiveTotal } from "../grading/marks.js";
import { queueGrade, refreshExamStatus, refreshScript } from "../pipeline/processors.js";
import { RubricModel } from "../rubrics/rubric.model.js";
import { getSettings } from "../settings/settings.model.js";
import { parseRoster, xlsxToCsv } from "./roster.js";
import {
  AnswerModel,
  BatchModel,
  FindingModel,
  PageModel,
  ScriptModel,
  StudentModel,
  type ScriptDoc,
} from "./script.models.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

const ALLOWED_UPLOADS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

async function loadOwnedScript(req: Request): Promise<ScriptDoc> {
  const script = await ScriptModel.findById(idParam(req, "scriptId"));
  if (!script) throw notFound("Script");
  await loadOwnedExam(req, script.examId).catch(() => {
    throw notFound("Script");
  });
  return script;
}

async function loadOwnedAnswer(req: Request) {
  const answer = await AnswerModel.findById(idParam(req, "answerId"));
  if (!answer) throw notFound("Answer");
  await loadOwnedExam(req, answer.examId).catch(() => {
    throw notFound("Answer");
  });
  return answer;
}

function studentView(s: { _id: unknown; rollNo: string; name: string; section?: string | null } | null) {
  return s ? { id: String(s._id), rollNo: s.rollNo, name: s.name, section: s.section ?? null } : null;
}

// ================================================================== /api/exams/:examId/...

export const examScriptsRouter = Router();

// ---------------------------------------------------------------- roster

examScriptsRouter.get("/:examId/students", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const students = await StudentModel.find({ examId: exam._id }).sort({ rollNo: 1 });
  res.json({ students: students.map(studentView) });
});

const studentSchema = z.object({
  rollNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  section: z.string().trim().max(40).optional(),
});

examScriptsRouter.post("/:examId/students", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const body = parseBody(studentSchema, req);
  if (await StudentModel.exists({ examId: exam._id, rollNo: body.rollNo })) {
    throw new HttpError(409, `Roll number ${body.rollNo} is already on the class list`);
  }
  const student = await StudentModel.create({ ...body, examId: exam._id });
  res.status(201).json({ student: studentView(student) });
});

examScriptsRouter.post("/:examId/students/import", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const { csv } = parseBody(z.object({ csv: z.string().min(1).max(2_000_000) }), req);
  res.json(await importRoster(exam._id, csv));
});

/** Upload the class list as an Excel (.xlsx) or CSV file. */
examScriptsRouter.post("/:examId/students/import-file", upload.single("file"), async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const file = req.file;
  if (!file) throw new HttpError(400, "Choose an Excel (.xlsx) or CSV file");
  const name = file.originalname.toLowerCase();
  let csv: string;
  if (name.endsWith(".xlsx")) {
    try {
      csv = await xlsxToCsv(file.buffer);
    } catch {
      throw new HttpError(400, "This Excel file could not be read. Save it as .xlsx (or CSV) and try again.");
    }
  } else if (name.endsWith(".csv") || name.endsWith(".txt")) {
    csv = file.buffer.toString("utf8");
  } else if (name.endsWith(".xls")) {
    throw new HttpError(400, "Old .xls files aren't supported. In Excel choose File → Save As → Excel Workbook (.xlsx).");
  } else {
    throw new HttpError(400, "Upload an Excel (.xlsx) or CSV file");
  }
  res.json(await importRoster(exam._id, csv));
});

async function importRoster(examId: Types.ObjectId, csv: string) {
  const { rows, errors } = parseRoster(csv);
  let added = 0;
  let updated = 0;
  for (const row of rows) {
    const result = await StudentModel.updateOne(
      { examId: examId, rollNo: row.rollNo },
      { $set: { name: row.name, section: row.section } },
      { upsert: true },
    );
    if (result.upsertedCount) added++;
    else if (result.modifiedCount) updated++;
  }
  // Scripts waiting for a student may now match.
  const waiting = await ScriptModel.find({ examId: examId, studentId: null, detectedRollNo: { $ne: null } });
  for (const script of waiting) {
    const student = await StudentModel.findOne({ examId: examId, rollNo: script.detectedRollNo });
    if (student) {
      script.studentId = student._id;
      script.set("flags", script.flags.filter((f) => f.code !== "UNKNOWN_ROLL_NO" && f.code !== "NO_STUDENT"));
      await script.save();
      await refreshScript(script._id);
    }
  }
  return { added, updated, errors };
}

examScriptsRouter.delete("/:examId/students/:studentId", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const studentId = idParam(req, "studentId");
  if (await ScriptModel.exists({ examId: exam._id, studentId })) {
    throw new HttpError(409, "This student already has a script. Reassign or delete the script first.");
  }
  await StudentModel.deleteOne({ _id: studentId, examId: exam._id });
  res.status(204).end();
});

// ---------------------------------------------------------------- uploads (batches)

examScriptsRouter.post("/:examId/batches", upload.single("file"), async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const file = req.file;
  if (!file) throw new HttpError(400, "Choose a PDF or image file to upload");
  const ext = ALLOWED_UPLOADS[file.mimetype];
  if (!ext) throw new HttpError(400, "Upload a PDF, JPG or PNG file");
  const questions = await QuestionModel.countDocuments({ examId: exam._id });
  if (!questions) throw new HttpError(409, "Add the exam's questions before uploading scripts");

  const settings = await getSettings();
  const requested = String(req.body?.splitMode ?? "");
  const splitMode = (["cover", "qr", "pages"].includes(requested) ? requested : settings.defaultSplitMode ?? "cover") as
    | "cover"
    | "qr"
    | "pages";
  const pagesPerScript =
    splitMode !== "pages"
      ? 0
      : req.body?.pagesPerScript !== undefined && req.body.pagesPerScript !== ""
        ? Number(req.body.pagesPerScript)
        : settings.defaultPagesPerScript;
  if (splitMode === "pages" && (!Number.isInteger(pagesPerScript) || pagesPerScript < 1 || pagesPerScript > 50)) {
    throw new HttpError(400, "Pages per student must be a whole number from 1 to 50");
  }
  if (splitMode === "cover") {
    if (!(await StudentModel.exists({ examId: exam._id }))) {
      throw new HttpError(409, "Add the class list first (Students tab). The names and roll numbers on the papers are matched against it.");
    }
    const ai = await aiClient.health();
    if (!ai) throw new HttpError(503, "The AI service isn't running, so the papers can't be read. Start the project with start.bat.");
    if (ai.provider === "fake") {
      throw new HttpError(
        409,
        "Reading names and roll numbers from the papers needs a real AI model. Add an API key in .env (see the Help page), or choose \"QR cover sheets\" or \"Every N pages\".",
      );
    }
  }

  // The same file uploaded twice would be read and marked twice (and could give different marks).
  const fileHash = createHash("sha256").update(file.buffer).digest("hex");
  const duplicate = await BatchModel.findOne({ examId: exam._id, fileHash, status: { $ne: "failed" } });
  if (duplicate && String(req.body?.force) !== "true") {
    throw new HttpError(
      409,
      `This file (${duplicate.originalName}) was already uploaded on ${duplicate.createdAt.toLocaleString()}. Its papers are on the Scripts tab.`,
      { code: "DUPLICATE_UPLOAD", batchId: duplicate.id as string },
    );
  }

  const batchId = new Types.ObjectId();
  const fileKey = `exams/${exam.id}/batches/${batchId}/upload.${ext}`;
  await storage.put(fileKey, file.buffer);
  const user = currentUser(req);
  const batch = await BatchModel.create({
    _id: batchId,
    examId: exam._id,
    teacherId: user.id,
    fileKey,
    originalName: file.originalname.slice(0, 200),
    size: file.size,
    splitMode,
    pagesPerScript,
    fileHash,
  });
  await enqueue("process_batch", { batchId: batch.id }, { examId: exam._id });
  await audit(user.id, "batch.upload", "Batch", batch._id, { file: batch.originalName, size: file.size, splitMode }, exam._id);
  res.status(201).json({ batch });
});

examScriptsRouter.get("/:examId/batches", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const batches = await BatchModel.find({ examId: exam._id }).sort({ createdAt: -1 });
  res.json({ batches });
});

// ---------------------------------------------------------------- typed scripts

const typedSchema = z.object({
  studentId: objectIdString.optional(),
  rollNo: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  answers: z.array(z.object({ questionId: objectIdString, text: z.string().max(20000) })).min(1),
});

/** A script whose answers are typed in (for testing, or exams written on computers). */
examScriptsRouter.post("/:examId/scripts/typed", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const body = parseBody(typedSchema, req);
  let student = body.studentId ? await StudentModel.findOne({ _id: body.studentId, examId: exam._id }) : null;
  if (!student && body.rollNo) {
    student =
      (await StudentModel.findOne({ examId: exam._id, rollNo: body.rollNo })) ??
      (await StudentModel.create({ examId: exam._id, rollNo: body.rollNo, name: body.name ?? body.rollNo }));
  }
  if (!student) throw new HttpError(400, "Choose a student or enter a roll number");
  if (await ScriptModel.exists({ examId: exam._id, studentId: student._id })) {
    throw new HttpError(409, `${student.name} already has a script in this exam`);
  }
  const questions = await QuestionModel.find({ examId: exam._id }).sort({ number: 1 });
  const textFor = new Map(body.answers.map((a) => [a.questionId, a.text]));
  const user = currentUser(req);
  const script = await ScriptModel.create({ examId: exam._id, source: "typed", studentId: student._id, status: "grading" });
  for (const q of questions) {
    const text = textFor.get(String(q._id)) ?? "";
    const answer = await AnswerModel.create({
      examId: exam._id,
      scriptId: script._id,
      questionId: q._id,
      questionNumber: q.number,
      aiText: text,
      text,
      notFound: !text.trim(),
      transcriptStatus: "confirmed",
      confirmedBy: user.id,
    });
    await queueGrade(answer);
  }
  await refreshScript(script._id);
  await audit(user.id, "script.typed", "Script", script._id, { student: student.rollNo }, exam._id);
  res.status(201).json({ script });
});

// ---------------------------------------------------------------- scripts list / review queue

examScriptsRouter.get("/:examId/scripts", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const scripts = await ScriptModel.find({ examId: exam._id }).sort({ createdAt: 1 });
  const students = await StudentModel.find({ _id: { $in: scripts.map((s) => s.studentId).filter(Boolean) } });
  const byId = new Map(students.map((s) => [String(s._id), s]));
  const counts = await AnswerModel.aggregate<{ _id: Types.ObjectId; needsCheck: number; graded: number; total: number }>([
    { $match: { examId: exam._id } },
    {
      $group: {
        _id: "$scriptId",
        needsCheck: { $sum: { $cond: [{ $eq: ["$transcriptStatus", "needs_check"] }, 1, 0] } },
        graded: { $sum: { $cond: [{ $eq: ["$gradeStatus", "graded"] }, 1, 0] } },
        total: { $sum: 1 },
      },
    },
  ]);
  const countBy = new Map(counts.map((c) => [String(c._id), c]));
  res.json({
    scripts: scripts.map((s) => ({
      id: s.id as string,
      source: s.source,
      status: s.status,
      student: studentView(s.studentId ? (byId.get(String(s.studentId)) ?? null) : null),
      detectedRollNo: s.detectedRollNo,
      flags: s.flags,
      aiTotal: s.aiTotal,
      finalTotal: s.finalTotal,
      maxTotal: s.maxTotal,
      confidence: s.confidence,
      needsReview: s.needsReview,
      pageCount: s.pageIds.length,
      identity: s.identity ? { status: s.identity.status, readRolls: s.identity.readRolls, readName: s.identity.readName } : null,
      answers: countBy.get(String(s._id)) ?? { needsCheck: 0, graded: 0, total: 0 },
      createdAt: (s as unknown as { createdAt: Date }).createdAt,
    })),
  });
});

examScriptsRouter.post("/:examId/grade-pending", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const pending = await AnswerModel.find({
    examId: exam._id,
    transcriptStatus: "confirmed",
    gradeStatus: { $in: ["pending", "waiting_rubric", "failed"] },
  });
  for (const answer of pending) await queueGrade(answer);
  res.json({ queued: pending.length });
});

// ---------------------------------------------------------------- "Who is this?" (cover-page identification)

examScriptsRouter.get("/:examId/identity", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const [scripts, students] = await Promise.all([
    ScriptModel.find({ examId: exam._id, source: "scan" }).sort({ createdAt: 1 }),
    StudentModel.find({ examId: exam._id }),
  ]);
  const studentBy = new Map(students.map((s) => [String(s._id), s]));
  const pages = await PageModel.find({ _id: { $in: scripts.flatMap((s) => s.pageIds) } }, { index: 1, batchId: 1 });
  const pageBy = new Map(pages.map((p) => [String(p._id), p]));
  const waiting = scripts.filter((s) => s.status === "needs_identity");
  const withPaper = new Set(scripts.map((s) => String(s.studentId)).filter((id) => id !== "null"));
  // A student counts as "suggested" while a waiting paper's best guess points to them.
  const suggested = new Set(waiting.map((s) => String(s.identity?.suggestions?.[0] ?? "")));
  res.json({
    waiting: waiting.map((s) => ({
      id: s.id as string,
      pageIds: s.pageIds.map(String),
      pageNumbers: s.pageIds.map((id) => (pageBy.get(String(id))?.index ?? 0) + 1),
      coverPageId: s.identity?.coverPageId ? String(s.identity.coverPageId) : (s.pageIds[0] ? String(s.pageIds[0]) : null),
      readRolls: s.identity?.readRolls ?? [],
      readName: s.identity?.readName ?? null,
      extraSheetsDeclared: s.identity?.extraSheetsDeclared ?? null,
      extraSheetsFound: s.identity?.extraSheetsFound ?? 0,
      reasons: s.identity?.reasons ?? [],
      notes: s.identity?.notes ?? [],
      suggestions: (s.identity?.suggestions ?? []).map((id) => studentView(studentBy.get(String(id)) ?? null)).filter(Boolean),
    })),
    matched: scripts.filter((s) => s.identity?.status === "auto" || s.identity?.status === "confirmed").length,
    noPaper: students
      .filter((s) => !withPaper.has(String(s._id)) && !suggested.has(String(s._id)))
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }))
      .map((s) => studentView(s)),
  });
});

// ---------------------------------------------------------------- consistency findings

examScriptsRouter.get("/:examId/consistency", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const findings = await FindingModel.find({ examId: exam._id }).sort({ status: 1, createdAt: -1 });
  const answers = await AnswerModel.find({ _id: { $in: findings.flatMap((f) => [f.answerA, f.answerB]) } });
  const scripts = await ScriptModel.find({ _id: { $in: answers.map((a) => a.scriptId) } });
  const students = await StudentModel.find({ _id: { $in: scripts.map((s) => s.studentId).filter(Boolean) } });
  const questions = await QuestionModel.find({ examId: exam._id });
  const answerBy = new Map(answers.map((a) => [String(a._id), a]));
  const scriptBy = new Map(scripts.map((s) => [String(s._id), s]));
  const studentBy = new Map(students.map((s) => [String(s._id), s]));
  const questionBy = new Map(questions.map((q) => [String(q._id), q]));
  const side = (answerId: unknown, marks: number) => {
    const answer = answerBy.get(String(answerId));
    const script = answer ? scriptBy.get(String(answer.scriptId)) : undefined;
    const student = script?.studentId ? studentBy.get(String(script.studentId)) : undefined;
    return {
      answerId: String(answerId),
      scriptId: script ? String(script._id) : null,
      student: studentView(student ?? null),
      text: answer?.text ?? "",
      marks,
    };
  };
  res.json({
    findings: findings.map((f) => ({
      id: f.id as string,
      status: f.status,
      similarity: f.similarity,
      method: f.method,
      question: questionBy.has(String(f.questionId))
        ? { id: String(f.questionId), number: questionBy.get(String(f.questionId))!.number, maxMarks: questionBy.get(String(f.questionId))!.maxMarks }
        : null,
      a: side(f.answerA, f.marksA),
      b: side(f.answerB, f.marksB),
      note: f.note ?? null,
    })),
  });
});

// ================================================================== /api/scripts, /api/answers, /api/pages

export const scriptsRouter = Router();

scriptsRouter.get("/scripts/:scriptId", async (req, res) => {
  const script = await loadOwnedScript(req);
  const [questions, answers, pages, student] = await Promise.all([
    QuestionModel.find({ examId: script.examId }).sort({ number: 1 }),
    AnswerModel.find({ scriptId: script._id }),
    PageModel.find({ _id: { $in: script.pageIds } }).sort({ index: 1 }).select("-reading.reads"),
    script.studentId ? StudentModel.findById(script.studentId) : null,
  ]);
  const grades = await GradeModel.find({ _id: { $in: answers.map((a) => a.gradeId).filter(Boolean) } }).select("-aiResult.passes");
  const rubrics = await RubricModel.find({ _id: { $in: grades.map((g) => g.rubricId) } });
  const gradeBy = new Map(grades.map((g) => [String(g._id), g]));
  const rubricBy = new Map(rubrics.map((r) => [String(r._id), r]));
  const answerBy = new Map(answers.map((a) => [String(a.questionId), a]));
  res.json({
    script: {
      id: script.id as string,
      examId: String(script.examId),
      source: script.source,
      status: script.status,
      flags: script.flags,
      detectedRollNo: script.detectedRollNo,
      aiTotal: script.aiTotal,
      finalTotal: script.finalTotal,
      maxTotal: script.maxTotal,
      confidence: script.confidence,
      needsReview: script.needsReview,
      approvedAt: script.approvedAt,
    },
    student: studentView(student),
    pages: pages.map((p) => ({
      id: p.id as string,
      index: p.index,
      usable: p.usable,
      quality: p.quality,
      perspectiveCorrected: p.perspectiveCorrected,
      readStatus: p.readStatus,
    })),
    questions: questions.map((q) => {
      const answer = answerBy.get(String(q._id));
      const grade = answer?.gradeId ? gradeBy.get(String(answer.gradeId)) : undefined;
      return {
        id: q.id as string,
        number: q.number,
        text: q.text,
        maxMarks: q.maxMarks,
        answer: answer ?? null,
        grade: grade ?? null,
        effectiveMarks: grade ? effectiveMarks(grade) : null,
        rubricPoints: grade ? (rubricBy.get(String(grade.rubricId))?.points ?? []) : [],
      };
    }),
  });
});

scriptsRouter.patch("/scripts/:scriptId", async (req, res) => {
  const script = await loadOwnedScript(req);
  const { studentId } = parseBody(z.object({ studentId: objectIdString }), req);
  const student = await StudentModel.findOne({ _id: studentId, examId: script.examId });
  if (!student) throw new HttpError(400, "That student is not on this exam's class list");
  const other = await ScriptModel.findOne({ examId: script.examId, studentId: student._id, _id: { $ne: script._id } });
  if (other) throw new HttpError(409, `${student.name} already has another script in this exam`);
  script.studentId = student._id;
  script.set(
    "flags",
    script.flags.filter((f) => f.code !== "NO_STUDENT" && f.code !== "UNKNOWN_ROLL_NO" && f.code !== "NEEDS_IDENTITY"),
  );
  const wasWaiting = script.status === "needs_identity";
  if (script.identity) {
    script.set("identity.status", "confirmed");
    script.set("identity.confirmedBy", currentUser(req).id);
  }
  if (wasWaiting) script.status = "processing";
  await script.save();
  // Confirmed: now its pages are turned into answers and marked.
  if (wasWaiting) await enqueue("read_script", { scriptId: script.id }, { examId: script.examId });
  await refreshScript(script._id);
  await audit(currentUser(req).id, "script.assign", "Script", script._id, { student: student.rollNo }, script.examId);
  res.json({ ok: true });
});

scriptsRouter.post("/scripts/:scriptId/dismiss-flag", async (req, res) => {
  const script = await loadOwnedScript(req);
  const { code } = parseBody(z.object({ code: z.string().min(1) }), req);
  script.set("flags", script.flags.filter((f) => f.code !== code));
  await script.save();
  await refreshScript(script._id);
  await audit(currentUser(req).id, "script.dismiss_flag", "Script", script._id, { code }, script.examId);
  res.json({ ok: true });
});

scriptsRouter.post("/scripts/:scriptId/approve", async (req, res) => {
  const script = await loadOwnedScript(req);
  if (script.status === "approved") throw new HttpError(409, "This script is already approved");
  if (!script.studentId) throw new HttpError(409, "Assign this script to a student before approving it");
  const answers = await AnswerModel.find({ scriptId: script._id });
  if (answers.some((a) => a.transcriptStatus !== "confirmed")) {
    throw new HttpError(409, "Check the flagged transcripts before approving");
  }
  if (answers.some((a) => !a.gradeId)) throw new HttpError(409, "Some answers are not graded yet");
  const user = currentUser(req);
  const grades = await GradeModel.find({ _id: { $in: answers.map((a) => a.gradeId) } });
  for (const grade of grades) {
    grade.set({ status: "approved", finalTotal: effectiveTotal(grade), approvedBy: user.id, approvedAt: new Date() });
    await grade.save();
  }
  const finalTotal = grades.reduce((s, g) => s + effectiveTotal(g), 0);
  script.set({ status: "approved", finalTotal, approvedBy: user.id, approvedAt: new Date() });
  await script.save();
  await refreshExamStatus(script.examId);
  await audit(user.id, "script.approve", "Script", script._id, {
    aiTotal: script.aiTotal,
    finalTotal,
    overrides: grades.reduce((n, g) => n + g.overrides.length, 0),
  }, script.examId);
  res.json({ ok: true, finalTotal });
});

scriptsRouter.post("/scripts/:scriptId/reopen", async (req, res) => {
  const script = await loadOwnedScript(req);
  if (script.status !== "approved") throw new HttpError(409, "Only approved scripts can be reopened");
  await GradeModel.updateMany({ scriptId: script._id, status: "approved" }, { status: "ai_graded" });
  script.set({ status: "graded", approvedBy: null, approvedAt: null });
  await script.save();
  await refreshScript(script._id);
  await audit(currentUser(req).id, "script.reopen", "Script", script._id, {}, script.examId);
  res.json({ ok: true });
});

scriptsRouter.delete("/scripts/:scriptId", async (req, res) => {
  const script = await loadOwnedScript(req);
  if (script.status === "approved") throw new HttpError(409, "Reopen an approved script before deleting it");
  const answerIds = (await AnswerModel.find({ scriptId: script._id }, { _id: 1 })).map((a) => a._id);
  await FindingModel.deleteMany({ $or: [{ answerA: { $in: answerIds } }, { answerB: { $in: answerIds } }] });
  await GradeModel.deleteMany({ scriptId: script._id });
  await AnswerModel.deleteMany({ scriptId: script._id });
  await PageModel.updateMany({ scriptId: script._id }, { scriptId: null });
  await script.deleteOne();
  await refreshExamStatus(script.examId);
  await audit(currentUser(req).id, "script.delete", "Script", script._id, {}, script.examId);
  res.status(204).end();
});

/**
 * "This isn't a new student, it's the extra sheet of the paper before it": move this paper's pages
 * onto the previous paper in the same upload.
 */
scriptsRouter.post("/scripts/:scriptId/merge-previous", async (req, res) => {
  const script = await loadOwnedScript(req);
  if (!script.batchId) throw new HttpError(409, "Only scanned papers can be joined");
  const firstPage = await PageModel.findOne({ _id: { $in: script.pageIds } }).sort({ index: 1 });
  if (!firstPage) throw new HttpError(409, "This paper has no pages");
  const before = await PageModel.findOne({ batchId: script.batchId, index: { $lt: firstPage.index }, scriptId: { $ne: null } }).sort({
    index: -1,
  });
  const previous = before?.scriptId ? await ScriptModel.findById(before.scriptId) : null;
  if (!previous) throw new HttpError(409, "There is no earlier paper in this upload to join it to");
  if (previous.status === "approved") throw new HttpError(409, "Reopen the earlier paper first; it is already approved");

  const pageIds = [...previous.pageIds, ...script.pageIds];
  previous.set({ pageIds });
  if (previous.identity) {
    const extra = await PageModel.countDocuments({ _id: { $in: pageIds }, "reading.identity.page_kind": "extra_sheet" });
    previous.set("identity.extraSheetsFound", extra);
  }
  await previous.save();
  await PageModel.updateMany({ _id: { $in: script.pageIds } }, { scriptId: previous._id });
  const answerIds = (await AnswerModel.find({ scriptId: script._id }, { _id: 1 })).map((a) => a._id);
  await FindingModel.deleteMany({ $or: [{ answerA: { $in: answerIds } }, { answerB: { $in: answerIds } }] });
  await GradeModel.deleteMany({ scriptId: script._id });
  await AnswerModel.deleteMany({ scriptId: script._id });
  await script.deleteOne();
  // The earlier paper's answers are rebuilt with the extra pages (no new AI calls for read pages).
  if (previous.status !== "needs_identity") {
    previous.status = "processing";
    await previous.save();
    await enqueue("read_script", { scriptId: previous.id }, { examId: previous.examId });
  }
  await audit(currentUser(req).id, "script.merge", "Script", previous._id, { pages: script.pageIds.length }, previous.examId);
  res.json({ scriptId: previous.id });
});

// ---------------------------------------------------------------- answers

scriptsRouter.put("/answers/:answerId/transcript", async (req, res) => {
  const answer = await loadOwnedAnswer(req);
  const script = await ScriptModel.findById(answer.scriptId);
  if (script?.status === "approved") throw new HttpError(409, "Reopen the approved script to change it");
  const { text } = parseBody(z.object({ text: z.string().max(20000) }), req);
  const changed = text !== answer.text;
  const user = currentUser(req);
  answer.set({ text, transcriptStatus: "confirmed", confirmedBy: user.id, notFound: !text.trim() });
  await answer.save();
  if (changed || !answer.gradeId || answer.gradeStatus !== "graded") await queueGrade(answer);
  await refreshScript(answer.scriptId);
  await audit(user.id, "answer.transcript_confirm", "Answer", answer._id, { changed, aiText: answer.aiText, text }, answer.examId);
  res.json({ answer });
});

scriptsRouter.post("/answers/:answerId/regrade", async (req, res) => {
  const answer = await loadOwnedAnswer(req);
  const script = await ScriptModel.findById(answer.scriptId);
  if (script?.status === "approved") throw new HttpError(409, "Reopen the approved script to regrade it");
  if (answer.transcriptStatus !== "confirmed") throw new HttpError(409, "Confirm the transcript first");
  await queueGrade(answer, { fresh: true });
  res.json({ answer });
});

// ---------------------------------------------------------------- page images

scriptsRouter.get("/pages/:pageId/image", async (req, res) => {
  const page = await PageModel.findById(idParam(req, "pageId"));
  if (!page) throw notFound("Page");
  await loadOwnedExam(req, page.examId).catch(() => {
    throw notFound("Page");
  });
  const variant = req.query.variant === "original" ? page.originalKey : page.cleanedKey;
  const data = await storage.get(variant);
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.type(variant.endsWith(".jpg") ? "jpeg" : "png").send(data);
});

scriptsRouter.post("/consistency/:findingId/resolve", async (req, res) => {
  const finding = await FindingModel.findById(idParam(req, "findingId"));
  if (!finding) throw notFound("Finding");
  await loadOwnedExam(req, finding.examId).catch(() => {
    throw notFound("Finding");
  });
  const { note } = parseBody(z.object({ note: z.string().trim().max(500).optional() }), req);
  const user = currentUser(req);
  finding.set({ status: "resolved", resolvedBy: user.id, note });
  await finding.save();
  await audit(user.id, "consistency.resolve", "ConsistencyFinding", finding._id, { note: note ?? null }, finding.examId);
  res.json({ ok: true });
});
