"use client";
import { useMemo, useState } from "react";
import { C, statusTone, TONE } from "@/lib/colors";
import type { Sample } from "@/hooks/useHistory";

const WINDOWS = [{ ms: 60_000, label: "1 min" }, { ms: 5 * 60_000, label: "5 min" }, { ms: 10 * 60_000, label: "10 min" }];
const STATUS_TEXT: Record<string, string> = {
  VERIFIED: "Verified", UNVERIFIED_WEARER: "Unknown wearer", MOTION_GATED: "Paused · motion",
  NOT_ENROLLED: "Not enrolled", NO_PULSE: "Off wrist", ACQUIRING: "Checking",
};

/** Match confidence over time with the threshold line and a status ribbon underneath. */
export function ConfidenceTimeline({ samples, threshold }: { samples: Sample[]; threshold: number }) {
  const [win, setWin] = useState(WINDOWS[0].ms);
  const [hover, setHover] = useState<Sample | null>(null);
  const W = 1000, H = 120, RIB = 8;
  const now = samples.length ? samples[samples.length - 1].t : 0;
  const xs = useMemo(() => samples.filter((s) => now - s.t <= win), [samples, now, win]);
  const x = (t: number) => W - ((now - t) / win) * W;
  const y = (c: number) => H - (c / 100) * H;

  // Break the line wherever confidence is missing (gated / not enrolled).
  const paths: string[] = [];
  let cur = "";
  for (const s of xs) {
    if (s.conf == null) { if (cur) paths.push(cur); cur = ""; continue; }
    cur += `${cur ? "L" : "M"}${x(s.t).toFixed(1)},${y(s.conf).toFixed(1)}`;
  }
  if (cur) paths.push(cur);

  const events = useMemo(() => {
    const out: { t: number; status: string }[] = [];
    for (let i = 1; i < xs.length; i++) if (xs[i].status !== xs[i - 1].status) out.push({ t: xs[i].t, status: xs[i].status });
    return out.slice(-4).reverse();
  }, [xs]);

  const mismatchSec = xs.filter((s) => s.status === "UNVERIFIED_WEARER").length;
  const verifiedPct = xs.length ? (100 * xs.filter((s) => s.status === "VERIFIED").length) / xs.length : 0;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = now - (1 - (e.clientX - r.left) / r.width) * win;
    let best: Sample | null = null;
    for (const s of xs) if (!best || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
    setHover(best);
  };

  return (
    <section className="card flex min-w-0 shrink-0 flex-col rounded-xl px-4 pb-3 pt-2.5">
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-3">
          <h2 className="whitespace-nowrap text-sm font-semibold text-slate-900">Match confidence over time</h2>
          <span className="truncate text-[11px] text-slate-500">
            <span className="mono text-slate-800">{verifiedPct.toFixed(0)}%</span> verified ·{" "}
            <span className="mono" style={{ color: mismatchSec ? TONE.bad.text : undefined }}>{mismatchSec}s</span> mismatch in window
          </span>
        </div>
        <div className="flex shrink-0 rounded-md bg-slate-100 p-0.5">
          {WINDOWS.map((w) => (
            <button key={w.ms} onClick={() => setWin(w.ms)}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${win === w.ms ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"}`}>{w.label}</button>
          ))}
        </div>
      </header>
      <div className="relative mt-2 min-w-0">
        <svg viewBox={`0 0 ${W} ${H + RIB + 4}`} preserveAspectRatio="none" className="h-[118px] w-full [@media(max-height:900px)]:h-[88px]"
          onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Match confidence timeline">
          <rect x="0" y={y(100)} width={W} height={y(threshold) - y(100)} fill={C.okSoft} opacity="0.6" />
          <rect x="0" y={y(threshold)} width={W} height={H - y(threshold)} fill={C.badSoft} opacity="0.6" />
          {[25, 50, 75].map((g) => <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} stroke={C.border} vectorEffect="non-scaling-stroke" />)}
          <line x1="0" x2={W} y1={y(threshold)} y2={y(threshold)} stroke={C.muted} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
          {paths.map((d, i) => <path key={i} d={d} fill="none" stroke={C.ink} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
          {xs.map((s, i) => {
            const next = xs[i + 1]?.t ?? s.t + 1000;
            return <rect key={s.t} x={x(s.t)} y={H + 4} width={Math.max(1, x(next) - x(s.t))} height={RIB} fill={TONE[statusTone(s.status)].fg} opacity={statusTone(s.status) === "neutral" ? 0.35 : 0.9} />;
          })}
          {hover && <line x1={x(hover.t)} x2={x(hover.t)} y1="0" y2={H + RIB + 4} stroke={C.ink} strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.4" />}
        </svg>
        <span className="mono pointer-events-none absolute right-1 text-[10px] text-slate-500" style={{ top: `calc(${(y(threshold) / (H + RIB + 4)) * 100}% - 13px)` }}>threshold {threshold}%</span>
        {!xs.length && <div className="absolute inset-0 grid place-items-center text-xs text-slate-400">Collecting samples…</div>}
        {hover && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] leading-4 shadow-md"
            style={{ left: `min(calc(${(x(hover.t) / W) * 100}% + 8px), calc(100% - 170px))` }}>
            <div className="mono text-slate-500">{new Date(hover.t).toLocaleTimeString([], { hour12: false })}</div>
            <div className="font-semibold" style={{ color: TONE[statusTone(hover.status)].text }}>{STATUS_TEXT[hover.status] ?? hover.status}</div>
            <div className="text-slate-600">Confidence <span className="mono">{hover.conf == null ? "—" : hover.conf.toFixed(1) + "%"}</span></div>
            <div className="text-slate-600">Signal <span className="mono">{hover.snr == null ? "—" : hover.snr.toFixed(1) + " dB"}</span></div>
          </div>
        )}
      </div>
      <div className="mt-1.5 flex min-w-0 items-center justify-between gap-3 text-[11px] text-slate-500">
        <span className="mono shrink-0">−{WINDOWS.find((w) => w.ms === win)?.label}</span>
        <span className="flex min-w-0 items-center gap-3 truncate">
          {events.length ? events.map((e) => (
            <span key={e.t} className="flex shrink-0 items-center gap-1">
              <i className="h-1.5 w-1.5 rounded-full" style={{ background: TONE[statusTone(e.status as Sample["status"])].fg }} />
              <span className="mono">{new Date(e.t).toLocaleTimeString([], { hour12: false })}</span> {STATUS_TEXT[e.status] ?? e.status}
            </span>
          )) : <span>No status changes in window</span>}
        </span>
        <span className="mono shrink-0">now</span>
      </div>
    </section>
  );
}
