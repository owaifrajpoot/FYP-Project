import { mkdir } from "node:fs/promises";

import mongoose from "mongoose";

import { embeddedDbDir } from "./config.js";

mongoose.set("strictQuery", true);

let embedded: { stop: (options?: { doCleanup?: boolean }) => Promise<boolean> } | null = null;

/**
 * Connect to MongoDB. With uri "embedded", start a private MongoDB that keeps its data in
 * data/mongodb, so the project runs on a laptop without installing MongoDB (development only;
 * the first start downloads the MongoDB binary once).
 */
export async function connectDb(uri: string): Promise<string> {
  let target = uri;
  if (uri === "embedded") {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    await mkdir(embeddedDbDir, { recursive: true });
    const server = await MongoMemoryServer.create({
      instance: { dbPath: embeddedDbDir, storageEngine: "wiredTiger", port: 27027 },
    });
    embedded = server;
    target = server.getUri("fyp");
  }
  await mongoose.connect(target);
  return uri === "embedded" ? `embedded MongoDB (data in ${embeddedDbDir})` : "MongoDB";
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  // Keep the data folder: the embedded database must survive restarts.
  if (embedded) await embedded.stop({ doCleanup: false });
  embedded = null;
}
