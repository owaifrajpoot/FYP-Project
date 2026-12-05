/**
 * Full pipeline against the REAL AI service (fake provider) and an in-memory MongoDB:
 * upload a scanned PDF of handwritten scripts → pages cleaned and quality-checked → split per
 * student by cover-sheet QR codes → read → teacher confirms transcripts → graded → approved → exported.
 *
 * Needs:  E2E_AI_URL (running AI service), E2E_SAMPLES (folder made by `python -m app.devtools.synth`).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runQueuedJobs } from "../../src/lib/jobs.js";
import { ExamModel } from "../../src/modules/exams/exam.model.js";
import { jobHandlers } from "../../src/modules/pipeline/processors.js";
import { signUp, startDb, stopDb, type Agent } from "../helpers.js";

const SAMPLES = process.env.E2E_SAMPLES ?? "../../services/ai/samples";
const EXAM_ID = new Types.ObjectId("64656d6f2d6578616d2d3031");

interface Truth {
  questions: Record<string, string>;
  pages: { file: string; severity: string; roll_no: string; answers: Record<string, string> }[];
}

let agent: Agent;
let truth: Truth;
const questionIds: Record<number, string> = {};

beforeAll(async () => {
  await startDb();
  truth = JSON.parse(await readFile(path.join(SAMPLES, "truth.json"), "utf8")) as Truth;
  agent = await signUp("teacher@uni.edu.pk");
  const me = (await agent.get("/api/auth/me")).body.user;
  await ExamModel.create({ _id: EXAM_ID, teacherId: me.id, title: "E2E Biology", course: "BIO-101" });
  for (const [number, text] of Object.entries(truth.questions)) {
    const q = await agent.post(`/api/exams/${EXAM_ID}/questions`).send({
      number: Number(number), text, modelAnswer: text, maxMarks: 4,
    });
    expect(q.status).toBe(201);
    questionIds[Number(number)] = q.body.question._id;
    const points = [
      { id: `Q${number}-P1`, description: Number(number) === 1 ? "Light energy is converted into chemical energy" : "Mitosis makes two identical cells",
        type: "required", marks: 2, allow_partial: true, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
      { id: `Q${number}-P2`, description: Number(number) === 1 ? "Chlorophyll absorbs the light" : "Meiosis makes four cells with half the chromosomes",
        type: "required", marks: 2, allow_partial: true, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
    ];
    expect((await agent.put(`/api/questions/${q.body.question._id}/rubric`).send({ points })).body.valid).toBe(true);
    expect((await agent.post(`/api/questions/${q.body.question._id}/rubric/lock`)).status).toBe(200);
  }
  await agent.post(`/api/exams/${EXAM_ID}/students/import`).send({
    csv: "Roll No,Name\n233101,Ali Raza\n233102,Hira Khan\n233103,Usman Tariq\n",
  });
}, 180_000);

afterAll(stopDb);

describe("scanned scripts end to end", () => {
  it("splits, identifies, reads, grades and exports a batch of phone photos", async () => {
    const pdf = await readFile(path.join(SAMPLES, "batch-normal.pdf"));
    const upload = await agent
      .post(`/api/exams/${EXAM_ID}/batches`)
      .field("splitMode", "qr")
      .attach("file", pdf, { filename: "batch-normal.pdf", contentType: "application/pdf" });
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    await runQueuedJobs(jobHandlers);

    const batches = (await agent.get(`/api/exams/${EXAM_ID}/batches`)).body.batches;
    expect(batches[0]).toMatchObject({ status: "done", pageCount: 6, pagesDone: 6, scriptCount: 3, unusablePages: 0 });

    const scripts = (await agent.get(`/api/exams/${EXAM_ID}/scripts`)).body.scripts;
    expect(scripts.map((s: { student: { rollNo: string } }) => s.student?.rollNo).sort()).toEqual(["233101", "233102", "233103"]);
    for (const s of scripts) {
      expect(s.pageCount).toBe(2);
      expect(s.status).toBe("needs_check"); // the fake provider cannot read, so the teacher types
      expect(s.flags.map((f: { code: string }) => f.code)).toContain("READING_UNAVAILABLE");
    }

    // The teacher sees the cleaned page and types what the student wrote.
    for (const s of scripts) {
      const detail = (await agent.get(`/api/scripts/${s.id}`)).body;
      const image = await agent.get(`/api/pages/${detail.pages[0].id}/image`).buffer(true);
      expect(image.status).toBe(200);
      expect(image.headers["content-type"]).toContain("image/png");
      for (const q of detail.questions) {
        expect(q.answer.transcriptStatus).toBe("needs_check");
        const page = truth.pages.find((p) => p.severity === "normal" && p.roll_no === s.student.rollNo && p.answers[q.number]);
        const res = await agent.put(`/api/answers/${q.answer._id}/transcript`).send({ text: page?.answers[q.number] ?? "" });
        expect(res.status).toBe(200);
      }
    }
    await runQueuedJobs(jobHandlers);

    const graded = (await agent.get(`/api/exams/${EXAM_ID}/scripts`)).body.scripts;
    expect(graded.every((s: { status: string }) => s.status === "graded")).toBe(true);
    const usman = graded.find((s: { student: { rollNo: string } }) => s.student.rollNo === "233103");
    const usmanDetail = (await agent.get(`/api/scripts/${usman.id}`)).body;
    const q2 = usmanDetail.questions.find((q: { number: number }) => q.number === 2);
    expect(q2.grade.aiResult.flags.map((f: { code: string }) => f.code)).toContain("INJECTION_SUSPECTED");
    expect(usman.needsReview).toBe(true);

    const ali = graded.find((s: { student: { rollNo: string } }) => s.student.rollNo === "233101");
    expect((await agent.post(`/api/scripts/${ali.id}/approve`)).status).toBe(200);
    const results = (await agent.get(`/api/exams/${EXAM_ID}/results`)).body;
    expect(results.stats).toMatchObject({ scripts: 3, graded: 3, approved: 1, maxTotal: 8 });
    const csv = await agent.get(`/api/exams/${EXAM_ID}/results.csv`);
    expect(csv.text).toContain("Usman Tariq");
  }, 300_000);

  it("rejects unreadable photos with clear reasons", async () => {
    const pdf = await readFile(path.join(SAMPLES, "batch-bad.pdf"));
    const upload = await agent
      .post(`/api/exams/${EXAM_ID}/batches`)
      .field("splitMode", "pages")
      .field("pagesPerScript", "2")
      .attach("file", pdf, { filename: "batch-bad.pdf", contentType: "application/pdf" });
    expect(upload.status).toBe(201);
    await runQueuedJobs(jobHandlers);
    const batch = (await agent.get(`/api/exams/${EXAM_ID}/batches`)).body.batches[0];
    expect(batch).toMatchObject({ status: "done", pageCount: 6, unusablePages: 6, scriptCount: 3 });
    const scripts = (await agent.get(`/api/exams/${EXAM_ID}/scripts`)).body.scripts;
    const fromBad = scripts.filter((s: { flags: { code: string }[] }) => s.flags.some((f) => f.code === "UNUSABLE_PAGE"));
    expect(fromBad).toHaveLength(3);
    expect(fromBad[0].flags.find((f: { code: string }) => f.code === "UNUSABLE_PAGE").message).toMatch(/blurry/i);
  }, 300_000);
});
