/**
 * The scan-to-marks pipeline, run by background jobs:
 *
 *   process_batch     PDF → pages → quality check + cleanup → split into one script per student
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
import { aiClient } from "../../services/aiClient.js";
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

type Id = Types.ObjectId | string;
type ScriptFlag = { code: string; message: string };

const PDF_CHUNK = 4;

// ------------------------------------------------------------------ helpers

export async function lockedRubricFor(questionId: Id) {
  const rubric = await RubricModel.findOne({ questionId }).sort({ version: -1 });
  return rubric?.locked ? rubric : null;
}

/** Queue grading for an answer whose transcript is confirmed (or mark it waiting for a rubric). */
export async function queueGrade(answer: AnswerDoc): Promise<void> {
  if (answer.transcriptStatus !== "confirmed") return;
  if (!(await lockedRubricFor(answer.questionId))) {
    answer.gradeStatus = "waiting_rubric";
    await answer.save();
    return;
  }
  answer.gradeStatus = "queued";
  answer.gradeError = null;
  await answer.save();
  await enqueue("grade_answer", { answerId: answer.id }, { examId: answer.examId, uniqueKey: `grade:${answer.id}` });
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
  if (script.status !== "approved") {
    if (answers.some((a) => a.transcriptStatus === "needs_check")) script.status = "needs_check";
    else if (allGraded) script.status = "graded";
    else if (answers.length) script.status = "grading";
  }
  if (grades.length) {
    script.aiTotal = grades.reduce((s, g) => s + g.aiTotal, 0);
    script.finalTotal = grades.reduce((s, g) => s + effectiveTotal(g), 0);
    script.confidence = Math.min(...grades.map((g) => g.confidence));
  }
  script.needsReview = grades.some((g) => g.needsReview && g.overrides.length === 0) || script.flags.length > 0;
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

    // Split pages into one script per student.
    const pages = await PageModel.find({ batchId: batch._id }).sort({ index: 1 });
    const groups: (typeof pages)[] = [];
    if (batch.pagesPerScript > 0) {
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
      if (batch.pagesPerScript === 0 && !coverPage) {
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
    const image = await storage.get(page.cleanedKey);
    const reading = await aiClient.readPage(page.id as string, image.toString("base64"), numbers);
    page.set({ reading, readStatus: "done" });
    await page.save();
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
  try {
    const result = await aiClient.grade({
      answer_id: answer.id as string,
      question: question.text,
      rubric: toAiRubric(rubric, question.number),
      transcript: answer.text,
      passes: settings.gradingPasses,
      review_threshold: settings.reviewThreshold,
    });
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
    });
    answer.set({ gradeId: grade._id, gradeStatus: "graded", gradeError: null });
    await answer.save();
  } catch (error) {
    answer.set({ gradeStatus: "failed", gradeError: error instanceof Error ? error.message : String(error) });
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
  read_script: readScript,
  grade_answer: gradeAnswer,
  consistency_check: consistencyCheck,
};
