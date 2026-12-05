/**
 * Papers identified from their cover pages (no QR codes), the daily AI limit, repeated uploads and
 * re-marking checks. Real (in-memory) MongoDB; the AI service is mocked.
 */
import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { JobModel, runQueuedJobs } from "../../src/lib/jobs.js";
import { jobHandlers } from "../../src/modules/pipeline/processors.js";
import { AnswerModel } from "../../src/modules/scripts/script.models.js";
import { AiQuotaError, aiClient, type AiGradeResult, type AiReadPageResult } from "../../src/services/aiClient.js";
import { examWithQuestion, POINTS, resetDb, signUp, startDb, stopDb } from "../helpers.js";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await resetDb();
  vi.restoreAllMocks();
});

type Agent = ReturnType<typeof request.agent>;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function grade(p1: number, p2: number): AiGradeResult {
  return {
    answer_id: "x", total: p1 + p2, max_marks: 6, confidence: 0.9, needs_review: false, flags: [],
    points: [
      { point_id: "Q1-P1", max_marks: 4, marks: p1, status: p1 ? "partial" : "missing", evidence: p1 ? "light" : null,
        evidence_verified: true, evidence_score: 100, reason: "ok", confidence: 0.9, agreement: 1, pass_marks: [p1, p1, p1], judge: null, flags: [] },
      { point_id: "Q1-P2", max_marks: 2, marks: p2, status: p2 ? "covered" : "missing", evidence: p2 ? "chlorophyll" : null,
        evidence_verified: true, evidence_score: 100, reason: "ok", confidence: 0.9, agreement: 1, pass_marks: [p2, p2, p2], judge: null, flags: [] },
    ],
    passes: [], provider: "gemini", model: "gemini-3.1-flash-lite", judge_provider: null, prompt_version: "grade_points.v1", rubric_hash: "h1",
  };
}

async function lockRubric(agent: Agent, questionId: string) {
  vi.spyOn(aiClient, "validateRubric").mockResolvedValue({ valid: true, issues: [], hash: "h1" });
  expect((await agent.put(`/api/questions/${questionId}/rubric`).send({ points: POINTS })).status).toBe(200);
  expect((await agent.post(`/api/questions/${questionId}/rubric/lock`)).status).toBe(200);
}

