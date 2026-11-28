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
 * The grade of one answer. `aiResult` is the AI service's full output, stored unchanged
 * (every pass, flag and evidence), so nothing the AI produced is ever lost or overwritten.
 * Teacher overrides are stored next to it; `finalTotal` is what counts once approved.
 */
const gradeSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Iteration 1 grades typed answers; scripts and students arrive in Iteration 2.
    studentLabel: { type: String, required: true, trim: true, maxlength: 120 },
    transcript: { type: String, required: true, maxlength: 20000 },
    rubricId: { type: Schema.Types.ObjectId, ref: "Rubric", required: true },
    rubricVersion: { type: Number, required: true },
    rubricHash: { type: String, required: true },
    aiResult: { type: Schema.Types.Mixed, required: true },
    aiTotal: { type: Number, required: true },
    maxMarks: { type: Number, required: true },
    needsReview: { type: Boolean, required: true },
    status: { type: String, enum: ["ai_graded", "approved"], default: "ai_graded" },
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
