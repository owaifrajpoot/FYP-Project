import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { expect } from "vitest";

import { createApp } from "../src/app.js";

export const app = createApp();
let mongo: MongoMemoryServer | null = null;

export async function startDb() {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}

export async function stopDb() {
  await mongoose.disconnect();
  await mongo?.stop();
}

export async function resetDb() {
  await mongoose.connection.db!.dropDatabase();
}

export type Agent = ReturnType<typeof request.agent>;

export async function signUp(email: string, name = "Test Teacher"): Promise<Agent> {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send({ name, email, password: "secret123" });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return agent;
}

export const POINTS = [
  { id: "Q1-P1", description: "Light energy is converted into chemical energy", type: "required", marks: 4,
    allow_partial: true, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
  { id: "Q1-P2", description: "Chlorophyll absorbs light", type: "required", marks: 2,
    allow_partial: false, acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
];

export async function examWithQuestion(agent: Agent, title = "Biology Quiz 1") {
  const exam = await agent.post("/api/exams").send({ title, course: "BIO-101" });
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
