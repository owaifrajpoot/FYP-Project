import { afterEach, describe, expect, it, vi } from "vitest";

import { aiClient, AiServiceError } from "../../src/services/aiClient.js";

const rubric = { question_id: "Q1", max_marks: 2, points: [] };

function mockFetch(impl: () => Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(impl);
}

afterEach(() => vi.restoreAllMocks());

describe("aiClient", () => {
  it("sends the service token and returns the JSON body", async () => {
    const spy = mockFetch(async () => Response.json({ valid: true, issues: [], hash: "abc" }));
    const result = await aiClient.validateRubric(rubric);
    expect(result.hash).toBe("abc");
    const [url, init] = spy.mock.calls[0]!;
    expect(url).toBe("http://ai.test/v1/rubric/validate");
    expect((init?.headers as Record<string, string>)["X-Service-Token"]).toBe("test-token");
  });

  it("maps a 422 from the AI service to a 422 with its message", async () => {
    mockFetch(async () => Response.json({ detail: "The rubric has errors" }, { status: 422 }));
    await expect(aiClient.validateRubric(rubric)).rejects.toMatchObject({
      status: 422,
      message: "The rubric has errors",
    });
  });

  it("maps provider failures to 502", async () => {
    mockFetch(async () => Response.json({ detail: "Gemini call failed" }, { status: 502 }));
    await expect(aiClient.validateRubric(rubric)).rejects.toMatchObject({ status: 502 });
  });

  it("reports an unreachable service as 503", async () => {
    mockFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await aiClient.validateRubric(rubric).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiServiceError);
    expect(error).toMatchObject({ status: 503 });
  });
});
