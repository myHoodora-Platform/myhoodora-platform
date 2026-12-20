"use client";

import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import { Gift } from "lucide-react";
import type { RewardOutcomeView, RewardPlayView } from "@myhoodora/api-contract/rewards";
import { cn } from "@myhoodora/ui/utils";
import { wheelLabels, wheelTurn } from "./reward-copy";

/**
 * The three ways to open today's surprise (contract §57). Each asks the server first (`reveal`) and only
 * then shows what it picked: nothing here chooses or nudges the result.
 */
export interface FormatProps {
  outcomes: RewardOutcomeView[];
  reveal: () => Promise<RewardPlayView | null>;
  onDone: (play: RewardPlayView) => void;
}

const SLICES = ["#b3202a", "#0b7a3b", "#c8891a", "#7a1c4e", "#1f6f8b", "#5a3e9b"];

// ── Wheel ──────────────────────────────────────────────────────────────────

export function Wheel({ outcomes, reveal, onDone }: FormatProps) {
  const still = useReducedMotion();
  const rotate = useMotionValue(0);
  const [busy, setBusy] = useState(false);
  const n = Math.max(outcomes.length, 1);
  const slice = 360 / n;
  const labels = wheelLabels(outcomes.map((o) => o.label));

  async function spin() {
    setBusy(true);
    const play = await reveal();
    if (!play) return setBusy(false);
    const to = wheelTurn(outcomes.findIndex((o) => o.key === play.outcome.key), n);
    if (still) rotate.set(to % 360);
    else await animate(rotate, to, { duration: 3.6, ease: [0.12, 0.8, 0.2, 1] });
    onDone(play);
  }

  const r = 100;
  const point = (deg: number) => [r + r * Math.sin((deg * Math.PI) / 180), r - r * Math.cos((deg * Math.PI) / 180)];
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative w-full max-w-[260px]">
        <svg aria-hidden viewBox="0 0 24 22" className="absolute top-[-8px] left-1/2 z-10 h-[22px] w-6 -translate-x-1/2 text-foreground drop-shadow">
          <path d="M2 2h20L12 20z" fill="currentColor" stroke="var(--card)" strokeWidth="2" strokeLinejoin="round" />
        </svg>
        <motion.svg viewBox="0 0 200 200" className="block aspect-square w-full drop-shadow-md" style={{ rotate }} role="img" aria-label={`A wheel with ${outcomes.map((o) => o.label).join(", ")}`}>
          {outcomes.map((o, i) => {
            const [x1, y1] = point(i * slice);
            const [x2, y2] = point((i + 1) * slice);
            const l = labels[i]!;
            return (
              <g key={o.key}>
                <path d={`M100 100 L${x1} ${y1} A100 100 0 ${slice > 180 ? 1 : 0} 1 ${x2} ${y2} Z`} fill={SLICES[i % SLICES.length]} stroke="#fff" strokeWidth="1.5" />
                <text fill="#fff" fontSize={l.fontSize} fontWeight="700" textAnchor={l.anchor} transform={`rotate(${l.rotate} 100 100)`}>
                  {l.lines.map((line, k) => (
                    <tspan key={k} x={l.x} y={100 + l.fontSize * (0.35 + (k - (l.lines.length - 1) / 2) * 1.1)}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
          <circle cx="100" cy="100" r="16" fill="#fff" stroke="#e5e5e5" />
        </motion.svg>
      </div>
      <button type="button" onClick={spin} disabled={busy} className="h-11 w-full max-w-[260px] rounded-full bg-[#0b7a3b] text-base font-bold text-white hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-70">
        {busy ? "Spinning…" : "Spin"}
      </button>
    </div>
  );
}

// ── Scratch card ───────────────────────────────────────────────────────────

const COLS = 6;
const ROWS = 4;

/** Rub the tiles away (mouse or finger). The result is asked for at the first touch and sits under them. */
export function ScratchCard({ reveal, onDone }: FormatProps) {
  const [play, setPlay] = useState<RewardPlayView | null>(null);
  const [gone, setGone] = useState<Set<number>>(new Set());
  const asking = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  async function start() {
    if (asking.current || play) return play;
    asking.current = true;
    const p = await reveal();
    asking.current = false;
    if (p) setPlay(p);
    return p;
  }

  function rub(e: React.PointerEvent) {
    if (!play) return void start();
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const i = el?.dataset.tile;
    if (i !== undefined && grid.current?.contains(el)) setGone((g) => (g.has(+i) ? g : new Set(g).add(+i)));
  }

  useEffect(() => {
    if (play && !finished.current && gone.size >= (COLS * ROWS) / 2) {
      finished.current = true;
      setGone(new Set(Array.from({ length: COLS * ROWS }, (_, i) => i)));
      onDone(play);
    }
  }, [gone, play, onDone]);

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        ref={grid}
        className="relative grid aspect-[3/2] w-full max-w-[300px] touch-none overflow-hidden rounded-2xl border border-border bg-card select-none"
        onPointerDown={(e) => {
          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
          rub(e);
        }}
        onPointerMove={(e) => e.buttons && rub(e)}
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
          {play ? (
            <>
              <p className="text-lg font-bold">{play.outcome.label}</p>
              <p className="mt-1 text-sm text-muted-foreground">{play.outcome.description}</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Rub to reveal</p>
          )}
        </div>
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }} aria-hidden>
          {Array.from({ length: COLS * ROWS }, (_, i) => (
            <div key={i} data-tile={i} className={cn("border-[0.5px] border-[#d7b45a] bg-[linear-gradient(135deg,#e9c86b,#c8891a)] transition-opacity duration-300 motion-reduce:transition-none", gone.has(i) && "opacity-0")} />
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={async () => {
          if (await start()) setGone(new Set(Array.from({ length: COLS * ROWS }, (_, i) => i)));
        }}
        className="text-sm font-semibold text-[#0b7a3b] underline-offset-4 hover:underline dark:text-[#5fd38d]"
      >
        Reveal it all at once
      </button>
    </div>
  );
}

// ── Gift boxes ─────────────────────────────────────────────────────────────

/** Three boxes; whichever is tapped opens on what the server picked. The others stay shut. */
export function GiftBoxes({ reveal, onDone }: FormatProps) {
  const still = useReducedMotion();
  const [chosen, setChosen] = useState<number | null>(null);
  const [play, setPlay] = useState<RewardPlayView | null>(null);

  async function open(i: number) {
    if (chosen !== null) return;
    setChosen(i);
    const p = await reveal();
    if (!p) return setChosen(null);
    setPlay(p);
    setTimeout(() => onDone(p), still ? 0 : 900);
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <p className="text-sm text-muted-foreground">Pick one box.</p>
      <div className="grid w-full max-w-[320px] grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <button
            key={i}
            type="button"
            onClick={() => open(i)}
            disabled={chosen !== null}
            aria-label={`Box ${i + 1}`}
            className={cn(
              "flex aspect-square flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-[#b3202a] text-white shadow-sm transition-transform focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:transition-none",
              ["bg-[#b3202a]", "bg-[#0b7a3b]", "bg-[#c8891a]"][i],
              chosen === null && "hover:-translate-y-1",
              chosen === i && "border-foreground",
              chosen !== null && chosen !== i && "opacity-50",
            )}
          >
            <motion.span animate={chosen === i && play && !still ? { y: -10, rotate: -12 } : { y: 0, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }}>
              <Gift className="size-9" strokeWidth={1.8} aria-hidden />
            </motion.span>
          </button>
        ))}
      </div>
    </div>
  );
}
