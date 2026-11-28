/** Shapes returned by the Node API (see apps/api). */

export interface User {
  id: string;
  name: string;
  email: string;
  role: "teacher" | "admin";
  department: string | null;
}

export type ExamStatus = "draft" | "rubric_locked" | "grading" | "review" | "finalised";

export interface Exam {
  _id: string;
  title: string;
  course?: string;
  date?: string;
  status: ExamStatus;
  createdAt: string;
}

export interface Question {
  _id: string;
  examId: string;
  number: number;
  text: string;
  modelAnswer: string;
  maxMarks: number;
  rubric: { version: number; locked: boolean } | null;
}

export type PointType = "required" | "any_valid_example" | "reasonable_argument" | "numeric";

export interface RubricPoint {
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

export interface Issue {
  severity: "error" | "warning";
  code: string;
  message: string;
  point_id: string | null;
}

export interface Rubric {
  _id: string;
  version: number;
  maxMarks: number;
  points: RubricPoint[];
  locked: boolean;
  lockedAt: string | null;
  hash: string | null;
  issues: Issue[];
  draftedBy?: { provider?: string; model?: string; promptVersion?: string };
}

export type PointStatus = "covered" | "partial" | "missing" | "contradicted";

export interface Flag {
  code: string;
  message: string;
  needs_review: boolean;
}

export interface PointResult {
  point_id: string;
  max_marks: number;
  marks: number;
  status: PointStatus;
  evidence: string | null;
  evidence_verified: boolean;
  reason: string;
  confidence: number;
  agreement: number;
  pass_marks: number[];
  flags: Flag[];
}

export interface Grade {
  _id: string;
  studentLabel: string;
  transcript: string;
  rubricVersion: number;
  aiTotal: number;
  maxMarks: number;
  needsReview: boolean;
  status: "ai_graded" | "approved";
  finalTotal: number | null;
  overrides: { pointId: string; aiMarks: number; teacherMarks: number; reason?: string; at: string }[];
  aiResult: {
    total: number;
    confidence: number;
    needs_review: boolean;
    flags: Flag[];
    points: PointResult[];
    provider: string;
    model: string;
    prompt_version: string;
  };
  createdAt: string;
}
