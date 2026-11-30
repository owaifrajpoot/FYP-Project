/** Small fetch wrapper for the Node API. The session lives in an httpOnly cookie. */

/** Online demo build (`npm run build:demo`): requests are answered in the browser from sample data. */
export const IS_DEMO = import.meta.env.VITE_DEMO === "1";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (IS_DEMO) {
    const { demoRequest } = await import("../demo/mockApi");
    return demoRequest<T>(method, path, body);
  }
  let response: Response;
  const isForm = body instanceof FormData;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: "include",
      headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check that the API is running (npm run dev).");
  }
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as { error?: string; details?: unknown };
  if (!response.ok) {
    throw new ApiError(response.status, data.error ?? `Request failed (${response.status})`, data.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
  upload: <T>(path: string, form: FormData) => request<T>("POST", path, form),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.details && typeof error.details === "object") {
    const fields = (error.details as { fieldErrors?: Record<string, string[]> }).fieldErrors;
    const first = fields && Object.values(fields).flat()[0];
    if (first) return first;
  }
  return error instanceof Error ? error.message : "Something went wrong";
}
