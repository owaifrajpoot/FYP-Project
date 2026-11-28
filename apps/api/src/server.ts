import { createApp } from "./app.js";
import { config } from "./config.js";
import { connectDb, disconnectDb } from "./db.js";

async function main(): Promise<void> {
  await connectDb(config.MONGO_URI);
  const server = createApp().listen(config.API_PORT, () => {
    console.log(`API listening on http://localhost:${config.API_PORT}`);
  });

  const shutdown = () => {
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
