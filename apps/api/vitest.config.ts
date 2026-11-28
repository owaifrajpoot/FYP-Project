import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Integration tests start an in-memory MongoDB; give the first download time.
    hookTimeout: 120_000,
    testTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-secret-that-is-long-enough-for-tests",
      AI_SERVICE_URL: "http://ai.test",
      AI_SERVICE_TOKEN: "test-token",
      MONGO_URI: "mongodb://unused",
    },
  },
});
