#!/usr/bin/env node
// Starts the AI service (Python), the API (Node) and the web app (Vite) together.
// Usage: npm run dev            (from the repository root)
// Stop everything with Ctrl+C.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ensureEnv } from "./setup-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const win = process.platform === "win32";

if (ensureEnv()) {
  console.log("\x1b[33mCreated .env from .env.example (offline AI stand-in, embedded database).\x1b[0m");
  console.log("  Add GEMINI_API_KEY and set AI_PROVIDER=gemini in .env to use a real AI model.\n");
}

const services = [
  {
    name: "ai ",
    color: 35,
    cmd: "uv",
    args: ["run", "uvicorn", "app.main:app", "--port", "8000", "--reload"],
    cwd: join(root, "services", "ai"),
  },
  { name: "api", color: 36, cmd: win ? "npm.cmd" : "npm", args: ["run", "dev", "-w", "apps/api"], cwd: root },
  { name: "web", color: 32, cmd: win ? "npm.cmd" : "npm", args: ["run", "dev", "-w", "apps/web"], cwd: root },
];

const children = [];
let stopping = false;

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) {
      if (win) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      else child.kill("SIGTERM");
    }
  }
  setTimeout(() => process.exit(code), 500);
}

for (const s of services) {
  const prefix = `\x1b[${s.color}m[${s.name}]\x1b[0m `;
  const child = spawn(s.cmd, s.args, { cwd: s.cwd, shell: win, env: { ...process.env, FORCE_COLOR: "1" } });
  children.push(child);
  const pipe = (stream, out) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) out.write(prefix + line + "\n");
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("error", (err) => {
    console.error(`${prefix}could not start "${s.cmd}": ${err.message}`);
    if (s.cmd === "uv") console.error(`${prefix}Install uv: https://docs.astral.sh/uv/getting-started/installation/`);
    stopAll(1);
  });
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`${prefix}stopped (exit code ${code}). Stopping the others.`);
      stopAll(code ?? 1);
    }
  });
}

console.log("\nStarting Fairmark. Open \x1b[1mhttp://localhost:5173\x1b[0m once the web app is ready.");
console.log("Demo sign-in: teacher@examchecker.test / Teacher@12345   admin@examchecker.test / Admin@12345\n");
process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
