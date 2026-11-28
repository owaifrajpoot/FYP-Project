/**
 * Types for the AI service's JSON. They mirror the Pydantic models in services/ai
 * (see packages/contracts/README.md); keep both sides in step.
 */

export type PointType = "required" | "any_valid_example" | "reasonable_argument" | "numeric";

export interface AiRubricPoint {
  id: string;
  description: string;
  type: PointType;
  marks: number;
  allow_partial: boolean;
  acceptable_variants: string[];
  misconceptions: string[];
  expected_value: number | null;
  tolerance: number | null;
  unit: string | null;
}

export interface AiRubric {
  question_id: string | null;
  max_marks: number;
  points: AiRubricPoint[];
  version?: number;
}

export interface AiIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  point_id: string | null;
}

export type PointStatus = "covered" | "partial" | "missing" | "contradicted";

export interface AiFlag {
  code: string;
  message: string;
  needs_review: boolean;
}

export interface AiPointResult {
  point_id: string;
  max_marks: number;
  marks: number;
  status: PointStatus;
  evidence: string | null;
  evidence_verified: boolean;
  evidence_score: number;
  reason: string;
  confidence: number;
  agreement: number;
  pass_marks: number[];
  judge: { agrees: boolean; suggested_marks: number | null; reason: string } | null;
  flags: AiFlag[];
}

export interface AiGradeResult {
  answer_id: string;
  total: number;
  max_marks: number;
  confidence: number;
  needs_review: boolean;
  flags: AiFlag[];
  points: AiPointResult[];
  passes: unknown[];
  provider: string;
  model: string;
  judge_provider: string | null;
  prompt_version: string;
  rubric_hash: string;
}
