import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

const overrideSchema = new Schema(
  {
    pointId: { type: String, required: true },
    aiMarks: { type: Number, required: true },
    teacherMarks: { type: Number, required: true },
    reason: { type: String, maxlength: 1000 },
    by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

/**
 * The AI grade of one answer. `aiResult` is the AI service's full output, stored unchanged (every
 * pass, flag and evidence), so nothing the AI produced is ever lost. Teacher overrides sit next to
 * it; `finalTotal` is what counts once the script is approved. Re-grading creates a new Grade and
 * marks the old one superseded.
 */
const gradeSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true, index: true },
    scriptId: { type: Schema.Types.ObjectId, ref: "Script", required: true, index: true },
    answerId: { type: Schema.Types.ObjectId, ref: "Answer", required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    transcript: { type: String, default: "", maxlength: 40000 },
    rubricId: { type: Schema.Types.ObjectId, ref: "Rubric", required: true },
    rubricVersion: { type: Number, required: true },
    rubricHash: { type: String, required: true },
    aiResult: { type: Schema.Types.Mixed, required: true },
    aiTotal: { type: Number, required: true },
    maxMarks: { type: Number, required: true },
    confidence: { type: Number, required: true },
    needsReview: { type: Boolean, required: true },
    status: { type: String, enum: ["ai_graded", "approved", "superseded"], default: "ai_graded" },
    overrides: { type: [overrideSchema], default: [] },
    finalTotal: { type: Number, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type Grade = InferSchemaType<typeof gradeSchema>;
export type GradeDoc = HydratedDocument<Grade>;
export const GradeModel = model("Grade", gradeSchema);
