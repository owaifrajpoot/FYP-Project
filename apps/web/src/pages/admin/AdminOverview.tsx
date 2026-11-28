import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleX, Cpu, Database, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { ErrorNote, Loading, PageHeader, Stat } from "../../components/ui";
import { api } from "../../lib/api";
import { when } from "../../lib/format";
import type { AiHealth } from "../../lib/types";

interface Overview {
  counts: { users: number; teachers: number; exams: number; scripts: number; approved: number; grades: number; gradesChangedByTeachers: number };
  jobs: Record<string, number>;
  failedJobs: { id: string; type: string; error: string | null; attempts: number; at: string }[];
  ai: AiHealth | null;
  database: string;
}

function Health({ ok, icon, title, children }: { ok: boolean; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="panel flex gap-4 p-5">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${ok ? "bg-ok-soft text-ok" : "bg-mark-soft text-mark"}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-semibold text-ink">
          {title}
          {ok ? <CircleCheck className="h-4 w-4 text-ok" aria-label="Healthy" /> : <CircleX className="h-4 w-4 text-mark" aria-label="Problem" />}
        </p>
        <div className="mt-1 text-sm text-muted">{children}</div>
      </div>
    </div>
  );
}

export function AdminOverview() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["admin-overview"], queryFn: () => api.get<Overview>("/admin/overview"), refetchInterval: 10000 });
  const retry = useMutation({
    mutationFn: (id: string) => api.post(`/admin/jobs/${id}/retry`),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin-overview"] }),
  });
  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorNote error={query.error} />;
  const d = query.data!;
  const changedShare = d.counts.grades ? Math.round((d.counts.gradesChangedByTeachers / d.counts.grades) * 100) : 0;

  return (
    <>
      <PageHeader title="System overview" subtitle="Health of the AI service, the database and the background queue." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Health ok={Boolean(d.ai)} icon={<Cpu className="h-5 w-5" />} title="AI service">
          {d.ai ? (
            <>
              <p>
                {d.ai.provider === "fake" ? (
                  <span className="text-warn">Development stand-in (no AI model configured)</span>
                ) : (
                  <>
                    {d.ai.provider} · <span className="font-mono">{d.ai.model}</span>
                  </>
                )}
              </p>
              <p>
                Second reader: {d.ai.second_reader} · judge: {d.ai.judge_provider}
              </p>
            </>
          ) : (
            "Not reachable. Start it with npm run dev, or check AI_SERVICE_URL."
          )}
        </Health>
        <Health ok={d.database === "connected"} icon={<Database className="h-5 w-5" />} title="Database">
          {d.database === "connected" ? "Connected" : "Disconnected"}
        </Health>
        <Health ok={!d.failedJobs.length} icon={<RotateCcw className="h-5 w-5" />} title="Background jobs">
          {d.jobs.running ?? 0} running · {d.jobs.queued ?? 0} queued · {d.jobs.done ?? 0} done · {d.jobs.failed ?? 0} failed
        </Health>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active teachers" value={d.counts.teachers} hint={`${d.counts.users} accounts in total`} />
        <Stat label="Exams" value={d.counts.exams} />
        <Stat label="Scripts" value={d.counts.scripts} hint={`${d.counts.approved} approved`} />
        <Stat label="AI marks changed by teachers" value={`${changedShare}%`} hint={`${d.counts.gradesChangedByTeachers} of ${d.counts.grades} answers`} />
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-bold text-ink">Failed jobs</h2>
        {d.failedJobs.length === 0 ? (
          <p className="text-sm text-muted">None. Everything that was queued has finished.</p>
        ) : (
          <ul className="panel divide-y divide-line">
            {d.failedJobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold">{j.type}</p>
                  <p className="truncate text-sm text-mark">{j.error}</p>
                  <p className="text-xs text-faint">
                    {j.attempts} attempts · {when(j.at)}
                  </p>
                </div>
                <button className="btn-quiet btn-sm" onClick={() => retry.mutate(j.id)}>
                  Retry
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
