import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { ErrorNote, Loading } from "../../components/ui";
import { api } from "../../lib/api";
import type { Exam, Question, Student } from "../../lib/types";

/**
 * Printable cover sheets: one per student, with a QR code the system reads to identify the
 * script automatically, and a labelled box for each question so answers are easy to find.
 */
export function AnswerSheets() {
  const { examId } = useParams() as { examId: string };
  const exam = useQuery({ queryKey: ["exam", examId], queryFn: () => api.get<{ exam: Exam; questions: Question[] }>(`/exams/${examId}`) });
  const students = useQuery({ queryKey: ["students", examId], queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`) });
  const [codes, setCodes] = useState<Record<string, string>>({});

  useEffect(() => {
    const list = students.data?.students ?? [];
    void Promise.all(list.map(async (s) => [s.id, await QRCode.toDataURL(`FYP|${examId}|${s.rollNo}`, { margin: 1, width: 220 })] as const)).then(
      (pairs) => setCodes(Object.fromEntries(pairs)),
    );
  }, [students.data, examId]);

  if (exam.error || students.error) return <ErrorNote error={exam.error ?? students.error} />;
  if (!exam.data || !students.data) return <Loading />;
  const list = students.data.students;

  return (
    <div className="min-h-screen bg-paper print:bg-white">
      <style>{`@media print { @page { size: A4; margin: 0; } .sheet { break-after: page; box-shadow: none !important; margin: 0 !important; } }`}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-6 py-3 print:hidden">
        <div>
          <Link to={`/exams/${examId}/students`} className="text-sm text-muted hover:underline">
            Back to {exam.data.exam.title}
          </Link>
          <p className="font-semibold text-ink">
            {list.length} cover sheets · print on A4, one per student
          </p>
        </div>
        <button className="btn-primary" onClick={() => window.print()} disabled={!list.length}>
          <Printer className="h-4 w-4" aria-hidden /> Print
        </button>
      </header>
      {list.length === 0 && (
        <p className="p-10 text-center text-muted print:hidden">
          Add students on the Students tab first. Each gets a cover sheet with their own QR code.
        </p>
      )}
      <div className="py-8 print:py-0">
        {list.map((s) => (
          <section
            key={s.id}
            className="sheet mx-auto mb-8 flex aspect-[210/297] w-[210mm] max-w-full flex-col bg-white p-[14mm] text-[#111] shadow-[0_10px_30px_-12px_rgba(14,19,48,.3)]"
          >
            <div className="flex items-start justify-between gap-6 border-b-2 border-[#111] pb-4">
              <div>
                <p className="text-sm">Answer sheet</p>
                <h1 className="mt-1 font-display text-2xl font-bold">{exam.data.exam.title}</h1>
                {exam.data.exam.course && <p className="text-sm">{exam.data.exam.course}</p>}
                <div className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <span>Roll No</span>
                  <strong className="font-mono text-base">{s.rollNo}</strong>
                  <span>Name</span>
                  <strong>{s.name}</strong>
                </div>
              </div>
              {codes[s.id] && <img src={codes[s.id]} alt={`QR code for ${s.rollNo}`} className="h-[34mm] w-[34mm]" />}
            </div>
            <p className="mt-3 text-xs">
              Write each answer in its box. Continue on extra pages if needed, writing the question number first. Do not write on or
              fold the QR code.
            </p>
            <div className="mt-4 flex flex-1 flex-col gap-3">
              {exam.data.questions.map((q) => (
                <div key={q._id} className="flex flex-1 flex-col rounded border-[1.5px] border-[#111] p-2">
                  <p className="text-xs font-bold">
                    Q{q.number} <span className="font-normal">({q.maxMarks} marks)</span>
                  </p>
                  <div
                    className="flex-1"
                    style={{ backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 9mm, #c9cee3 9mm calc(9mm + 1px))" }}
                  />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