async function xlsx(rows: string[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Class");
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}

function reading(kind: string, roll: string | null, name: string | null, extra: number | null, text: string): AiReadPageResult {
  return {
    page_id: "p", roll_number: roll, needs_check: false, reads: [], provider: "gemini", model: "m", second_reader: "gemini:m",
    prompt_version: "read_page.v2", message: null,
    identity: { page_kind: kind as "cover", roll_candidates: roll ? [roll] : [], student_name: name, extra_sheets: extra, uncertain: false },
    answers: text ? [{ question_number: 1, text, uncertain: [], illegible: false, has_diagram: false, agreement: 1, needs_check: false }] : [],
  };
}

function mockScanService(pages: AiReadPageResult[]) {
  vi.spyOn(aiClient, "health").mockResolvedValue({
    status: "ok", provider: "gemini", model: "gemini-3.1-flash-lite", judge_provider: "none", second_reader: "same",
    embedding_provider: "none", grading_passes: 3, review_threshold: 0.75, prompts: {},
  });
  vi.spyOn(aiClient, "pdfPages").mockImplementation(async (_b64, start) => ({
    page_count: pages.length,
    pages: start === 0 ? pages.map((_, index) => ({ index, image_b64: PNG.toString("base64") })) : [],
  }));
  vi.spyOn(aiClient, "processImage").mockResolvedValue({
    cleaned_b64: PNG.toString("base64"), qr_codes: [], cover: null, perspective_corrected: false, rotation_degrees: 0,
    quality: { width: 1600, height: 2200, sharpness: 200, edge_ratio: 3, paper_brightness: 230, ink_contrast: 150, lighting_spread: 10,
      ink_ratio: 0.05, problems: [], messages: [], usable: true },
  });
  let i = 0;
  return vi.spyOn(aiClient, "readPage").mockImplementation(async (pageId) => ({ ...pages[i++]!, page_id: pageId }));
}

describe("identifying papers from cover pages", () => {
  it("imports an Excel class list, splits by cover page, and asks only about unsure papers", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);
    const file = await xlsx([["Roll No", "Student Name"], ["233101", "Ali Raza"], ["233102", "Hira Khan"], ["233103", "Usman Tariq"]]);
    const imported = await agent.post(`/api/exams/${examId}/students/import-file`).attach("file", file, "class.xlsx");
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    expect(imported.body.added).toBe(3);

    await lockRubric(agent, questionId);
    const reads = mockScanService([
      reading("cover", "233101", "Ali Raza", 1, "Light energy becomes chemical energy."),
      reading("extra_sheet", null, null, null, "Chlorophyll absorbs light."),
      reading("cover", "233l02", "Hira Khan", null, "Plants use light."),
      reading("continuation", null, null, null, "More text."),
    ]);
    vi.spyOn(aiClient, "grade").mockResolvedValue(grade(4, 2));
    vi.spyOn(aiClient, "consistency").mockResolvedValue({ method: "word-tfidf", threshold: 0.75, findings: [] });

    const up = await agent.post(`/api/exams/${examId}/batches`).field("splitMode", "cover").attach("file", Buffer.from("%PDF-1"), {
      filename: "stack.pdf", contentType: "application/pdf",
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    await runQueuedJobs(jobHandlers);
    expect(reads).toHaveBeenCalledTimes(4); // each page read once; never again to make answers

    const scripts = (await agent.get(`/api/exams/${examId}/scripts`)).body.scripts;
    expect(scripts.map((s: { status: string; pageCount: number }) => [s.status, s.pageCount])).toEqual([
      ["graded", 2],
      ["needs_identity", 2],
    ]);
    expect(scripts[0].student.rollNo).toBe("233101");

    const who = (await agent.get(`/api/exams/${examId}/identity`)).body;
    expect(who.waiting).toHaveLength(1);
    expect(who.waiting[0].suggestions[0].rollNo).toBe("233102");
    expect(who.waiting[0].reasons[0]).toMatch(/not on the class list/);
    expect(who.noPaper.map((s: { rollNo: string }) => s.rollNo)).toEqual(["233103"]);

    const hira = who.waiting[0];
    const confirm = await agent.patch(`/api/scripts/${hira.id}`).send({ studentId: hira.suggestions[0].id });
    expect(confirm.status).toBe(200);
    await runQueuedJobs(jobHandlers);
    const after = (await agent.get(`/api/scripts/${hira.id}`)).body;
    expect(after.script.status).toBe("graded");
    expect(after.student.name).toBe("Hira Khan");
    expect(reads).toHaveBeenCalledTimes(4);
  });

  it("refuses cover-page reading without a real AI model or a class list", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId } = await examWithQuestion(agent);
    const send = () =>
      agent.post(`/api/exams/${examId}/batches`).field("splitMode", "cover").attach("file", PNG, { filename: "a.png", contentType: "image/png" });
    expect((await send()).body.error).toMatch(/class list first/);
    await agent.post(`/api/exams/${examId}/students`).send({ rollNo: "1", name: "A" });
    vi.spyOn(aiClient, "health").mockResolvedValue({
      status: "ok", provider: "fake", model: "fake", judge_provider: "none", second_reader: "same", embedding_provider: "none",
      grading_passes: 3, review_threshold: 0.75, prompts: {},
    });
    expect((await send()).body.error).toMatch(/needs a real AI model/);
  });

  it("joins an extra sheet that was taken for a new paper", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);
    await agent.post(`/api/exams/${examId}/students/import`).send({ csv: "233101,Ali Raza\n233102,Hira Khan" });
    await lockRubric(agent, questionId);
    mockScanService([
      reading("cover", "233101", "Ali Raza", null, "Light energy."),
      reading("cover", null, null, null, "Chlorophyll."),
    ]);
    vi.spyOn(aiClient, "grade").mockResolvedValue(grade(4, 2));
    vi.spyOn(aiClient, "consistency").mockResolvedValue({ method: "word-tfidf", threshold: 0.75, findings: [] });
    await agent.post(`/api/exams/${examId}/batches`).field("splitMode", "cover").attach("file", Buffer.from("%PDF-2"), {
      filename: "s.pdf", contentType: "application/pdf",
    });
    await runQueuedJobs(jobHandlers);
    const who = (await agent.get(`/api/exams/${examId}/identity`)).body;
    expect(who.waiting).toHaveLength(1);
    const merged = await agent.post(`/api/scripts/${who.waiting[0].id}/merge-previous`);
    expect(merged.status, JSON.stringify(merged.body)).toBe(200);
    await runQueuedJobs(jobHandlers);
    const scripts = (await agent.get(`/api/exams/${examId}/scripts`)).body.scripts;
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatchObject({ pageCount: 2, status: "graded" });
    const answer = await AnswerModel.findOne({ scriptId: scripts[0].id });
    expect(answer!.text).toContain("Chlorophyll");
  });
});

