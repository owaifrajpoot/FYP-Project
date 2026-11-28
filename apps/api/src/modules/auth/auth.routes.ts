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
import { publicUser, UserModel, type Role } from "../users/user.model.js";

const BCRYPT_ROUNDS = 12;

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(200)
    .regex(/[A-Za-z]/, "Password must contain a letter")
    .regex(/\d/, "Password must contain a number"),
  department: z.string().trim().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => config.NODE_ENV === "test",
  message: { error: "Too many sign-in attempts; try again in 15 minutes" },
});

export const authRouter = Router();

authRouter.post("/register", loginLimiter, async (req, res) => {
  const body = parseBody(registerSchema, req);
  if (await UserModel.exists({ email: body.email })) {
    throw new HttpError(409, "An account with this email already exists; please sign in");
  }
  const user = await UserModel.create({
    name: body.name,
    email: body.email,
    department: body.department,
    passwordHash: await bcrypt.hash(body.password, BCRYPT_ROUNDS),
  });
  setSessionCookie(res, signSession(user.id as string, user.role as Role));
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const body = parseBody(loginSchema, req);
  const user = await UserModel.findOne({ email: body.email }).select("+passwordHash");
  const ok = user ? await bcrypt.compare(body.password, user.passwordHash) : false;
  if (!user || !ok) throw new HttpError(401, "Incorrect email or password");
  setSessionCookie(res, signSession(user.id as string, user.role as Role));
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
