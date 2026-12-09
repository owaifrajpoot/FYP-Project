import {
  Activity,
  BookOpen,
  BookOpenCheck,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router";

import { useSignOut } from "../lib/auth";
import { AiStatusBanner, HelpButton } from "./Help";
import { WelcomeTour } from "./WelcomeTour";
import { APP_NAME } from "../lib/format";
import type { User } from "../lib/types";

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={`flex items-center gap-2.5 font-display text-lg font-bold ${light ? "text-white" : "text-ink"}`}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect x="5" y="3" width="20" height="26" rx="3" fill={light ? "#1a2147" : "#ebebfe"} stroke={light ? "#4b5596" : "#3d3df5"} strokeWidth="1.5" />
        <path d="M9 10h12M9 14h9M9 18h11" stroke={light ? "#4b5596" : "#a9aaf9"} strokeWidth="1.5" strokeLinecap="round" />
        <ellipse cx="21" cy="21" rx="8" ry="6" fill="none" stroke="#e23d4b" strokeWidth="2.2" transform="rotate(-8 21 21)" />
      </svg>
      {APP_NAME}
    </span>
  );
}

function NavItem({ to, icon, children, end, onClick }: { to: string; icon: ReactNode; children: ReactNode; end?: boolean; onClick?: () => void }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium transition-colors ${
          isActive ? "bg-white/10 text-white" : "text-[#a7add0] hover:bg-white/5 hover:text-white"
        }`
      }
    >
      <span className="h-[18px] w-[18px] [&>svg]:h-[18px] [&>svg]:w-[18px]">{icon}</span>
      {children}
    </NavLink>
  );
}

function Sidebar({ user, onNavigate }: { user: User; onNavigate?: () => void }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  return (
    <div className="flex h-full flex-col bg-ink px-3 py-5">
      <div className="px-3 pb-6">
        <Logo light />
      </div>
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        <NavItem to="/dashboard" icon={<LayoutDashboard />} onClick={onNavigate}>
          Dashboard
        </NavItem>
        <NavItem to="/exams" icon={<BookOpenCheck />} onClick={onNavigate}>
          Exams
        </NavItem>
      </nav>
      {user.role === "admin" && (
        <nav className="mt-7 flex flex-col gap-0.5" aria-label="Administration">
          <p className="px-3 pb-1.5 text-xs font-medium text-[#6d74a0]">Administration</p>
          <NavItem to="/admin" end icon={<Gauge />} onClick={onNavigate}>
            System overview
          </NavItem>
          <NavItem to="/admin/users" icon={<Users />} onClick={onNavigate}>
            Users
          </NavItem>
          <NavItem to="/admin/settings" icon={<SlidersHorizontal />} onClick={onNavigate}>
            Marking settings
          </NavItem>
          <NavItem to="/admin/audit" icon={<Activity />} onClick={onNavigate}>
            Audit log
          </NavItem>
        </nav>
      )}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-white/10 pt-4">
        <NavItem to="/help" icon={<BookOpen />} onClick={onNavigate}>
          Help and guide
        </NavItem>
        <NavItem to="/settings" icon={<Settings2 />} onClick={onNavigate}>
          Account settings
        </NavItem>
        <div className="mt-3 flex items-center gap-3 rounded-lg px-3 py-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-bold text-white">
            {user.name
              .split(/\s+/)
              .map((p) => p[0])
              .slice(0, 2)
              .join("")
              .toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user.name}</p>
            <p className="flex items-center gap-1 truncate text-xs text-[#8d93ba]">
              {user.role === "admin" && <ShieldCheck className="h-3 w-3" aria-hidden />}
              {user.role === "admin" ? "Administrator" : "Teacher"}
            </p>
          </div>
          <button
            className="rounded-md p-1.5 text-[#a7add0] hover:bg-white/10 hover:text-white"
            onClick={() => signOut.mutate(undefined, { onSuccess: () => navigate("/sign-in") })}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-screen lg:block">
        <Sidebar user={user} />
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-ink px-4 py-3 lg:hidden">
        <Logo light />
        <button className="rounded-md p-2 text-white" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-ink/50" onClick={() => setOpen(false)} aria-label="Close menu" />
          <div className="absolute inset-y-0 left-0 w-72">
            <Sidebar user={user} onNavigate={() => setOpen(false)} />
            <button className="absolute top-4 right-3 rounded-md p-2 text-white" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
      <main className="min-w-0 px-5 py-6 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-[1240px]">
          <div className="mb-4 flex justify-end">
            <HelpButton />
          </div>
          <AiStatusBanner />
          {children}
        </div>
      </main>
      <WelcomeTour userId={user.id} name={user.name} />
    </div>
  );
}
