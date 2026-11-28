import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { storageDir } from "../config.js";
import { HttpError } from "./http.js";

/**
 * File storage for scans. Files live under data/files on the API's disk; only the key is stored in
 * MongoDB. The interface is small on purpose, so an S3/MinIO implementation can replace it for
 * deployment without touching the rest of the code.
 */
export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(prefix: string): Promise<void>;
}

const SAFE_KEY = /^[A-Za-z0-9/_.-]+$/;

function resolveKey(key: string): string {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new HttpError(400, "Invalid file key");
  return path.join(storageDir, ...key.split("/"));
}

export const storage: Storage = {
  async put(key, data) {
    const file = resolveKey(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  },
  async get(key) {
    try {
      return await readFile(resolveKey(key));
    } catch {
      throw new HttpError(404, "File not found");
    }
  },
  async remove(prefix) {
    await rm(resolveKey(prefix), { recursive: true, force: true });
  },
};
