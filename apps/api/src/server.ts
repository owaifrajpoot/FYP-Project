import { createApp } from "./app.js";
import { config } from "./config.js";
import { connectDb, disconnectDb } from "./db.js";
import { startWorker } from "./lib/jobs.js";
import { seedDemo } from "./modules/demo/seed.js";
import { jobHandlers } from "./modules/pipeline/processors.js";

async function main(): Promise<void> {
  console.log("Starting the API…");
  const db = await connectDb(config.MONGO_URI);
  console.log(`Connected to ${db}`);
  if (config.SEED_DEMO) {
    const seeded = await seedDemo().catch((error: unknown) => {
      console.warn("Demo data was not created:", error instanceof Error ? error.message : error);
      return null;
    });
    if (seeded) console.log(seeded);
  }
  const worker = config.WORKER_ENABLED ? startWorker(jobHandlers, config.WORKER_CONCURRENCY) : null;
  const server = createApp().listen(config.API_PORT, () => {
    console.log(`API ready on http://localhost:${config.API_PORT}`);
  });

  const shutdown = () => {
    worker?.stop();
    server.close(() => {
      void disconnectDb().finally(() => process.exit(0));
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error("Failed to start the API:", error);
  process.exit(1);
});
