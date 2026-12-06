"use client";
import { TONE, type Tone } from "@/lib/colors";
import type { Frame, State } from "@/lib/types";

type Factor = { label: string; detail: string; value: string; pct: number; tone: Tone; verdict: string };

/** "Why this verdict": every signal that feeds the decision, with its own pass / watch / fail. */
export function VerdictBreakdown({ frame, state }: { frame: Frame | null; state: State | null }) {
  const thr = state?.verify_threshold ?? 60;
  const gate = state?.snr_gate_db ?? 10;
  const sim = frame?.similarity ?? null;
  const snr = frame?.snr_db ?? null;
  const hr = frame?.hr_bpm ?? null;
  const conf = frame?.confidence ?? null;
  const gated = frame?.status === "MOTION_GATED";
  const enrolled = !!state?.enrolled;

  const factors: Factor[] = [
    {
      // Different people's wrist beats already score ~0.95+, so the verdict follows the calibrated confidence
      // (backend cutoff MATCH_COS, ~0.985), not the raw cosine. The bar shows that confidence.
      label: "Pulse shape match", detail: "Live beat vs. enrolled template (cosine). Other people score 0.95+, so the bar shows the calibrated match",
      value: sim == null ? "—" : sim.toFixed(3), pct: sim == null || conf == null ? 0 : conf,
      tone: sim == null || conf == null || gated ? "neutral" : conf >= thr + 15 ? "ok" : conf >= thr ? "warn" : "bad",
      verdict: gated ? "Not judged" : sim == null || conf == null ? (enrolled ? "Waiting" : "Not enrolled") : conf >= thr + 15 ? "Match" : conf >= thr ? "Weak" : "Mismatch",
    },
    {
      label: "Signal quality", detail: `Must stay above the ${gate} dB gate`,
      value: snr == null ? "—" : `${snr.toFixed(1)} dB`, pct: snr == null ? 0 : Math.min(100, (snr / 25) * 100),
      tone: snr == null ? "neutral" : snr >= gate + 3 ? "ok" : snr >= gate ? "warn" : "bad",
      verdict: snr == null ? "No signal" : snr >= gate ? "Clean" : "Too noisy",
    },
    {
      label: "Motion", detail: "Verification pauses during movement",
      value: gated ? "Moving" : snr == null ? "—" : "Still", pct: gated ? 100 : snr == null ? 0 : 15,
      tone: gated ? "warn" : snr == null ? "neutral" : "ok", verdict: gated ? "Paused" : snr == null ? "—" : "OK",
    },
    {
      label: "Heart rate", detail: "Plausible resting range 40–140 bpm",
      value: hr == null ? "—" : `${hr.toFixed(0)} bpm`, pct: hr == null ? 0 : Math.min(100, (hr / 160) * 100),
      tone: hr == null ? "neutral" : hr >= 40 && hr <= 140 ? "ok" : "warn", verdict: hr == null ? "—" : hr >= 40 && hr <= 140 ? "Plausible" : "Check",
    },
  ];

  const overall: Tone = gated ? "warn" : conf == null ? "neutral" : conf >= thr + 15 ? "ok" : conf >= thr ? "warn" : "bad";
  const overallText = gated ? "Paused · too much motion" : conf == null ? "No decision yet" : conf >= thr + 15 ? "Confident match" : conf >= thr ? "Match · watch" : "Below threshold";

  return (
    <section className="card flex min-w-0 shrink-0 flex-col rounded-xl px-4 pb-3 pt-2.5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Why this verdict</h2>
        <span className="text-[11px] font-medium" style={{ color: TONE[overall].text }}>{overallText}</span>
      </header>
      <ul className="mt-2 space-y-2.5 [@media(max-height:900px)]:space-y-1.5">
        {factors.map((f) => (
          <li key={f.label} className="min-w-0">
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-slate-800" title={f.detail}>{f.label}</span>
              <span className="flex shrink-0 items-baseline gap-2">
                <span className="mono text-[12px] text-slate-700">{f.value}</span>
                <span className="w-[72px] text-right text-[11px] font-medium" style={{ color: TONE[f.tone].text }}>{f.verdict}</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-100">
              <div className="h-1.5 rounded-full transition-[width] duration-500" style={{ width: `${f.pct}%`, background: TONE[f.tone].fg }} />
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-400 [@media(max-height:900px)]:hidden">{f.detail}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
