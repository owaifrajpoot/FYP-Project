/**
 * Split a scanned batch into one paper per student WITHOUT QR codes, and work out who each paper
 * belongs to. Works with any university's answer sheets.
 *
 * Three clues are combined, because any one of them can be wrong:
 * 1. what the AI read on the cover page: roll number (both readings), name, extra-sheet count;
 * 2. the order: papers are scanned sorted by roll number, so we know who to expect next;
 * 3. the extra-sheet count written on the cover vs. the extra sheets actually found.
 *
 * A paper is matched automatically only when the clues agree. Otherwise it gets a best guess and
 * waits for the teacher on the "Who is this?" screen. Nothing here calls the AI: it only uses the
 * page readings, so it is a pure function and fully unit-tested.
 */

import type { AiPageKind } from "../../services/aiTypes.js";

export interface PageInfo {
  id: string;
  index: number;
  usable: boolean;
  kind: AiPageKind;
  /** Roll numbers the two readers saw on this page (one entry when they agree). */
  rolls: string[];
  name: string | null;
  extraSheets: number | null;
  /** The readers disagreed about the page kind or the roll number. */
  uncertain: boolean;
}

export interface RosterEntry {
  id: string;
  rollNo: string;
  name: string;
}

export interface PaperGroup {
  pageIds: string[];
  coverPageId: string | null;
  readRolls: string[];
  readName: string | null;
  extraSheetsDeclared: number | null;
  extraSheetsFound: number;
  /** Set when the paper was matched automatically. */
  studentId: string | null;
  status: "auto" | "needs_confirmation";
  /** Best guesses, best first (student ids). */
  suggestions: string[];
  /** Why the teacher must confirm (shown on the "Who is this?" screen). */
  reasons: string[];
  /** Worth knowing, but not blocking (e.g. paper out of roll-number order). */
  notes: string[];
}

/** "bscs-2023 101" -> "BSCS2023101": compare roll numbers ignoring spaces, dashes and case. */
export function normaliseRoll(roll: string): string {
  return roll.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(up + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

function bigrams(text: string): string[] {
  const clean = ` ${text.toLowerCase().replace(/[^a-z؀-ۿ ]/g, "").replace(/\s+/g, " ").trim()} `;
  const out: string[] = [];
  for (let i = 0; i < clean.length - 1; i++) out.push(clean.slice(i, i + 2));
  return out;
}

/** 0..1 similarity of two names (Dice coefficient on letter pairs; word order matters little). */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.length || !y.length) return 0;
  const counts = new Map<string, number>();
  for (const g of y) counts.set(g, (counts.get(g) ?? 0) + 1);
  let common = 0;
  for (const g of x) {
    const n = counts.get(g) ?? 0;
    if (n > 0) {
      common++;
      counts.set(g, n - 1);
    }
  }
  return (2 * common) / (x.length + y.length);
}

const NAME_MATCH = 0.6;
const NAME_CLASH = 0.35;

/** Natural order for roll numbers ("2" < "10"), as papers are sorted by roll number. */
export function sortRoster(roster: RosterEntry[]): RosterEntry[] {
  return [...roster].sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true, sensitivity: "base" }));
}

/** Group pages into papers: a new paper starts at every cover page. */
function groupPages(pages: PageInfo[]): PaperGroup[] {
  const groups: PaperGroup[] = [];
  const start = (cover: PageInfo | null): PaperGroup => ({
    pageIds: [],
    coverPageId: cover?.id ?? null,
    readRolls: cover?.rolls ?? [],
    readName: cover?.name ?? null,
    extraSheetsDeclared: cover?.extraSheets ?? null,
    extraSheetsFound: 0,
    studentId: null,
    status: "needs_confirmation",
    suggestions: [],
    reasons: [],
    notes: [],
  });
  for (const page of pages) {
    if (page.usable && page.kind === "cover") {
      const group = start(page);
      if (page.uncertain) group.reasons.push("The two readings disagree about this cover page. Check the details.");
      groups.push(group);
    } else if (!groups.length) {
      const group = start(null);
      group.reasons.push("These pages came before the first cover page. Which student do they belong to?");
      groups.push(group);
    }
    const group = groups.at(-1)!;
    group.pageIds.push(page.id);
    if (page.usable && page.kind === "extra_sheet") group.extraSheetsFound++;
    // A name or roll number on a later page fills in what the cover lacked.
    if (page.id !== group.coverPageId && page.usable) {
      if (!group.readRolls.length && page.rolls.length) group.readRolls = page.rolls;
      if (!group.readName && page.name) group.readName = page.name;
    }
  }
  return groups;
}

