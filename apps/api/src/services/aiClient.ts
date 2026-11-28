import { config } from "../config.js";
import { HttpError } from "../lib/http.js";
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

async function call<T>(path: string, body: unknown): Promise<T> {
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
    throw new AiServiceError(503, `The AI service ${reason}. Is it running?`);
  }

  if (!response.ok) {
    let detail: unknown;
    try {
      detail = ((await response.json()) as { detail?: unknown }).detail;
    } catch {
      detail = undefined;
    }
    const message = typeof detail === "string" ? detail : `AI service error (${response.status})`;
    // 4xx from the AI service means our request was wrong; anything else is a gateway failure.
    const status = response.status === 422 || response.status === 400 ? 422 : 502;
    throw new AiServiceError(status, message, typeof detail === "string" ? undefined : detail);
  }
  return (await response.json()) as T;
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
  draftRubric: (input: DraftRubricInput) => call<DraftRubricResult>("/v1/rubric/draft", input),
  validateRubric: (rubric: AiRubric) => call<ValidateRubricResult>("/v1/rubric/validate", rubric),
  grade: (input: GradeInput) => call<AiGradeResult>("/v1/grade", input),
  pdfPages: (pdfB64: string, start: number, count: number, dpi = 200) =>
    call<AiPdfPages>("/v1/pdf/pages", { pdf_b64: pdfB64, start, count, dpi }),
  processImage: (imageB64: string) => call<AiProcessImageResult>("/v1/image/process", { image_b64: imageB64 }),
  readPage: (pageId: string, imageB64: string, questionNumbers: number[]) =>
    call<AiReadPageResult>("/v1/read/page", { page_id: pageId, image_b64: imageB64, question_numbers: questionNumbers }),
  consistency: (maxMarks: number, items: { id: string; text: string; marks: number }[]) =>
    call<AiConsistencyResult>("/v1/consistency", { max_marks: maxMarks, items }),
};
