/**
 * The scan-to-marks pipeline, run by background jobs:
 *
 *   process_batch     PDF → pages → quality check + cleanup, then
 *                       "qr"/"pages" mode: split into one script per student right away
 *                       "cover" mode:     read every page first (read_page), then split_batch
 *   read_page         ("cover" mode) one page read twice, including who it belongs to
 *   split_batch       ("cover" mode) pages grouped into papers and matched to the class list
 *                     (identify.ts); unsure matches wait for the teacher ("Who is this?")
 *   read_script       each page read twice by the AI → one answer per question, doubts flagged
 *   grade_answer      confirmed transcript → graded against the locked rubric
 *   consistency_check similar answers to one question with clearly different marks → findings
 *
 * Nothing is marked from text the teacher has not been able to check: answers with doubtful words,
 * illegible parts, diagrams or no text at all wait for the teacher's transcription check.
 */
import type { Types } from "mongoose";

import { enqueue, type JobHandler, type JobType } from "../../lib/jobs.js";
import { storage } from "../../lib/storage.js";
import { AiQuotaError, aiClient, type AiReadPageResult } from "../../services/aiClient.js";
import { ExamModel, QuestionModel } from "../exams/exam.model.js";
import { GradeModel } from "../grading/grade.model.js";
import { effectiveTotal } from "../grading/marks.js";
import { RubricModel, toAiRubric } from "../rubrics/rubric.model.js";
import {
  AnswerModel,
  BatchModel,
  FindingModel,
  PageModel,
  ScriptModel,
  StudentModel,
  type AnswerDoc,
  type ScriptDoc,
} from "../scripts/script.models.js";
import { getSettings } from "../settings/settings.model.js";
import { identifyPapers, type PageInfo } from "./identify.js";

type Id = Types.ObjectId | string;
type ScriptFlag = { code: string; message: string };

const PDF_CHUNK = 4;

// ------------------------------------------------------------------ helpers

export async function lockedRubricFor(questionId: Id) {
  const rubric = await RubricModel.findOne({ questionId }).sort({ version: -1 });
  return rubric?.locked ? rubric : null;
}

/**
 * Queue grading for an answer whose transcript is confirmed (or mark it waiting for a rubric).
 * `fresh` skips saved AI answers: the teacher explicitly asked to mark it again.
 */
export async function queueGrade(answer: AnswerDoc, options: { fresh?: boolean } = {}): Promise<void> {
  if (answer.transcriptStatus !== "confirmed") return;
  if (!(await lockedRubricFor(answer.questionId))) {
    answer.gradeStatus = "waiting_rubric";
    await answer.save();
    return;
  }
  answer.gradeStatus = "queued";
  answer.gradeError = null;
  await answer.save();
  await enqueue(
    "grade_answer",
    { answerId: answer.id, fresh: Boolean(options.fresh) },
    { examId: answer.examId, uniqueKey: `grade:${answer.id}` },
  );
}

function setFlag(flags: ScriptFlag[], code: string, message: string | null): ScriptFlag[] {
  const rest = flags.filter((f) => f.code !== code);
  return message ? [...rest, { code, message }] : rest;
}

async function matchStudent(script: ScriptDoc, rollNo: string | null): Promise<void> {
  let flags = (script.flags as ScriptFlag[]).map((f) => ({ code: f.code, message: f.message }));
  if (rollNo) script.detectedRollNo = rollNo;
  if (!script.studentId && rollNo) {
    const student = await StudentModel.findOne({ examId: script.examId, rollNo });
    if (student) script.studentId = student._id;
    flags = setFlag(flags, "UNKNOWN_ROLL_NO", student ? null : `Roll number ${rollNo} is not on the class list.`);
  }
  flags = setFlag(
    flags,
    "NO_STUDENT",
    script.studentId || rollNo ? null : "No student could be identified. Assign this script to a student.",
  );
  if (script.studentId) flags = setFlag(flags, "UNKNOWN_ROLL_NO", null);
  script.set("flags", flags);
}

