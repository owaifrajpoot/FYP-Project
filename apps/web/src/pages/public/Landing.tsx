import { ArrowRight, Eye, Layers3, Scale, ShieldAlert } from "lucide-react";
import { Link } from "react-router";

import { Logo } from "../../components/AppShell";
import { PaperStack3D } from "../../components/PaperStack3D";
import { useCurrentUser } from "../../lib/auth";
import { APP_NAME } from "../../lib/format";

const STEPS = [
  { title: "Lock the standard", text: "Write your model answer. The AI drafts a rubric of concepts; you edit it and lock it." },
  { title: "Scan the pile", text: "Upload one PDF of the whole class. Pages are straightened, checked and split per student." },
  { title: "Read and mark", text: "Each answer is read twice and marked against every concept three times, with evidence." },
  { title: "You decide", text: "Confident marks get a glance; doubtful ones come to you first. Nothing is final until you approve." },
];

const PRINCIPLES = [
  {
    icon: <Scale className="h-5 w-5" />,
    title: "Paper 60 is marked like paper 1",
    text: "One locked rubric for the whole class, and a check that finds similar answers given different marks.",
  },
  {
    icon: <Eye className="h-5 w-5" />,
    title: "Every mark shows its evidence",
    text: "The student's own words are highlighted for each concept, so you can verify a mark in seconds.",
  },
  {
    icon: <Layers3 className="h-5 w-5" />,
    title: "Meaning, not keywords",
    text: "A correct idea in the student's own words earns the marks. Right words with a wrong idea do not.",
  },
  {
    icon: <ShieldAlert className="h-5 w-5" />,
    title: "It says when it isn't sure",
    text: "Messy handwriting, disagreeing reads, or a note asking for full marks are flagged, never guessed.",
  },
];

export function Landing() {
  const { data: user } = useCurrentUser();
  const cta = user ? { to: "/dashboard", label: "Open your dashboard" } : { to: "/sign-in", label: "Sign in" };
  return (
    <div className="min-h-screen overflow-x-hidden bg-paper">
      <header className="mx-auto flex max-w-[1200px] items-center justify-between px-6 py-5">
        <Logo />
        <Link to={cta.to} className="btn-quiet">
          {user ? "Dashboard" : "Sign in"}
        </Link>
      </header>

      <section className="mx-auto grid max-w-[1200px] items-center gap-10 px-6 pt-8 pb-20 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
        <div style={{ animation: "rise 600ms ease-out both" }}>
          <h1 className="max-w-[13ch] text-[clamp(2.6rem,6vw,4.6rem)] leading-[0.98] font-extrabold tracking-[-0.03em] text-ink">
            Fair marks for every script in the pile.
          </h1>
          <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-muted">
            {APP_NAME} reads handwritten exam answers, marks them against your locked rubric by meaning, and shows the
            evidence behind every mark. You review what matters and approve the rest.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={cta.to} className="btn-primary px-5 py-3 text-[15px]">
              {cta.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <a href="#how" className="btn-ghost px-5 py-3 text-[15px]">
              See how it works
            </a>
          </div>
        </div>
        <div className="relative py-6">
          <div className="absolute inset-x-6 top-1/2 h-2/3 -translate-y-1/2 rounded-full bg-primary/10 blur-3xl" aria-hidden />
          <PaperStack3D className="relative" />
        </div>
      </section>

      <section id="how" className="bg-ink py-20 text-white">
        <div className="mx-auto max-w-[1200px] px-6">
          <h2 className="max-w-[24ch] text-4xl font-bold">From a stack of scripts to approved marks</h2>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <li key={step.title} className="bg-ink p-6">
                <span className="font-display text-5xl font-extrabold text-[#3d3df5]">{i + 1}</span>
                <h3 className="mt-4 text-xl font-semibold">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#b4b9d8]">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-6 py-20">
        <h2 className="max-w-[22ch] text-4xl font-bold text-ink">Built for the questions an examiner would ask</h2>
        <div className="mt-10 grid gap-x-10 gap-y-9 md:grid-cols-2">
          {PRINCIPLES.map((p) => (
            <div key={p.title} className="flex gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">{p.icon}</span>
              <div>
                <h3 className="text-lg font-semibold text-ink">{p.title}</h3>
                <p className="mt-1 leading-relaxed text-muted">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-6 py-6 text-sm text-faint">
          <span>AI-Based Subjective Exam Checking System · Final Year Project, Air University Multan</span>
          <span>Owaif Amir · Abdullah Altaf</span>
        </div>
      </footer>
    </div>
  );
}
