import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { ErrorNote, Loading, PageHeader } from "../../components/ui";
import { api } from "../../lib/api";
import type { ActivityEntry } from "../../lib/types";
import { describe } from "../teacher/exam/Activity";

export function AdminAudit() {
  const [search, setSearch] = useState("");
  const query = useQuery({ queryKey: ["admin-audit"], queryFn: () => api.get<{ entries: ActivityEntry[] }>("/admin/audit?limit=500") });
  const entries = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = query.data?.entries ?? [];
    return term ? list.filter((e) => `${e.actor} ${e.actorEmail ?? ""} ${e.action} ${describe(e)}`.toLowerCase().includes(term)) : list;
  }, [query.data, search]);

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every important action across the system. Entries can't be edited or deleted."
        actions={<input className="field w-72" placeholder="Search by person or action" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the audit log" />}
      />
      <ErrorNote error={query.error} />
      {query.isLoading && <Loading />}
      {query.data && (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line bg-paper/60 text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">When</th>
                <th className="px-3 py-2.5 font-medium">Who</th>
                <th className="px-3 py-2.5 font-medium">What</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-5 py-2.5 whitespace-nowrap text-muted tabular-nums">{new Date(e.at).toLocaleString()}</td>
                  <td className="px-3 py-2.5 font-medium">{e.actor}</td>
                  <td className="px-3 py-2.5">{describe(e)}</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-5 py-6 text-muted">
                    No matching entries.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
