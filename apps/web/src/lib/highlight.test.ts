import { describe, expect, it } from "vitest";

import { highlightEvidence } from "./highlight";

const answer = "Plants use sunlight to make food.\nThe chlorophyll traps   light energy.";

describe("highlightEvidence", () => {
  it("marks each quote and leaves the rest plain", () => {
    const segments = highlightEvidence(answer, [
      { pointId: "P1", quote: "plants use SUNLIGHT" },
      { pointId: "P2", quote: "chlorophyll traps light energy" },
    ]);
    expect(segments.map((s) => s.text).join("")).toBe(answer);
    expect(segments.find((s) => s.points[0] === "P1")?.text).toBe("Plants use sunlight");
    expect(segments.find((s) => s.points[0] === "P2")?.text).toBe("chlorophyll traps   light energy");
  });

  it("ignores missing or absent quotes", () => {
    const segments = highlightEvidence(answer, [
      { pointId: "P1", quote: null },
      { pointId: "P2", quote: "mitochondria" },
    ]);
    expect(segments).toEqual([{ text: answer, points: [] }]);
  });

  it("handles regex characters in quotes", () => {
    const segments = highlightEvidence("v = u + at (m/s)", [{ pointId: "N", quote: "u + at (m/s)" }]);
    expect(segments.at(-1)).toEqual({ text: "u + at (m/s)", points: ["N"] });
  });
});
