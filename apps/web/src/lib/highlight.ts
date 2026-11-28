export interface Segment {
  text: string;
  /** Rubric point ids whose evidence covers this segment (empty = plain text). */
  points: string[];
}

/**
 * Split a student's answer into segments, marking where each rubric point's evidence appears.
 * Matching ignores case and runs of whitespace, so a quote still lands when spacing differs.
 */
export function highlightEvidence(text: string, evidence: { pointId: string; quote: string | null }[]): Segment[] {
  const marks: string[][] = Array.from({ length: text.length }, () => []);
  const lower = text.toLowerCase();

  for (const { pointId, quote } of evidence) {
    const words = quote?.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words?.length) continue;
    const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
    const match = pattern.exec(lower);
    if (!match) continue;
    for (let i = match.index; i < match.index + match[0].length; i++) marks[i]!.push(pointId);
  }

  const segments: Segment[] = [];
  for (let i = 0; i < text.length; i++) {
    const key = marks[i]!.join(",");
    const last = segments.at(-1);
    if (last && last.points.join(",") === key) last.text += text[i];
    else segments.push({ text: text[i]!, points: [...marks[i]!] });
  }
  return segments;
}
