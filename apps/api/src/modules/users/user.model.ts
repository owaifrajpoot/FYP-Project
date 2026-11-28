import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

export const ROLES = ["teacher", "admin"] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "teacher" },
    department: { type: String, trim: true, maxlength: 120 },
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    /** Bumped when the password changes or an admin signs the user out, invalidating old sessions. */
    sessionVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model("User", userSchema);

export function publicUser(user: UserDoc) {
  return {
    id: user.id as string,
    name: user.name,
    email: user.email,
    role: user.role as Role,
    department: user.department ?? null,
    active: user.active,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: (user as unknown as { createdAt?: Date }).createdAt ?? null,
  };
}
