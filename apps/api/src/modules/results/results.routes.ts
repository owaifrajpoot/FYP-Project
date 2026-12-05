import ExcelJS from "exceljs";
import { Router, type Request } from "express";
import type { Types } from "mongoose";

import { idParam } from "../../lib/http.js";
import { JobModel } from "../../lib/jobs.js";
import { currentUser } from "../../middleware/auth.js";
import { AuditLogModel } from "../audit/audit.js";
import { loadOwnedExam } from "../exams/access.js";
import { ExamModel, QuestionModel } from "../exams/exam.model.js";
import { GradeModel } from "../grading/grade.model.js";
import { effectiveTotal } from "../grading/marks.js";
import { AnswerModel, FindingModel, ScriptModel, StudentModel } from "../scripts/script.models.js";
import { UserModel } from "../users/user.model.js";

interface ResultRow {
  scriptId: string;
  rollNo: string | null;
  name: string | null;
  status: string;
  marks: Record<string, number | null>;
  total: number | null;
  aiTotal: number | null;
  changedByTeacher: boolean;
}

async function buildResults(examId: Types.ObjectId) {
  const exam = await ExamModel.findById(examId);
  const questions = await QuestionModel.find({ examId }).sort({ number: 1 });
  const scripts = await ScriptModel.find({ examId });
  const students = await StudentModel.find({ examId });
  const answers = await AnswerModel.find({ examId, gradeId: { $ne: null } });
  const grades = await GradeModel.find({ _id: { $in: answers.map((a) => a.gradeId) } });
  const gradeBy = new Map(grades.map((g) => [String(g._id), g]));
  const studentBy = new Map(students.map((s) => [String(s._id), s]));

  const rows: ResultRow[] = scripts.map((script) => {
    const marks: Record<string, number | null> = {};
    let changed = false;
    for (const q of questions) {
      const answer = answers.find((a) => String(a.scriptId) === String(script._id) && String(a.questionId) === String(q._id));
      const grade = answer?.gradeId ? gradeBy.get(String(answer.gradeId)) : undefined;
      marks[String(q._id)] = grade ? effectiveTotal(grade) : null;
      changed ||= Boolean(grade?.overrides.length);
    }
    const student = script.studentId ? studentBy.get(String(script.studentId)) : undefined;
    const complete = Object.values(marks).every((m) => m !== null);
    return {
      scriptId: script.id as string,
      rollNo: student?.rollNo ?? script.detectedRollNo ?? null,
      name: student?.name ?? null,
      status: script.status,
      marks,
      total: complete ? Object.values(marks).reduce((s: number, m) => s + (m ?? 0), 0) : null,
      aiTotal: script.aiTotal ?? null,
      changedByTeacher: changed,
    };
  });
  rows.sort((a, b) => (a.rollNo ?? "~").localeCompare(b.rollNo ?? "~", undefined, { numeric: true }));

  const totals = rows.map((r) => r.total).filter((t): t is number => t !== null).sort((a, b) => a - b);
  const maxTotal = questions.reduce((s, q) => s + q.maxMarks, 0);
  const mean = totals.length ? totals.reduce((s, t) => s + t, 0) / totals.length : null;
  const median = totals.length
    ? totals.length % 2
      ? totals[(totals.length - 1) / 2]!
      : (totals[totals.length / 2 - 1]! + totals[totals.length / 2]!) / 2
    : null;
  const buckets = Array.from({ length: 10 }, (_, i) => ({ from: (i * maxTotal) / 10, to: ((i + 1) * maxTotal) / 10, count: 0 }));
  for (const t of totals) buckets[Math.min(9, Math.floor((t / (maxTotal || 1)) * 10))]!.count++;
  const questionStats = questions.map((q) => {
    const values = rows.map((r) => r.marks[String(q._id)]).filter((m): m is number => m !== null);
    return {
      id: q.id as string,
      number: q.number,
      maxMarks: q.maxMarks,
      mean: values.length ? values.reduce((s, v) => s + v, 0) / values.length : null,
    };
  });
  return {
    exam,
    questions: questions.map((q) => ({ id: q.id as string, number: q.number, maxMarks: q.maxMarks })),
    rows,
    stats: {
      graded: totals.length,
      scripts: rows.length,
      approved: rows.filter((r) => r.status === "approved").length,
      maxTotal,
      mean,
      median,
      min: totals[0] ?? null,
      max: totals.at(-1) ?? null,
      changedByTeacher: rows.filter((r) => r.changedByTeacher).length,
      histogram: buckets,
      questions: questionStats,
    },
  };
}

function safeFileName(title: string) {
  return title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "results";
}

export const resultsRouter = Router();

