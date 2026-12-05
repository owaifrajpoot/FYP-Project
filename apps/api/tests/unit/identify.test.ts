import { describe, expect, it } from "vitest";

import { editDistance, identifyPapers, nameSimilarity, normaliseRoll, type PageInfo, type RosterEntry } from "../../src/modules/pipeline/identify.js";

const roster: RosterEntry[] = [
  { id: "s1", rollNo: "233101", name: "Ali Raza" },
  { id: "s2", rollNo: "233102", name: "Hira Khan" },
  { id: "s3", rollNo: "233103", name: "Usman Tariq" },
  { id: "s4", rollNo: "233104", name: "Ayesha Noor" },
  { id: "s5", rollNo: "233105", name: "Bilal Ahmed" },
  { id: "s6", rollNo: "233106", name: "Fatima Zahra" },
];

let n = 0;
function page(kind: PageInfo["kind"], extra: Partial<PageInfo> = {}): PageInfo {
  n++;
  return { id: `p${n}`, index: n, usable: true, kind, rolls: [], name: null, extraSheets: null, uncertain: false, ...extra };
}
const cover = (roll: string | string[] | null, name: string | null, extraSheets: number | null = null, extra: Partial<PageInfo> = {}) =>
  page("cover", { rolls: roll === null ? [] : Array.isArray(roll) ? roll : [roll], name, extraSheets, ...extra });

describe("helpers", () => {
  it("normalises roll numbers", () => {
    expect(normaliseRoll("bscs-2023 101")).toBe("BSCS2023101");
  });
  it("measures edit distance", () => {
    expect(editDistance("233105", "233106")).toBe(1);
    expect(editDistance("233105", "23315")).toBe(1);
  });
  it("compares names", () => {
    expect(nameSimilarity("Bilal Ahmed", "Bilal Ahmad")).toBeGreaterThan(0.75);
    expect(nameSimilarity("Bilal Ahmed", "Fatima Zahra")).toBeLessThan(0.3);
  });
});

describe("identifyPapers", () => {
  it("matches papers automatically when all clues agree", () => {
    const pages = [cover("233101", "Ali Raza", 1), page("continuation"), page("extra_sheet"), cover("233102", "Hira Khan"), page("continuation")];
    const { groups, absent } = identifyPapers(pages, roster);
    expect(groups.map((g) => [g.studentId, g.status, g.pageIds.length])).toEqual([
      ["s1", "auto", 3],
      ["s2", "auto", 2],
    ]);
    expect(absent.map((s) => s.rollNo)).toEqual(["233103", "233104", "233105", "233106"]);
  });

  it("suggests the right student for a misread digit, using the name and the order, and asks", () => {
    const pages = [cover("233104", "Ayesha Noor"), cover("233106", "Bilal Ahmed"), cover("233106", "Fatima Zahra")];
    const { groups } = identifyPapers(pages, roster);
    // 233106 read twice: the name says Bilal (233105) on the first one.
    expect(groups[1]!.status).toBe("needs_confirmation");
    expect(groups[1]!.suggestions[0]).toBe("s6"); // exact roll as read...
    expect(groups[1]!.reasons.join(" ")).toMatch(/doesn't look like Fatima Zahra/);
  });

  it("uses name and near roll when the roll number is not on the list", () => {
    const pages = [cover("233104", "Ayesha Noor"), cover("233l05", "Bilal Ahmed")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[1]!.status).toBe("needs_confirmation");
    expect(groups[1]!.suggestions[0]).toBe("s5");
    expect(groups[1]!.reasons[0]).toMatch(/not on the class list/);
  });

  it("treats gaps in the order as absent students, not errors", () => {
    const pages = [cover("233101", "Ali Raza"), cover("233103", "Usman Tariq")];
    const { groups, absent } = identifyPapers(pages, roster);
    expect(groups.every((g) => g.status === "auto")).toBe(true);
    expect(absent.map((s) => s.id)).toContain("s2");
  });

  it("accepts an out-of-order paper when the reading is clear, with a note", () => {
    const pages = [cover("233104", "Ayesha Noor"), cover("233101", "Ali Raza"), cover("233105", "Bilal Ahmed")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[1]!.status).toBe("auto");
    expect(groups[1]!.notes[0]).toMatch(/out of roll-number order/);
    expect(groups[2]!.studentId).toBe("s5");
  });

  it("flags a missing extra sheet", () => {
    const pages = [cover("233101", "Ali Raza", 2), page("continuation"), page("extra_sheet"), cover("233102", "Hira Khan")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[0]!.status).toBe("needs_confirmation");
    expect(groups[0]!.reasons[0]).toMatch(/says 2 extra sheets, but 1 was found/);
    expect(groups[1]!.status).toBe("auto");
  });

  it("asks when nothing could be read, suggesting the next student in order", () => {
    const pages = [cover("233101", "Ali Raza"), cover(null, null)];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[1]!.status).toBe("needs_confirmation");
    expect(groups[1]!.suggestions[0]).toBe("s2");
    expect(groups[1]!.reasons[0]).toMatch(/No roll number or name/);
  });

  it("puts pages before the first cover in their own paper for the teacher", () => {
    const pages = [page("continuation"), cover("233101", "Ali Raza")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[0]!.coverPageId).toBeNull();
    expect(groups[0]!.status).toBe("needs_confirmation");
    expect(groups[1]!.status).toBe("auto");
  });

  it("never matches two papers to one student automatically", () => {
    const pages = [cover("233101", "Ali Raza"), cover("233101", "Ali Raza")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups.map((g) => g.status)).toEqual(["needs_confirmation", "needs_confirmation"]);
  });

  it("asks when the two readings of the roll number match two students", () => {
    const pages = [cover(["233105", "233106"], null)];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[0]!.status).toBe("needs_confirmation");
    expect(groups[0]!.reasons[0]).toMatch(/read two ways/);
  });

  it("accepts readers' disagreement when the name settles it", () => {
    const pages = [cover(["233105", "233l05"], "Bilal Ahmed")];
    expect(identifyPapers(pages, roster).groups[0]!.status).toBe("auto");
  });

  it("uses a roll number written on a later page when the cover has none", () => {
    const pages = [cover(null, null), page("continuation", { rolls: ["233103"], name: "Usman Tariq" })];
    const { groups } = identifyPapers(pages, roster);
    expect(groups[0]!.studentId).toBe("s3");
  });

  it("explains when no cover page was recognised", () => {
    const pages = [page("continuation"), page("continuation")];
    const { groups } = identifyPapers(pages, roster);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.reasons[0]).toMatch(/No cover page was recognised/);
  });
});
