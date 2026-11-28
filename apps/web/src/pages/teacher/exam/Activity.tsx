import { useQuery } from "@tanstack/react-query";

import { ErrorNote, Loading } from "../../../components/ui";
import { api } from "../../../lib/api";
import { ACTIONS } from "../../../lib/format";
import type { ActivityEntry } from "../../../lib/types";
import { useExamId } from "./useExam";

export function describe(entry: ActivityEntry): string {
  const d = entry.details as Record<string, unknown>;
  switch (entry.action) {
    case "grade.override":
      return `changed ${d.pointId} from ${d.before} to ${d.after} marks${d.reason ? `: “${d.reason}”` : ""}`;
    case "script.approve":
      return `approved a script: ${d.finalTotal} marks (AI gave ${d.aiTotal})`;
    case "answer.transcript_confirm":
      return d.changed ? "corrected a transcript" : "confirmed a transcript";
    case "batch.upload":
      return `uploaded ${d.file}`;
    case "rubric.lock":
      return `locked rubric version ${d.version}`;
    default:
      return ACTIONS[entry.action] ?? entry.action;
  }
}

export function Activity() {
  const examId = useExamId();
  const query = useQuery({ queryKey: ["audit", examId], queryFn: () => api.get<{ entries: ActivityEntry[] }>(`/exams/${examId}/audit`) });
  if (query.isLoading) return <Loading />;
  const entries = query.data?.entries ?? [];
  return (
    <div>
      <p className="mb-5 max-w-[70ch] text-muted">
        Every important action on this exam is recorded and can't be edited: rubric locks, corrected transcripts, changed marks with
        their reasons, and approvals.
      </p>
      <ErrorNote error={query.error} />
      <ol className="panel divide-y divide-line">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
            <span className="text-sm">
              <strong className="font-semibold text-ink">{e.actor}</strong> {describe(e)}
            </span>
            <time className="text-xs text-faint tabular-nums" dateTime={e.at}>
              {new Date(e.at).toLocaleString()}
            </time>
          </li>
        ))}
        {entries.length === 0 && <li className="px-5 py-6 text-sm text-muted">No activity yet.</li>}
      </ol>
    </div>
  );
}
