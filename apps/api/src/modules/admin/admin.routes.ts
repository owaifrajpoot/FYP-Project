import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";

import { AiCacheModel, currentPause, usageToday } from "../../lib/aiState.js";
import { HttpError, idParam, notFound, parseBody } from "../../lib/http.js";
import { JobModel } from "../../lib/jobs.js";
import { currentUser } from "../../middleware/auth.js";
import { aiClient } from "../../services/aiClient.js";
import { audit, AuditLogModel } from "../audit/audit.js";
import { BCRYPT_ROUNDS, passwordSchema } from "../auth/auth.routes.js";
import { ExamModel } from "../exams/exam.model.js";
import { GradeModel } from "../grading/grade.model.js";
import { ScriptModel } from "../scripts/script.models.js";
import { getSettings } from "../settings/settings.model.js";
import { publicUser, ROLES, UserModel } from "../users/user.model.js";

/** Routes under /api/admin (admins only). */
export const adminRouter = Router();

adminRouter.get("/overview", async (_req, res) => {
  const [users, teachers, exams, scripts, approved, grades, overrides, jobs, failedJobs, ai] = await Promise.all([
    UserModel.countDocuments(),
    UserModel.countDocuments({ role: "teacher", active: true }),
    ExamModel.countDocuments(),
    ScriptModel.countDocuments(),
    ScriptModel.countDocuments({ status: "approved" }),
    GradeModel.countDocuments({ status: { $ne: "superseded" } }),
    GradeModel.countDocuments({ status: { $ne: "superseded" }, "overrides.0": { $exists: true } }),
    JobModel.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    JobModel.find({ status: "failed" }).sort({ updatedAt: -1 }).limit(10),
    aiClient.health(),
  ]);
  const [usage, pause, cachedAnswers] = await Promise.all([usageToday(), currentPause(), AiCacheModel.estimatedDocumentCount()]);
  res.json({
    counts: { users, teachers, exams, scripts, approved, grades, gradesChangedByTeachers: overrides },
    jobs: Object.fromEntries(jobs.map((j) => [j._id, j.n])),
    failedJobs: failedJobs.map((j) => ({
      id: j.id as string,
      type: j.type,
      error: j.error,
      attempts: j.attempts,
      at: (j as unknown as { updatedAt: Date }).updatedAt,
    })),
    ai,
    aiUsage: { today: usage, paused: pause ? { until: pause.pausedUntil, daily: pause.daily, message: pause.message } : null, cachedAnswers },
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});

adminRouter.post("/jobs/:jobId/retry", async (req, res) => {
  const job = await JobModel.findById(idParam(req, "jobId"));
  if (!job) throw notFound("Job");
  job.set({ status: "queued", attempts: 0, runAfter: new Date(), error: null });
  await job.save();
  res.json({ ok: true });
});

// ---------------------------------------------------------------- users

adminRouter.get("/users", async (_req, res) => {
  const users = await UserModel.find().sort({ createdAt: -1 });
  const examCounts = await ExamModel.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: "$teacherId", n: { $sum: 1 } } }]);
  const countBy = new Map(examCounts.map((c) => [String(c._id), c.n]));
  res.json({ users: users.map((u) => ({ ...publicUser(u), exams: countBy.get(u.id as string) ?? 0 })) });
});

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(ROLES).default("teacher"),
  department: z.string().trim().max(120).optional(),
  password: passwordSchema.optional(),
});

function temporaryPassword(): string {
  return `${randomBytes(6).toString("base64url")}7a`;
}

adminRouter.post("/users", async (req, res) => {
  const body = parseBody(createUserSchema, req);
  if (await UserModel.exists({ email: body.email })) throw new HttpError(409, "An account with this email already exists");
  const password = body.password ?? temporaryPassword();
  const user = await UserModel.create({
    name: body.name,
    email: body.email,
    role: body.role,
    department: body.department,
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
  });
  await audit(currentUser(req).id, "admin.user_create", "User", user._id, { email: user.email, role: user.role });
  res.status(201).json({ user: publicUser(user), temporaryPassword: body.password ? null : password });
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(ROLES).optional(),
  department: z.string().trim().max(120).optional(),
  active: z.boolean().optional(),
});

adminRouter.patch("/users/:userId", async (req, res) => {
  const me = currentUser(req);
  const user = await UserModel.findById(idParam(req, "userId"));
  if (!user) throw notFound("User");
  const body = parseBody(updateUserSchema, req);
  if (user._id.equals(me.id) && (body.active === false || body.role === "teacher")) {
    throw new HttpError(400, "You cannot deactivate or demote your own account");
  }
  if (body.role === "teacher" || body.active === false) {
    const otherAdmins = await UserModel.countDocuments({ role: "admin", active: true, _id: { $ne: user._id } });
    if (user.role === "admin" && otherAdmins === 0) throw new HttpError(400, "There must be at least one active administrator");
  }
  const before = { role: user.role, active: user.active };
  user.set(body);
  if (body.active === false) user.sessionVersion += 1; // sign them out everywhere
  await user.save();
  await audit(me.id, "admin.user_update", "User", user._id, { before, after: { role: user.role, active: user.active } });
  res.json({ user: publicUser(user) });
});

adminRouter.post("/users/:userId/reset-password", async (req, res) => {
  const user = await UserModel.findById(idParam(req, "userId"));
  if (!user) throw notFound("User");
  const password = temporaryPassword();
  user.set({ passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS), sessionVersion: user.sessionVersion + 1 });
  await user.save();
  await audit(currentUser(req).id, "admin.password_reset", "User", user._id, { email: user.email });
  res.json({ temporaryPassword: password });
});

// ---------------------------------------------------------------- settings

adminRouter.get("/settings", async (_req, res) => {
  res.json({ settings: await getSettings(), ai: await aiClient.health() });
});

const settingsSchema = z.object({
  gradingPasses: z.number().int().min(1).max(7).optional(),
  reviewThreshold: z.number().min(0.3).max(0.99).optional(),
  allowRegistration: z.boolean().optional(),
  defaultPagesPerScript: z.number().int().min(0).max(50).optional(),
  defaultSplitMode: z.enum(["cover", "qr", "pages"]).optional(),
  aiCacheEnabled: z.boolean().optional(),
  institutionName: z.string().trim().min(1).max(200).optional(),
});

adminRouter.put("/settings", async (req, res) => {
  const body = parseBody(settingsSchema, req);
  const settings = await getSettings();
  const before = settings.toObject();
  settings.set(body);
  await settings.save();
  await audit(currentUser(req).id, "admin.settings_update", "Settings", settings._id, {
    before: { gradingPasses: before.gradingPasses, reviewThreshold: before.reviewThreshold, allowRegistration: before.allowRegistration },
    after: body,
  });
  res.json({ settings });
});

// ---------------------------------------------------------------- audit log

adminRouter.get("/audit", async (req, res) => {
  const limit = Math.min(500, Number(req.query.limit) || 200);
  const entries = await AuditLogModel.find().sort({ at: -1 }).limit(limit);
  const users = await UserModel.find({ _id: { $in: entries.map((e) => e.actorId) } }, { name: 1, email: 1 });
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    entries: entries.map((e) => ({
      id: e.id as string,
      action: e.action,
      actor: userBy.get(String(e.actorId))?.name ?? "Unknown",
      actorEmail: userBy.get(String(e.actorId))?.email ?? null,
      targetType: e.targetType,
      targetId: String(e.targetId),
      examId: e.examId ? String(e.examId) : null,
      details: e.details,
      at: e.at,
    })),
  });
});