/** Recompute a script's status and totals from its answers and grades. */
export async function refreshScript(scriptId: Id): Promise<void> {
  const script = await ScriptModel.findById(scriptId);
  if (!script) return;
  const answers = await AnswerModel.find({ scriptId: script._id });
  const questions = await QuestionModel.find({ examId: script.examId });
  const grades = await GradeModel.find({ _id: { $in: answers.map((a) => a.gradeId).filter(Boolean) } });
  const byId = new Map(grades.map((g) => [g.id as string, g]));

  const maxTotal = questions.reduce((s, q) => s + q.maxMarks, 0);
  const allGraded = answers.length === questions.length && answers.every((a) => a.gradeId && byId.has(String(a.gradeId)));
  script.maxTotal = maxTotal;
  if (script.status !== "approved" && script.status !== "needs_identity") {
    if (answers.some((a) => a.transcriptStatus === "needs_check")) script.status = "needs_check";
    else if (allGraded) script.status = "graded";
    else if (answers.length) script.status = "grading";
  }
  if (grades.length) {
    script.aiTotal = grades.reduce((s, g) => s + g.aiTotal, 0);
    script.finalTotal = grades.reduce((s, g) => s + effectiveTotal(g), 0);
    script.confidence = Math.min(...grades.map((g) => g.confidence));
  }
  script.needsReview =
    grades.some((g) => (g.needsReview && g.overrides.length === 0) || g.regradeCheck?.resolution === "open") ||
    script.flags.length > 0;
  await script.save();
  await refreshExamStatus(script.examId);
}

export async function refreshExamStatus(examId: Id): Promise<void> {
  const exam = await ExamModel.findById(examId);
  if (!exam) return;
  const questions = await QuestionModel.find({ examId }, { _id: 1 });
  const locked = questions.length
    ? (await RubricModel.distinct("questionId", { questionId: { $in: questions.map((q) => q._id) }, locked: true })).length
    : 0;
  const scripts = await ScriptModel.find({ examId }, { status: 1 });
  let status: string = "draft";
  if (questions.length && locked === questions.length) status = "rubric_locked";
  if (scripts.length) {
    if (scripts.every((s) => s.status === "approved")) status = "finalised";
    else if (scripts.every((s) => s.status === "graded" || s.status === "approved")) status = "review";
    else status = "grading";
  }
  if (exam.status !== status) await ExamModel.updateOne({ _id: exam._id }, { status });
}

// ------------------------------------------------------------------ process_batch

