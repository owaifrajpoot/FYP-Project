import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { effectiveMarks, effectiveTotal } from "../../src/modules/grading/marks.js";

const by = new Types.ObjectId();
const aiResult = { points: [{ point_id: "Q1-P1", marks: 4 }, { point_id: "Q1-P2", marks: 0 }] };

describe("effectiveMarks", () => {
  it("uses the AI marks when there are no overrides", () => {
    expect(effectiveMarks({ aiResult, overrides: [] })).toEqual({ "Q1-P1": 4, "Q1-P2": 0 });
  });

  it("applies the latest override for each point", () => {
    const overrides = [
      { pointId: "Q1-P2", aiMarks: 0, teacherMarks: 1, by, at: new Date() },
      { pointId: "Q1-P2", aiMarks: 0, teacherMarks: 2, by, at: new Date() },
    ];
    expect(effectiveMarks({ aiResult, overrides })).toEqual({ "Q1-P1": 4, "Q1-P2": 2 });
    expect(effectiveTotal({ aiResult, overrides })).toBe(6);
  });
});
