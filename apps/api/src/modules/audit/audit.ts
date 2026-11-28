import { Schema, model, type Types } from "mongoose";

const auditSchema = new Schema({
  actorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  action: { type: String, required: true },
  targetType: { type: String, required: true },
  targetId: { type: Schema.Types.ObjectId, required: true, index: true },
  details: { type: Schema.Types.Mixed, default: {} },
  examId: { type: Schema.Types.ObjectId, ref: "Exam", default: null, index: true },
  at: { type: Date, default: () => new Date(), index: true },
});

export const AuditLogModel = model("AuditLog", auditSchema);

/** Record an important action (FR-6.4, NFR-6.2). Audit entries are never updated or deleted. */
export async function audit(
  actorId: Types.ObjectId | string,
  action: string,
  targetType: string,
  targetId: Types.ObjectId | string,
  details: Record<string, unknown> = {},
  examId?: Types.ObjectId | string | null,
): Promise<void> {
  await AuditLogModel.create({ actorId, action, targetType, targetId, details, examId: examId ?? null });
}
