import { BookOpenCheck, CheckCheck, ScanLine, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Dialog } from "./Dialog";
import { firstName } from "../lib/format";

const STEPS: { icon: ReactNode; title: string; text: string }[] = [
  {
    icon: <BookOpenCheck className="h-7 w-7" />,
    title: "1. Set up the exam",
    text: "Add each question with its marks and your model answer. The AI suggests a marking scheme (rubric); you edit it and lock it. Every paper is then marked to that same standard.",
  },
  {
    icon: <Users className="h-7 w-7" />,
    title: "2. Add the class list",
    text: "Upload the Excel or CSV list of roll numbers and names. Fairmark reads the roll number and name on each paper and matches it to this list.",
  },
  {
    icon: <ScanLine className="h-7 w-7" />,
    title: "3. Scan and upload",
    text: "Sort the papers by roll number, scan them into one PDF and upload it. Fairmark splits it by student, reads the handwriting twice, and marks every point with the student's own words as evidence.",
  },
  {
    icon: <CheckCheck className="h-7 w-7" />,
    title: "4. Check and approve",
    text: "You only look where it matters: papers it couldn't match, words it couldn't read, and marks it wasn't sure about. You can change any mark. Nothing is final until you approve it.",
  },
];

const KEY = "fairmark.welcome.v1";
const EVENT = "fairmark:welcome";

/** Show the welcome tour again (from the Help page). */
export function openWelcomeTour() {
  window.dispatchEvent(new Event(EVENT));
}

function seen(userId: string) {
  try {
    return localStorage.getItem(`${KEY}.${userId}`) === "done";
  } catch {
    return true;
  }
}

/** A short introduction shown the first time a teacher signs in. */
export function WelcomeTour({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(() => !seen(userId));
  const [step, setStep] = useState(0);
  useEffect(() => {
    const show = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, []);
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(`${KEY}.${userId}`, "done");
    } catch {
      /* private mode: the tour simply shows again next time */
    }
  };
  const current = STEPS[step]!;
  return (
    <Dialog open={open} onClose={close} title={step === 0 ? `Welcome, ${firstName(name)}` : "How Fairmark works"}>
      {step === 0 && <p className="-mt-1 mb-5 text-muted">Here is the whole job in four steps. It takes a minute.</p>}
      <div className="flex gap-4 rounded-xl bg-paper p-5">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary text-white">{current.icon}</span>
        <div>
          <h3 className="text-lg font-bold text-ink">{current.title}</h3>
          <p className="mt-1 text-[15px] leading-relaxed">{current.text}</p>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span key={s.title} className={`h-2 rounded-full transition-all ${i === step ? "w-6 bg-primary" : "w-2 bg-line-strong"}`} />
          ))}
        </div>
        <div className="flex gap-2">
          {step > 0 ? (
            <button className="btn-quiet" onClick={() => setStep(step - 1)}>
              Back
            </button>
          ) : (
            <button className="btn-ghost" onClick={close}>
              Skip
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button className="btn-primary" onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button className="btn-primary" onClick={close}>
              Get started
            </button>
          )}
        </div>
      </div>
      <p className="mt-4 text-sm text-faint">Help is always one click away: the Help button at the top of every page.</p>
    </Dialog>
  );
}