resultsRouter.get("/exams/:examId/results", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const { exam: _e, ...results } = await buildResults(exam._id);
  res.json(results);
});

resultsRouter.get("/exams/:examId/results.csv", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const { questions, rows } = await buildResults(exam._id);
  const quote = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Roll No", "Name", ...questions.map((q) => `Q${q.number} (/${q.maxMarks})`), "Total", "Status"].map(quote).join(","),
    ...rows.map((r) =>
      [r.rollNo, r.name, ...questions.map((q) => r.marks[q.id]), r.total, r.status].map(quote).join(","),
    ),
  ];
  res.setHeader("Content-Disposition", `attachment; filename="${safeFileName(exam.title)}-results.csv"`);
  res.type("text/csv").send("﻿" + lines.join("\r\n"));
});

resultsRouter.get("/exams/:examId/results.xlsx", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  const { questions, rows, stats } = await buildResults(exam._id);
  const book = new ExcelJS.Workbook();
  book.creator = "Exam Checker";
  const sheet = book.addWorksheet("Award list");
  sheet.addRow([exam.title]).font = { bold: true, size: 14 };
  sheet.addRow([exam.course ?? "", `Generated ${new Date().toLocaleString()}`]);
  sheet.addRow([]);
  const header = sheet.addRow(["Roll No", "Name", ...questions.map((q) => `Q${q.number} (/${q.maxMarks})`), `Total (/${stats.maxTotal})`, "Status"]);
  header.font = { bold: true };
  header.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EAF6" } };
  });
  for (const r of rows) sheet.addRow([r.rollNo, r.name, ...questions.map((q) => r.marks[q.id]), r.total, r.status]);
  sheet.columns.forEach((col, i) => {
    col.width = i === 1 ? 28 : 14;
  });
  sheet.views = [{ state: "frozen", ySplit: 4 }];
  res.setHeader("Content-Disposition", `attachment; filename="${safeFileName(exam.title)}-results.xlsx"`);
  res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  await book.xlsx.write(res);
  res.end();
});

async function activityFor(filter: Record<string, unknown>, limit: number) {
  const entries = await AuditLogModel.find(filter).sort({ at: -1 }).limit(limit);
  const users = await UserModel.find({ _id: { $in: entries.map((e) => e.actorId) } }, { name: 1 });
  const nameBy = new Map(users.map((u) => [String(u._id), u.name]));
  return entries.map((e) => ({
    id: e.id as string,
    action: e.action,
    actor: nameBy.get(String(e.actorId)) ?? "Unknown",
    targetType: e.targetType,
    targetId: String(e.targetId),
    examId: e.examId ? String(e.examId) : null,
    details: e.details,
    at: e.at,
  }));
}

resultsRouter.get("/exams/:examId/audit", async (req, res) => {
  const exam = await loadOwnedExam(req, idParam(req, "examId"));
  res.json({ entries: await activityFor({ $or: [{ examId: exam._id }, { targetId: exam._id }] }, 300) });
});

/** The teacher's home screen: what needs attention right now. */
resultsRouter.get("/dashboard", async (req: Request, res) => {
  const user = currentUser(req);
  const exams = await ExamModel.find({ teacherId: user.id }).sort({ updatedAt: -1 });
  const examIds = exams.map((e) => e._id);
  const [scriptsByStatus, needsCheckAnswers, reviewScripts, openFindings, queue] = await Promise.all([
    ScriptModel.aggregate<{ _id: string; n: number }>([
      { $match: { examId: { $in: examIds } } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
    AnswerModel.countDocuments({ examId: { $in: examIds }, transcriptStatus: "needs_check" }),
    ScriptModel.countDocuments({ examId: { $in: examIds }, status: "graded", needsReview: true }),
    FindingModel.countDocuments({ examId: { $in: examIds }, status: "open" }),
    JobModel.countDocuments({ examId: { $in: examIds }, status: { $in: ["queued", "running"] } }),
  ]);
  const byStatus = Object.fromEntries(scriptsByStatus.map((s) => [s._id, s.n]));
  res.json({
    counts: {
      exams: exams.length,
      scripts: Object.values(byStatus).reduce((s: number, n) => s + (n as number), 0),
      needsCheck: needsCheckAnswers,
      needsIdentity: byStatus.needs_identity ?? 0,
      needsReview: reviewScripts,
      graded: byStatus.graded ?? 0,
      approved: byStatus.approved ?? 0,
      openFindings,
      processing: queue,
    },
    recentExams: exams.slice(0, 5).map((e) => ({ _id: e.id as string, title: e.title, course: e.course, status: e.status })),
    activity: await activityFor({ actorId: user.id }, 12),
  });
});
