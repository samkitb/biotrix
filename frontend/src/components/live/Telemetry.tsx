"use client";
import { useEffect, useState } from "react";
import { useMotionValueEvent, useSpring } from "framer-motion";
import { C, statusColor } from "@/lib/colors";
import type { Frame, State } from "@/lib/types";

function Ring({ value, color }: { value: number | null; color: string }) {
  const sp = useSpring(0, { stiffness: 70, damping: 14 });
  const [disp, setDisp] = useState(0);
  useEffect(() => { sp.set(value ?? 0); }, [value, sp]);
  useMotionValueEvent(sp, "change", (v) => setDisp(v));
  const r = 52, circ = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(100, disp)) / 100;
  return (
    <div className="relative h-[132px] w-[132px] shrink-0">
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
        <circle cx="66" cy="66" r={r} fill="none" stroke="#1A1D24" strokeWidth="8" />
        <circle cx="66" cy="66" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)}
          style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="mono text-[28px] font-bold leading-none" style={{ color }}>{value == null ? "--" : disp.toFixed(0)}<span className="text-sm">%</span></span>
        <span className="mono mt-1 text-[9px] uppercase tracking-[0.2em] text-zinc-500">Match conf.</span>
      </div>
    </div>
  );
}

function Metric({ label, value, unit, color }: { label: string; value: string; unit?: string; color?: string }) {
  return (
    <div className="rounded-sm border border-[#1A1D24] bg-black/30 px-3 py-2">
      <div className="mono text-[9px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className="mono mt-0.5 text-lg" style={{ color: color ?? "#e5e7eb" }}>
        {value}{unit && <span className="ml-1 text-[10px] text-zinc-500">{unit}</span>}
      </div>
    </div>
  );
}

export function Banner({ frame }: { frame: Frame | null }) {
  const s = frame?.status;
  let text = "AWAITING SIGNAL", color: string = C.gray;
  if (s === "VERIFIED") { text = `VERIFIED · ${frame?.participant_id ?? "PARTICIPANT"}`; color = C.cyan; }
  else if (s === "UNVERIFIED_WEARER") { text = "ALERT · UNAUTHORIZED WEARER — QUARANTINING DATA"; color = C.crimson; }
  else if (s === "MOTION_GATED") { text = "MOTION GATED · verification paused"; color = C.amber; }
  else if (s === "NOT_ENROLLED") text = "NOT ENROLLED · no template locked";
  else if (s === "NO_PULSE") text = "NO PULSE · check band contact";
  else if (s === "ACQUIRING") text = "ACQUIRING · building beat window";
  return (
    <div
      className={`mono flex items-center gap-3 rounded-sm border px-4 py-3 text-sm font-bold uppercase tracking-[0.18em] ${s === "UNVERIFIED_WEARER" ? "animate-pulse" : ""}`}
      style={{ color, borderColor: color + "88", background: color + "12", boxShadow: s === "VERIFIED" || s === "UNVERIFIED_WEARER" ? `0 0 24px ${color}22, inset 0 0 20px ${color}0d` : undefined }}
    >
      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
      {text}
    </div>
  );
}

export function Telemetry({ frame, state }: { frame: Frame | null; state: State | null }) {
  const color = statusColor(frame?.status);
  const gate = state?.snr_gate_db ?? 10;
  const snr = frame?.snr_db ?? null;
  const snrLow = snr != null && snr < gate;
  return (
    <div className="space-y-3 p-3">
      <Banner frame={frame} />
      <div className="flex flex-wrap items-center gap-4">
        <Ring value={frame?.confidence ?? null} color={color} />
        <div className="grid min-w-[260px] flex-1 grid-cols-3 gap-2">
          <Metric label="SNR" value={snr == null ? "--" : snr.toFixed(1)} unit="dB" color={snrLow ? C.amber : undefined} />
          <Metric label="Heart rate" value={frame?.hr_bpm == null ? "--" : frame.hr_bpm.toFixed(0)} unit="bpm" />
          <Metric label="Similarity (cos)" value={frame?.similarity == null ? "--" : frame.similarity.toFixed(3)} />
          <Metric label="SNR gate" value={gate.toFixed(1)} unit="dB" />
          <Metric label="Verify thr." value={state ? state.verify_threshold.toFixed(0) : "--"} unit="%" />
          <Metric label="Participant" value={frame?.participant_id ?? "--"} />
        </div>
      </div>
    </div>
  );
}
