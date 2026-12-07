"use client";
import { motion } from "framer-motion";
import type { MutableRefObject, ReactNode } from "react";
import { TONE, type Tone } from "@/lib/colors";
import type { Frame, State } from "@/lib/types";
import { PulseGhost } from "@/components/live/PulseGhost";

type Banner = { label: string; sub: string; tone: Tone };

/** Three-level alerting (on track / watch / action needed) to avoid alarm fatigue: only a real mismatch goes solid red. */
function banner(frame: Frame | null, thr: number): Banner {
  const conf = frame?.confidence ?? null;
  switch (frame?.status) {
    case "VERIFIED":
      return conf != null && conf < thr + 15
        ? { label: "Verified · watch", sub: "Match is holding but close to the threshold", tone: "warn" }
        : { label: "Verified", sub: "Pulse shape matches the enrolled wearer", tone: "ok" };
    case "UNVERIFIED_WEARER": return { label: "Different wearer detected", sub: "Pulse shape no longer matches · new records are quarantined", tone: "bad" };
    case "MOTION_GATED": return { label: "Paused · motion", sub: "Signal too noisy to judge · no alarm raised", tone: "warn" };
    case "NOT_ENROLLED": return { label: "Not enrolled", sub: "Enroll the wearer to lock a pulse template", tone: "neutral" };
    case "NO_PULSE": return { label: "No pulse", sub: "Band off-wrist or no PPG signal", tone: "neutral" };
    default: return frame?.participant_id
      ? { label: "Re-checking wearer", sub: "Signal is back · comparing fresh beats to the enrolled pulse", tone: "neutral" }
      : { label: "Acquiring", sub: "Locking onto the PPG signal…", tone: "neutral" };
  }
}

function Metric({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint: string }) {
  return (
    <div className="min-w-0 text-right" title={hint}>
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className="mono text-lg font-semibold leading-tight text-slate-900">{value}{unit && <span className="ml-0.5 text-xs font-normal text-slate-500">{unit}</span>}</div>
    </div>
  );
}

export function LiveAuth({ frame, state, frameRef, templateRef, actions, timeline, side }: {
  frame: Frame | null; state: State | null; frameRef: MutableRefObject<Frame | null>; templateRef: MutableRefObject<number[] | null>;
  actions: ReactNode; timeline: ReactNode; side: ReactNode;
}) {
  const thr = state?.verify_threshold ?? 60;
  const b = banner(frame, thr);
  const t = TONE[b.tone];
  const alarm = b.tone === "bad";
  const conf = frame?.confidence;
  const pid = frame?.participant_id ?? "SUBJ-01";
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_380px] gap-3 2xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex min-h-0 min-w-0 flex-col gap-3">
        {/* Status banner: soft for normal states, solid only for an action-needed mismatch */}
        <motion.div key={b.label} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
          className={`flex min-w-0 shrink-0 items-center gap-6 rounded-xl px-5 py-3 [@media(max-height:900px)]:py-2 ${alarm ? "alarm-pulse" : ""}`}
          style={{ background: alarm ? t.fg : "#FFFFFF", color: alarm ? "#FFFFFF" : "#0F172A", border: alarm ? "none" : `1px solid ${b.tone === "neutral" ? "#E2E8F0" : t.fg + "55"}`,
            borderLeft: alarm ? "none" : `6px solid ${t.fg}` }}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <i className={`h-2.5 w-2.5 shrink-0 rounded-full ${alarm ? "animate-ping" : "animate-pulse"}`} style={{ background: alarm ? "#FFFFFF" : t.fg }} />
              <span className="truncate text-[28px] font-bold leading-none tracking-tight [@media(max-height:900px)]:text-[22px]" style={{ color: alarm ? "#FFFFFF" : t.text }}>{b.label}</span>
            </div>
            <div className="mt-1 truncate text-sm [@media(max-height:900px)]:text-xs" style={{ opacity: alarm ? 0.9 : 1, color: alarm ? undefined : "#475569" }}>
              {b.sub} · <span className="font-medium">{pid}</span>{frame?.simulated ? " · simulated signal" : ""}
            </div>
          </div>
          {!alarm && (
            <div className="hidden min-w-0 items-end gap-6 xl:flex">
              <Metric label="Pulse match" value={frame?.similarity == null ? "—" : frame.similarity.toFixed(2)} hint="Cosine similarity of live beat vs enrolled template (1.00 = identical)" />
              <Metric label="Signal" value={frame?.snr_db == null ? "—" : frame.snr_db.toFixed(0)} unit="dB" hint="Signal-to-noise ratio of the PPG" />
              <Metric label="Heart rate" value={frame?.hr_bpm == null ? "—" : frame.hr_bpm.toFixed(0)} unit="bpm" hint="Current heart rate" />
            </div>
          )}
          <div className="shrink-0 pl-6 text-right" style={{ borderLeft: `1px solid ${alarm ? "rgba(255,255,255,0.35)" : "#E2E8F0"}` }}>
            <div className="text-[11px] font-medium" style={{ opacity: alarm ? 0.85 : 1, color: alarm ? undefined : "#64748B" }}>Match confidence</div>
            <div className="mono text-[40px] font-bold leading-none [@media(max-height:900px)]:text-[30px]" style={{ color: alarm ? "#FFFFFF" : t.text }}>
              {conf == null ? "—" : conf.toFixed(0)}<span className="text-lg">%</span>
            </div>
            <div className="mt-0.5 text-[11px]" style={{ opacity: alarm ? 0.85 : 1, color: alarm ? undefined : "#94A3B8" }}>needs ≥ {thr.toFixed(0)}%</div>
          </div>
        </motion.div>

        {/* Pulse Ghost */}
        <section className="card flex min-h-[180px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
          <div className="flex items-center justify-between px-5 pt-2.5 text-xs text-slate-500">
            <span className="font-medium text-slate-700">Live pulse vs. enrolled pulse <span className="font-normal text-slate-400">· {pid}</span></span>
            <span>Shaded area = difference in pulse shape</span>
          </div>
          <div className="min-h-0 flex-1 px-3 pb-2"><PulseGhost frameRef={frameRef} templateRef={templateRef} /></div>
        </section>

        {timeline}

        <div className="grid shrink-0 grid-cols-4 gap-3">{actions}</div>
      </div>

      <aside className="flex min-h-0 min-w-0 flex-col gap-3">{side}</aside>
    </div>
  );
}

export function BigAction({ children, sub, variant = "secondary", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { sub: string; variant?: "primary" | "secondary" | "danger" | "warn" }) {
  const V = {
    primary: "bg-slate-900 text-white border-slate-900 hover:bg-slate-800",
    secondary: "bg-white text-slate-900 border-slate-200 hover:bg-slate-50",
    danger: "bg-white text-red-700 border-red-200 hover:bg-red-50",
    warn: "bg-white text-amber-800 border-amber-200 hover:bg-amber-50",
  }[variant];
  return (
    <button {...p} className={`flex min-w-0 flex-col items-start rounded-xl border px-4 py-2 text-left shadow-xs transition disabled:cursor-not-allowed disabled:opacity-45 [@media(max-height:900px)]:py-1.5 ${V}`}>
      <span className="truncate text-[14px] font-semibold">{children}</span>
      <span className="truncate text-[11px] opacity-70 [@media(max-height:900px)]:hidden">{sub}</span>
    </button>
  );
}
