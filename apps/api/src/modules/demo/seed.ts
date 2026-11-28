/**
 * Demo data for a fresh installation: an administrator, a teacher, and a Biology exam with two
 * questions, locked rubrics, a class list and two typed scripts already queued for grading.
 * The exam's id is fixed so the sample scanned PDFs in /samples (whose cover-sheet QR codes carry
 * this id) are recognised when uploaded.
 *
 * Accounts (change the passwords after the first sign-in):
 *   admin@examchecker.test   / Admin@12345
 *   teacher@examchecker.test / Teacher@12345
 */
import bcrypt from "bcryptjs";
import { Types } from "mongoose";

import { aiClient } from "../../services/aiClient.js";
import { ExamModel, QuestionModel } from "../exams/exam.model.js";
import { queueGrade, refreshExamStatus, refreshScript } from "../pipeline/processors.js";
import { RubricModel, toAiRubric } from "../rubrics/rubric.model.js";
import { AnswerModel, ScriptModel, StudentModel } from "../scripts/script.models.js";
import { UserModel } from "../users/user.model.js";

export const DEMO_EXAM_ID = new Types.ObjectId("64656d6f2d6578616d2d3031");

const point = (id: string, description: string, marks: number, extra: Record<string, unknown> = {}) => ({
  id,
  description,
  type: "required",
  marks,
  allow_partial: true,
  acceptable_variants: [] as string[],
  misconceptions: [] as string[],
  expected_value: null,
  tolerance: null,
  unit: null,
  ...extra,
});

const QUESTIONS = [
  {
    number: 1,
    maxMarks: 6,
    text: "Explain photosynthesis and the role of chlorophyll.",
    modelAnswer:
      "Photosynthesis is the process in which green plants use light energy to make food. Light energy is " +
      "converted into chemical energy, which is stored in glucose. Chlorophyll, the green pigment in the " +
      "chloroplasts of leaves, absorbs the light energy needed for the process.",
    points: [
      point("Q1-P1", "Light energy is converted into chemical energy", 3, {
        acceptable_variants: ["plants change sunlight into food energy"],
        misconceptions: ["chemical energy is converted into light energy"],
      }),
      point("Q1-P2", "Chlorophyll is the pigment that absorbs light", 2, {
        allow_partial: false,
        acceptable_variants: ["the green pigment traps sunlight"],
      }),
      point("Q1-P3", "The energy is stored as glucose (sugar/food)", 1, { allow_partial: false }),
    ],
  },
  {
    number: 2,
    maxMarks: 4,
    text: "What is the difference between mitosis and meiosis?",
    modelAnswer:
      "Mitosis produces two genetically identical daughter cells and is used for growth and repair. Meiosis " +
      "produces four genetically different cells with half the number of chromosomes, and is used to make gametes.",
    points: [
      point("Q2-P1", "Mitosis produces two identical cells (for growth/repair)", 2),
      point("Q2-P2", "Meiosis produces four cells with half the chromosomes (gametes)", 2),
    ],
  },
];

const STUDENTS = [
  ["233101", "Ali Raza"],
  ["233102", "Hira Khan"],
  ["233103", "Usman Tariq"],
  ["233104", "Ayesha Siddiqui"],
  ["233105", "Bilal Ahmed"],
];

const TYPED: Record<string, [string, string]> = {
  "233104": [
    "Plants use light energy from the sun and convert it into chemical energy. Chlorophyll is the green " +
      "pigment that absorbs the light. The energy is stored in glucose.",
    "Mitosis gives two identical cells for growth. Meiosis gives four cells with half the chromosomes for gametes.",
  ],
  "233105": [
    "Photosynthesis is how plants make food. It happens in leaves.",
    "Mitosis and meiosis are both cell division. Mitosis makes two cells.",
  ],
};

export async function seedDemo(): Promise<string | null> {
  if (await UserModel.exists({})) return null;
  const [admin, teacher] = await UserModel.create([
    { name: "System Admin", email: "admin@examchecker.test", role: "admin", passwordHash: await bcrypt.hash("Admin@12345", 12) },
    {
      name: "Dr. Sana Malik",
      email: "teacher@examchecker.test",
      role: "teacher",
      department: "Biology",
      passwordHash: await bcrypt.hash("Teacher@12345", 12),
    },
  ]);
  await ExamModel.create({
    _id: DEMO_EXAM_ID,
    teacherId: teacher!._id,
    title: "Biology Mid-term (demo)",
    course: "BIO-101",
    date: new Date(),
  });
  for (const q of QUESTIONS) {
    const question = await QuestionModel.create({
      examId: DEMO_EXAM_ID,
      number: q.number,
      text: q.text,
      modelAnswer: q.modelAnswer,
      maxMarks: q.maxMarks,
    });
    await RubricModel.create({ questionId: question._id, version: 1, maxMarks: q.maxMarks, points: q.points });
  }
  await StudentModel.insertMany(STUDENTS.map(([rollNo, name]) => ({ examId: DEMO_EXAM_ID, rollNo, name, section: "A" })));
  void finishDemo(admin!._id, teacher!._id);
  return (
    "Demo data created. Sign in as teacher@examchecker.test / Teacher@12345 " +
    "(admin: admin@examchecker.test / Admin@12345)."
  );
}

/** Lock the demo rubrics and add typed scripts once the AI service is reachable (it may start later). */
async function finishDemo(_adminId: Types.ObjectId, teacherId: Types.ObjectId): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await aiClient.health()) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  try {
    const questions = await QuestionModel.find({ examId: DEMO_EXAM_ID }).sort({ number: 1 });
    for (const question of questions) {
      const rubric = await RubricModel.findOne({ questionId: question._id }).sort({ version: -1 });
      if (!rubric || rubric.locked) continue;
      const check = await aiClient.validateRubric(toAiRubric(rubric, question.number));
      if (!check.valid) continue;
      rubric.set({ locked: true, lockedAt: new Date(), lockedBy: teacherId, hash: check.hash, issues: check.issues });
      await rubric.save();
    }
    for (const [rollNo, texts] of Object.entries(TYPED)) {
      const student = await StudentModel.findOne({ examId: DEMO_EXAM_ID, rollNo });
      if (!student || (await ScriptModel.exists({ studentId: student._id }))) continue;
      const script = await ScriptModel.create({ examId: DEMO_EXAM_ID, source: "typed", studentId: student._id, status: "grading" });
      for (const question of questions) {
        const text = texts[question.number - 1] ?? "";
        const answer = await AnswerModel.create({
          examId: DEMO_EXAM_ID,
          scriptId: script._id,
          questionId: question._id,
          questionNumber: question.number,
          aiText: text,
          text,
          transcriptStatus: "confirmed",
          confirmedBy: teacherId,
        });
        await queueGrade(answer);
      }
      await refreshScript(script._id);
    }
    await refreshExamStatus(DEMO_EXAM_ID);
    console.log("Demo exam ready: rubrics locked and typed scripts queued for grading.");
  } catch (error) {
    console.warn("Demo exam could not be finished (is the AI service running?):", error instanceof Error ? error.message : error);
  }
}