export async function processBatch(payload: Record<string, unknown>): Promise<void> {
  const batch = await BatchModel.findById(payload.batchId);
  if (!batch) return;
  const examId = String(batch.examId);
  try {
    // Start clean on retry.
    const old = await ScriptModel.find({ batchId: batch._id }, { _id: 1 });
    await AnswerModel.deleteMany({ scriptId: { $in: old.map((s) => s._id) } });
    await ScriptModel.deleteMany({ batchId: batch._id });
    await PageModel.deleteMany({ batchId: batch._id });
    batch.set({ status: "processing", pagesDone: 0, error: null });
    await batch.save();

    const prefix = `exams/${examId}/batches/${batch.id}`;
    const handlePage = async (index: number, originalB64: string, originalBytes: Buffer) => {
      const processed = await aiClient.processImage(originalB64);
      const originalKey = `${prefix}/pages/${String(index).padStart(4, "0")}-original.png`;
      const cleanedKey = `${prefix}/pages/${String(index).padStart(4, "0")}-clean.png`;
      await storage.put(originalKey, originalBytes);
      await storage.put(cleanedKey, Buffer.from(processed.cleaned_b64, "base64"));
      await PageModel.create({
        examId,
        batchId: batch._id,
        index,
        originalKey,
        cleanedKey,
        quality: processed.quality,
        usable: processed.quality.usable,
        coverRollNo: processed.cover?.roll_no ?? null,
        coverExamId: processed.cover?.exam_id ?? null,
        perspectiveCorrected: processed.perspective_corrected,
        rotationDegrees: processed.rotation_degrees,
      });
      batch.pagesDone += 1;
      await batch.save();
    };

    const file = await storage.get(batch.fileKey);
    if (batch.fileKey.endsWith(".pdf")) {
      const b64 = file.toString("base64");
      let start = 0;
      let total = Infinity;
      while (start < total) {
        const chunk = await aiClient.pdfPages(b64, start, PDF_CHUNK);
        total = chunk.page_count;
        if (batch.pageCount !== total) {
          batch.pageCount = total;
          await batch.save();
        }
        for (const page of chunk.pages) await handlePage(page.index, page.image_b64, Buffer.from(page.image_b64, "base64"));
        if (!chunk.pages.length) break;
        start += chunk.pages.length;
      }
    } else {
      batch.pageCount = 1;
      await batch.save();
      await handlePage(0, file.toString("base64"), file);
    }

    const pages = await PageModel.find({ batchId: batch._id }).sort({ index: 1 });
    const mode = batch.splitMode ?? (batch.pagesPerScript > 0 ? "pages" : "qr");
    if (mode === "cover") {
      // Read every page first: the readings tell us where each paper starts and whose it is.
      await PageModel.updateMany({ batchId: batch._id, usable: false }, { readStatus: "skipped" });
      const usable = pages.filter((p) => p.usable);
      batch.set({ status: usable.length ? "reading" : "splitting", unusablePages: pages.length - usable.length });
      await batch.save();
      for (const page of usable) {
        await enqueue("read_page", { pageId: page.id }, { examId, uniqueKey: `read_page:${page.id}` });
      }
      if (!usable.length) await enqueue("split_batch", { batchId: batch.id }, { examId, uniqueKey: `split:${batch.id}` });
      return;
    }

    // Split pages into one script per student.
    const groups: (typeof pages)[] = [];
    if (mode === "pages" && batch.pagesPerScript > 0) {
      for (let i = 0; i < pages.length; i += batch.pagesPerScript) groups.push(pages.slice(i, i + batch.pagesPerScript));
    } else {
      for (const page of pages) {
        if (page.coverRollNo || groups.length === 0) groups.push([page]);
        else groups.at(-1)!.push(page);
      }
    }

    for (const group of groups) {
      const cover = group.find((p) => p.coverRollNo)?.coverRollNo ?? null;
      const script = new ScriptModel({ examId, batchId: batch._id, source: "scan", pageIds: group.map((p) => p._id) });
      let flags: ScriptFlag[] = [];
      for (const page of group.filter((p) => !p.usable)) {
        const reasons = ((page.quality as { messages?: string[] }).messages ?? []).join(" ");
        flags = [...flags, { code: "UNUSABLE_PAGE", message: `Page ${page.index + 1} cannot be read: ${reasons}` }];
      }
      const coverPage = group.find((p) => p.coverRollNo);
      if (coverPage?.coverExamId && coverPage.coverExamId !== examId) {
        flags = [...flags, { code: "WRONG_EXAM", message: "The cover sheet's QR code belongs to a different exam." }];
      }
      if (mode === "qr" && !coverPage) {
        flags = [...flags, { code: "NO_COVER", message: "These pages came before the first cover sheet." }];
      }
      script.set("flags", flags);
      await matchStudent(script, cover);
      await script.save();
      await PageModel.updateMany({ _id: { $in: group.map((p) => p._id) } }, { scriptId: script._id });
      await enqueue("read_script", { scriptId: script.id }, { examId });
    }

    batch.set({ status: "done", scriptCount: groups.length, unusablePages: pages.filter((p) => !p.usable).length });
    await batch.save();
    await refreshExamStatus(examId);
  } catch (error) {
    batch.set({ status: "failed", error: error instanceof Error ? error.message : String(error) });
    await batch.save();
    throw error;
  }
}

// ------------------------------------------------------------------ read_page (cover mode)

async function questionNumbers(examId: Id): Promise<number[]> {
  const questions = await QuestionModel.find({ examId }, { number: 1 }).sort({ number: 1 });
  return questions.map((q) => q.number);
}

export async function readPageJob(payload: Record<string, unknown>): Promise<void> {
  const page = await PageModel.findById(payload.pageId);
  if (!page) return;
  if (page.readStatus === "pending") {
    const image = await storage.get(page.cleanedKey);
    const reading = await aiClient.readPage(page.id as string, image.toString("base64"), await questionNumbers(page.examId));
    page.set({ reading, readStatus: "done" });
    await page.save();
    const batch = await BatchModel.findById(page.batchId);
    if (batch) {
      batch.pagesDone = await PageModel.countDocuments({ batchId: page.batchId, readStatus: { $ne: "pending" } });
      await batch.save();
    }
  }
  const pending = await PageModel.countDocuments({ batchId: page.batchId, readStatus: "pending" });
  if (pending === 0) {
    await enqueue("split_batch", { batchId: String(page.batchId) }, { examId: page.examId, uniqueKey: `split:${page.batchId}` });
  }
}

