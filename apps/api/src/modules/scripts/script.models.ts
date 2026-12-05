import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";

/** A student on the class roster of an exam. */
const studentSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    rollNo: { type: String, required: true, trim: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    section: { type: String, trim: true, maxlength: 40 },
  },
  { timestamps: true },
);
studentSchema.index({ examId: 1, rollNo: 1 }, { unique: true });
export type StudentDoc = HydratedDocument<InferSchemaType<typeof studentSchema>>;
export const StudentModel = model("Student", studentSchema);

/** One uploaded PDF (or set of images) holding many students' scripts. */
const batchSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fileKey: { type: String, required: true },
    originalName: { type: String, required: true },
    size: { type: Number, required: true },
    /**
     * How the file is split by student: "cover" = read name and roll number from each paper's cover
     * page (any university's answer sheets), "qr" = printed QR cover sheets, "pages" = every N pages.
     */
    splitMode: { type: String, enum: ["cover", "qr", "pages"], default: "qr" },
    /** 0 = start a new script at every QR cover sheet; N = every N pages is one student ("pages" mode). */
    pagesPerScript: { type: Number, default: 0 },
    /** SHA-256 of the uploaded file, to notice when the same file is uploaded twice. */
    fileHash: { type: String, default: null, index: true },
    status: { type: String, enum: ["queued", "processing", "reading", "splitting", "done", "failed"], default: "queued" },
    pageCount: { type: Number, default: 0 },
    pagesDone: { type: Number, default: 0 },
    scriptCount: { type: Number, default: 0 },
    unusablePages: { type: Number, default: 0 },
    error: { type: String, default: null },
  },
  { timestamps: true },
);
export type BatchDoc = HydratedDocument<InferSchemaType<typeof batchSchema>>;
export const BatchModel = model("Batch", batchSchema);

/** One scanned page. The original is kept; the cleaned copy is what the reader sees. */
const pageSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true, index: true },
    scriptId: { type: Schema.Types.ObjectId, ref: "Script", default: null, index: true },
    index: { type: Number, required: true },
    originalKey: { type: String, required: true },
    cleanedKey: { type: String, required: true },
    quality: { type: Schema.Types.Mixed, default: {} },
    usable: { type: Boolean, default: true },
    coverRollNo: { type: String, default: null },
    coverExamId: { type: String, default: null },
    perspectiveCorrected: { type: Boolean, default: false },
    rotationDegrees: { type: Number, default: 0 },
    reading: { type: Schema.Types.Mixed, default: null },
    readStatus: { type: String, enum: ["pending", "done", "skipped", "failed"], default: "pending" },
  },
  { timestamps: true },
);
export type PageDoc = HydratedDocument<InferSchemaType<typeof pageSchema>>;
export const PageModel = model("Page", pageSchema);

export const SCRIPT_STATUSES = ["needs_identity", "processing", "needs_check", "grading", "graded", "approved"] as const;

/** One student's answer script: its pages and its answers. */
const scriptSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    batchId: { type: Schema.Types.ObjectId, ref: "Batch", default: null },
    source: { type: String, enum: ["scan", "typed"], default: "scan" },
    studentId: { type: Schema.Types.ObjectId, ref: "Student", default: null },
    detectedRollNo: { type: String, default: null },
    pageIds: { type: [Schema.Types.ObjectId], default: [] },
    status: { type: String, enum: SCRIPT_STATUSES, default: "processing", index: true },
    /** How the student was identified from the cover page ("cover" split mode only). */
    identity: {
      type: new Schema(
        {
          status: { type: String, enum: ["auto", "needs_confirmation", "confirmed"], required: true },
          coverPageId: { type: Schema.Types.ObjectId, ref: "Page", default: null },
          readRolls: { type: [String], default: [] },
          readName: { type: String, default: null },
          extraSheetsDeclared: { type: Number, default: null },
          extraSheetsFound: { type: Number, default: 0 },
          suggestions: { type: [Schema.Types.ObjectId], default: [] },
          reasons: { type: [String], default: [] },
          notes: { type: [String], default: [] },
          confirmedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    /** Problems with the script itself, e.g. an unmatched student or an unreadable page. */
    flags: { type: [{ code: String, message: String, _id: false }], default: [] },
    aiTotal: { type: Number, default: null },
    finalTotal: { type: Number, default: null },
    maxTotal: { type: Number, default: null },
    confidence: { type: Number, default: null },
    needsReview: { type: Boolean, default: false },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
export type ScriptDoc = HydratedDocument<InferSchemaType<typeof scriptSchema>>;
export const ScriptModel = model("Script", scriptSchema);

/**
 * One student's answer to one question. `aiText` is what the reader produced and never changes;
 * `text` is the transcript used for grading (the teacher's correction when there is one).
 */
const answerSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    scriptId: { type: Schema.Types.ObjectId, ref: "Script", required: true, index: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true, index: true },
    questionNumber: { type: Number, required: true },
    pageIds: { type: [Schema.Types.ObjectId], default: [] },
    aiText: { type: String, default: "" },
    text: { type: String, default: "" },
    uncertain: { type: [{ text: String, reason: String, _id: false }], default: [] },
    illegible: { type: Boolean, default: false },
    hasDiagram: { type: Boolean, default: false },
    notFound: { type: Boolean, default: false },
    readingAgreement: { type: Number, default: null },
    transcriptStatus: { type: String, enum: ["needs_check", "confirmed"], default: "needs_check" },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    gradeStatus: { type: String, enum: ["pending", "waiting_rubric", "queued", "graded", "failed"], default: "pending" },
    gradeId: { type: Schema.Types.ObjectId, ref: "Grade", default: null },
    gradeError: { type: String, default: null },
  },
  { timestamps: true },
);
answerSchema.index({ scriptId: 1, questionId: 1 }, { unique: true });
export type AnswerDoc = HydratedDocument<InferSchemaType<typeof answerSchema>>;
export const AnswerModel = model("Answer", answerSchema);

/** Check 7: two similar answers to one question that got clearly different marks. */
const findingSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    answerA: { type: Schema.Types.ObjectId, ref: "Answer", required: true },
    answerB: { type: Schema.Types.ObjectId, ref: "Answer", required: true },
    similarity: { type: Number, required: true },
    marksA: { type: Number, required: true },
    marksB: { type: Number, required: true },
    method: { type: String },
    status: { type: String, enum: ["open", "resolved"], default: "open" },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    note: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);
export const FindingModel = model("ConsistencyFinding", findingSchema);
