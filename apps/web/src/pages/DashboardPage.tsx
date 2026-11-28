import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { ErrorNote, ExamStatusText, PageTitle } from "../components/ui";
import { api } from "../lib/api";
import type { Exam } from "../lib/types";

export function DashboardPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const exams = useQuery({ queryKey: ["exams"], queryFn: () => api.get<{ exams: Exam[] }>("/exams") });

  const create = useMutation({
    mutationFn: (form: FormData) => api.post<{ exam: Exam }>("/exams", Object.fromEntries(form)),
    onSuccess: ({ exam }) => {
      void client.invalidateQueries({ queryKey: ["exams"] });
      navigate(`/exams/${exam._id}`);
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate(new FormData(e.currentTarget));
  };

  const list = exams.data?.exams ?? [];

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      <section>
        <PageTitle>Your exams</PageTitle>
        <ErrorNote error={exams.error} />
        {exams.isSuccess && list.length === 0 && (
          <p className="text-ink-soft">No exams yet. Create one to add questions and build their rubrics.</p>
        )}
        <ul className="divide-y divide-rule border-y border-rule">
          {list.map((exam) => (
            <li key={exam._id}>
              <Link
                to={`/exams/${exam._id}`}
                className="flex items-center justify-between gap-4 px-1 py-4 hover:bg-sheet"
              >
                <div>
                  <p className="font-semibold">{exam.title}</p>
                  {exam.course && <p className="text-sm text-ink-soft">{exam.course}</p>}
                </div>
                <ExamStatusText status={exam.status} />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <aside>
        <form onSubmit={onSubmit} className="space-y-3 rounded-md border border-rule bg-sheet p-5">
          <h2 className="font-semibold">New exam</h2>
          <div>
            <label className="label" htmlFor="title">Title</label>
            <input id="title" name="title" className="field" required minLength={2} placeholder="Mid-term, Biology" />
          </div>
          <div>
            <label className="label" htmlFor="course">Course (optional)</label>
            <input id="course" name="course" className="field" placeholder="BIO-101" />
          </div>
          <ErrorNote error={create.error} />
          <button className="btn w-full" disabled={create.isPending}>Create exam</button>
        </form>
      </aside>
    </div>
  );
}
