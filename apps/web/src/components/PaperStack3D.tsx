import { useEffect, useRef, type CSSProperties } from "react";

/**
 * The signature moment: a stack of handwritten answer sheets floating in 3D. On load the sheets
 * fan out, a scan line reads the top sheet, the student's evidence is highlighted and a red mark
 * is drawn, which is exactly what the system does. Afterwards it idles and follows the pointer.
 * Pure CSS 3D transforms; respects prefers-reduced-motion.
 */
const SHEETS = [
  {
    roll: "233104",
    lines: ["Plants use light energy and", "convert it into chemical", "energy stored in glucose.", "Chlorophyll absorbs light."],
  },
  { roll: "233102", lines: ["The green pigment traps", "sunlight and the plant", "changes it into food energy", "which is kept as sugar."] },
  { roll: "233101", lines: ["Mitosis makes two identical", "cells for growth. Meiosis", "makes four cells with half", "the chromosomes."] },
  { roll: "233105", lines: ["Photosynthesis is how plants", "make food. It happens", "in the leaves."] },
  { roll: "233103", lines: ["Both are cell division", "processes in the body."] },
];

const css = `
.ps-scene { perspective: 1500px; }
.ps-stage { transform-style: preserve-3d; transition: transform 600ms cubic-bezier(.2,.7,.2,1); }
.ps-sheet { position:absolute; inset:0; transform-style:preserve-3d; border-radius:6px; background:#fff;
  box-shadow: 0 30px 50px -25px rgba(14,19,48,.45), 0 0 0 1px rgba(14,19,48,.06);
  background-image: repeating-linear-gradient(to bottom, transparent 0 33px, #dfe5f4 33px 34px);
  background-position: 0 70px; animation: ps-in 900ms cubic-bezier(.2,.8,.2,1) both; }
.ps-sheet::before { content:""; position:absolute; top:58px; bottom:18px; left:44px; width:1px; background:#f3b5bb; }
@keyframes ps-in { from { opacity:0; transform: var(--from); } to { opacity:1; transform: var(--to); } }
@keyframes ps-float { 0%,100% { translate: 0 0; } 50% { translate: 0 -9px; } }
@keyframes ps-scan { 0% { top: 6%; opacity:0 } 10% { opacity:1 } 90% { opacity:1 } 100% { top: 92%; opacity:0 } }
@keyframes ps-sweep { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes ps-draw { to { stroke-dashoffset: 0; } }
@keyframes ps-pop { from { opacity:0; transform: scale(.6) rotate(-14deg); } to { opacity:1; transform: scale(1) rotate(-6deg); } }
.ps-float { animation: ps-float 6s ease-in-out infinite; }
.ps-scan { position:absolute; left:-4%; right:-4%; height:3px; border-radius:3px; background:#3d3df5;
  box-shadow: 0 0 24px 6px rgba(61,61,245,.45); animation: ps-scan 1.6s ease-in-out 1.0s both; }
.ps-hl { position:absolute; inset:2px -3px; background:#ffe45c; border-radius:3px; transform-origin:left;
  transform: scaleX(0); animation: ps-sweep 500ms ease-out both; z-index:0; mix-blend-mode: multiply; }
.ps-ring { stroke-dasharray: 320; stroke-dashoffset: 320; animation: ps-draw 700ms ease-out 3.2s forwards; }
.ps-mark { animation: ps-pop 400ms cubic-bezier(.2,.9,.3,1.4) 3.6s both; }
@media (prefers-reduced-motion: reduce) {
  .ps-sheet, .ps-scan, .ps-hl, .ps-ring, .ps-mark, .ps-float { animation: none !important; }
  .ps-hl { transform: scaleX(1); } .ps-ring { stroke-dashoffset: 0; } .ps-scan { display:none; }
}
`;

/** layer 0 is the top sheet; deeper layers sit further back, fanned out. */
function Sheet({ layer, roll, lines, top }: { layer: number; roll: string; lines: string[]; top: boolean }) {
  const depth = layer * 36;
  const turn = [-3, 6, -8, 11, -13][layer] ?? 0;
  const shift = [0, 34, -40, 62, -74][layer] ?? 0;
  const style = {
    "--to": `translate3d(${shift}px, ${layer * -10}px, ${-depth}px) rotateZ(${turn}deg)`,
    "--from": `translate3d(0, 60px, ${-depth - 200}px) rotateZ(0deg)`,
    animationDelay: `${(SHEETS.length - layer) * 90}ms`,
    transform: "var(--to)",
  } as CSSProperties;
  return (
    <div className="ps-sheet" style={style} aria-hidden>
      <div className="absolute top-5 left-14 font-sans text-[11px] text-[#7b819c]">Answer sheet · Roll No</div>
      <div className="absolute top-[34px] left-14 font-hand text-[22px] leading-none text-[#1e2f8f]">{roll}</div>
      <div className="absolute top-4 right-4 grid h-11 w-11 grid-cols-4 gap-[2px] rounded-[3px] bg-white p-[3px] ring-1 ring-[#0e1330]/15">
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} className={(i * 7 + layer * 3) % 3 === 0 ? "bg-[#0e1330]" : "bg-transparent"} />
        ))}
      </div>
      <div className="absolute top-[78px] right-6 left-[58px] font-hand text-[23px] leading-[34px] text-[#1e2f8f]">
        <div>Q1.</div>
        {lines.map((line, i) => (
          <div key={i} className="relative">
            {top && i === 1 && <span className="ps-hl" style={{ animationDelay: "2.5s" }} />}
            {top && i === 3 && <span className="ps-hl" style={{ animationDelay: "2.8s" }} />}
            <span className="relative">{line}</span>
          </div>
        ))}
      </div>
      {top && (
        <>
          <div className="ps-scan" />
          <svg className="absolute right-4 bottom-6 h-24 w-32" viewBox="0 0 130 96" fill="none" aria-hidden>
            <ellipse className="ps-ring" cx="65" cy="48" rx="56" ry="36" stroke="#e23d4b" strokeWidth="4" strokeLinecap="round" transform="rotate(-6 65 48)" />
          </svg>
          <div className="ps-mark absolute right-[52px] bottom-[50px] font-hand text-[40px] leading-none font-bold text-[#e23d4b]">
            6<span className="text-[26px]">/6</span>
          </div>
        </>
      )}
    </div>
  );
}

export function PaperStack3D({ className = "" }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stage.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const base = "rotateX(24deg) rotateZ(-10deg)";
    const move = (e: PointerEvent) => {
      const x = e.clientX / window.innerWidth - 0.5;
      const y = e.clientY / window.innerHeight - 0.5;
      el.style.transform = `${base} rotateY(${x * 14}deg) rotateX(${-y * 10}deg)`;
    };
    el.style.transform = base;
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);

  return (
    <div className={`ps-scene ${className}`} role="img" aria-label="A stack of handwritten answer sheets being read and marked">
      <style>{css}</style>
      <div className="ps-float relative mx-auto aspect-[210/297] w-full max-w-[340px]">
        <div ref={stage} className="ps-stage absolute inset-0" style={{ transform: "rotateX(24deg) rotateZ(-10deg)" }}>
          {SHEETS.map((s, layer) => ({ s, layer }))
            .reverse()
            .map(({ s, layer }) => (
              <Sheet key={s.roll} layer={layer} roll={s.roll} lines={s.lines} top={layer === 0} />
            ))}
        </div>
      </div>
    </div>
  );
}
