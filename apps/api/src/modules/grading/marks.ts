import type { AiGradeResult } from "../../services/aiTypes.js";

interface GradeLike {
  aiResult: unknown;
  overrides: { pointId: string; teacherMarks: number }[];
}

/** Marks per rubric point after the teacher's overrides (the latest override for a point wins). */
export function effectiveMarks(grade: GradeLike): Record<string, number> {
  const result = grade.aiResult as AiGradeResult;
  const marks: Record<string, number> = {};
  for (const point of result.points) marks[point.point_id] = point.marks;
  for (const o of grade.overrides) marks[o.pointId] = o.teacherMarks;
  return marks;
}

export function effectiveTotal(grade: GradeLike): number {
  return Object.values(effectiveMarks(grade)).reduce((sum, m) => sum + m, 0);
}
