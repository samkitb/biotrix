"use client";
import { motion } from "framer-motion";
import type { MutableRefObject, ReactNode } from "react";
import { statusTone, TONE } from "@/lib/colors";
import type { Frame, State } from "@/lib/types";
import { PulseGhost } from "@/components/live/PulseGhost";

const BANNER: Record<string, { label: string; sub: string }> = {
  VERIFIED: { label: "VERIFIED", sub: "Pulse morphology matches the enrolled wearer" },
  UNVERIFIED_WEARER: { label: "IMPOSTER DETECTED", sub: "Pulse morphology diverged · windows signed Quarantined" },
  MOTION_GATED: { label: "MOTION GATED", sub: "Signal below quality gate · verification paused" },
  NOT_ENROLLED: { label: "NOT ENROLLED", sub: "Enroll the wearer to lock a biometric template" },
  NO_PULSE: { label: "NO PULSE", sub: "Band off-wrist or no PPG signal" },
  ACQUIRING: { label: "ACQUIRING", sub: "Locking onto the PPG signal…" },
};

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0 text-right">
      <div className="text-[11px] font-medium uppercase tracking-wide opacity-75">{label}</div>
      <div className="mono text-xl font-semibold leading-tight">{value}{unit && <span className="ml-0.5 text-xs font-normal opacity-75">{unit}</span>}</div>
    </div>
  );
}

export function LiveAuth({ frame, state, frameRef, templateRef, actions }: {
  frame: Frame | null; state: State | null; frameRef: MutableRefObject<Frame | null>; templateRef: MutableRefObject<number[] | null>; actions: ReactNode;
}) {
  const status = frame?.status ?? "ACQUIRING";
  const tone = statusTone(frame?.status);
  const solid = tone !== "neutral";
  const t = TONE[tone];
  const b = BANNER[status] ?? BANNER.ACQUIRING;
  const conf = frame?.confidence;
  const thr = state?.verify_threshold ?? 60;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {/* Status banner */}
      <motion.div key={status} initial={{ opacity: 0.6, scale: 0.995 }} animate={{ opacity: 1, scale: 1 }}
        className={`flex min-w-0 shrink-0 items-center gap-6 rounded-xl px-6 py-3 shadow-sm [@media(max-height:900px)]:py-2 ${status === "UNVERIFIED_WEARER" ? "alarm-pulse" : ""}`}
        style={{ background: solid ? t.fg : "#FFFFFF", color: solid ? "#FFFFFF" : "#0F172A", border: solid ? "none" : "1px solid #E2E8F0" }}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <i className={`h-3 w-3 shrink-0 rounded-full ${status === "UNVERIFIED_WEARER" ? "animate-ping" : "animate-pulse"}`} style={{ background: solid ? "#FFFFFF" : t.fg }} />
            <span className="truncate text-[34px] font-bold leading-none tracking-tight [@media(max-height:900px)]:text-[26px]">{b.label}</span>
          </div>
          <div className="mt-1.5 truncate text-sm opacity-85 [@media(max-height:900px)]:mt-1 [@media(max-height:900px)]:text-xs">{b.sub}{frame?.participant_id && status === "VERIFIED" ? ` · ${frame.participant_id}` : ""}{frame?.simulated ? " · simulated signal" : ""}</div>
        </div>
        <div className="hidden min-w-0 items-end gap-6 lg:flex">
          <Metric label="Cosine" value={frame?.similarity == null ? "—" : frame.similarity.toFixed(3)} />
          <Metric label="Signal" value={frame?.snr_db == null ? "—" : frame.snr_db.toFixed(1)} unit="dB" />
          <Metric label="Heart rate" value={frame?.hr_bpm == null ? "—" : frame.hr_bpm.toFixed(0)} unit="bpm" />
        </div>
        <div className="shrink-0 border-l pl-6 text-right" style={{ borderColor: solid ? "rgba(255,255,255,0.35)" : "#E2E8F0" }}>
          <div className="text-[11px] font-medium uppercase tracking-wide opacity-75">Match confidence</div>
          <div className="mono text-[44px] font-bold leading-none [@media(max-height:900px)]:text-[32px]">{conf == null ? "—" : conf.toFixed(1)}<span className="text-xl">%</span></div>
          <div className="mt-1 text-[11px] opacity-75 [@media(max-height:900px)]:hidden">threshold {thr.toFixed(0)}%</div>
        </div>
      </motion.div>

      {/* Pulse Ghost centerpiece */}
      <section className="card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
        <div className="flex items-center justify-between px-5 pt-3 text-xs text-slate-500 [@media(max-height:900px)]:pt-2">
          <span className="font-medium text-slate-700">Live Pulse Ghost <span className="font-normal text-slate-400">· enrolled template vs. live beat · SUBJ-01</span></span>
          <span>Shaded area = morphology divergence</span>
        </div>
        <div className="min-h-0 flex-1 px-3 pb-2"><PulseGhost frameRef={frameRef} templateRef={templateRef} /></div>
      </section>

      {/* Actions */}
      <div className="grid shrink-0 grid-cols-4 gap-3">{actions}</div>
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
    <button {...p} className={`flex min-w-0 flex-col items-start rounded-xl border px-4 py-2.5 text-left [@media(max-height:900px)]:py-1.5 shadow-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${V}`}>
      <span className="truncate text-[15px] font-semibold">{children}</span>
      <span className="truncate text-xs opacity-70 [@media(max-height:900px)]:hidden">{sub}</span>
    </button>
  );
}
