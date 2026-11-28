import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Rubric points keep the AI service's field names (snake_case) so they pass between Node and
 * Python unchanged; see packages/contracts.
 */
const pointSchema = new Schema(
  {
    id: { type: String, required: true },
    description: { type: String, required: true },
    type: {
      type: String,
      enum: ["required", "any_valid_example", "reasonable_argument", "numeric"],
      default: "required",
    },
    marks: { type: Number, required: true },
    allow_partial: { type: Boolean, default: true },
    acceptable_variants: { type: [String], default: [] },
    misconceptions: { type: [String], default: [] },
    expected_value: { type: Number, default: null },
    tolerance: { type: Number, default: null },
    unit: { type: String, default: null },
  },
  { _id: false },
);

/**
 * One rubric version for a question. Rules:
 * - Only the newest version can be edited, and only while it is unlocked.
 * - Locking freezes it and stores its content hash. A locked rubric never changes;
 *   editing after locking creates the next version.
 */
const rubricSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    version: { type: Number, required: true, min: 1 },
    maxMarks: { type: Number, required: true },
    points: { type: [pointSchema], required: true },
    locked: { type: Boolean, default: false },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    hash: { type: String, default: null },
    draftedBy: {
      provider: String,
      model: String,
      promptVersion: String,
    },
    issues: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);
rubricSchema.index({ questionId: 1, version: -1 }, { unique: true });

export type Rubric = InferSchemaType<typeof rubricSchema>;
export type RubricDoc = HydratedDocument<Rubric>;
export const RubricModel = model("Rubric", rubricSchema);

/** The shape the AI service expects. */
export function toAiRubric(rubric: RubricDoc, questionNumber: number) {
  return {
    question_id: `Q${questionNumber}`,
    max_marks: rubric.maxMarks,
    version: rubric.version,
    points: rubric.points.map((p) => ({
      id: p.id,
      description: p.description,
      type: p.type,
      marks: p.marks,
      allow_partial: p.allow_partial,
      acceptable_variants: p.acceptable_variants,
      misconceptions: p.misconceptions,
      expected_value: p.expected_value ?? null,
      tolerance: p.tolerance ?? null,
      unit: p.unit ?? null,
    })),
  };
}
