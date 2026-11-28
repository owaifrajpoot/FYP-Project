import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { Link } from "react-router";

import { useToast } from "../../../components/Toast";
import { Empty, ErrorNote, Loading, Pill, RedMark } from "../../../components/ui";
import { api } from "../../../lib/api";
import type { ConsistencyFinding } from "../../../lib/types";
import { useExamId } from "./useExam";

function Side({ side, max, examId }: { side: ConsistencyFinding["a"]; max: number; examId: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-2 flex items-center justify-between gap-3">
        {side.scriptId ? (
          <Link to={`/exams/${examId}/scripts/${side.scriptId}`} className="truncate font-semibold text-ink hover:text-primary">
            {side.student?.name ?? "Unidentified script"}
          </Link>
        ) : (
          <span className="font-semibold">Script removed</span>
        )}
        <RedMark value={side.marks} max={max} size="sm" />
      </div>
      <div className="answer-sheet flex-1 text-[14px] leading-7">{side.text}</div>
    </div>
  );
}

export function Consistency() {
  const examId = useExamId();
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ["consistency", examId],
    queryFn: () => api.get<{ findings: ConsistencyFinding[] }>(`/exams/${examId}/consistency`),
  });
  const resolve = useMutation({
    mutationFn: (id: string) => api.post(`/consistency/${id}/resolve`, {}),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["consistency", examId] });
      toast("Marked as fair");
    },
  });

  if (query.isLoading) return <Loading />;
  const findings = query.data?.findings ?? [];
  const open = findings.filter((f) => f.status === "open");
  const resolved = findings.filter((f) => f.status === "resolved");

  return (
    <div className="space-y-6">
      <p className="max-w-[70ch] text-muted">
        The fairness check compares every student's answer to the same question. When two answers say nearly the same thing but got
        clearly different marks, they appear here side by side, so the first script and the last are held to one standard.
      </p>
      <ErrorNote error={query.error} />
      {open.length === 0 ? (
        <Empty icon={<Scale className="h-8 w-8" />} title="No inconsistencies found">
          {resolved.length ? `${resolved.length} earlier finding${resolved.length > 1 ? "s were" : " was"} reviewed.` : "Findings appear here after answers are marked."}
        </Empty>
      ) : (
        <ul className="space-y-4">
          {open.map((f) => (
            <li key={f.id} className="panel p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Pill tone="warn">Question {f.question?.number}</Pill>
                  <span className="text-sm text-muted">
                    {Math.round(f.similarity * 100)}% similar, {Math.abs(f.a.marks - f.b.marks)} marks apart
                  </span>
                </div>
                <button className="btn-quiet btn-sm" onClick={() => resolve.mutate(f.id)} disabled={resolve.isPending}>
                  The difference is fair
                </button>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Side side={f.a} max={f.question?.maxMarks ?? 0} examId={examId} />
                <Side side={f.b} max={f.question?.maxMarks ?? 0} examId={examId} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
