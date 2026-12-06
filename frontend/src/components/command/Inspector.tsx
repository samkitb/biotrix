"use client";
import { AnimatePresence, motion } from "framer-motion";
import type { MutableRefObject } from "react";
import { C, statusTone, TONE, type Tone } from "@/lib/colors";
import { fmtHour, TIER_LABEL, TIER_TONE, type Participant } from "@/lib/study";
import type { Frame, State, SwapResult } from "@/lib/types";
import { PulseGhost } from "@/components/live/PulseGhost";
import { Pill } from "@/components/ui/Tag";

export type FeedItem = { t: number; text: string; tone: Tone };

function statusText(f: Frame | null): string {
  switch (f?.status) {
    case "VERIFIED": return "Verified";
    case "UNVERIFIED_WEARER": return "Quarantined · Wearer mismatch";
    case "MOTION_GATED": return "Motion gated";
    case "NOT_ENROLLED": return "Not enrolled";
    case "NO_PULSE": return "No pulse";
    default: return "Acquiring";
  }
}

function Stat({ label, value, unit, tone, children }: { label: string; value: string; unit?: string; tone?: Tone; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-1.5">
      <div className="truncate text-[11px] text-slate-500">{label}</div>
      <div className="mono truncate text-[15px] font-medium leading-tight" style={{ color: tone ? TONE[tone].text : C.ink }}>
        {value}{unit && <span className="ml-1 text-[11px] font-normal text-slate-400">{unit}</span>}
      </div>
      {children}
    </div>
  );
}

export function LiveSection({ frame, state, frameRef, templateRef }: {
  frame: Frame | null; state: State | null; frameRef: MutableRefObject<Frame | null>; templateRef: MutableRefObject<number[] | null>;
}) {
  const tone = statusTone(frame?.status);
  const conf = frame?.confidence ?? null;
  const snr = frame?.snr_db ?? null;
  const gate = state?.snr_gate_db ?? 10;
  const thr = state?.verify_threshold ?? 60;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 items-center justify-between gap-2 px-4 pt-2.5">
        <span className="truncate text-xs text-slate-500">Pulse Ghost · biometric wearer attribution</span>
        <span className="flex shrink-0 items-center gap-1.5">
        {frame?.simulated && <Pill tone="accent" dot={false}>Simulated</Pill>}
        <Pill tone={tone} pulse={frame?.status === "UNVERIFIED_WEARER"}>
          {statusText(frame)}{frame?.status === "VERIFIED" && frame.participant_id ? ` · ${frame.participant_id}` : ""}
        </Pill>
        </span>
      </div>
      <div className="min-h-0 flex-1 px-2"><PulseGhost frameRef={frameRef} templateRef={templateRef} /></div>
      <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr] gap-2 px-4 pb-3">
        <Stat label="Match confidence" value={conf == null ? "—" : conf.toFixed(1)} unit="%" tone={tone === "neutral" ? undefined : tone}>
          <div className="relative mt-1 h-1.5 rounded-full bg-slate-200">
            <motion.div className="h-1.5 rounded-full" animate={{ width: `${conf ?? 0}%` }} transition={{ type: "spring", stiffness: 80, damping: 16 }} style={{ background: TONE[tone].fg }} />
            <i className="absolute -top-0.5 h-2.5 w-px bg-slate-500" style={{ left: `${thr}%` }} title={`Threshold ${thr}%`} />
          </div>
        </Stat>
        <Stat label="Cosine similarity" value={frame?.similarity == null ? "—" : frame.similarity.toFixed(3)} tone={frame?.similarity != null && frame.similarity < 0.8 ? "bad" : undefined} />
        <Stat label="Signal quality" value={snr == null ? "—" : snr.toFixed(1)} unit="dB" tone={snr != null && snr < gate ? "warn" : undefined} />
        <Stat label="Heart rate" value={frame?.hr_bpm == null ? "—" : frame.hr_bpm.toFixed(0)} unit="bpm" />
      </div>
    </div>
  );
}

