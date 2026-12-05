import mongoose, { Schema, model } from "mongoose";

/**
 * What the app knows about its use of the AI provider:
 * - saved AI answers (the cache), so re-running the same page or answer costs nothing;
 * - how many real model calls were made today;
 * - whether the provider's limit was reached, and when to try again.
 *
 * Free tiers allow only a few hundred calls a day. When the limit is reached nothing fails: AI jobs
 * wait and continue on their own, and teachers see a banner saying when.
 */

const cacheSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    path: { type: String, required: true },
    response: { type: Schema.Types.Mixed, required: true },
    hits: { type: Number, default: 0 },
  },
  { timestamps: true },
);
export const AiCacheModel = model("AiCache", cacheSchema);

const usageSchema = new Schema({
  /** Local date, YYYY-MM-DD. */
  day: { type: String, required: true, unique: true },
  calls: { type: Number, default: 0 },
  cached: { type: Number, default: 0 },
  limitHits: { type: Number, default: 0 },
});
export const AiUsageModel = model("AiUsage", usageSchema);

const pauseSchema = new Schema(
  {
    key: { type: String, default: "ai", unique: true },
    pausedUntil: { type: Date, default: null },
    daily: { type: Boolean, default: false },
    message: { type: String, default: null },
    /** Consecutive limit hits without a success in between; waits get longer each time. */
    strikes: { type: Number, default: 0 },
  },
  { timestamps: true },
);
export const AiPauseModel = model("AiPause", pauseSchema);

/** Usage bookkeeping is best effort: skipped when no database is connected (unit tests, scripts). */
const dbReady = () => mongoose.connection.readyState === 1;

export function today(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export async function recordUsage(calls: number, cached: number): Promise<void> {
  if ((!calls && !cached) || !dbReady()) return;
  await AiUsageModel.updateOne({ day: today() }, { $inc: { calls, cached } }, { upsert: true });
}

/** The provider said "limit reached": pause AI work until `retryAfterSec` from now (longer if it keeps happening). */
export async function pauseAi(retryAfterSec: number, daily: boolean, message: string): Promise<Date> {
  if (!dbReady()) return new Date(Date.now() + retryAfterSec * 1000);
  const state = (await AiPauseModel.findOne({ key: "ai" })) ?? new AiPauseModel({ key: "ai" });
  const strikes = (state.strikes ?? 0) + 1;
  // Per-minute limits: wait what the provider asked, doubling on repeats (max 1 hour).
  const waitSec = daily ? retryAfterSec : Math.min(3600, Math.max(30, retryAfterSec) * 2 ** (strikes - 1));
  const until = new Date(Date.now() + waitSec * 1000);
  state.set({ pausedUntil: until, daily, message, strikes });
  await state.save();
  await AiUsageModel.updateOne({ day: today() }, { $inc: { limitHits: 1 } }, { upsert: true });
  return until;
}

export async function clearPause(): Promise<void> {
  if (!dbReady()) return;
  await AiPauseModel.updateOne(
    { key: "ai", $or: [{ pausedUntil: { $ne: null } }, { strikes: { $gt: 0 } }] },
    { pausedUntil: null, strikes: 0, message: null, daily: false },
  );
}

export async function currentPause(): Promise<{ pausedUntil: Date; daily: boolean; message: string | null } | null> {
  const state = await AiPauseModel.findOne({ key: "ai" });
  if (!state?.pausedUntil || state.pausedUntil.getTime() <= Date.now()) return null;
  return { pausedUntil: state.pausedUntil, daily: state.daily, message: state.message ?? null };
}

export async function usageToday() {
  const usage = await AiUsageModel.findOne({ day: today() });
  return { calls: usage?.calls ?? 0, cached: usage?.cached ?? 0, limitHits: usage?.limitHits ?? 0 };
}
