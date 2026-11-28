import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck } from "lucide-react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Dialog } from "../../components/Dialog";
import { Empty, ErrorNote, Loading, PageHeader, Pill } from "../../components/ui";
import { api } from "../../lib/api";
import { EXAM_STATUS, when } from "../../lib/format";
import type { Exam } from "../../lib/types";

function Progress({ exam }: { exam: Exam }) {
  const p = exam.progress;
  if (!p || p.scripts === 0) {
    return <span className="text-sm text-faint">{p?.questions ? `${p.questions} question${p.questions > 1 ? "s" : ""} · no scripts yet` : "No questions yet"}</span>;
  }
  const approved = (p.approved / p.scripts) * 100;
  const graded = (p.graded / p.scripts) * 100;
  return (
    <div className="w-full max-w-[220px]">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="bg-ok" style={{ width: `${approved}%` }} />
        <span className="bg-primary" style={{ width: `${graded}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted">
        {p.approved} of {p.scripts} approved
        {p.needsCheck > 0 && <span className="text-warn"> · {p.needsCheck} to check</span>}
      </p>
    </div>
  );
}

export function Exams() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const creating = params.get("new") === "1";
  const exams = useQuery({ queryKey: ["exams"], queryFn: () => api.get<{ exams: Exam[] }>("/exams") });

  const create = useMutation({
    mutationFn: (form: FormData) => {
      const body = Object.fromEntries(form);
      return api.post<{ exam: Exam }>("/exams", { ...body, date: body.date || undefined });
    },
    onSuccess: ({ exam }) => {
      void client.invalidateQueries({ queryKey: ["exams"] });
      navigate(`/exams/${exam._id}/questions`);
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate(new FormData(e.currentTarget));
  };
  const list = exams.data?.exams ?? [];

  return (
    <>
      <PageHeader
        title="Exams"
        subtitle="Each exam holds its questions, locked rubrics, class list, scripts and results."
        actions={
          <button className="btn-primary" onClick={() => setParams({ new: "1" })}>
            New exam
          </button>
        }
      />
      <ErrorNote error={exams.error} />
      {exams.isLoading && <Loading />}
      {exams.isSuccess && list.length === 0 && (
        <Empty
          icon={<BookOpenCheck className="h-8 w-8" />}
          title="No exams yet"
          action={
            <button className="btn-primary" onClick={() => setParams({ new: "1" })}>
              Create an exam
            </button>
          }
        >
          Start with the questions and your model answers. The AI turns each into a rubric you can edit and lock.
        </Empty>
      )}
      {list.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[1fr_180px_240px_100px] gap-4 border-b border-line bg-paper/60 px-5 py-2.5 text-xs font-medium text-muted md:grid">
            <span>Exam</span>
            <span>Status</span>
            <span>Progress</span>
            <span className="text-right">Created</span>
          </div>
          <ul className="divide-y divide-line">
            {list.map((exam) => (
              <li key={exam._id}>
                <Link
                  to={`/exams/${exam._id}`}
                  className="grid gap-2 px-5 py-4 transition-colors hover:bg-paper/60 md:grid-cols-[1fr_180px_240px_100px] md:items-center md:gap-4"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{exam.title}</span>
                    <span className="text-sm text-muted">
                      {[exam.course, exam.progress?.totalMarks ? `${exam.progress.totalMarks} marks` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span>
                    <Pill tone={EXAM_STATUS[exam.status].tone}>{EXAM_STATUS[exam.status].label}</Pill>
                  </span>
                  <Progress exam={exam} />
                  <span className="text-sm text-faint md:text-right">{when(exam.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={creating} onClose={() => setParams({})} title="New exam">
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="label" htmlFor="title">
              Title
            </label>
            <input id="title" name="title" className="field" required minLength={2} placeholder="Biology mid-term" autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="course">
                Course (optional)
              </label>
              <input id="course" name="course" className="field" placeholder="BIO-101" />
            </div>
            <div>
              <label className="label" htmlFor="date">
                Exam date (optional)
              </label>
              <input id="date" name="date" type="date" className="field" />
            </div>
          </div>
          <ErrorNote error={create.error} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-quiet" onClick={() => setParams({})}>
              Cancel
            </button>
            <button className="btn-primary" disabled={create.isPending}>
              Create exam
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
