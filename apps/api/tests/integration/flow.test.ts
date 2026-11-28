/**
 * API flows against a real (in-memory) MongoDB, with the AI service mocked.
 */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { runQueuedJobs } from "../../src/lib/jobs.js";
import { jobHandlers } from "../../src/modules/pipeline/processors.js";
import { aiClient, type AiGradeResult } from "../../src/services/aiClient.js";
import { app, examWithQuestion, POINTS, resetDb, signUp, startDb, stopDb } from "../helpers.js";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await resetDb();
  vi.restoreAllMocks();
});

function gradeResult(p1: number, p2: number, needsReview = false): AiGradeResult {
  return {
    answer_id: "x", total: p1 + p2, max_marks: 6, confidence: needsReview ? 0.5 : 0.9, needs_review: needsReview, flags: [],
    points: [
      { point_id: "Q1-P1", max_marks: 4, marks: p1, status: p1 === 4 ? "covered" : p1 ? "partial" : "missing", evidence: p1 ? "light to chemical" : null,
        evidence_verified: true, evidence_score: 100, reason: "ok", confidence: 0.9, agreement: 1, pass_marks: [p1, p1, p1], judge: null, flags: [] },
      { point_id: "Q1-P2", max_marks: 2, marks: p2, status: p2 ? "covered" : "missing", evidence: p2 ? "chlorophyll" : null,
        evidence_verified: true, evidence_score: 100, reason: "ok", confidence: 0.9, agreement: 1, pass_marks: [p2, p2, p2], judge: null, flags: [] },
    ],
    passes: [], provider: "fake", model: "fake", judge_provider: null, prompt_version: "grade_points.v1", rubric_hash: "h1",
  };
}

async function lockRubric(agent: ReturnType<typeof request.agent>, questionId: string) {
  vi.spyOn(aiClient, "validateRubric").mockResolvedValue({ valid: true, issues: [], hash: "h1" });
  expect((await agent.put(`/api/questions/${questionId}/rubric`).send({ points: POINTS })).status).toBe(200);
  expect((await agent.post(`/api/questions/${questionId}/rubric/lock`)).status).toBe(200);
}

