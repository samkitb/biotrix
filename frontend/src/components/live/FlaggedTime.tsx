"use client";
import { useMemo } from "react";
import { TONE } from "@/lib/colors";
import { fmtClock } from "@/lib/liveStatus";
import { flaggedCsv, fmtDur, summarizeFlagged } from "@/lib/flagged";
import type { Block } from "@/lib/types";

function saveCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** How long the pulse did not match the enrolled wearer, when, and on which band. Built from the signed 5 s records. */
export function FlaggedTime({ chain }: { chain: Block[] }) {
  const s = useMemo(() => summarizeFlagged(chain), [chain]);
  const bad = s.mismatchMs > 0;
  const live = s.episodes[0]?.ongoing;
  const pct = s.monitoredMs ? (100 * s.mismatchMs) / s.monitoredMs : 0;
  const t = TONE[bad ? "bad" : "ok"];
  const stat = (label: string, value: string, color: string) => (
    <div className="min-w-0">
      <div className="truncate text-[11px] font-medium text-slate-500">{label}</div>
      <div className="truncate text-[15px] font-semibold tabular-nums" style={{ color }}>{value}</div>
    </div>
  );

  return (
    <section className="card flex min-w-0 shrink-0 flex-col overflow-hidden rounded-xl" aria-label="Flagged time"
      style={{ borderColor: live ? t.fg + "88" : undefined }}>
      <header className="flex min-w-0 items-center justify-between gap-2 px-4 pt-2.5">
        <h2 className="truncate text-sm font-semibold text-slate-900" title="Time the pulse shape did not match the enrolled wearer, from the signed 5 s records">
          Flagged time <span className="font-normal text-slate-400">· not the enrolled wearer</span>
        </h2>
        <button type="button" disabled={!s.episodes.length}
          onClick={() => saveCsv(`biotrix_flagged_time_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`, flaggedCsv(s))}
          className="shrink-0 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">Export CSV</button>
      </header>

      <div className="grid grid-cols-4 gap-3 px-4 py-2">
        {stat("Mismatch time", fmtDur(s.mismatchMs), bad ? t.text : "#334155")}
        {stat("Episodes", String(s.episodes.length), bad ? t.text : "#334155")}
        {stat("Off wrist", fmtDur(s.noSignalMs), s.noSignalMs ? TONE.warn.text : "#334155")}
        {stat("Of monitored", s.monitoredMs ? `${pct.toFixed(pct && pct < 1 ? 1 : 0)}%` : "—", bad ? t.text : "#334155")}
      </div>

      {s.monitoredMs > 0 && (
        <div className="mx-4 mb-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100" title="Verified · not the wearer · paused for motion · no pulse">
          <i style={{ width: `${(100 * s.verifiedMs) / s.monitoredMs}%`, background: TONE.ok.fg }} />
          <i style={{ width: `${pct}%`, background: TONE.bad.fg }} />
          <i style={{ width: `${(100 * s.gatedMs) / s.monitoredMs}%`, background: TONE.warn.fg, opacity: 0.6 }} />
          <i style={{ width: `${(100 * s.noSignalMs) / s.monitoredMs}%`, background: "#94a3b8" }} />
        </div>
      )}

      <ol className="max-h-[132px] overflow-y-auto border-t border-slate-100 text-[12.5px]">
        {!s.episodes.length && (
          <li className="px-4 py-2.5 text-slate-400">
            {s.monitoredMs ? `No mismatches in the last ${fmtDur(s.monitoredMs)} of monitoring.` : "Enroll a wearer to start counting."}
          </li>
        )}
        {s.episodes.map((e) => (
          <li key={e.firstIndex} className="flex min-w-0 items-center gap-2 border-b border-slate-100 px-4 py-1.5 last:border-0"
            style={{ background: e.ongoing ? TONE.bad.bg : undefined }}>
            <i className={`h-2 w-2 shrink-0 rounded-full ${e.ongoing ? "animate-pulse" : ""}`} style={{ background: TONE.bad.fg }} />
            <span className="mono shrink-0 text-slate-700">{fmtClock(e.start)}–{e.ongoing ? "now" : fmtClock(e.end)}</span>
            <span className="shrink-0 font-semibold" style={{ color: TONE.bad.text }}>{fmtDur(e.mismatchMs)}</span>
            <span className="min-w-0 truncate text-slate-500" title={`Band ${e.device}${e.pid ? `, not ${e.pid}` : ""}, lowest confidence ${e.minConfidence?.toFixed(1) ?? "—"}%, records #${e.firstIndex}–#${e.lastIndex}`}>
              {e.minConfidence != null ? `min ${e.minConfidence.toFixed(0)}% · ` : ""}band {e.device}{e.pid ? ` · not ${e.pid}` : ""}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
