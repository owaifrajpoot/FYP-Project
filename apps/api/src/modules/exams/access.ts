import type { Request } from "express";
import type { Types } from "mongoose";

import { notFound } from "../../lib/http.js";
import { currentUser } from "../../middleware/auth.js";
import { ExamModel, QuestionModel, type ExamDoc, type QuestionDoc } from "./exam.model.js";

/**
 * Teachers only ever see their own exams (NFR-3.4). Someone else's exam answers 404, not 403,
 * so its existence is not revealed.
 */
export async function loadOwnedExam(req: Request, examId: Types.ObjectId): Promise<ExamDoc> {
  const user = currentUser(req);
  const exam = await ExamModel.findById(examId);
  if (!exam || (!exam.teacherId.equals(user.id) && user.role !== "admin")) throw notFound("Exam");
  return exam;
}

export async function loadOwnedQuestion(
  req: Request,
  questionId: Types.ObjectId,
): Promise<{ question: QuestionDoc; exam: ExamDoc }> {
  const question = await QuestionModel.findById(questionId);
  if (!question) throw notFound("Question");
  const exam = await loadOwnedExam(req, question.examId).catch(() => {
    throw notFound("Question");
  });
  return { question, exam };
}
