import { describe, expect, it } from "vitest";

import { parseRoster } from "../../src/modules/scripts/roster.js";

describe("parseRoster", () => {
  it("reads a header row in any column order", () => {
    const { rows, errors } = parseRoster("﻿Name,Roll No,Section\r\nAli Raza,233101,A\n\"Khan, Hira\",233102,B\n");
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { rollNo: "233101", name: "Ali Raza", section: "A" },
      { rollNo: "233102", name: "Khan, Hira", section: "B" },
    ]);
  });

  it("accepts rows without a header and reports bad lines", () => {
    const { rows, errors } = parseRoster("233101,Ali\n233101,Duplicate\n,No roll\n233103;Usman");
    expect(rows.map((r) => r.rollNo)).toEqual(["233101", "233103"]);
    expect(errors).toHaveLength(2);
  });
});
