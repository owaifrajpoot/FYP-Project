import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FileSearch, ListChecks, Scale, Sparkles, UserCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { ErrorNote, Loading, PageHeader, Pill, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useCurrentUser } from "../../lib/auth";
import { ACTIONS, EXAM_STATUS, firstName, when } from "../../lib/format";
import type { ActivityEntry, ExamStatus } from "../../lib/types";

interface DashboardData {
  counts: {
    exams: number;
    scripts: number;
    needsCheck: number;
    needsIdentity?: number;
    needsReview: number;
    graded: number;
    approved: number;
    openFindings: number;
    processing: number;
  };
  recentExams: { _id: string; title: string; course?: string; status: ExamStatus }[];
  activity: ActivityEntry[];
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Task({ to, icon, count, title, text }: { to: string; icon: ReactNode; count: number; title: string; text: string }) {
  const idle = count === 0;
  return (
    <Link
      to={to}
      className={`group flex flex-col rounded-[14px] border p-5 transition-colors ${
        idle ? "border-line bg-surface hover:border-line-strong" : "border-transparent bg-ink text-white hover:bg-ink-2"
      }`}
    >
      <span className="flex items-center justify-between">
        <span className={`grid h-10 w-10 place-items-center rounded-xl ${idle ? "bg-paper text-faint" : "bg-white/10 text-white"}`}>
          {icon}
        </span>
        <ArrowRight className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${idle ? "text-faint" : ""}`} aria-hidden />
      </span>
      <span className="mt-4 flex items-baseline gap-2">
        <span className="font-display text-4xl leading-none font-bold tabular-nums">{count}</span>
        <span className={`font-semibold ${idle ? "text-text" : ""}`}>{title}</span>
      </span>
      <span className={`mt-2 block text-sm ${idle ? "text-muted" : "text-[#b4b9d8]"}`}>{text}</span>
    </Link>
  );
}

export function Dashboard() {
  const { data: user } = useCurrentUser();
  const query = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.get<DashboardData>("/dashboard"),
    refetchInterval: (q) => ((q.state.data?.counts.processing ?? 0) > 0 ? 3000 : false),
  });
  const data = query.data;
  const firstExam = data?.recentExams[0];
  const examLink = (tab: string) => (firstExam ? `/exams/${firstExam._id}/${tab}` : "/exams");

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user ? firstName(user.name) : ""}`}
        subtitle={
          data?.counts.processing ? (
            <span className="inline-flex items-center gap-2">
              <Spinner /> {data.counts.processing} background task{data.counts.processing > 1 ? "s" : ""} running
            </span>
          ) : (
            "Here's what needs your attention."
          )
        }
        actions={
          <Link to="/exams?new=1" className="btn-primary">
            New exam
          </Link>
        }
      />
      <ErrorNote error={query.error} />
      {!data && query.isLoading && <Loading />}
      {data && (
        <div className="grid gap-8 xl:grid-cols-[1fr_340px]">
          <div className="space-y-8">
            {(data.counts.needsIdentity ?? 0) > 0 && (
              <section aria-label="Papers to confirm">
                <Task
                  to={examLink("identity")}
                  icon={<UserCheck className="h-5 w-5" />}
                  count={data.counts.needsIdentity ?? 0}
                  title="papers to confirm"
                  text="Papers whose name or roll number couldn't be matched for sure. They are marked once you confirm the student."
                />
              </section>
            )}
            <section aria-label="Your tasks" className="grid gap-3 md:grid-cols-3">
              <Task
                to={examLink("scripts")}
                icon={<FileSearch className="h-5 w-5" />}
                count={data.counts.needsCheck}
                title="to check"
                text="Transcripts where the AI wasn't sure what was written."
              />
              <Task
                to={examLink("review")}
                icon={<ListChecks className="h-5 w-5" />}
                count={data.counts.needsReview}
                title="to review"
                text="Marked scripts with low-confidence or flagged marks."
              />
              <Task
                to={examLink("consistency")}
                icon={<Scale className="h-5 w-5" />}
                count={data.counts.openFindings}
                title="fairness checks"
                text="Similar answers that received different marks."
              />
            </section>

            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xl font-bold text-ink">Recent exams</h2>
                <Link to="/exams" className="text-sm font-semibold text-primary hover:underline">
                  All exams
                </Link>
              </div>
              {data.recentExams.length === 0 ? (
                <div className="panel flex flex-col items-start gap-3 p-6">
                  <Sparkles className="h-5 w-5 text-primary" aria-hidden />
                  <p className="font-semibold">Create your first exam</p>
                  <p className="text-sm text-muted">Add questions and your model answers; the AI drafts the rubrics.</p>
                  <Link to="/exams?new=1" className="btn-primary btn-sm">
                    New exam
                  </Link>
                </div>
              ) : (
                <ul className="panel divide-y divide-line">
                  {data.recentExams.map((exam) => (
                    <li key={exam._id}>
                      <Link to={`/exams/${exam._id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-paper/60">
                        <span>
                          <span className="block font-semibold text-ink">{exam.title}</span>
                          {exam.course && <span className="text-sm text-muted">{exam.course}</span>}
                        </span>
                        <Pill tone={EXAM_STATUS[exam.status].tone}>{EXAM_STATUS[exam.status].label}</Pill>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Exams", data.counts.exams],
                ["Scripts", data.counts.scripts],
                ["Marked", data.counts.graded + data.counts.approved],
                ["Approved", data.counts.approved],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[14px] border border-line px-4 py-3">
                  <p className="text-[13px] text-muted">{label}</p>
                  <p className="font-display text-2xl font-bold text-ink tabular-nums">{value}</p>
                </div>
              ))}
            </section>
          </div>

          <aside>
            <h2 className="mb-3 text-xl font-bold text-ink">Your recent activity</h2>
            {data.activity.length === 0 ? (
              <p className="text-sm text-muted">Nothing yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-line pl-5">
                {data.activity.map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full border-2 border-paper bg-line-strong" aria-hidden />
                    <p className="text-sm text-text">You {ACTIONS[a.action] ?? a.action}</p>
                    <p className="text-xs text-faint">{when(a.at)}</p>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
