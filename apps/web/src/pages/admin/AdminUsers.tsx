import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Dialog } from "../../components/Dialog";
import { useToast } from "../../components/Toast";
import { ErrorNote, Loading, PageHeader, Pill } from "../../components/ui";
import { api } from "../../lib/api";
import { useCurrentUser } from "../../lib/auth";
import { when } from "../../lib/format";
import type { User } from "../../lib/types";

type AdminUser = User & { exams: number };

function TempPassword({ value, onClose }: { value: string | null; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog open={Boolean(value)} onClose={onClose} title="Temporary password">
      <p className="text-muted">Give this password to the user privately. They should change it after signing in. It won't be shown again.</p>
      <div className="mt-4 flex items-center gap-2 rounded-xl bg-paper p-3">
        <code className="flex-1 font-mono text-lg font-semibold text-ink">{value}</code>
        <button
          className="btn-quiet btn-sm"
          onClick={() => {
            void navigator.clipboard.writeText(value ?? "");
            toast("Copied");
          }}
        >
          <Copy className="h-4 w-4" aria-hidden /> Copy
        </button>
      </div>
      <div className="mt-6 flex justify-end">
        <button className="btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

export function AdminUsers() {
  const client = useQueryClient();
  const toast = useToast();
  const { data: me } = useCurrentUser();
  const [creating, setCreating] = useState(false);
  const [temp, setTemp] = useState<string | null>(null);
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => api.get<{ users: AdminUser[] }>("/admin/users") });
  const refresh = () => void client.invalidateQueries({ queryKey: ["admin-users"] });

  const create = useMutation({
    mutationFn: (form: FormData) => api.post<{ temporaryPassword: string | null }>("/admin/users", Object.fromEntries(form)),
    onSuccess: (r) => {
      refresh();
      setCreating(false);
      setTemp(r.temporaryPassword);
    },
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<User> }) => api.patch(`/admin/users/${id}`, body),
    onSuccess: () => {
      refresh();
      toast("User updated");
    },
    onError: (e) => toast(e instanceof Error ? e.message : "Could not update", "error"),
  });
  const reset = useMutation({
    mutationFn: (id: string) => api.post<{ temporaryPassword: string }>(`/admin/users/${id}/reset-password`),
    onSuccess: (r) => setTemp(r.temporaryPassword),
  });

  const onCreate = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate(new FormData(e.currentTarget));
  };

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Create teacher accounts, change roles, and deactivate accounts that should no longer sign in."
        actions={
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <UserPlus className="h-4 w-4" aria-hidden /> Add user
          </button>
        }
      />
      <ErrorNote error={users.error} />
      {users.isLoading && <Loading />}
      {users.data && (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-line bg-paper/60 text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Exams</th>
                <th className="px-3 py-2.5 font-medium">Last sign-in</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.data.users.map((u) => {
                const self = u.id === me?.id;
                return (
                  <tr key={u.id} className={u.active ? "" : "text-faint"}>
                    <td className="px-5 py-3">
                      <p className="font-semibold text-ink">
                        {u.name} {self && <span className="text-xs font-normal text-faint">(you)</span>}
                      </p>
                      <p className="text-xs text-muted">
                        {u.email}
                        {u.department ? ` · ${u.department}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <select
                        className="field w-auto py-1"
                        value={u.role}
                        disabled={self}
                        onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value as User["role"] } })}
                        aria-label={`Role of ${u.name}`}
                      >
                        <option value="teacher">Teacher</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </td>
                    <td className="px-3 py-3 tabular-nums">{u.exams}</td>
                    <td className="px-3 py-3 text-muted">{when(u.lastLoginAt)}</td>
                    <td className="px-3 py-3">{u.active ? <Pill tone="ok">Active</Pill> : <Pill>Deactivated</Pill>}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <button className="btn-ghost btn-sm" onClick={() => reset.mutate(u.id)}>
                        Reset password
                      </button>
                      {!self && (
                        <button className="btn-ghost btn-sm" onClick={() => update.mutate({ id: u.id, body: { active: !u.active } })}>
                          {u.active ? "Deactivate" : "Reactivate"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={creating} onClose={() => setCreating(false)} title="Add a user">
        <form onSubmit={onCreate} className="space-y-4">
          <div>
            <label className="label" htmlFor="u-name">Full name</label>
            <input id="u-name" name="name" className="field" required minLength={2} />
          </div>
          <div>
            <label className="label" htmlFor="u-email">Email</label>
            <input id="u-email" name="email" type="email" className="field" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="u-role">Role</label>
              <select id="u-role" name="role" className="field">
                <option value="teacher">Teacher</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="u-dept">Department</label>
              <input id="u-dept" name="department" className="field" />
            </div>
          </div>
          <p className="text-xs text-faint">A temporary password is generated and shown once.</p>
          <ErrorNote error={create.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn-primary" disabled={create.isPending}>Create user</button>
          </div>
        </form>
      </Dialog>
      <TempPassword value={temp} onClose={() => setTemp(null)} />
    </>
  );
}
