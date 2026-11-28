import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { useSignOut } from "../lib/auth";
import type { User } from "../lib/types";

export function Layout({ user, children }: { user: User; children: ReactNode }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold text-ink">
            <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
              <circle cx="16" cy="16" r="13" fill="none" stroke="var(--color-marking)" strokeWidth="3" />
              <path d="M10 17l4 4 8-10" fill="none" stroke="var(--color-marking)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Exam Checker
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-ink-soft">{user.name}</span>
            <button
              className="text-ink-soft underline-offset-4 hover:text-ink hover:underline"
              onClick={() => signOut.mutate(undefined, { onSuccess: () => navigate("/sign-in") })}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
