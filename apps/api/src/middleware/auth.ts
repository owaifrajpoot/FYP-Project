import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";

import { config, isProduction } from "../config.js";
import { HttpError } from "../lib/http.js";
import type { Role } from "../modules/users/user.model.js";

export const SESSION_COOKIE = "fyp_session";

export interface AuthUser {
  id: Types.ObjectId;
  role: Role;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

interface TokenPayload {
  sub: string;
  role: Role;
}

export function signSession(userId: string, role: Role): string {
  const payload: TokenPayload = { sub: userId, role };
  return jwt.sign(payload, config.JWT_SECRET, { expiresIn: `${config.JWT_EXPIRES_IN_HOURS}h` });
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: config.JWT_EXPIRES_IN_HOURS * 3600 * 1000,
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

function readToken(req: Request): string | undefined {
  const cookie = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7) : undefined;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = readToken(req);
  if (!token) throw new HttpError(401, "Not signed in");
  try {
    const payload = jwt.verify(token, config.JWT_SECRET) as TokenPayload;
    if (!Types.ObjectId.isValid(payload.sub)) throw new Error("bad subject");
    req.user = { id: new Types.ObjectId(payload.sub), role: payload.role };
  } catch {
    throw new HttpError(401, "Session expired or invalid; please sign in again");
  }
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, "Not allowed");
    next();
  };
}

/** The signed-in user; only call after requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "Not signed in");
  return req.user;
}