describe("free-tier safety", () => {
  it("warns before the same file is uploaded twice", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId } = await examWithQuestion(agent);
    vi.spyOn(aiClient, "pdfPages").mockResolvedValue({ page_count: 0, pages: [] });
    const send = (force = false) =>
      agent
        .post(`/api/exams/${examId}/batches`)
        .field("splitMode", "qr")
        .field("force", String(force))
        .attach("file", Buffer.from("%PDF-same"), { filename: "x.pdf", contentType: "application/pdf" });
    expect((await send()).status).toBe(201);
    const again = await send();
    expect(again.status).toBe(409);
    expect(again.body.details.code).toBe("DUPLICATE_UPLOAD");
    expect((await send(true)).status).toBe(201);
  });

  it("postpones marking when the AI limit is reached, without failing or using an attempt", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);
    await lockRubric(agent, questionId);
    const resumeAt = new Date(Date.now() + 3_600_000);
    vi.spyOn(aiClient, "grade").mockRejectedValue(new AiQuotaError(resumeAt, true));
    await agent.post(`/api/exams/${examId}/scripts/typed`).send({ rollNo: "1", answers: [{ questionId, text: "Light energy." }] });
    await runQueuedJobs(jobHandlers);
    const job = await JobModel.findOne({ type: "grade_answer" });
    expect(job).toMatchObject({ status: "queued", attempts: 0 });
    expect(job!.runAfter.getTime()).toBe(resumeAt.getTime());
    const answer = await AnswerModel.findOne({ examId });
    expect(answer!.gradeStatus).toBe("queued");
    expect(answer!.gradeError).toMatch(/daily limit/);
    expect((await agent.get("/api/ai-status")).status).toBe(200);
  });

  it("asks the teacher when marking the same answer again moves the marks a lot", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);
    await lockRubric(agent, questionId);
    vi.spyOn(aiClient, "consistency").mockResolvedValue({ method: "word-tfidf", threshold: 0.75, findings: [] });
    const gradeSpy = vi.spyOn(aiClient, "grade").mockResolvedValueOnce(grade(4, 2)).mockResolvedValueOnce(grade(1, 0));
    const typed = await agent.post(`/api/exams/${examId}/scripts/typed`).send({ rollNo: "1", answers: [{ questionId, text: "Light energy." }] });
    await runQueuedJobs(jobHandlers);
    let detail = (await agent.get(`/api/scripts/${typed.body.script._id}`)).body;
    const answerId = detail.questions[0].answer._id;
    const firstGradeId = detail.questions[0].grade._id;

    expect((await agent.post(`/api/answers/${answerId}/regrade`)).status).toBe(200);
    await runQueuedJobs(jobHandlers);
    expect(gradeSpy.mock.calls[1]![1]).toEqual({ cache: false }); // re-marking never reuses a saved answer
    detail = (await agent.get(`/api/scripts/${typed.body.script._id}`)).body;
    const check = detail.questions[0].grade.regradeCheck;
    expect(check).toMatchObject({ previousTotal: 6, newTotal: 1, resolution: "open" });
    expect(detail.script.needsReview).toBe(true);

    const keep = await agent.post(`/api/grades/${detail.questions[0].grade._id}/regrade-check`).send({ keep: "previous" });
    expect(keep.status).toBe(200);
    detail = (await agent.get(`/api/scripts/${typed.body.script._id}`)).body;
    expect(detail.questions[0].grade._id).toBe(firstGradeId);
    expect(detail.script.aiTotal).toBe(6);
  });
});
