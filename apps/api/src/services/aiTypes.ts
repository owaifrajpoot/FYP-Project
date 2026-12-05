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

export interface AiHealth {
  status: string;
  provider: string;
  model: string;
  judge_provider: string;
  judge_model?: string | null;
  second_reader: string;
  second_reader_model?: string | null;
  requests_per_minute?: number;
  embedding_provider: string;
  grading_passes: number;
  review_threshold: number;
  prompts: Record<string, string>;
}

export interface AiQualityReport {
  width: number;
  height: number;
  sharpness: number;
  edge_ratio: number;
  paper_brightness: number;
  ink_contrast: number;
  lighting_spread: number;
  ink_ratio: number;
  problems: string[];
  messages: string[];
  usable: boolean;
}

export interface AiProcessImageResult {
  quality: AiQualityReport;
  cleaned_b64: string;
  qr_codes: string[];
  cover: { exam_id: string; roll_no: string } | null;
  perspective_corrected: boolean;
  rotation_degrees: number;
}

export interface AiPdfPages {
  page_count: number;
  pages: { index: number; image_b64: string }[];
}

export interface AiUncertainSpan {
  text: string;
  reason: string;
}

export interface AiPageAnswer {
  question_number: number | null;
  text: string;
  uncertain: AiUncertainSpan[];
  illegible: boolean;
  has_diagram: boolean;
  agreement: number;
  needs_check: boolean;
}

export type AiPageKind = "cover" | "extra_sheet" | "continuation" | "blank" | "unknown";

export interface AiPageIdentity {
  page_kind: AiPageKind;
  roll_candidates: string[];
  student_name: string | null;
  extra_sheets: number | null;
  uncertain: boolean;
}

export interface AiReadPageResult {
  page_id: string;
  roll_number: string | null;
  /** Missing in readings stored before reader prompt v2. */
  identity?: AiPageIdentity;
  answers: AiPageAnswer[];
  needs_check: boolean;
  reads: { provider: string; model: string; valid: boolean; output: string | null; error: string | null }[];
  provider: string;
  model: string;
  second_reader: string | null;
  prompt_version: string;
  message: string | null;
}

export interface AiConsistencyResult {
  method: string;
  threshold: number;
  findings: { a: string; b: string; similarity: number; marks_a: number; marks_b: number }[];
}
