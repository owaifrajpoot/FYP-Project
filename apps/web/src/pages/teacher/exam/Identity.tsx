import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Combine, Trash2, UserX } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Empty, ErrorNote, Loading } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";
import type { IdentityOverview, IdentityPaper, Student } from "../../../lib/types";
import { useExamId } from "./useExam";

function PaperCard({ paper, students, examId }: { paper: IdentityPaper; students: Student[]; examId: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const [studentId, setStudentId] = useState(paper.suggestions[0]?.id ?? "");
  const [zoom, setZoom] = useState(false);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["identity", examId] });
    void client.invalidateQueries({ queryKey: ["exam", examId] });
    void client.invalidateQueries({ queryKey: ["scripts", examId] });
  };
  const onError = (e: unknown) => toast(errorMessage(e), "error");
  const confirm = useMutation({
    mutationFn: () => api.patch(`/scripts/${paper.id}`, { studentId }),
    onSuccess: () => {
      toast("Confirmed. This paper is now being read and marked.");
      refresh();
    },
    onError,
  });
  const merge = useMutation({
    mutationFn: () => api.post(`/scripts/${paper.id}/merge-previous`),
    onSuccess: () => {
      toast("Joined to the paper before it");
      refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/scripts/${paper.id}`),
    onSuccess: () => {
      toast("Removed");
      refresh();
    },
    onError,
  });
  const suggested = new Set(paper.suggestions.map((s) => s.id));
  const others = students.filter((s) => !suggested.has(s.id));
  const busy = confirm.isPending || merge.isPending || remove.isPending;
  const image = paper.coverPageId ? `/api/pages/${paper.coverPageId}/image` : null;

  return (
    <article className="panel grid gap-6 p-5 md:grid-cols-[minmax(0,280px)_1fr]">
      <div>
        {image ? (
          <button className="block w-full overflow-hidden rounded-lg border border-line bg-paper" onClick={() => setZoom(true)} aria-label="Enlarge the cover page">
            <img src={image} alt="Cover page of this paper" className="h-64 w-full object-cover object-top" loading="lazy" />
          </button>
        ) : (
          <div className="grid h-64 place-items-center rounded-lg border border-dashed border-line-strong text-sm text-muted">No cover page</div>
        )}
        <p className="mt-2 text-xs text-faint">
          Page{paper.pageNumbers.length > 1 ? "s" : ""} {paper.pageNumbers.join(", ")} of the upload · click to enlarge
        </p>
      </div>
      <div className="min-w-0">
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[15px]">
          <dt className="text-muted">Roll number read</dt>
          <dd className="font-mono font-semibold">{paper.readRolls.length ? paper.readRolls.join(" / ") : "—"}</dd>
          <dt className="text-muted">Name read</dt>
          <dd className="font-semibold">{paper.readName ?? "—"}</dd>
          <dt className="text-muted">Extra sheets</dt>
          <dd>
            {paper.extraSheetsDeclared === null ? "not written" : `${paper.extraSheetsDeclared} written`} · {paper.extraSheetsFound} found
          </dd>
        </dl>
        <ul className="mt-4 space-y-1.5">
          {paper.reasons.map((r) => (
            <li key={r} className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-[#6b4300]">
              {r}
            </li>
          ))}
          {paper.notes.map((n) => (
            <li key={n} className="rounded-lg bg-paper px-3 py-2 text-sm text-muted">
              {n}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label className="label" htmlFor={`who-${paper.id}`}>
              This paper belongs to
            </label>
            <select id={`who-${paper.id}`} className="field" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">Choose a student…</option>
              {paper.suggestions.length > 0 && (
                <optgroup label="Best guesses">
                  {paper.suggestions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.rollNo} · {s.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Everyone else">
                {others.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rollNo} · {s.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <button className="btn-primary" disabled={!studentId || busy} onClick={() => confirm.mutate()}>
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Confirm
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-ghost btn-sm" disabled={busy} onClick={() => merge.mutate()} title="Use this when it's an extra sheet, not a new student">
            <Combine className="h-4 w-4" aria-hidden /> It's an extra sheet of the paper before
          </button>
          <button className="btn-ghost btn-sm text-mark" disabled={busy} onClick={() => remove.mutate()}>
            <Trash2 className="h-4 w-4" aria-hidden /> Not a student paper
          </button>
        </div>
      </div>
      <Dialog open={zoom} onClose={() => setZoom(false)} title="Cover page" wide>
        {image && <img src={image} alt="Cover page, full size" className="w-full rounded-lg" />}
      </Dialog>
    </article>
  );
}

/** "Who is this?": papers whose student couldn't be identified for sure. */
export function Identity() {
  const examId = useExamId();
  const overview = useQuery({
    queryKey: ["identity", examId],
    queryFn: () => api.get<IdentityOverview>(`/exams/${examId}/identity`),
    refetchInterval: 15000,
  });
  const students = useQuery({ queryKey: ["students", examId], queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`) });
  if (overview.isLoading) return <Loading />;
  if (overview.error) return <ErrorNote error={overview.error} />;
  const data = overview.data!;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-ink">Who is this?</h2>
        <p className="mt-1 max-w-[70ch] text-muted">
          {data.waiting.length
            ? `${data.waiting.length} paper${data.waiting.length === 1 ? "" : "s"} couldn't be matched for sure. Check the cover page and confirm the student. ${data.matched} matched by themselves.`
            : `All ${data.matched} papers were matched to students.`}{" "}
          A paper is only read and marked after its student is known.
        </p>
      </div>

      {data.waiting.length === 0 ? (
        <Empty icon={<CheckCircle2 className="h-6 w-6" />} title="Nothing to confirm" action={<Link to="../review" className="btn-primary">Go to review</Link>}>
          Every uploaded paper has its student.
        </Empty>
      ) : (
        <div className="space-y-4">
          {data.waiting.map((paper) => (
            <PaperCard key={paper.id} paper={paper} students={students.data?.students ?? []} examId={examId} />
          ))}
        </div>
      )}

      {data.noPaper.length > 0 && (
        <section>
          <h3 className="flex items-center gap-2 font-bold text-ink">
            <UserX className="h-5 w-5 text-muted" aria-hidden /> No paper found ({data.noPaper.length})
          </h3>
          <p className="mt-1 text-sm text-muted">
            These students are on the class list but no paper matched them. Usually they were absent. If you expected a paper, check the
            scan or the papers above.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {data.noPaper.map((s) => (
              <li key={s.id} className="rounded-full border border-line bg-surface px-3 py-1 text-sm">
                <span className="font-mono">{s.rollNo}</span> · {s.name}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
