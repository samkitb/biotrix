"use client";
import { TONE } from "@/lib/colors";
import { SUSTAIN_MS, baselineView, type BaselineState } from "@/lib/baseline";
import { fmtDur } from "@/lib/flagged";
import { fmtClock } from "@/lib/liveStatus";

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(0)}`;

/** Heart rate vs. this wearer's own normal, with a "check-in suggested" prompt. Worded as a prompt, never a diagnosis. */
export function BaselineCheck({ s, who, onAck, demo }: {
  s: BaselineState; who: string; onAck: () => void;
  /** Simulation only: raise or restore the simulated heart rate. */
  demo?: { raised: boolean; onToggle: () => void; disabled?: boolean };
}) {
  const v = baselineView(s);
  const tone = v.kind === "checkin" ? (v.active?.ackAt ? "warn" : "bad") : v.kind === "watching" ? "warn" : v.kind === "normal" ? "ok" : "neutral";
  const t = TONE[tone];
  const dir = "dev" in v && v.dev < 0 ? "below" : "above";

  let head: string, sub: string;
  switch (v.kind) {
    case "none": head = "Not enrolled"; sub = "Enroll a wearer to learn their normal heart rate."; break;
    case "learning": head = `Learning ${who}'s normal…`; sub = `${Math.round(v.progress * 100)}% · uses only confirmed, still readings`; break;
    case "paused": head = "Paused"; sub = `${v.why[0].toUpperCase()}${v.why.slice(1)}${v.baseline != null ? ` · normal ${v.baseline.toFixed(0)} bpm` : ""}`; break;
    case "normal": head = "Within normal range"; sub = `Now ${v.current.toFixed(0)} bpm · normal ${v.baseline.toFixed(0)} ± ${v.band.toFixed(0)} bpm`; break;
    case "watching": head = `Unusually ${dir === "above" ? "high" : "low"} · watching`; sub = `Now ${v.current.toFixed(0)} bpm (${signed(v.dev)} vs normal) · check-in if it lasts ${fmtDur(Math.max(0, SUSTAIN_MS - v.outForMs))} more`; break;
    case "checkin": head = v.active?.ackAt ? `Checked in ${fmtClock(v.active.ackAt)}` : "Check-in suggested";
      sub = v.outForMs > 0
        ? `Heart rate ${Math.abs(v.dev).toFixed(0)} bpm ${dir} ${who}'s normal for ${fmtDur(v.outForMs)}`
        : `Back within normal · now ${v.current.toFixed(0)} bpm · peaked ${signed(v.active!.peakDev)} bpm from ${fmtClock(v.active!.start)}`; break;
  }

  return (
    <section className="card flex min-w-0 shrink-0 flex-col overflow-hidden rounded-xl" aria-label="Baseline check-in"
      style={{ borderColor: tone === "bad" ? t.fg + "88" : undefined }}>
      <header className="flex min-w-0 items-center justify-between gap-2 px-4 pt-2.5">
        <h2 className="truncate text-sm font-semibold text-slate-900" title="Compares the confirmed wearer's heart rate with their own baseline. Not a diagnosis.">
          Baseline check-in <span className="font-normal text-slate-400">· HR vs. normal</span>
        </h2>
        {demo && (
          <button type="button" onClick={demo.onToggle} disabled={demo.disabled}
            className="shrink-0 rounded border border-amber-300 px-2 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40">
            {demo.raised ? "Demo: restore HR" : "Demo: raise HR +30"}
          </button>
        )}
      </header>
      <div className="flex min-w-0 items-center gap-2.5 px-4 py-2" style={{ background: tone === "bad" || tone === "warn" ? t.bg : undefined }}>
        <i className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone === "bad" ? "animate-pulse" : ""}`} style={{ background: tone === "neutral" ? "#94a3b8" : t.fg }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold" style={{ color: tone === "neutral" ? "#475569" : t.text }}>{head}</div>
          <div className="truncate text-[12px] text-slate-600" title={sub}>{sub}</div>
        </div>
        {v.kind === "checkin" && !v.active?.ackAt && (
          <button type="button" onClick={onAck} className="shrink-0 rounded-md px-2.5 py-1 text-[12px] font-semibold text-white" style={{ background: t.fg }}>Mark checked in</button>
        )}
        {v.kind === "learning" && (
          <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-slate-100"><i className="block h-full" style={{ width: `${v.progress * 100}%`, background: TONE.accent.fg }} /></span>
        )}
      </div>
      <div className="truncate border-t border-slate-100 px-4 py-1 text-[11px] text-slate-400"
        title="Heart rate changes with activity, stress, illness, caffeine and medication. This prompts a human check-in; it does not detect impairment or intoxication.">
        {s.history.length ? `${s.history.length} earlier check-in${s.history.length > 1 ? "s" : ""} · ` : ""}A prompt for a person to check in, not a diagnosis.
      </div>
    </section>
  );
}
