import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { ErrorNote } from "../components/ui";
import { api } from "../lib/api";
import { useCurrentUser } from "../lib/auth";
import type { User } from "../lib/types";

export function SignInPage() {
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const { data: user } = useCurrentUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";

  const submit = useMutation({
    mutationFn: (form: FormData) =>
      api.post<{ user: User }>(mode === "signin" ? "/auth/login" : "/auth/register", Object.fromEntries(form)),
    onSuccess: ({ user }) => {
      client.setQueryData(["me"], user);
      navigate(from, { replace: true });
    },
  });

  if (user) return <Navigate to={from} replace />;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submit.mutate(new FormData(e.currentTarget));
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_28rem]">
      <section className="hidden flex-col justify-between border-r border-rule bg-sheet p-12 lg:flex">
        <p className="font-semibold">Exam Checker</p>
        <div className="max-w-lg">
          <p className="font-reading text-3xl leading-snug text-ink">
            Every script marked against the same locked rubric, from the first paper to the sixtieth.
          </p>
          <p className="mt-6 text-ink-soft">
            The AI judges meaning, not keywords, shows the student's own words as evidence for every mark, and
            leaves the final decision with you.
          </p>
        </div>
        <p className="text-sm text-ink-faint">Final Year Project · Air University Multan</p>
      </section>

      <section className="flex items-center justify-center p-8">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4">
          <h1 className="text-2xl font-bold">{mode === "signin" ? "Sign in" : "Create your teacher account"}</h1>
          {mode === "register" && (
            <div>
              <label className="label" htmlFor="name">Full name</label>
              <input id="name" name="name" className="field" required minLength={2} autoComplete="name" />
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">Institutional email</label>
            <input id="email" name="email" type="email" className="field" required autoComplete="email" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              className="field"
              required
              minLength={8}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
            />
            {mode === "register" && (
              <p className="mt-1 text-xs text-ink-faint">At least 8 characters, with a letter and a number.</p>
            )}
          </div>
          <ErrorNote error={submit.error} />
          <button className="btn w-full" disabled={submit.isPending}>
            {mode === "signin" ? "Sign in" : "Create account"}
          </button>
          <p className="text-center text-sm text-ink-soft">
            {mode === "signin" ? "New here? " : "Already have an account? "}
            <button
              type="button"
              className="font-semibold text-ink underline underline-offset-4"
              onClick={() => {
                submit.reset();
                setMode(mode === "signin" ? "register" : "signin");
              }}
            >
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </form>
      </section>
    </div>
  );
}
