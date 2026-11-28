import type { Request } from "express";
import { Types } from "mongoose";
import { z, type ZodType } from "zod";

/** An error with an HTTP status that the error handler turns into a JSON response. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);

/** Validate the request body against a zod schema; throws a 400 with the problems. */
export function parseBody<T>(schema: ZodType<T>, req: Request): T {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    throw new HttpError(400, "Invalid request body", result.error.flatten());
  }
  return result.data;
}

/** Read a route parameter that must be a MongoDB ObjectId; anything else is a 404. */
export function idParam(req: Request, name: string): Types.ObjectId {
  const value = req.params[name];
  if (typeof value !== "string" || !Types.ObjectId.isValid(value)) {
    throw new HttpError(404, `${name} not found`);
  }
  return new Types.ObjectId(value);
}

export const objectIdString = z.string().refine((v) => Types.ObjectId.isValid(v), "Invalid id");
