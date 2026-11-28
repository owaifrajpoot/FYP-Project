#!/usr/bin/env node
// Creates .env from .env.example with fresh random secrets. Leaves an existing .env untouched.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function ensureEnv() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const env = join(root, ".env");
  if (existsSync(env)) return false;
  copyFileSync(join(root, ".env.example"), env);
  const text = readFileSync(env, "utf8")
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(48).toString("hex")}`)
    .replace(/^AI_SERVICE_TOKEN=.*$/m, `AI_SERVICE_TOKEN=${randomBytes(24).toString("hex")}`);
  writeFileSync(env, text);
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(ensureEnv() ? "Created .env with new secrets." : ".env already exists; left unchanged.");
}
