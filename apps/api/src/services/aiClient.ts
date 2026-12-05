import { createHash } from "node:crypto";

import { config } from "../config.js";
import { AiCacheModel, clearPause, pauseAi, recordUsage } from "../lib/aiState.js";
import { HttpError } from "../lib/http.js";
import { getSettings } from "../modules/settings/settings.model.js";
import type {
  AiConsistencyResult,
  AiGradeResult,
  AiHealth,
  AiIssue,
  AiPdfPages,
  AiProcessImageResult,
  AiReadPageResult,
  AiRubric,
} from "./aiTypes.js";

export type * from "./aiTypes.js";

/**
 * Thin client for the Python AI service. The AI service is stateless; this API stores everything
 * it returns.
 */
export class AiServiceError extends HttpError {}

/**
 * The AI provider's usage limit was reached. Not a failure: the work is postponed until
 * `resumeAt`, and background jobs continue on their own then.
 */
export class AiQuotaError extends AiServiceError {
  constructor(
    public readonly resumeAt: Date,
    public readonly daily: boolean,
  ) {
    const time = resumeAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    super(
      429,
      daily
        ? `The AI's free daily limit has been reached. Marking continues automatically at about ${time}, or add another API key in .env.`
        : `The AI is busy (too many requests). It will try again automatically at about ${time}.`,
    );
  }
}

interface CallOptions {
  /** Reuse a saved answer for exactly the same request (same model, prompt version and input). */
  cache?: boolean;
}

// Who answers: part of every cache key, so changing the model or a prompt never reuses old answers.
let identity: { value: string; at: number } | null = null;
async function aiIdentity(): Promise<string | null> {
  if (identity && Date.now() - identity.at < 60_000) return identity.value;
  const h = await health();
  if (!h) return null;
  const value = JSON.stringify([h.provider, h.model, h.second_reader, h.second_reader_model, h.judge_provider, h.judge_model, h.prompts]);
  identity = { value, at: Date.now() };
  return h.provider === "fake" ? null : value; // the offline stand-in is free; nothing to save
}

async function call<T>(path: string, body: unknown, options: CallOptions = {}): Promise<T> {
  let cacheKey: string | null = null;
  if (options.cache && (await getSettings()).aiCacheEnabled) {
    const who = await aiIdentity();
    if (who) {
      cacheKey = createHash("sha256").update(who).update(path).update(JSON.stringify(body)).digest("hex");
      const saved = await AiCacheModel.findOneAndUpdate({ key: cacheKey }, { $inc: { hits: 1 } });
      if (saved) {
        await recordUsage(0, 1);
        return saved.response as T;
      }
    }
  }

  let response: Response;
  try {
    response = await fetch(`${config.AI_SERVICE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.AI_SERVICE_TOKEN ? { "X-Service-Token": config.AI_SERVICE_TOKEN } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.AI_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "is unreachable";
    throw new AiServiceError(503, `The AI service ${reason}. Is it running? (start.bat starts it)`);
  }
  await recordUsage(Number(response.headers.get("x-ai-calls") ?? 0) || 0, 0);

  if (!response.ok) {
    let payload: { detail?: unknown; code?: string; retry_after?: number; daily?: boolean } = {};
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      payload = {};
    }
    if (response.status === 429 && payload.code === "AI_QUOTA") {
      const resumeAt = await pauseAi(Number(payload.retry_after ?? 60), Boolean(payload.daily), String(payload.detail ?? ""));
      throw new AiQuotaError(resumeAt, Boolean(payload.daily));
    }
    const detail = payload.detail;
    const message = typeof detail === "string" ? detail : `AI service error (${response.status})`;
    // 4xx from the AI service means our request was wrong; anything else is a gateway failure.
    const status = response.status === 422 || response.status === 400 ? 422 : 502;
    throw new AiServiceError(status, message, typeof detail === "string" ? undefined : detail);
  }
  const result = (await response.json()) as T;
  if (path !== "/health") await clearPause();
  if (cacheKey) {
    await AiCacheModel.updateOne({ key: cacheKey }, { $setOnInsert: { key: cacheKey, path, response: result } }, { upsert: true });
  }
  return result;
}

export interface DraftRubricInput {
  question_id: string;
  question: string;
  model_answer: string;
  max_marks: number;
}

export interface DraftRubricResult {
  rubric: AiRubric;
  issues: AiIssue[];
  provider: string;
  model: string;
  prompt_version: string;
}

export interface ValidateRubricResult {
  valid: boolean;
  issues: AiIssue[];
  hash: string;
}

export interface GradeInput {
  answer_id: string;
  question: string;
  rubric: AiRubric;
  transcript: string;
  passes?: number;
  review_threshold?: number;
}

async function health(): Promise<AiHealth | null> {
  try {
    const response = await fetch(`${config.AI_SERVICE_URL}/health`, { signal: AbortSignal.timeout(3000) });
    return response.ok ? ((await response.json()) as AiHealth) : null;
  } catch {
    return null;
  }
}

export const aiClient = {
  health,
  draftRubric: (input: DraftRubricInput, options: CallOptions = {}) =>
    call<DraftRubricResult>("/v1/rubric/draft", input, options),
  validateRubric: (rubric: AiRubric) => call<ValidateRubricResult>("/v1/rubric/validate", rubric),
  /** `cache: false` forces a fresh marking (the teacher asked to re-mark). */
  grade: (input: GradeInput, options: CallOptions = { cache: true }) => call<AiGradeResult>("/v1/grade", input, options),
  pdfPages: (pdfB64: string, start: number, count: number, dpi = 200) =>
    call<AiPdfPages>("/v1/pdf/pages", { pdf_b64: pdfB64, start, count, dpi }),
  processImage: (imageB64: string) => call<AiProcessImageResult>("/v1/image/process", { image_b64: imageB64 }),
  readPage: (pageId: string, imageB64: string, questionNumbers: number[]) =>
    call<AiReadPageResult>(
      "/v1/read/page",
      // The page id is left out of the cache key: the same image is the same reading.
      { page_id: "page", image_b64: imageB64, question_numbers: questionNumbers },
      { cache: true },
    ).then((r) => ({ ...r, page_id: pageId })),
  consistency: (maxMarks: number, items: { id: string; text: string; marks: number }[]) =>
    call<AiConsistencyResult>("/v1/consistency", { max_marks: maxMarks, items }),
};
