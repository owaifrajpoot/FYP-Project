/** Shapes returned by the Node API (apps/api). Rubric fields use the AI service's snake_case. */

export type Role = "teacher" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}

export type ExamStatus = "draft" | "rubric_locked" | "grading" | "review" | "finalised";

export interface ExamProgress {
  questions: number;
  totalMarks: number;
  /** Questions whose rubric is locked. */
  lockedRubrics?: number;
  students?: number;
  scripts: number;
  approved: number;
  graded: number;
  needsCheck: number;
  /** Papers waiting for the teacher to confirm whose they are. */
  needsIdentity?: number;
}

export interface Exam {
  _id: string;
  title: string;
  course?: string;
  date?: string;
  status: ExamStatus;
  createdAt: string;
  updatedAt: string;
  progress?: ExamProgress;
}

export interface Question {
  _id: string;
  examId: string;
  number: number;
  text: string;
  modelAnswer: string;
  maxMarks: number;
  rubric: { version: number; locked: boolean; points: number } | null;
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

export interface Student {
  id: string;
  rollNo: string;
  name: string;
  section: string | null;
}

export type SplitMode = "cover" | "qr" | "pages";

export interface Batch {
  _id: string;
  originalName: string;
  size: number;
  splitMode?: SplitMode;
  pagesPerScript: number;
  status: "queued" | "processing" | "reading" | "splitting" | "done" | "failed";
  pageCount: number;
  pagesDone: number;
  scriptCount: number;
  unusablePages: number;
  error: string | null;
  createdAt: string;
}

export type ScriptStatus = "needs_identity" | "processing" | "needs_check" | "grading" | "graded" | "approved";

export interface ScriptFlag {
  code: string;
  message: string;
}

export interface ScriptSummary {
  id: string;
  source: "scan" | "typed";
  status: ScriptStatus;
  student: Student | null;
  detectedRollNo: string | null;
  flags: ScriptFlag[];
  aiTotal: number | null;
  finalTotal: number | null;
  maxTotal: number | null;
  confidence: number | null;
  needsReview: boolean;
  pageCount: number;
  identity?: { status: "auto" | "needs_confirmation" | "confirmed"; readRolls: string[]; readName: string | null } | null;
  answers: { needsCheck: number; graded: number; total: number };
  createdAt: string;
}

/** A paper waiting on the "Who is this?" screen. */
export interface IdentityPaper {
  id: string;
  pageIds: string[];
  pageNumbers: number[];
  coverPageId: string | null;
  readRolls: string[];
  readName: string | null;
  extraSheetsDeclared: number | null;
  extraSheetsFound: number;
  reasons: string[];
  notes: string[];
  suggestions: Student[];
}

export interface IdentityOverview {
  waiting: IdentityPaper[];
  matched: number;
  noPaper: Student[];
}

export interface AiStatus {
  reachable: boolean;
  provider: string | null;
  model: string | null;
  paused: { until: string; daily: boolean } | null;
  today: { calls: number; cached: number; limitHits: number };
  defaultSplitMode?: SplitMode;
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
  judge: { agrees: boolean; suggested_marks: number | null; reason: string } | null;
  flags: Flag[];
}

export interface Grade {
  _id: string;
  rubricVersion: number;
  aiTotal: number;
  maxMarks: number;
  confidence: number;
  needsReview: boolean;
  status: "ai_graded" | "approved" | "superseded";
  finalTotal: number | null;
  overrides: { pointId: string; aiMarks: number; teacherMarks: number; reason?: string; at: string }[];
  /** Marking the same answer again moved the marks a lot; the teacher decides which stands. */
  regradeCheck?: {
    previousGradeId: string;
    previousTotal: number;
    newTotal: number;
    points: { pointId: string; before: number; after: number }[];
    resolution: "open" | "kept_new" | "restored_previous";
  } | null;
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

export interface Answer {
  _id: string;
  questionNumber: number;
  aiText: string;
  text: string;
  uncertain: { text: string; reason: string }[];
  illegible: boolean;
  hasDiagram: boolean;
  notFound: boolean;
  readingAgreement: number | null;
  transcriptStatus: "needs_check" | "confirmed";
  gradeStatus: "pending" | "waiting_rubric" | "queued" | "graded" | "failed";
  gradeError: string | null;
  pageIds: string[];
}

export interface PageInfo {
  id: string;
  index: number;
  usable: boolean;
  quality: { problems?: string[]; messages?: string[]; sharpness?: number };
  perspectiveCorrected: boolean;
  readStatus: string;
}

export interface ScriptDetail {
  script: {
    id: string;
    examId: string;
    source: "scan" | "typed";
    status: ScriptStatus;
    flags: ScriptFlag[];
    detectedRollNo: string | null;
    aiTotal: number | null;
    finalTotal: number | null;
    maxTotal: number | null;
    confidence: number | null;
    needsReview: boolean;
    approvedAt: string | null;
  };
  student: Student | null;
  pages: (PageInfo & { imageUrl?: string; originalUrl?: string })[];
  questions: {
    id: string;
    number: number;
    text: string;
    maxMarks: number;
    answer: Answer | null;
    grade: Grade | null;
    effectiveMarks: Record<string, number> | null;
    rubricPoints: RubricPoint[];
  }[];
}

export interface ConsistencyFinding {
  id: string;
  status: "open" | "resolved";
  similarity: number;
  method: string;
  question: { id: string; number: number; maxMarks: number } | null;
  a: { answerId: string; scriptId: string | null; student: Student | null; text: string; marks: number };
  b: { answerId: string; scriptId: string | null; student: Student | null; text: string; marks: number };
  note: string | null;
}

export interface Results {
  questions: { id: string; number: number; maxMarks: number }[];
  rows: {
    scriptId: string;
    rollNo: string | null;
    name: string | null;
    status: ScriptStatus;
    marks: Record<string, number | null>;
    total: number | null;
    aiTotal: number | null;
    changedByTeacher: boolean;
  }[];
  stats: {
    graded: number;
    scripts: number;
    approved: number;
    maxTotal: number;
    mean: number | null;
    median: number | null;
    min: number | null;
    max: number | null;
    changedByTeacher: number;
    histogram: { from: number; to: number; count: number }[];
    questions: { id: string; number: number; maxMarks: number; mean: number | null }[];
  };
}

export interface ActivityEntry {
  id: string;
  action: string;
  actor: string;
  actorEmail?: string | null;
  targetType: string;
  targetId: string;
  examId: string | null;
  details: Record<string, unknown>;
  at: string;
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

export interface SystemSettings {
  gradingPasses: number;
  reviewThreshold: number;
  allowRegistration: boolean;
  defaultPagesPerScript: number;
  defaultSplitMode?: SplitMode;
  aiCacheEnabled?: boolean;
  institutionName: string;
}