// ------------------------------------------------------------------ split_batch (cover mode)

function pageInfo(page: { id: string; index: number; usable: boolean; reading: unknown }): PageInfo {
  const identity = (page.reading as AiReadPageResult | null)?.identity;
  return {
    id: page.id,
    index: page.index,
    usable: page.usable,
    kind: identity?.page_kind ?? "unknown",
    rolls: identity?.roll_candidates ?? [],
    name: identity?.student_name ?? null,
    extraSheets: identity?.extra_sheets ?? null,
    uncertain: identity?.uncertain ?? false,
  };
}

export async function splitBatch(payload: Record<string, unknown>): Promise<void> {
  const batch = await BatchModel.findById(payload.batchId);
  if (!batch || batch.status === "done") return;
  const examId = batch.examId;
  batch.status = "splitting";
  await batch.save();

  const old = await ScriptModel.find({ batchId: batch._id }, { _id: 1 });
  await AnswerModel.deleteMany({ scriptId: { $in: old.map((s) => s._id) } });
  await ScriptModel.deleteMany({ batchId: batch._id });

  const pages = await PageModel.find({ batchId: batch._id }).sort({ index: 1 });
  const students = await StudentModel.find({ examId });
  const { groups } = identifyPapers(
    pages.map((p) => pageInfo({ id: p.id as string, index: p.index, usable: p.usable, reading: p.reading })),
    students.map((s) => ({ id: s.id as string, rollNo: s.rollNo, name: s.name })),
  );
  const byId = new Map(pages.map((p) => [p.id as string, p]));

  for (const group of groups) {
    const groupPages = group.pageIds.map((id) => byId.get(id)!);
    let flags: ScriptFlag[] = groupPages
      .filter((p) => !p.usable)
      .map((p) => ({
        code: "UNUSABLE_PAGE",
        message: `Page ${p.index + 1} cannot be read: ${((p.quality as { messages?: string[] }).messages ?? []).join(" ")}`,
      }));
    const confirmed = group.status === "auto";
    if (!confirmed) {
      flags = [...flags, { code: "NEEDS_IDENTITY", message: group.reasons.join(" ") || "Confirm who this paper belongs to." }];
    }
    const script = await ScriptModel.create({
      examId,
      batchId: batch._id,
      source: "scan",
      pageIds: groupPages.map((p) => p._id),
      studentId: confirmed ? group.studentId : null,
      detectedRollNo: group.readRolls[0] ?? null,
      status: confirmed ? "processing" : "needs_identity",
      flags,
      identity: {
        status: group.status,
        coverPageId: group.coverPageId,
        readRolls: group.readRolls,
        readName: group.readName,
        extraSheetsDeclared: group.extraSheetsDeclared,
        extraSheetsFound: group.extraSheetsFound,
        suggestions: group.suggestions,
        reasons: group.reasons,
        notes: group.notes,
      },
    });
    await PageModel.updateMany({ _id: { $in: script.pageIds } }, { scriptId: script._id });
    // Unsure papers wait for the teacher, so no AI quota is spent marking the wrong student's pages.
    if (confirmed) await enqueue("read_script", { scriptId: script.id }, { examId });
  }
  batch.set({ status: "done", scriptCount: groups.length });
  await batch.save();
  await refreshExamStatus(examId);
}

// ------------------------------------------------------------------ read_script

interface Collected {
  texts: string[];
  uncertain: { text: string; reason: string }[];
  illegible: boolean;
  hasDiagram: boolean;
  needsCheck: boolean;
  agreement: number;
  pageIds: Set<string>;
}

