import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import { Logo } from "../../components/AppShell";
import { PaperStack3D } from "../../components/PaperStack3D";
import { ErrorNote, Spinner } from "../../components/ui";
import { api, IS_DEMO } from "../../lib/api";
import { useAuthOptions, useCurrentUser } from "../../lib/auth";
import type { User } from "../../lib/types";

export function SignIn({ mode: initial = "signin" }: { mode?: "signin" | "register" }) {
  const [mode, setMode] = useState(initial);
  const { data: user } = useCurrentUser();
  const options = useAuthOptions();
  const client = useQueryClient();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/dashboard";

  const submit = useMutation({
    mutationFn: (form: FormData) =>
      api.post<{ user: User }>(mode === "signin" ? "/auth/login" : "/auth/register", Object.fromEntries(form)),
    onSuccess: ({ user }) => {
      client.setQueryData(["me"], user);
      navigate(from, { replace: true });
    },
  });

  if (user) return <Navigate to={from} replace />;
  const canRegister = options.data?.allowRegistration ?? false;
  const firstUser = options.data?.firstUser ?? false;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submit.mutate(new FormData(e.currentTarget));
  };
  const switchTo = (next: "signin" | "register") => {
    submit.reset();
    setMode(next);
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 lg:flex">
        <Link to="/">
          <Logo light />
        </Link>
        <PaperStack3D className="my-8" />
        <p className="max-w-md font-display text-2xl leading-snug font-semibold text-white">
          The same standard for the first script and the sixtieth.
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <Link to="/" className="mb-10 inline-block lg:hidden">
            <Logo />
          </Link>
          <h1 className="text-3xl font-bold text-ink">
            {mode === "signin" ? "Welcome back" : firstUser ? "Set up the administrator" : "Create your account"}
          </h1>
          <p className="mt-2 text-muted">
            {mode === "signin"
              ? "Sign in to continue marking."
              : firstUser
                ? "This is the first account, so it will manage the system."
                : "Teachers use their institutional email."}
          </p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            {mode === "register" && (
              <div>
                <label className="label" htmlFor="name">
                  Full name
                </label>
                <input id="name" name="name" className="field" required minLength={2} autoComplete="name" />
              </div>
            )}
            <div>
              <label className="label" htmlFor="email">
                Email
              </label>
              <input id="email" name="email" type="email" className="field" required autoComplete="email" />
            </div>
            <div>
              <label className="label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                className="field"
                required
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
              />
              {mode === "register" && <p className="mt-1 text-xs text-faint">At least 8 characters, with a letter and a number.</p>}
            </div>
            <ErrorNote error={submit.error} />
            <button className="btn-primary w-full py-2.5" disabled={submit.isPending}>
              {submit.isPending && <Spinner />}
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>

          {mode === "signin" && canRegister && (
            <p className="mt-6 text-center text-sm text-muted">
              New here?{" "}
              <button className="font-semibold text-primary hover:underline" onClick={() => switchTo("register")}>
                Create an account
              </button>
            </p>
          )}
          {mode === "register" && (
            <p className="mt-6 text-center text-sm text-muted">
              Already have an account?{" "}
              <button className="font-semibold text-primary hover:underline" onClick={() => switchTo("signin")}>
                Sign in
              </button>
            </p>
          )}
          {mode === "signin" && !canRegister && options.isSuccess && (
            <p className="mt-6 text-center text-sm text-muted">Accounts are created by your administrator.</p>
          )}

          {(import.meta.env.DEV || IS_DEMO) && mode === "signin" && (
            <div className="mt-10 rounded-xl border border-dashed border-line-strong p-4 text-[13px] text-muted">
              <p className="font-semibold text-text">{IS_DEMO ? "Demo accounts (any password works)" : "Demo accounts (development only)"}</p>
              <p className="mt-1">teacher@examchecker.test · Teacher@12345</p>
              <p>admin@examchecker.test · Admin@12345</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
