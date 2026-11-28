import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

/** draft → rubric_locked → grading → review → finalised (scans and uploads arrive in Iteration 2). */
export const EXAM_STATUSES = ["draft", "rubric_locked", "grading", "review", "finalised"] as const;

const examSchema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    course: { type: String, trim: true, maxlength: 200 },
    date: { type: Date },
    status: { type: String, enum: EXAM_STATUSES, default: "draft" },
  },
  { timestamps: true },
);

export type Exam = InferSchemaType<typeof examSchema>;
export type ExamDoc = HydratedDocument<Exam>;
export const ExamModel = model("Exam", examSchema);

const questionSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    number: { type: Number, required: true, min: 1 },
    text: { type: String, required: true, maxlength: 5000 },
    modelAnswer: { type: String, required: true, maxlength: 20000 },
    maxMarks: { type: Number, required: true, min: 0.5, max: 100 },
  },
  { timestamps: true },
);
questionSchema.index({ examId: 1, number: 1 }, { unique: true });

export type Question = InferSchemaType<typeof questionSchema>;
export type QuestionDoc = HydratedDocument<Question>;
export const QuestionModel = model("Question", questionSchema);