export async function readScript(payload: Record<string, unknown>): Promise<void> {
  const script = await ScriptModel.findById(payload.scriptId);
  if (!script) return;
  const questions = await QuestionModel.find({ examId: script.examId }).sort({ number: 1 });
  const numbers = questions.map((q) => q.number);
  const pages = await PageModel.find({ _id: { $in: script.pageIds } }).sort({ index: 1 });

  const collected = new Map<number, Collected>();
  let lastQuestion: number | null = null;
  let rollFromReading: string | null = null;
  let message: string | null = null;
  let orphanText = false;

  for (const page of pages) {
    if (!page.usable) {
      page.readStatus = "skipped";
      await page.save();
      continue;
    }
    let reading = page.readStatus === "done" ? (page.reading as AiReadPageResult | null) : null;
    if (!reading) {
      // Not read yet (QR / pages mode). In cover mode the reading already exists: no new AI call.
      const image = await storage.get(page.cleanedKey);
      reading = await aiClient.readPage(page.id as string, image.toString("base64"), numbers);
      page.set({ reading, readStatus: "done" });
      await page.save();
    }
    message ??= reading.message;
    rollFromReading ??= reading.roll_number;
    for (const ans of reading.answers) {
      const q = ans.question_number ?? lastQuestion;
      if (q === null) {
        orphanText = ans.text.trim().length > 0;
        continue;
      }
      const entry = collected.get(q) ?? {
        texts: [], uncertain: [], illegible: false, hasDiagram: false, needsCheck: false, agreement: 1, pageIds: new Set<string>(),
      };
      if (ans.text.trim()) entry.texts.push(ans.text.trim());
      entry.uncertain.push(...ans.uncertain);
      entry.illegible ||= ans.illegible;
      entry.hasDiagram ||= ans.has_diagram;
      entry.needsCheck ||= ans.needs_check;
      entry.agreement = Math.min(entry.agreement, ans.agreement);
      entry.pageIds.add(page.id as string);
      collected.set(q, entry);
      if (ans.question_number !== null) lastQuestion = ans.question_number;
    }
  }

  await matchStudent(script, script.detectedRollNo ?? rollFromReading);
  let flags = (script.flags as ScriptFlag[]).map((f) => ({ code: f.code, message: f.message }));
  flags = setFlag(flags, "READING_UNAVAILABLE", message);
  flags = setFlag(flags, "ORPHAN_TEXT", orphanText ? "Some text could not be linked to a question number." : null);
  script.set("flags", flags);
  script.status = "grading";
  await script.save();

  for (const question of questions) {
    const entry = collected.get(question.number);
    const text = entry?.texts.join("\n\n") ?? "";
    const existing = await AnswerModel.findOne({ scriptId: script._id, questionId: question._id });
    if (existing?.confirmedBy) continue; // never overwrite the teacher's own transcript
    const notFound = !text.trim();
    const answer =
      existing ??
      new AnswerModel({ examId: script.examId, scriptId: script._id, questionId: question._id, questionNumber: question.number });
    answer.set({
      aiText: text,
      text,
      uncertain: entry?.uncertain ?? [],
      illegible: entry?.illegible ?? false,
      hasDiagram: entry?.hasDiagram ?? false,
      notFound,
      readingAgreement: entry ? entry.agreement : null,
      pageIds: [...(entry?.pageIds ?? [])],
      transcriptStatus: notFound || (entry?.needsCheck ?? true) ? "needs_check" : "confirmed",
      gradeStatus: "pending",
    });
    await answer.save();
    await queueGrade(answer);
  }
  await refreshScript(script._id);
}

// ------------------------------------------------------------------ grade_answer

export async function gradeAnswer(payload: Record<string, unknown>): Promise<void> {
  const answer = await AnswerModel.findById(payload.answerId);
  if (!answer || answer.transcriptStatus !== "confirmed") return;
  const question = await QuestionModel.findById(answer.questionId);
  const exam = await ExamModel.findById(answer.examId);
  if (!question || !exam) return;
  const rubric = await lockedRubricFor(question._id);
  if (!rubric) {
    answer.gradeStatus = "waiting_rubric";
    await answer.save();
    return;
  }
  const settings = await getSettings();
  const previous = await GradeModel.findOne({ answerId: answer._id, status: "ai_graded" }).sort({ createdAt: -1 });
  try {
    const result = await aiClient.grade(
      {
      answer_id: answer.id as string,
      question: question.text,
      rubric: toAiRubric(rubric, question.number),
      transcript: answer.text,
      passes: settings.gradingPasses,
      review_threshold: settings.reviewThreshold,
      },
      { cache: !payload.fresh },
    );
    if (result.rubric_hash !== rubric.hash) throw new Error("Rubric hash mismatch between the API and the AI service");
    await GradeModel.updateMany({ answerId: answer._id, status: "ai_graded" }, { status: "superseded" });
    const grade = await GradeModel.create({
      examId: exam._id,
      questionId: question._id,
      scriptId: answer.scriptId,
      answerId: answer._id,
      teacherId: exam.teacherId,
      transcript: answer.text,
      rubricId: rubric._id,
      rubricVersion: rubric.version,
      rubricHash: rubric.hash,
      aiResult: result,
      aiTotal: result.total,
      maxMarks: result.max_marks,
      confidence: result.confidence,
      needsReview: result.needs_review,
      regradeCheck: previous ? compareRegrade(previous, result, answer.text, rubric.hash) : null,
    });
    answer.set({ gradeId: grade._id, gradeStatus: "graded", gradeError: null });
    await answer.save();
  } catch (error) {
    // A usage limit only postpones the marking; the job continues by itself later.
    if (error instanceof AiQuotaError) answer.set({ gradeStatus: "queued", gradeError: error.message });
    else answer.set({ gradeStatus: "failed", gradeError: error instanceof Error ? error.message : String(error) });
    await answer.save();
    throw error;
  }
  await refreshScript(answer.scriptId);
  await enqueue(
    "consistency_check",
    { questionId: String(question._id) },
    { examId: exam._id, uniqueKey: `consistency:${question.id}`, delayMs: 3000 },
  );
}

