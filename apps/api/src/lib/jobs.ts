import { Schema, model, type Types } from "mongoose";

import { AiQuotaError } from "../services/aiClient.js";

/**
 * Background jobs, stored in MongoDB. Processing 60 scripts takes minutes, so uploads, reading and
 * grading run here instead of inside a web request. A job is claimed atomically, retried with
 * back-off on failure, and survives an API restart. (No Redis needed: one less thing to install.)
 */
export const JOB_TYPES = [
  "process_batch",
  "read_page",
  "split_batch",
  "read_script",
  "grade_answer",
  "consistency_check",
] as const;
export type JobType = (typeof JOB_TYPES)[number];

const jobSchema = new Schema(
  {
    type: { type: String, enum: JOB_TYPES, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    examId: { type: Schema.Types.ObjectId, ref: "Exam", index: true },
    status: { type: String, enum: ["queued", "running", "done", "failed"], default: "queued", index: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    runAfter: { type: Date, default: () => new Date() },
    lockedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    error: { type: String, default: null },
    /** Jobs with the same key are not queued twice while one is waiting. */
    uniqueKey: { type: String, default: null, index: true },
  },
  { timestamps: true },
);
jobSchema.index({ status: 1, runAfter: 1, createdAt: 1 });

export const JobModel = model("Job", jobSchema);

export interface EnqueueOptions {
  examId?: Types.ObjectId | string;
  delayMs?: number;
  uniqueKey?: string;
  maxAttempts?: number;
}

export async function enqueue(type: JobType, payload: Record<string, unknown>, options: EnqueueOptions = {}) {
  const runAfter = new Date(Date.now() + (options.delayMs ?? 0));
  if (options.uniqueKey) {
    const waiting = await JobModel.findOne({ uniqueKey: options.uniqueKey, status: "queued" });
    if (waiting) {
      waiting.runAfter = runAfter;
      await waiting.save();
      return waiting;
    }
  }
  return JobModel.create({
    type,
    payload,
    examId: options.examId,
    runAfter,
    uniqueKey: options.uniqueKey ?? null,
    maxAttempts: options.maxAttempts ?? 3,
  });
}

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

/** Jobs that call an AI model and must wait while the provider's limit is reached. */
export const AI_JOB_TYPES: JobType[] = ["read_script", "grade_answer", "consistency_check", "read_page", "split_batch"];

/**
 * The AI limit was reached while running `jobId`: put it back without using up an attempt, and
 * hold every other waiting AI job until the same time, so they don't all hit the limit too.
 */
async function postponeForQuota(jobId: Types.ObjectId, error: AiQuotaError) {
  await JobModel.updateOne(
    { _id: jobId },
    { status: "queued", runAfter: error.resumeAt, error: error.message, lockedAt: null, $inc: { attempts: -1 } },
  );
  await JobModel.updateMany(
    { status: "queued", type: { $in: AI_JOB_TYPES }, runAfter: { $lt: error.resumeAt } },
    { runAfter: error.resumeAt },
  );
}

const STALE_LOCK_MS = 15 * 60 * 1000;

/** Claim and run up to `concurrency` jobs at a time, polling every `intervalMs`. */
export function startWorker(handlers: Record<JobType, JobHandler>, concurrency: number, intervalMs = 1000) {
  let running = 0;
  let stopped = false;

  async function runOne(): Promise<boolean> {
    const job = await JobModel.findOneAndUpdate(
      { status: "queued", runAfter: { $lte: new Date() } },
      { $set: { status: "running", lockedAt: new Date() }, $inc: { attempts: 1 } },
      { sort: { runAfter: 1, createdAt: 1 }, new: true },
    );
    if (!job) return false;
    running++;
    try {
      await handlers[job.type as JobType](job.payload as Record<string, unknown>);
      await JobModel.updateOne({ _id: job._id }, { status: "done", finishedAt: new Date(), error: null });
    } catch (error) {
      if (error instanceof AiQuotaError) {
        await postponeForQuota(job._id, error);
        return true;
      }
      const message = error instanceof Error ? error.message : String(error);
      const retry = job.attempts < job.maxAttempts;
      await JobModel.updateOne(
        { _id: job._id },
        retry
          ? { status: "queued", error: message, runAfter: new Date(Date.now() + 5000 * 2 ** job.attempts) }
          : { status: "failed", error: message, finishedAt: new Date() },
      );
      if (!retry) console.error(`Job ${job.type} ${job.id} failed:`, message);
    } finally {
      running--;
    }
    return true;
  }

  async function tick() {
    if (stopped) return;
    while (running < concurrency) {
      const claimed = await runOne().catch(() => false);
      if (!claimed) break;
    }
  }

  // Jobs left "running" by a crash are put back in the queue.
  void JobModel.updateMany(
    { status: "running", lockedAt: { $lt: new Date(Date.now() - STALE_LOCK_MS) } },
    { status: "queued" },
  );
  const timer = setInterval(() => void tick(), intervalMs);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    /** Run queued jobs until none are left (used by tests and the seed script). */
    async drain(timeoutMs = 60_000) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        const pending = await JobModel.countDocuments({ status: { $in: ["queued", "running"] } });
        if (pending === 0 && running === 0) return;
        await tick();
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("Jobs did not finish in time");
    },
  };
}

/** Run queued jobs inline, without the timer (tests). Ignores runAfter delays. */
export async function runQueuedJobs(handlers: Record<JobType, JobHandler>, limit = 1000): Promise<number> {
  let count = 0;
  for (; count < limit; count++) {
    await JobModel.updateMany({ status: "queued" }, { runAfter: new Date(0) });
    const job = await JobModel.findOneAndUpdate(
      { status: "queued" },
      { $set: { status: "running", lockedAt: new Date() }, $inc: { attempts: 1 } },
      { sort: { createdAt: 1 }, new: true },
    );
    if (!job) break;
    try {
      await handlers[job.type as JobType](job.payload as Record<string, unknown>);
      await JobModel.updateOne({ _id: job._id }, { status: "done", finishedAt: new Date() });
    } catch (error) {
      if (error instanceof AiQuotaError) {
        await postponeForQuota(job._id, error);
        break; // tests: stop instead of spinning on a paused queue
      }
      await JobModel.updateOne({ _id: job._id }, { status: "failed", error: String(error) });
    }
  }
  return count;
}
