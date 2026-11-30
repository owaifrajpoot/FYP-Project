import { X } from "lucide-react";
import { useState } from "react";

/** Shown only in the online demo build, so nobody mistakes sample data for real results. */
export function DemoBanner() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div
      role="note"
      className="fixed bottom-4 left-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-full bg-ink py-2 pr-2 pl-4 text-[13px] text-white shadow-lg sm:max-w-md print:hidden"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-highlight" aria-hidden />
      <span>Online demo: sample exam data, AI steps simulated, nothing is saved.</span>
      <button className="grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Hide demo notice">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