/**
 * Marking the same transcript against the same rubric should give (nearly) the same marks. If a
 * point moved by more than 1 mark, or the total by more than 10%, the teacher must decide which
 * result stands. (A changed transcript or rubric is expected to change the marks: no check then.)
 */
export function compareRegrade(
  previous: { _id: Types.ObjectId; transcript: string; rubricHash: string; aiTotal: number; maxMarks: number; aiResult: unknown },
  result: { total: number; points: { point_id: string; marks: number }[] },
  transcript: string,
  rubricHash: string,
) {
  if (previous.transcript !== transcript || previous.rubricHash !== rubricHash) return null;
  const before = new Map(
    ((previous.aiResult as { points?: { point_id: string; marks: number }[] }).points ?? []).map((p) => [p.point_id, p.marks]),
  );
  const points = result.points
    .filter((p) => before.has(p.point_id) && Math.abs(before.get(p.point_id)! - p.marks) > 1e-9)
    .map((p) => ({ pointId: p.point_id, before: before.get(p.point_id)!, after: p.marks }));
  const bigPoint = points.some((p) => Math.abs(p.after - p.before) > 1 + 1e-9);
  const bigTotal = Math.abs(result.total - previous.aiTotal) > 0.1 * previous.maxMarks + 1e-9;
  if (!bigPoint && !bigTotal) return null;
  return { previousGradeId: previous._id, previousTotal: previous.aiTotal, newTotal: result.total, points, resolution: "open" };
}

// ------------------------------------------------------------------ consistency_check

export async function consistencyCheck(payload: Record<string, unknown>): Promise<void> {
  const question = await QuestionModel.findById(payload.questionId);
  if (!question) return;
  const answers = await AnswerModel.find({ questionId: question._id, gradeId: { $ne: null } });
  const grades = await GradeModel.find({ _id: { $in: answers.map((a) => a.gradeId) } });
  const gradeById = new Map(grades.map((g) => [String(g._id), g]));
  const items = answers
    .filter((a) => a.text.trim() && gradeById.has(String(a.gradeId)))
    .map((a) => ({ id: a.id as string, text: a.text, marks: effectiveTotal(gradeById.get(String(a.gradeId))!) }));
  if (items.length < 2) return;

  const result = await aiClient.consistency(question.maxMarks, items);
  const resolved = await FindingModel.find({ questionId: question._id, status: "resolved" });
  const resolvedPairs = new Set(resolved.map((f) => [String(f.answerA), String(f.answerB)].sort().join(":")));
  await FindingModel.deleteMany({ questionId: question._id, status: "open" });
  const fresh = result.findings.filter((f) => !resolvedPairs.has([f.a, f.b].sort().join(":")));
  if (fresh.length) {
    await FindingModel.insertMany(
      fresh.map((f) => ({
        examId: question.examId,
        questionId: question._id,
        answerA: f.a,
        answerB: f.b,
        similarity: f.similarity,
        marksA: f.marks_a,
        marksB: f.marks_b,
        method: result.method,
      })),
    );
  }
}

export const jobHandlers: Record<JobType, JobHandler> = {
  process_batch: processBatch,
  read_page: readPageJob,
  split_batch: splitBatch,
  read_script: readScript,
  grade_answer: gradeAnswer,
  consistency_check: consistencyCheck,
};
