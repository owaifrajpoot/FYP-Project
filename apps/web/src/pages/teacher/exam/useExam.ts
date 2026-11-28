import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";

import { api } from "../../../lib/api";
import type { Exam, Question } from "../../../lib/types";

export function useExamId(): string {
  return (useParams() as { examId: string }).examId;
}

export function useExam() {
  const examId = useExamId();
  return useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.get<{ exam: Exam; questions: Question[] }>(`/exams/${examId}`),
  });
}
