import { Schema, model } from "mongoose";

/** System-wide settings, editable by admins. A single document. */
const settingsSchema = new Schema(
  {
    key: { type: String, default: "system", unique: true },
    /** Grading passes per answer (rubric order shuffled each pass). */
    gradingPasses: { type: Number, default: 3, min: 1, max: 7 },
    /** Answers below this confidence go to the teacher for review. */
    reviewThreshold: { type: Number, default: 0.75, min: 0.3, max: 0.99 },
    /** Whether new teachers can create accounts themselves. */
    allowRegistration: { type: Boolean, default: true },
    /** Default pages per student when splitting an uploaded PDF (0 = detect by cover sheet). */
    defaultPagesPerScript: { type: Number, default: 0, min: 0, max: 50 },
    /** How an uploaded PDF is split by student: read the cover page, QR cover sheets, or every N pages. */
    defaultSplitMode: { type: String, enum: ["cover", "qr", "pages"], default: "cover" },
    /** Reuse saved AI answers for exactly the same request (saves the free daily quota). */
    aiCacheEnabled: { type: Boolean, default: true },
    institutionName: { type: String, default: "Air University Multan", maxlength: 200 },
  },
  { timestamps: true },
);

export const SettingsModel = model("Settings", settingsSchema);

export async function getSettings() {
  const existing = await SettingsModel.findOne({ key: "system" });
  if (existing) return existing;
  try {
    return await SettingsModel.create({ key: "system" });
  } catch {
    // Created concurrently by another request.
    return (await SettingsModel.findOne({ key: "system" }))!;
  }
}
