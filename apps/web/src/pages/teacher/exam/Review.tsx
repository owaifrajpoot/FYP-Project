import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, ListChecks } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Confidence, Empty, ErrorNote, Loading, Pill, RedMark, Spinner } from "../../../components/ui";
import { api } from "../../../lib/api";
import type { ScriptSummary } from "../../../lib/types";
import { useExamId } from "./useExam";

/**
 * Confidence routing: the teacher's attention goes where the AI is least sure. Scripts are grouped
 * by what they need, lowest confidence first.
 */
function Group({ title, hint, scripts, examId }: { title: string; hint: string; scripts: ScriptSummary[]; examId: string }) {
  if (!scripts.length) return null;
  return (
    <section>
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <span className="text-sm text-muted">{hint}</span>
      </div>
      <ul className="panel divide-y divide-line">
        {scripts.map((s) => (
          <li key={s.id}>
            <Link to={`/exams/${examId}/scripts/${s.id}`} className="grid items-center gap-3 px-5 py-3.5 hover:bg-paper/60 sm:grid-cols-[1fr_auto_auto_auto]">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink">{s.student?.name ?? s.detectedRollNo ?? "Unidentified script"}</span>
                <span className="block truncate text-xs text-muted">
                  {s.flags.length ? s.flags.map((f) => f.message).join(" · ") : s.student?.rollNo}
                </span>
              </span>
              {s.status === "approved" ? <Pill tone="ok">Approved</Pill> : s.needsReview ? <Pill tone="warn">Check marks</Pill> : <Pill tone="primary">Confident</Pill>}
              <Confidence value={s.confidence} />
              <RedMark value={s.finalTotal ?? s.aiTotal} max={s.maxTotal} size="sm" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Review() {
  const examId = useExamId();
  const client = useQueryClient();
  const toast = useToast();
  const [bulk, setBulk] = useState(false);
  const scripts = useQuery({
    queryKey: ["scripts", examId],
    queryFn: () => api.get<{ scripts: ScriptSummary[] }>(`/exams/${examId}/scripts`),
    refetchInterval: (q) => (q.state.data?.scripts.some((s) => s.status === "grading" || s.status === "processing") ? 2500 : false),
  });
  const all = scripts.data?.scripts ?? [];
  const byConfidence = (a: ScriptSummary, b: ScriptSummary) => (a.confidence ?? 0) - (b.confidence ?? 0);
  const attention = all.filter((s) => s.status === "graded" && s.needsReview).sort(byConfidence);
  const confident = all.filter((s) => s.status === "graded" && !s.needsReview).sort(byConfidence);
  const waiting = all.filter((s) => s.status === "needs_check" || s.status === "grading" || s.status === "processing");
  const approved = all.filter((s) => s.status === "approved");

  const approveAll = useMutation({
    mutationFn: async () => {
      let done = 0;
      for (const s of confident.filter((x) => x.student)) {
        await api.post(`/scripts/${s.id}/approve`);
        done++;
      }
      return done;
    },
    onSuccess: (n) => {
      setBulk(false);
      void client.invalidateQueries({ queryKey: ["scripts", examId] });
      void client.invalidateQueries({ queryKey: ["exam", examId] });
      toast(`${n} confident script${n === 1 ? "" : "s"} approved`);
    },
  });

  if (scripts.isLoading) return <Loading />;
  return (
    <div className="space-y-8">
      <ErrorNote error={scripts.error} />
      {all.length === 0 ? (
        <Empty icon={<ListChecks className="h-8 w-8" />} title="Nothing to review yet" action={<Link to="../scripts" className="btn-primary">Upload scripts</Link>}>
          Marked scripts appear here, with the ones the AI is least sure about first.
        </Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["Need your eye", attention.length, "text-warn"],
              ["Confident", confident.length, "text-primary"],
              ["Still processing", waiting.length, "text-muted"],
              ["Approved", approved.length, "text-ok"],
            ].map(([label, n, color]) => (
              <div key={label as string} className="rounded-[14px] border border-line bg-surface px-4 py-3">
                <p className="text-[13px] text-muted">{label}</p>
                <p className={`font-display text-3xl font-bold tabular-nums ${color}`}>{n}</p>
              </div>
            ))}
          </div>
          {confident.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-primary-soft px-4 py-3">
              <p className="text-sm text-primary-dark">
                {confident.length} script{confident.length > 1 ? "s were" : " was"} marked with high confidence and no warnings.
              </p>
              <button className="btn-primary btn-sm" onClick={() => setBulk(true)}>
                <CheckCheck className="h-4 w-4" aria-hidden /> Approve confident scripts
              </button>
            </div>
          )}
          <Group title="Need your eye" hint="lowest confidence first" scripts={attention} examId={examId} />
          <Group title="Confident" hint="a quick glance is enough" scripts={confident} examId={examId} />
          <Group title="Still processing" hint="transcripts to check or marking in progress" scripts={waiting} examId={examId} />
          <Group title="Approved" hint="marks recorded" scripts={approved} examId={examId} />
        </>
      )}

      <Dialog open={bulk} onClose={() => setBulk(false)} title="Approve all confident scripts?">
        <p className="text-muted">
          {confident.length} scripts have marks the AI is confident about, with every rubric point backed by verified evidence and no
          warnings. Approving records their marks. You can reopen any script later.
        </p>
        <ErrorNote error={approveAll.error} className="mt-4" />
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setBulk(false)}>
            Cancel
          </button>
          <button className="btn-mark" onClick={() => approveAll.mutate()} disabled={approveAll.isPending}>
            {approveAll.isPending && <Spinner />} Approve {confident.length}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
