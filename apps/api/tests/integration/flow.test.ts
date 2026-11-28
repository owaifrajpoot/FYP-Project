/**
 * End-to-end API flow against a real (in-memory) MongoDB, with the AI service mocked:
 * register → exam → question → draft rubric → lock → grade → override → approve.
 */
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app.js";
import { aiClient } from "../../src/services/aiClient.js";

let mongo: MongoMemoryServer;
const app = createApp();

const POINTS = [
  { id: "Q1-P1", description: "Light energy is converted into chemical energy", type: "required", marks: 4,
    allow_partial: true, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
  { id: "Q1-P2", description: "Chlorophyll absorbs light", type: "required", marks: 2,
    allow_partial: false, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
];

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
  vi.restoreAllMocks();
});

async function signUp(email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send({ name: "Teacher", email, password: "secret123" });
  expect(res.status).toBe(201);
  return agent;
}

async function examWithQuestion(agent: ReturnType<typeof request.agent>) {
  const exam = await agent.post("/api/exams").send({ title: "Biology Quiz 1", course: "BIO-101" });
  expect(exam.status).toBe(201);
  const q = await agent.post(`/api/exams/${exam.body.exam._id}/questions`).send({
    number: 1,
    text: "Explain photosynthesis.",
    modelAnswer: "Plants convert light energy into chemical energy using chlorophyll.",
    maxMarks: 6,
  });
  expect(q.status).toBe(201);
  return { examId: exam.body.exam._id as string, questionId: q.body.question._id as string };
}

describe("auth", () => {
  it("registers, reads the session, logs out", async () => {
    const agent = await signUp("a@uni.edu.pk");
    expect((await agent.get("/api/auth/me")).body.user.email).toBe("a@uni.edu.pk");
    await agent.post("/api/auth/logout");
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("rejects duplicate emails, weak passwords and wrong passwords", async () => {
    await signUp("b@uni.edu.pk");
    const dup = await request(app).post("/api/auth/register").send({ name: "Other Teacher", email: "b@uni.edu.pk", password: "secret123" });
    expect(dup.status).toBe(409);
    const weak = await request(app).post("/api/auth/register").send({ name: "Other Teacher", email: "c@uni.edu.pk", password: "short" });
    expect(weak.status).toBe(400);
    const wrong = await request(app).post("/api/auth/login").send({ email: "b@uni.edu.pk", password: "nope12345" });
    expect(wrong.status).toBe(401);
  });

  it("protects exam routes", async () => {
    expect((await request(app).get("/api/exams")).status).toBe(401);
  });
});

describe("rubric and grading flow", () => {
  it("drafts, locks, grades, overrides and approves", async () => {
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);

    vi.spyOn(aiClient, "draftRubric").mockResolvedValue({
      rubric: { question_id: "Q1", max_marks: 6, points: POINTS as never },
      issues: [], provider: "fake", model: "fake", prompt_version: "rubric_draft.v1",
    });
    const draft = await agent.post(`/api/questions/${questionId}/rubric/draft`);
    expect(draft.status).toBe(201);
    expect(draft.body.rubric.version).toBe(1);

    // Grading is refused until the rubric is locked.
    const early = await agent.post(`/api/questions/${questionId}/grades`).send({ studentLabel: "S1", transcript: "x" });
    expect(early.status).toBe(409);

    vi.spyOn(aiClient, "validateRubric").mockResolvedValue({ valid: true, issues: [], hash: "h1" });
    const lock = await agent.post(`/api/questions/${questionId}/rubric/lock`);
    expect(lock.status).toBe(200);
    expect(lock.body.rubric.locked).toBe(true);
    expect((await agent.get(`/api/exams/${examId}`)).body.exam.status).toBe("rubric_locked");

    vi.spyOn(aiClient, "grade").mockResolvedValue({
      answer_id: "x", total: 4, max_marks: 6, confidence: 0.9, needs_review: false, flags: [],
      points: [
        { point_id: "Q1-P1", max_marks: 4, marks: 4, status: "covered", evidence: "light to chemical", evidence_verified: true,
          evidence_score: 100, reason: "ok", confidence: 0.9, agreement: 1, pass_marks: [4, 4, 4], judge: null, flags: [] },
        { point_id: "Q1-P2", max_marks: 2, marks: 0, status: "missing", evidence: null, evidence_verified: false,
          evidence_score: 0, reason: "not mentioned", confidence: 0.9, agreement: 1, pass_marks: [0, 0, 0], judge: null, flags: [] },
      ],
      passes: [], provider: "fake", model: "fake", judge_provider: null, prompt_version: "grade_points.v1", rubric_hash: "h1",
    });
    const graded = await agent.post(`/api/questions/${questionId}/grades`).send({ studentLabel: "Ali", transcript: "light to chemical" });
    expect(graded.status).toBe(201);
    const gradeId = graded.body.grade._id as string;
    expect(graded.body.grade.aiTotal).toBe(4);

    const tooMany = await agent.post(`/api/grades/${gradeId}/overrides`).send({ pointId: "Q1-P2", marks: 3 });
    expect(tooMany.status).toBe(400);
    const override = await agent.post(`/api/grades/${gradeId}/overrides`).send({ pointId: "Q1-P2", marks: 2, reason: "Mentions green pigment" });
    expect(override.status).toBe(200);
    expect(override.body.effectiveMarks["Q1-P2"]).toBe(2);

    const approved = await agent.post(`/api/grades/${gradeId}/approve`);
    expect(approved.body.grade.status).toBe("approved");
    expect(approved.body.grade.finalTotal).toBe(6);
    expect((await agent.post(`/api/grades/${gradeId}/approve`)).status).toBe(409);

    // Editing after locking creates version 2 instead of changing version 1.
    vi.spyOn(aiClient, "validateRubric").mockResolvedValue({ valid: true, issues: [], hash: "h2" });
    const edit = await agent.put(`/api/questions/${questionId}/rubric`).send({ points: POINTS });
    expect(edit.body.rubric.version).toBe(2);
    expect(edit.body.rubric.locked).toBe(false);
  });

  it("refuses to lock a rubric with errors", async () => {
    const agent = await signUp("e@uni.edu.pk");
    const { questionId } = await examWithQuestion(agent);
    vi.spyOn(aiClient, "validateRubric").mockResolvedValue({
      valid: false, hash: "h", issues: [{ severity: "error", code: "MARKS_SUM_MISMATCH", message: "Sum is 5", point_id: null }],
    });
    await agent.put(`/api/questions/${questionId}/rubric`).send({ points: POINTS });
    const lock = await agent.post(`/api/questions/${questionId}/rubric/lock`);
    expect(lock.status).toBe(422);
    expect(lock.body.details.issues[0].code).toBe("MARKS_SUM_MISMATCH");
  });

  it("hides other teachers' exams", async () => {
    const owner = await signUp("o@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(owner);
    const other = await signUp("x@uni.edu.pk");
    expect((await other.get(`/api/exams/${examId}`)).status).toBe(404);
    expect((await other.get(`/api/questions/${questionId}/rubric`)).status).toBe(404);
    expect((await other.get("/api/exams")).body.exams).toHaveLength(0);
  });
});
