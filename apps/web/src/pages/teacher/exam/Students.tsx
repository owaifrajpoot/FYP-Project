import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, FileUp, Trash2, Users } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Empty, ErrorNote, Loading } from "../../../components/ui";
import { api } from "../../../lib/api";
import type { Student } from "../../../lib/types";
import { useExamId } from "./useExam";

export function Students() {
  const examId = useExamId();
  const client = useQueryClient();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState("");
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const students = useQuery({
    queryKey: ["students", examId],
    queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`),
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["students", examId] });
    void client.invalidateQueries({ queryKey: ["scripts", examId] });
  };

  const add = useMutation({
    mutationFn: (form: FormData) => api.post(`/exams/${examId}/students`, Object.fromEntries(form)),
    onSuccess: () => {
      refresh();
      toast("Student added");
    },
  });
  type ImportResult = { added: number; updated: number; errors: string[] };
  const imported = (r: ImportResult) => {
    refresh();
    setImportErrors(r.errors);
    if (!r.errors.length) setImporting(false);
    toast(`${r.added} added, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} rows skipped` : ""}`);
  };
  const importFile = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api.upload<ImportResult>(`/exams/${examId}/students/import-file`, form);
    },
    onSuccess: imported,
  });
  const importCsv = useMutation({
    mutationFn: () => api.post<{ added: number; updated: number; errors: string[] }>(`/exams/${examId}/students/import`, { csv }),
    onSuccess: imported,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/exams/${examId}/students/${id}`),
    onSuccess: refresh,
    onError: (e) => toast(e instanceof Error ? e.message : "Could not remove", "error"),
  });

  const onAdd = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    add.mutate(new FormData(form), { onSuccess: () => form.reset() });
  };
  const list = students.data?.students ?? [];

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted">
            {list.length
              ? `${list.length} students. Each paper is matched to them by the roll number and name written on it.`
              : "The class list lets Fairmark match each paper to a student."}
          </p>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={() => setImporting(true)}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden /> Upload class list
            </button>
          </div>
        </div>
        <ErrorNote error={students.error} />
        {students.isLoading && <Loading />}
        {students.isSuccess && list.length === 0 && (
          <Empty icon={<Users className="h-8 w-8" />} title="No students yet" action={<button className="btn-primary" onClick={() => setImporting(true)}>Upload class list</button>}>
            Upload the class list from Excel (.xlsx) or CSV, or add students one by one.
          </Empty>
        )}
        {list.length > 0 && (
          <div className="panel overflow-hidden">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-paper/60 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Roll No</th>
                  <th className="px-5 py-2.5 font-medium">Name</th>
                  <th className="px-5 py-2.5 font-medium">Section</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((s) => (
                  <tr key={s.id} className="hover:bg-paper/50">
                    <td className="px-5 py-2.5 font-mono text-[13px] tabular-nums">{s.rollNo}</td>
                    <td className="px-5 py-2.5 font-medium">{s.name}</td>
                    <td className="px-5 py-2.5 text-muted">{s.section ?? "—"}</td>
                    <td className="px-3 py-1.5 text-right">
                      <button className="btn-ghost px-2" onClick={() => remove.mutate(s.id)} aria-label={`Remove ${s.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <aside>
        <form onSubmit={onAdd} className="panel space-y-3 p-5">
          <h2 className="text-lg font-bold text-ink">Add a student</h2>
          <div>
            <label className="label" htmlFor="rollNo">Roll number</label>
            <input id="rollNo" name="rollNo" className="field" required />
          </div>
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input id="name" name="name" className="field" required />
          </div>
          <div>
            <label className="label" htmlFor="section">Section (optional)</label>
            <input id="section" name="section" className="field" />
          </div>
          <ErrorNote error={add.error} />
          <button className="btn-primary w-full" disabled={add.isPending}>Add student</button>
        </form>
      </aside>

      <Dialog open={importing} onClose={() => setImporting(false)} title="Upload a class list" wide>
        <p className="text-sm text-muted">
          Use the Excel file from your department as it is. It needs a roll number column and a name column (any order, any heading
          like "Roll No", "Registration No", "Student Name"); a section column is optional. Existing students are updated, not
          duplicated.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={() => fileInput.current?.click()} disabled={importFile.isPending}>
            <FileUp className="h-4 w-4" aria-hidden /> {importFile.isPending ? "Reading…" : "Choose Excel or CSV file"}
          </button>
          <span className="text-sm text-faint">or paste the rows below</span>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.csv,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) importFile.mutate(file);
              e.target.value = "";
            }}
          />
        </div>
        <ErrorNote error={importFile.error} className="mt-3" />
        <textarea
          className="field mt-3 font-mono text-[13px]"
          rows={8}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={"Roll No,Name,Section\n233101,Ali Raza,A\n233102,Hira Khan,A"}
          aria-label="CSV text"
        />
        {importErrors.length > 0 && (
          <ul className="mt-3 max-h-32 overflow-auto rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
            {importErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <ErrorNote error={importCsv.error} className="mt-3" />
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setImporting(false)}>Cancel</button>
          <button className="btn-primary" disabled={!csv.trim() || importCsv.isPending} onClick={() => importCsv.mutate()}>
            Import
          </button>
        </div>
      </Dialog>
    </div>
  );
}
