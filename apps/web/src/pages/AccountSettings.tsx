import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";

import { useToast } from "../components/Toast";
import { ErrorNote, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { useCurrentUser } from "../lib/auth";
import type { User } from "../lib/types";

export function AccountSettings() {
  const { data: user } = useCurrentUser();
  const client = useQueryClient();
  const toast = useToast();
  const profile = useMutation({
    mutationFn: (form: FormData) => api.patch<{ user: User }>("/auth/me", Object.fromEntries(form)),
    onSuccess: ({ user }) => {
      client.setQueryData(["me"], user);
      toast("Profile saved");
    },
  });
  const password = useMutation({
    mutationFn: (form: FormData) => api.post("/auth/password", Object.fromEntries(form)),
    onSuccess: () => toast("Password changed. Other devices were signed out."),
  });
  if (!user) return null;

  const submit = (fn: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    fn(new FormData(form));
  };

  return (
    <>
      <PageHeader title="Account settings" subtitle={user.email} />
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
        <form onSubmit={submit((f) => profile.mutate(f))} className="panel space-y-4 p-6">
          <h2 className="text-lg font-bold text-ink">Profile</h2>
          <div>
            <label className="label" htmlFor="p-name">Full name</label>
            <input id="p-name" name="name" className="field" defaultValue={user.name} required minLength={2} />
          </div>
          <div>
            <label className="label" htmlFor="p-dept">Department</label>
            <input id="p-dept" name="department" className="field" defaultValue={user.department ?? ""} />
          </div>
          <ErrorNote error={profile.error} />
          <button className="btn-primary" disabled={profile.isPending}>Save profile</button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            password.mutate(new FormData(form), { onSuccess: () => form.reset() });
          }}
          className="panel space-y-4 p-6"
        >
          <h2 className="text-lg font-bold text-ink">Password</h2>
          <div>
            <label className="label" htmlFor="cur">Current password</label>
            <input id="cur" name="currentPassword" type="password" className="field" required autoComplete="current-password" />
          </div>
          <div>
            <label className="label" htmlFor="new">New password</label>
            <input id="new" name="newPassword" type="password" className="field" required autoComplete="new-password" />
            <p className="mt-1 text-xs text-faint">At least 8 characters, with a letter and a number.</p>
          </div>
          <ErrorNote error={password.error} />
          <button className="btn-primary" disabled={password.isPending}>Change password</button>
        </form>
      </div>
    </>
  );
}