export function ParticipantSection({ p, swap, threshold, scores, cells, days }: { p: Participant; swap: SwapResult | null; threshold: number; scores: (number | null)[]; cells: string; days: string[] }) {
  // Evidence: the strongest flagged hours, so every flag links back to the signal behind it.
  const evidence = cells.split("").map((c, h) => ({ c, h, s: scores[h] }))
    .filter((x) => x.c === "2" || x.c === "4").sort((a, b) => (b.s ?? 0) - (a.s ?? 0)).slice(0, 5);
  const shortDays = p.daily.filter((h) => h < 8).length;
  const tone = TIER_TONE[p.tier];
  const color = TONE[tone].fg;
  const report = p.swap && swap ? swap.report : null;
  const w = 336, h = 60;
  const max = Math.max(threshold * 1.6, ...scores.map((s) => s ?? 0));
  const line = scores.map((s, i) => (s == null ? null : `${i},${h - (s / max) * h}`)).filter(Boolean).join(" ");
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto overflow-x-hidden px-4 py-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-xs text-slate-500">Band {p.bandId.slice(1)} · 14-day attribution profile</span>
        <Pill tone={tone}>{TIER_LABEL[p.tier]}</Pill>
      </div>
      <div className="grid grid-cols-4 gap-2">
        <Stat label="Wear time" value={p.wearPct.toFixed(0)} unit="%" tone={p.wearPct < 60 ? "warn" : undefined} />
        <Stat label="Resting HR" value={p.restingHr?.toFixed(0) ?? "—"} unit="bpm" />
        <Stat label="HRV" value={p.hrv?.toFixed(0) ?? "—"} unit="ms" />
        <Stat label="Integrity" value={p.integrity.toFixed(1)} unit="%" tone={tone} />
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-2.5">
        <div className="mb-1.5 flex min-w-0 justify-between gap-2 text-[11px] text-slate-500">
          <span className="truncate">Hourly attribution anomaly score · 336 h</span>
          <span className="shrink-0">Threshold <span className="mono text-slate-700">{threshold.toFixed(2)}</span></span>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-[72px] w-full">
          {[0.25, 0.5, 0.75].map((k) => <line key={k} x1="0" x2={w} y1={h * k} y2={h * k} stroke={C.border} vectorEffect="non-scaling-stroke" />)}
          {p.swap === "A" && swap && <rect x={swap.window.start_index} width={swap.window.end_index - swap.window.start_index} y="0" height={h} fill={C.bad} opacity="0.1" />}
          <line x1="168" x2="168" y1="0" y2={h} stroke="#CBD5E1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={w} y1={h - (threshold / max) * h} y2={h - (threshold / max) * h} stroke={C.warn} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          <polyline points={line} fill="none" stroke={color} strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        <div className="mt-1 flex justify-between text-[11px] text-slate-400"><span>Week 1 · baseline</span><span>Week 2 · test</span></div>
      </div>
      <div className="text-xs text-slate-500">Why: <span className="font-medium" style={{ color: TONE[tone].text }}>{p.reason}</span></div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 text-[11px] font-medium text-slate-500">Device &amp; data</div>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-xs">
            <dt className="text-slate-500">Last data</dt><dd className="mono text-slate-800">{fmtHour(days, p.lastWornHour)}</dd>
            <dt className="text-slate-500">Longest gap</dt><dd className="mono" style={{ color: p.longestGapH > 24 ? TONE.warn.text : "#1E293B" }}>{p.longestGapH} h</dd>
            <dt className="text-slate-500">Days under 8 h</dt><dd className="mono" style={{ color: shortDays > 3 ? TONE.warn.text : "#1E293B" }}>{shortDays} / 14</dd>
            <dt className="text-slate-500">Last 72 h worn</dt><dd className="mono text-slate-800">{p.wornLast72} h</dd>
          </dl>
        </div>
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 flex justify-between text-[11px] font-medium text-slate-500"><span>Evidence · top flagged hours</span><span className="mono">{p.flaggedHours} total</span></div>
          {evidence.length ? (
            <ul className="space-y-1 text-xs">
              {evidence.map((e) => (
                <li key={e.h} className="flex min-w-0 items-center justify-between gap-2">
                  <span className="mono truncate text-slate-700">{fmtHour(days, e.h)}</span>
                  <span className="mono shrink-0" style={{ color: e.c === "4" ? TONE.bad.text : TONE.warn.text }}>
                    {e.s == null ? "—" : `${(e.s / threshold).toFixed(1)}× thr`}{e.c === "4" ? " · swap" : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : <div className="text-xs text-slate-400">No flagged hours.</div>}
        </div>
      </div>
      {report && (
        <div className="rounded-lg border border-red-200 bg-red-50/60 p-3">
          <div className="mb-1 text-xs font-semibold text-red-700">Forensic audit report · {report.title}</div>
          <ol className="space-y-0.5 text-xs leading-5 text-slate-700">
            {report.lines.map((l, i) => <li key={i}><span className="mono mr-1.5 text-[10px] text-red-500">{String(i + 1).padStart(2, "0")}</span>{l}</li>)}
          </ol>
        </div>
      )}
    </div>
  );
}

export type Alert = { tone: "bad" | "warn"; kind: "quarantine" | "review"; title: string; detail: string };

const ALERT_STYLE = {
  bad: { box: "border-red-200 bg-red-50", title: "text-red-700" },
  warn: { box: "border-amber-200 bg-amber-50", title: "text-amber-800" },
};

export function ActionSection({ alert, subject, onSms, onExport, onReview, reviewed, feed, exporting, calmText }: {
  alert: Alert | null; subject: string; onSms: () => void; onExport: () => void; onReview: () => void; reviewed: boolean;
  feed: FeedItem[]; exporting: boolean; calmText: string;
}) {
  const st = alert ? ALERT_STYLE[alert.tone] : null;
  return (
    <div className="min-w-0">
      <AnimatePresence mode="wait" initial={false}>
        {alert && st ? (
          <motion.div key={`alert-${alert.tone}-${subject}`} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 8, opacity: 0 }} transition={{ type: "spring", stiffness: 300, damping: 28 }}
            className={`mx-3 mt-2 min-w-0 rounded-lg border p-3 ${st.box}`}>
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className={`truncate text-[13px] font-semibold ${st.title}`}>{alert.title}</span>
              <span className="shrink-0 text-[11px] text-slate-500">{subject}</span>
            </div>
            <div className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-600" title={alert.detail}>{alert.detail}</div>
            <div className="mt-2.5 flex min-w-0 flex-wrap gap-2">
              {alert.kind === "quarantine"
                ? <Pill tone="bad">Quarantined (auto)</Pill>
                : <Pill tone={reviewed ? "ok" : "warn"}>{reviewed ? "Flagged for review" : "Pending review"}</Pill>}
              <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-2">
                {alert.kind === "review" && (
                  <button onClick={onReview} disabled={reviewed} className="h-7 whitespace-nowrap rounded-md border border-amber-300 bg-white px-2.5 text-xs font-medium text-amber-800 shadow-xs transition hover:bg-amber-50 disabled:opacity-60">{reviewed ? "Flagged ✓" : "Review / Flag"}</button>
                )}
                <button onClick={onSms} className="h-7 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50">Dispatch participant SMS</button>
                <button onClick={onExport} disabled={exporting} className="h-7 whitespace-nowrap rounded-md border border-slate-900 bg-slate-900 px-2.5 text-xs font-medium text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50">{exporting ? "Exporting…" : "Export 21 CFR Part 11 audit"}</button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div key="calm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="mx-3 mt-2 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 truncate text-xs font-medium text-emerald-800">
              <i className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" /> {calmText}
            </span>
            <button onClick={onExport} disabled={exporting} className="shrink-0 whitespace-nowrap text-xs font-medium text-emerald-800 hover:underline">{exporting ? "Exporting…" : "Export audit ↓"}</button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="mx-3 mb-2.5 mt-2 h-[54px] overflow-hidden text-xs leading-[18px]">
        {feed.slice(0, 3).map((f) => (
          <motion.div key={f.t + f.text} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="flex min-w-0 items-center gap-2">
            <span className="mono shrink-0 text-[11px] text-slate-400">{new Date(f.t).toLocaleTimeString([], { hour12: false })}</span>
            <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TONE[f.tone].fg }} />
            <span className="truncate text-slate-700">{f.text}</span>
          </motion.div>
        ))}
        {!feed.length && <div className="text-slate-400">Activity feed · no events yet</div>}
      </div>
    </div>
  );
}