describe("auth and accounts", () => {
  it("makes the first account an admin and later ones teachers", async () => {
    const first = await signUp("first@uni.edu.pk");
    expect((await first.get("/api/auth/me")).body.user.role).toBe("admin");
    const second = await signUp("second@uni.edu.pk");
    expect((await second.get("/api/auth/me")).body.user.role).toBe("teacher");
    expect((await second.get("/api/admin/users")).status).toBe(403);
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

  it("lets admins disable registration, create users, deactivate and reset passwords", async () => {
    const admin = await signUp("admin@uni.edu.pk");
    expect((await admin.put("/api/admin/settings").send({ allowRegistration: false })).status).toBe(200);
    const blocked = await request(app).post("/api/auth/register").send({ name: "Someone", email: "s@uni.edu.pk", password: "secret123" });
    expect(blocked.status).toBe(403);

    const created = await admin.post("/api/admin/users").send({ name: "New Teacher", email: "new@uni.edu.pk" });
    expect(created.status).toBe(201);
    const temp = created.body.temporaryPassword as string;
    const teacher = request.agent(app);
    expect((await teacher.post("/api/auth/login").send({ email: "new@uni.edu.pk", password: temp })).status).toBe(200);

    await admin.patch(`/api/admin/users/${created.body.user.id}`).send({ active: false });
    expect((await teacher.get("/api/auth/me")).status).toBe(401); // signed out immediately
    expect((await teacher.post("/api/auth/login").send({ email: "new@uni.edu.pk", password: temp })).status).toBe(403);

    const self = (await admin.get("/api/auth/me")).body.user.id;
    expect((await admin.patch(`/api/admin/users/${self}`).send({ active: false })).status).toBe(400);
    expect((await admin.get("/api/admin/audit")).body.entries.length).toBeGreaterThan(2);
  });

  it("changes passwords and ends other sessions", async () => {
    const a = await signUp("p@uni.edu.pk");
    const other = request.agent(app);
    await other.post("/api/auth/login").send({ email: "p@uni.edu.pk", password: "secret123" });
    expect((await a.post("/api/auth/password").send({ currentPassword: "wrong", newPassword: "newpass123" })).status).toBe(400);
    expect((await a.post("/api/auth/password").send({ currentPassword: "secret123", newPassword: "newpass123" })).status).toBe(200);
    expect((await a.get("/api/auth/me")).status).toBe(200);
    expect((await other.get("/api/auth/me")).status).toBe(401);
  });
});

describe("rubric, typed scripts, grading and results", () => {
  it("runs the whole flow for typed answers", async () => {
    await signUp("admin0@uni.edu.pk"); // first user is admin; the teacher below is a normal teacher
    const agent = await signUp("t@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(agent);

    const roster = await agent.post(`/api/exams/${examId}/students/import`).send({
      csv: "Roll No,Name,Section\n233101,Ali Raza,A\n233102,Hira Khan,A\n,Missing Roll,A\n",
    });
    expect(roster.body).toMatchObject({ added: 2 });
    expect(roster.body.errors).toHaveLength(1);

    // Typed answers before the rubric is locked wait for it.
    const s1 = await agent.post(`/api/exams/${examId}/scripts/typed`).send({
      rollNo: "233101", answers: [{ questionId, text: "Light energy becomes chemical energy in chlorophyll." }],
    });
    expect(s1.status).toBe(201);
    await runQueuedJobs(jobHandlers);
    let scripts = (await agent.get(`/api/exams/${examId}/scripts`)).body.scripts;
    expect(scripts[0].status).toBe("grading");

    vi.spyOn(aiClient, "grade").mockResolvedValueOnce(gradeResult(4, 0)).mockResolvedValueOnce(gradeResult(4, 2, true));
    vi.spyOn(aiClient, "consistency").mockResolvedValue({ method: "word-tfidf", threshold: 0.75, findings: [] });
    await lockRubric(agent, questionId);
    await agent.post(`/api/exams/${examId}/scripts/typed`).send({
      rollNo: "233102", answers: [{ questionId, text: "Plants turn sunlight into food energy; chlorophyll traps it." }],
    });
    await runQueuedJobs(jobHandlers);

    scripts = (await agent.get(`/api/exams/${examId}/scripts`)).body.scripts;
    expect(scripts.map((s: { status: string }) => s.status)).toEqual(["graded", "graded"]);
    const ali = scripts.find((s: { student: { rollNo: string } }) => s.student.rollNo === "233101");
    expect(ali.aiTotal).toBe(4);

    const detail = (await agent.get(`/api/scripts/${ali.id}`)).body;
    const gradeId = detail.questions[0].grade._id;
    expect(detail.questions[0].rubricPoints).toHaveLength(2);
    expect((await agent.post(`/api/grades/${gradeId}/overrides`).send({ pointId: "Q1-P2", marks: 3 })).status).toBe(400);
    const changed = await agent.post(`/api/grades/${gradeId}/overrides`).send({ pointId: "Q1-P2", marks: 2, reason: "Mentions chlorophyll" });
    expect(changed.body.effectiveMarks["Q1-P2"]).toBe(2);

    const approved = await agent.post(`/api/scripts/${ali.id}/approve`);
    expect(approved.body.finalTotal).toBe(6);
    expect((await agent.post(`/api/grades/${gradeId}/overrides`).send({ pointId: "Q1-P2", marks: 1 })).status).toBe(409);

    const results = (await agent.get(`/api/exams/${examId}/results`)).body;
    expect(results.rows.map((r: { total: number }) => r.total)).toEqual([6, 6]);
    expect(results.stats).toMatchObject({ approved: 1, graded: 2, maxTotal: 6, changedByTeacher: 1 });
    const csv = await agent.get(`/api/exams/${examId}/results.csv`);
    expect(csv.text).toContain("233101");
    const xlsx = await agent.get(`/api/exams/${examId}/results.xlsx`).buffer(true);
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers["content-type"]).toContain("spreadsheetml");

    const dashboard = (await agent.get("/api/dashboard")).body;
    expect(dashboard.counts).toMatchObject({ exams: 1, scripts: 2, approved: 1 });
    expect((await agent.get(`/api/exams/${examId}/audit`)).body.entries.length).toBeGreaterThan(3);

    // Editing after locking creates version 2 instead of changing version 1.
    vi.spyOn(aiClient, "validateRubric").mockResolvedValue({ valid: true, issues: [], hash: "h2" });
    const edit = await agent.put(`/api/questions/${questionId}/rubric`).send({ points: POINTS });
    expect(edit.body.rubric).toMatchObject({ version: 2, locked: false });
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

  it("hides other teachers' exams, scripts and pages", async () => {
    const owner = await signUp("o@uni.edu.pk");
    const { examId, questionId } = await examWithQuestion(owner);
    const script = await owner.post(`/api/exams/${examId}/scripts/typed`).send({ rollNo: "1", answers: [{ questionId, text: "x" }] });
    const other = await signUp("x@uni.edu.pk");
    expect((await other.get(`/api/exams/${examId}`)).status).toBe(404);
    expect((await other.get(`/api/questions/${questionId}/rubric`)).status).toBe(404);
    expect((await other.get(`/api/scripts/${script.body.script._id}`)).status).toBe(404);
    expect((await other.get("/api/exams")).body.exams).toHaveLength(0);
  });

  it("validates uploads", async () => {
    const agent = await signUp("u@uni.edu.pk");
    const { examId } = await examWithQuestion(agent);
    const none = await agent.post(`/api/exams/${examId}/batches`);
    expect(none.status).toBe(400);
    const wrongType = await agent
      .post(`/api/exams/${examId}/batches`)
      .attach("file", Buffer.from("hello"), { filename: "a.txt", contentType: "text/plain" });
    expect(wrongType.status).toBe(400);
  });
});
