import { useQuery } from "@tanstack/react-query";
import { BarChart3, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { Link } from "react-router";

import { useToast } from "../../../components/Toast";
import { Empty, ErrorNote, Loading, Pill, Stat } from "../../../components/ui";
import { api, IS_DEMO } from "../../../lib/api";
import { num, SCRIPT_STATUS } from "../../../lib/format";
import type { Results as ResultsData } from "../../../lib/types";
import { useExamId } from "./useExam";

/** Distribution of totals as 10 bands; the bar heights carry the shape, labels give the counts. */
function Histogram({ data }: { data: ResultsData["stats"]["histogram"] }) {
  const peak = Math.max(1, ...data.map((b) => b.count));
  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold text-ink">Distribution of totals</figcaption>
      <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Histogram of total marks">
        {data.map((b, i) => (
          <div key={i} className="flex h-full flex-1 flex-col justify-end">
            <span className="mb-1 text-center text-[11px] tabular-nums text-muted">{b.count || ""}</span>
            <div
              className={`rounded-t-md ${b.count ? "bg-primary" : "bg-line"}`}
              style={{ height: `${Math.max(3, (b.count / peak) * 100)}%` }}
              title={`${num(b.from)}–${num(b.to)}: ${b.count}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-faint tabular-nums">
        <span>0</span>
        <span>{num(data.at(-1)?.to ?? 0)}</span>
      </div>
    </figure>
  );
}

function QuestionMeans({ stats }: { stats: ResultsData["stats"]["questions"] }) {
  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold text-ink">Average mark per question</figcaption>
      <ul className="space-y-3">
        {stats.map((q) => {
          const share = q.mean === null ? 0 : q.mean / q.maxMarks;
          return (
            <li key={q.id} className="grid grid-cols-[40px_1fr_70px] items-center gap-3 text-sm">
              <span className="font-semibold text-muted">Q{q.number}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-line">
                <span className="block h-full rounded-full bg-ink" style={{ width: `${share * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">
                {num(q.mean)} / {q.maxMarks}
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

export function Results() {
  const examId = useExamId();
  const toast = useToast();
  const query = useQuery({ queryKey: ["results", examId], queryFn: () => api.get<ResultsData>(`/exams/${examId}/results`) });
  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorNote error={query.error} />;
  const { questions, rows, stats } = query.data!;
  if (!rows.length)
    return (
      <Empty icon={<BarChart3 className="h-8 w-8" />} title="No results yet">
        Results fill in as scripts are marked and approved.
      </Empty>
    );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">
          {stats.approved} of {stats.scripts} scripts approved · {stats.changedByTeacher} had marks changed by you
        </p>
        <div className="flex flex-wrap gap-2">
          {IS_DEMO ? (
            <button
              className="btn-quiet"
              onClick={() =>
                void import("../../../demo/mockApi").then(({ demoResultsCsv }) =>
                  navigator.clipboard.writeText(demoResultsCsv(examId)).then(
                    () => toast("Results copied as CSV. Paste them into Excel."),
                    () => toast("Copying isn't allowed here. Downloads work in the full app.", "error"),
                  ),
                )
              }
            >
              <FileText className="h-4 w-4" aria-hidden /> Copy as CSV
            </button>
          ) : (
            <>
              <a className="btn-quiet" href={`/api/exams/${examId}/results.xlsx`}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel award list
              </a>
              <a className="btn-quiet" href={`/api/exams/${examId}/results.csv`}>
                <FileText className="h-4 w-4" aria-hidden /> CSV
              </a>
            </>
          )}
          {!IS_DEMO && (
            <button className="btn-quiet" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden /> Print
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Average" value={num(stats.mean)} hint={`out of ${stats.maxTotal}`} />
        <Stat label="Median" value={num(stats.median)} />
        <Stat label="Highest" value={num(stats.max)} tone="ok" />
        <Stat label="Lowest" value={num(stats.min)} tone="mark" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="panel p-5">
          <Histogram data={stats.histogram} />
        </div>
        <div className="panel p-5">
          <QuestionMeans stats={stats.questions} />
        </div>
      </div>

      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-xs text-muted">
            <tr>
              <th className="px-5 py-2.5 font-medium">Roll No</th>
              <th className="px-3 py-2.5 font-medium">Name</th>
              {questions.map((q) => (
                <th key={q.id} className="px-3 py-2.5 text-right font-medium">
                  Q{q.number} <span className="text-faint">/{q.maxMarks}</span>
                </th>
              ))}
              <th className="px-3 py-2.5 text-right font-medium">Total /{stats.maxTotal}</th>
              <th className="px-5 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.scriptId} className="hover:bg-paper/50">
                <td className="px-5 py-2.5 font-mono text-[13px]">{r.rollNo ?? "—"}</td>
                <td className="px-3 py-2.5">
                  <Link to={`/exams/${examId}/scripts/${r.scriptId}`} className="font-medium hover:text-primary">
                    {r.name ?? "Unidentified"}
                  </Link>
                  {r.changedByTeacher && <span className="ml-2 text-xs text-mark" title="You changed at least one mark">edited</span>}
                </td>
                {questions.map((q) => (
                  <td key={q.id} className="px-3 py-2.5 text-right tabular-nums">
                    {num(r.marks[q.id] ?? null)}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right font-display font-bold text-ink tabular-nums">{num(r.total)}</td>
                <td className="px-5 py-2.5">
                  <Pill tone={SCRIPT_STATUS[r.status].tone}>{SCRIPT_STATUS[r.status].label}</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
