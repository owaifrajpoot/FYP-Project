import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: process.env.E2E_AI_URL ? [] : ["tests/e2e/**"],
    fileParallelism: false,
    // Integration tests start an in-memory MongoDB; give the first download time.
    hookTimeout: 120_000,
    testTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-secret-that-is-long-enough-for-tests",
      AI_SERVICE_URL: process.env.E2E_AI_URL ?? "http://ai.test",
      AI_SERVICE_TOKEN: "test-token",
      MONGO_URI: "mongodb://unused",
      SEED_DEMO: "false",
      WORKER_ENABLED: "false",
      DATA_DIR: process.env.E2E_DATA_DIR ?? "/tmp/fyp-test-data",
    },
  },
});