export function identifyPapers(pages: PageInfo[], rosterInput: RosterEntry[]): { groups: PaperGroup[]; absent: RosterEntry[] } {
  const roster = sortRoster(rosterInput);
  const position = new Map(roster.map((s, i) => [s.id, i]));
  const byNormRoll = new Map(roster.map((s) => [normaliseRoll(s.rollNo), s]));
  const groups = groupPages([...pages].sort((a, b) => a.index - b.index));
  const used = new Map<string, PaperGroup>();
  let lastPos = -1;

  if (groups.length && !groups.some((g) => g.coverPageId)) {
    groups[0]!.reasons = ["No cover page was recognised in this file, so it could not be split by student."];
  }

  for (const group of groups) {
    const expected = roster.slice(lastPos + 1).find((s) => !used.has(s.id)) ?? null;
    const reads = group.readRolls.map(normaliseRoll).filter(Boolean);
    const exact = [...new Set(reads.map((r) => byNormRoll.get(r)).filter((s): s is RosterEntry => Boolean(s)))];
    const sim = (s: RosterEntry) => (group.readName ? nameSimilarity(group.readName, s.name) : null);
    let pick: RosterEntry | null = null;
    let confident = false;

    if (exact.length === 1) {
      pick = exact[0]!;
      const s = sim(pick);
      if (s !== null && s < NAME_CLASH) {
        group.reasons.push(`The name written (${group.readName}) doesn't look like ${pick.name}, roll number ${pick.rollNo}.`);
      } else if (reads.length > 1) {
        group.reasons.push(`The roll number was read two ways (${group.readRolls.join(" / ")}).`);
        confident = s !== null && s >= 0.8;
        if (confident) group.reasons.pop();
      } else {
        confident = true;
      }
    } else if (exact.length > 1) {
      // The two readings point to two different students on the list.
      const ranked = exact
        .map((s) => ({ s, score: (sim(s) ?? 0) * 3 + (expected?.id === s.id ? 1 : 0) }))
        .sort((a, b) => b.score - a.score);
      pick = ranked[0]!.s;
      group.reasons.push(`The roll number was read two ways (${group.readRolls.join(" / ")}), matching two students.`);
    } else {
      // Not on the list as read: look for a one-character misreading, the name, and the order.
      const scored = roster
        .filter((s) => !used.has(s.id))
        .map((s) => {
          const roll = normaliseRoll(s.rollNo);
          const near = reads.some((r) => Math.abs(r.length - roll.length) <= 1 && editDistance(r, roll) === 1);
          const nameScore = sim(s) ?? 0;
          const score = (near ? 2 : 0) + (nameScore >= NAME_MATCH ? 3 * nameScore : 0) + (expected?.id === s.id ? 1 : 0);
          return { s, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);
      pick = scored[0]?.s ?? expected;
      group.suggestions = scored.slice(1, 3).map((x) => x.s.id);
      if (reads.length) {
        group.reasons.push(`Roll number read as ${group.readRolls.join(" / ")} is not on the class list.`);
      } else if (group.readName) {
        group.reasons.push("No roll number could be read, only the name.");
      } else if (!group.reasons.length) {
        group.reasons.push("No roll number or name could be read on this paper.");
      }
    }

    // Extra-sheet count written on the cover vs. extra sheets found.
    if (group.extraSheetsDeclared !== null && group.extraSheetsDeclared !== group.extraSheetsFound) {
      group.reasons.push(
        `The cover says ${group.extraSheetsDeclared} extra sheet${group.extraSheetsDeclared === 1 ? "" : "s"}, ` +
          `but ${group.extraSheetsFound} ${group.extraSheetsFound === 1 ? "was" : "were"} found. A sheet may be missing or belong to another paper.`,
      );
      confident = false;
    }

    // Nothing was read at all: the order is only a guess, so it must not block a later clear match.
    const guessOnly = !reads.length && !group.readName;
    if (pick && guessOnly) {
      group.suggestions = [pick.id];
    } else if (pick) {
      const pos = position.get(pick.id)!;
      if (pos < lastPos) group.notes.push("This paper was out of roll-number order in the scan.");
      if (used.has(pick.id)) {
        const other = used.get(pick.id)!;
        group.reasons.push(`${pick.name} already has another paper in this upload.`);
        if (other.status === "auto") {
          other.status = "needs_confirmation";
          other.studentId = null;
          other.suggestions = [pick.id, ...other.suggestions.filter((id) => id !== pick!.id)];
          other.reasons.push(`Another paper in this upload was also read as ${pick.name}.`);
        }
        confident = false;
      }
      group.suggestions = [pick.id, ...group.suggestions.filter((id) => id !== pick!.id)];
      used.set(pick.id, group);
      lastPos = Math.max(lastPos, pos);
    }
    if (confident && pick && !group.reasons.length) {
      group.status = "auto";
      group.studentId = pick.id;
    } else {
      group.status = "needs_confirmation";
      if (!group.reasons.length) group.reasons.push("Please confirm who this paper belongs to.");
    }
  }

  const absent = roster.filter((s) => !used.has(s.id));
  return { groups, absent };
}
