import { useQuery } from "@tanstack/react-query";
import { BookOpen, CircleHelp, CloudOff, Hourglass, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { api } from "../lib/api";
import { HELP, helpTopicFor } from "../lib/help";
import type { AiStatus } from "../lib/types";

/** The "Help" button shown at the top of every signed-in page. Opens help for the current screen. */
export function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-quiet btn-sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <CircleHelp className="h-4 w-4" aria-hidden /> Help
      </button>
      <HelpPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** A panel sliding in from the right with help for the page the teacher is on. */
export function HelpPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const topic = HELP[helpTopicFor(pathname)]!;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => onClose(), [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={`Help: ${topic.title}`}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-md bg-surface p-0 text-text shadow-2xl backdrop:bg-ink/30"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
            <div>
              <p className="text-sm font-medium text-primary">Help</p>
              <h2 className="text-xl font-bold text-ink">{topic.title}</h2>
            </div>
            <button className="btn-ghost -mr-2 px-2" onClick={onClose} aria-label="Close help">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-7 overflow-y-auto px-6 py-6">
            <p className="text-[15px] leading-relaxed">{topic.purpose}</p>
            {topic.steps.length > 0 && (
              <section>
                <h3 className="mb-3 font-bold text-ink">What to do here</h3>
                <ol className="space-y-3">
                  {topic.steps.map((step, i) => (
                    <li key={step} className="flex gap-3 text-[15px]">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                        {i + 1}
                      </span>
                      <span className="pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {topic.problems.length > 0 && (
              <section>
                <h3 className="mb-3 font-bold text-ink">If you're stuck</h3>
                <div className="space-y-2">
                  {topic.problems.map((p) => (
                    <details key={p.q} className="rounded-xl border border-line px-4 py-3 open:bg-paper">
                      <summary className="cursor-pointer font-medium">{p.q}</summary>
                      <p className="mt-2 text-[15px] text-muted">{p.a}</p>
                    </details>
                  ))}
                </div>
              </section>
            )}
          </div>
          <div className="border-t border-line px-6 py-4">
            <Link to="/help" className="btn-quiet w-full" onClick={onClose}>
              <BookOpen className="h-4 w-4" aria-hidden /> Open the full guide
            </Link>
          </div>
        </div>
      )}
    </dialog>
  );
}

function at(date: string) {
  const d = new Date(date);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : `${time} on ${d.toLocaleDateString([], { day: "numeric", month: "short" })}`;
}

/**
 * Tells every teacher, on every page, when AI work is paused (free daily limit) or can't run
 * (AI service stopped, no AI key). Nothing is lost in either case; this says what will happen.
 */
export function AiStatusBanner() {
  const [hideSetup, setHideSetup] = useState(false);
  const { data } = useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api.get<AiStatus>("/ai-status"),
    refetchInterval: 30_000,
    retry: false,
  });
  if (!data) return null;
  if (data.paused) {
    return (
      <div role="status" className="mb-6 flex items-start gap-3 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-[15px] text-[#6b4300]">
        <Hourglass className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <p>
          <strong>{data.paused.daily ? "The AI's free daily limit has been reached." : "The AI is busy right now."}</strong> Reading and
          marking continue by themselves at about {at(data.paused.until)}. Nothing is lost.{" "}
          <Link to="/help#ai-setup" className="font-semibold underline">
            How to get more requests
          </Link>
        </p>
      </div>
    );
  }
  if (!data.reachable) {
    return (
      <div role="alert" className="mb-6 flex items-start gap-3 rounded-xl border border-mark/30 bg-mark-soft px-4 py-3 text-[15px] text-[#8a1c27]">
        <CloudOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <p>
          <strong>The AI service isn't running,</strong> so papers can't be read or marked. Close Fairmark and start it again with{" "}
          <code className="font-mono">start.bat</code>.
        </p>
      </div>
    );
  }
  if (data.provider === "fake" && !hideSetup) {
    return (
      <div role="note" className="mb-6 flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[15px]">
        <CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <p className="flex-1">
          <strong>No AI model is set up yet.</strong> You can try everything, but handwriting can't be read and marks are only rough
          practice marks.{" "}
          <Link to="/help#ai-setup" className="font-semibold text-primary underline">
            Set up the AI (free)
          </Link>
        </p>
        <button className="btn-ghost -my-1 px-2" onClick={() => setHideSetup(true)} aria-label="Hide this notice">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  return null;
}
