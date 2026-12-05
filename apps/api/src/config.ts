import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

/** Repository root (apps/api/src/config.ts → ../../..), used for default data folders. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === "boolean" ? v : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  /** A MongoDB connection string, or "embedded" to run a local MongoDB inside the API (development). */
  MONGO_URI: z.string().min(1).default("embedded"),
  DATA_DIR: z.string().default(path.join(REPO_ROOT, "data")),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN_HOURS: z.coerce.number().positive().default(12),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  AI_SERVICE_TOKEN: z.string().default(""),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(600_000),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(200),
  WORKER_ENABLED: bool.default(true),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(3),
  /** Create demo accounts and a demo exam when the database is empty. */
  SEED_DEMO: bool.default(true),
});

export type Config = z.infer<typeof schema>;

function load(): Config {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join("\n")}`);
  }
  return parsed.data;
}

export const config = load();
export const isProduction = config.NODE_ENV === "production";
export const storageDir = path.join(config.DATA_DIR, "files");
export const embeddedDbDir = path.join(config.DATA_DIR, "mongodb");
