import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useLocation } from "react-router";

import { openWelcomeTour } from "../components/WelcomeTour";
import { PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { useCurrentUser } from "../lib/auth";
import { FLAG_HELP, HELP } from "../lib/help";
import type { AiStatus } from "../lib/types";

const SECTIONS = [
  { id: "start", label: "Getting started" },
  { id: "scanning", label: "Scanning papers" },
  { id: "marking", label: "How marking works" },
  { id: "warnings", label: "What the warnings mean" },
  { id: "screens", label: "Help for each screen" },
  { id: "ai-setup", label: "Setting up the AI" },
  { id: "privacy", label: "Privacy" },
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-line py-8 first:border-t-0 first:pt-0">
      <h2 className="mb-4 text-xl font-bold text-ink">{title}</h2>
      <div className="max-w-[70ch] space-y-4 text-[15px] leading-relaxed">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-xl bg-ink px-4 py-3 font-mono text-[13px] leading-6 text-[#e4e6f7]">{children}</pre>;
}

/** The full teacher's guide. Every page also has a Help button with the part for that page. */
export function HelpPage() {
  const { hash } = useLocation();
  const { data: user } = useCurrentUser();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<AiStatus>("/ai-status"), retry: false });
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <>
      <PageHeader
        title="Help and guide"
        subtitle="Everything a teacher needs, in plain words. The Help button on each page shows the part for that page."
        actions={
          <button className="btn-quiet" onClick={openWelcomeTour}>
            Show the welcome tour
          </button>
        }
      />
      <div className="grid gap-10 lg:grid-cols-[200px_1fr]">
        <nav className="hidden lg:block" aria-label="Guide sections">
          <ul className="sticky top-8 space-y-1 text-sm">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-md px-2 py-1.5 text-muted hover:bg-surface hover:text-text">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="panel px-6 py-8 sm:px-8">
          <Section id="start" title="Getting started">
            <p>Marking an exam with Fairmark takes these steps. Each exam shows a checklist with the next one.</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                <strong>Create the exam</strong> and add each theory question with its marks and your model answer.
              </li>
              <li>
                <strong>Lock a rubric for every question.</strong> Click "Draft the rubric with AI", edit the points, then lock. Locked
                means every paper gets the same standard.
              </li>
              <li>
                <strong>Add the class list</strong> from Excel or CSV (roll number and name).
              </li>
              <li>
                <strong>Scan and upload</strong> the papers as one PDF, sorted by roll number.
              </li>
              <li>
                <strong>Confirm unsure students</strong> on "Who is this?" if asked.
              </li>
              <li>
                <strong>Check flagged transcripts</strong>: compare the text with the scan and fix doubtful words.
              </li>
              <li>
                <strong>Review and approve</strong> the marks. Change any mark you disagree with, and say why.
              </li>
              <li>
                <strong>Download the results</strong> as Excel or CSV.
              </li>
            </ol>
          </Section>

          <Section id="scanning" title="Scanning papers">
            <ul className="list-disc space-y-2 pl-5">
              <li>Use the department scanner's document feeder. Scan to one PDF for the whole class, at 200–300 DPI, black and white or greyscale.</li>
              <li>
                <strong>Sort the papers by roll number</strong> before scanning. Fairmark uses the order as one of its clues.
              </li>
              <li>Keep each student's extra sheets right behind their main answer book.</li>
              <li>
                Ask students to write their <strong>roll number on every extra sheet</strong> and the <strong>number of extra sheets</strong> on
                the cover. Most answer books already have boxes for this.
              </li>
              <li>A phone scanning app also works for a few pages. Lay the page flat, in good light, without shadows.</li>
              <li>Blurry, dark or tiny pages are rejected with a reason, so you can rescan just those.</li>
            </ul>
            <p>
              <strong>Which split option?</strong> Keep <em>Read the cover pages</em> (works with any answer book). Choose{" "}
              <em>QR cover sheets</em> only if you printed Fairmark's QR sheets, or <em>Every N pages</em> if every paper has exactly the
              same number of pages.
            </p>
          </Section>

          <Section id="marking" title="How marking works">
            <p>
              Reading and marking are separate, so a reading mistake can never silently cost marks. Each page is read twice; where the
              two readings differ, or a word is unclear, the answer waits for your check.
            </p>
            <p>
              Each rubric point is then judged separately: covered, partly covered, missing, or contradicted. The AI must quote the
              student's own words as evidence (yellow highlight), and the quote is checked against the answer. Every answer is marked
              three times with the points in a different order; the middle mark counts. Spelling, grammar and length don't earn or lose
              marks.
            </p>
            <p>
              Anything uncertain gets a named warning and goes to you first. An empty or unreadable answer is never silently marked zero.
              You can change any mark; changes are kept next to the AI's result and written to the activity log. If the same answer is
              marked again and the marks move a lot, Fairmark asks you which result stands.
            </p>
          </Section>

          <Section id="warnings" title="What the warnings mean">
            <dl className="divide-y divide-line rounded-xl border border-line">
              {FLAG_HELP.map((f) => (
                <div key={f.code} className="grid gap-1 px-4 py-3 sm:grid-cols-[180px_1fr]">
                  <dt className="font-semibold text-ink">{f.label}</dt>
                  <dd className="text-muted">{f.meaning}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="screens" title="Help for each screen">
            <div className="space-y-2">
              {Object.entries(HELP).map(([key, topic]) => (
                <details key={key} className="rounded-xl border border-line px-4 py-3 open:bg-paper">
                  <summary className="cursor-pointer font-semibold text-ink">{topic.title}</summary>
                  <p className="mt-2">{topic.purpose}</p>
                  {topic.steps.length > 0 && (
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
                      {topic.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  )}
                  {topic.problems.map((p) => (
                    <p key={p.q} className="mt-2 text-muted">
                      <strong className="text-text">{p.q}</strong> {p.a}
                    </p>
                  ))}
                </details>
              ))}
            </div>
          </Section>

          <Section id="ai-setup" title="Setting up the AI">
            {status.data && (
              <p className="rounded-xl bg-paper px-4 py-3">
                Right now:{" "}
                {status.data.provider === "fake" || !status.data.provider ? (
                  <strong>no AI model is set up</strong>
                ) : (
                  <>
                    <strong>{status.data.provider}</strong> · <span className="font-mono">{status.data.model}</span>
                  </>
                )}
                {status.data.reachable ? "" : " (the AI service isn't running)"}. Today: {status.data.today.calls} AI requests,{" "}
                {status.data.today.cached} answers reused for free.
              </p>
            )}
            <p>
              Fairmark uses an AI model to read handwriting and mark. A free Google Gemini key is enough to try it on real papers. The key
              stays on your own computer, in a file called <code className="font-mono">.env</code>. Never paste a key into a chat or
              email.
            </p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Go to <strong>aistudio.google.com/apikey</strong>, sign in with a Google account, and click <em>Create API key</em>.
              </li>
              <li>
                In the Fairmark folder, open <code className="font-mono">.env</code> with Notepad and set these lines:
              </li>
            </ol>
            <Code>{`AI_PROVIDER=gemini
GEMINI_API_KEY=paste-your-key-here
GEMINI_MODEL=gemini-3.1-flash-lite`}</Code>
            <ol start={3} className="list-decimal space-y-2 pl-5">
              <li>Save the file, close Fairmark, and run start.bat again.</li>
              <li>
                To test the key: open a terminal in <code className="font-mono">services\ai</code> and run{" "}
                <code className="font-mono">uv run python -m app.devtools.check_model</code>.
              </li>
            </ol>
            <h3 className="pt-2 font-bold text-ink">Free limits</h3>
            <p>
              The free Gemini Flash-Lite model allows about 500 requests a day. One student's paper uses about 20–25 (each page is read
              twice and each answer is marked three times), so roughly 20 papers a day. When the limit is reached, Fairmark pauses and
              continues by itself after the reset (midnight in California, about 1 pm in Pakistan). Tips:
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>Test with a few papers first, not the whole class.</li>
              <li>Keep "Reuse saved AI answers" on (Marking settings): running the same papers again costs nothing.</li>
              <li>Each person can use their own key, so two teachers get two daily limits.</li>
              <li>A paid key costs very little: roughly USD 1–2 for a class of 60 on Flash-Lite.</li>
            </ul>
            <h3 className="pt-2 font-bold text-ink">OpenRouter instead</h3>
            <p>One OpenRouter key works with many models, including free ones (only about 50 requests a day on the free plan).</p>
            <Code>{`AI_PROVIDER=openrouter
OPENROUTER_API_KEY=paste-your-key-here
OPENROUTER_MODEL=nvidia/nemotron-3.5-super-vl:free`}</Code>
            {user?.role !== "admin" && <p className="text-muted">Usually your administrator sets this up for everyone.</p>}
          </Section>

          <Section id="privacy" title="Privacy">
            <p>
              Scanned pages are stored only on this computer (in the <code className="font-mono">data</code> folder). To read and mark,
              page images and answer text are sent to the AI provider you set up. Free AI plans may use what you send to improve their
              models, so use anonymised or test papers with free keys. A local model (Ollama) keeps everything on your own machine but
              needs a computer with a graphics card.
            </p>
          </Section>
        </div>
      </div>
    </>
  );
}
