import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { config } from "../../config.js";
import { HttpError, parseBody } from "../../lib/http.js";
import {
  clearSessionCookie,
  currentUser,
  requireAuth,
  setSessionCookie,
  signSession,
} from "../../middleware/auth.js";
import { audit } from "../audit/audit.js";
import { getSettings } from "../settings/settings.model.js";
import { publicUser, UserModel } from "../users/user.model.js";

export const BCRYPT_ROUNDS = 12;

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200)
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/\d/, "Password must contain a number");

const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: passwordSchema,
  department: z.string().trim().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password").max(200),
});

const profileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  department: z.string().trim().max(120).optional(),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => config.NODE_ENV === "test",
  message: { error: "Too many sign-in attempts. Try again in 15 minutes." },
});

export const authRouter = Router();

authRouter.post("/register", loginLimiter, async (req, res) => {
  const body = parseBody(registerSchema, req);
  const isFirstUser = (await UserModel.estimatedDocumentCount()) === 0;
  if (!isFirstUser && !(await getSettings()).allowRegistration) {
    throw new HttpError(403, "New accounts are created by an administrator. Ask your admin for an account.");
  }
  if (await UserModel.exists({ email: body.email })) {
    throw new HttpError(409, "An account with this email already exists. Sign in instead.");
  }
  const user = await UserModel.create({
    name: body.name,
    email: body.email,
    department: body.department,
    // The very first account becomes the administrator.
    role: isFirstUser ? "admin" : "teacher",
    passwordHash: await bcrypt.hash(body.password, BCRYPT_ROUNDS),
    lastLoginAt: new Date(),
  });
  await audit(user._id, "user.register", "User", user._id, { role: user.role });
  setSessionCookie(res, signSession(user.id as string, user.sessionVersion));
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const body = parseBody(loginSchema, req);
  const user = await UserModel.findOne({ email: body.email }).select("+passwordHash");
  const ok = user ? await bcrypt.compare(body.password, user.passwordHash) : false;
  if (!user || !ok) throw new HttpError(401, "Incorrect email or password");
  if (!user.active) throw new HttpError(403, "This account has been deactivated. Contact your administrator.");
  user.lastLoginAt = new Date();
  await user.save();
  setSessionCookie(res, signSession(user.id as string, user.sessionVersion));
  res.json({ user: publicUser(user) });
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await UserModel.findById(currentUser(req).id);
  if (!user) throw new HttpError(401, "Account no longer exists");
  res.json({ user: publicUser(user) });
});

authRouter.patch("/me", requireAuth, async (req, res) => {
  const body = parseBody(profileSchema, req);
  const user = await UserModel.findById(currentUser(req).id);
  if (!user) throw new HttpError(401, "Account no longer exists");
  user.set(body);
  await user.save();
  res.json({ user: publicUser(user) });
});

authRouter.post("/password", requireAuth, async (req, res) => {
  const body = parseBody(passwordChangeSchema, req);
  const user = await UserModel.findById(currentUser(req).id).select("+passwordHash");
  if (!user || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
    throw new HttpError(400, "Your current password is incorrect");
  }
  user.passwordHash = await bcrypt.hash(body.newPassword, BCRYPT_ROUNDS);
  user.sessionVersion += 1; // signs out every other device
  await user.save();
  await audit(user._id, "user.password_change", "User", user._id);
  setSessionCookie(res, signSession(user.id as string, user.sessionVersion));
  res.json({ ok: true });
});

/** Public, no sign-in: what the sign-in page needs to know. */
authRouter.get("/options", async (_req, res) => {
  const settings = await getSettings();
  const firstUser = (await UserModel.estimatedDocumentCount()) === 0;
  res.json({
    allowRegistration: settings.allowRegistration || firstUser,
    firstUser,
    institutionName: settings.institutionName,
  });
});
