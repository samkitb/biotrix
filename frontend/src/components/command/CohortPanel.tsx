"use client";
import { useMemo } from "react";
import { motion } from "framer-motion";
import { TONE } from "@/lib/colors";
import { MOCK } from "@/lib/config";
import { TIER_LABEL, TIER_TONE, type Participant } from "@/lib/study";
import type { Cohort, SwapResult } from "@/lib/types";
import { Heatmap, type SwapView } from "@/components/cohort/Heatmap";
import { AdherenceGrid } from "@/components/cohort/AdherenceGrid";
import { Pill } from "@/components/ui/Tag";

export type CohortView = "adherence" | "grid" | "heatmap";

function Card({ p, selected, onSelect, liveLabel }: { p: Participant; selected: boolean; onSelect: () => void; liveLabel: string | null }) {
  const tone = TIER_TONE[p.tier];
  const alarm = p.tier === "QUARANTINED";
  const t = TONE[tone];
  return (
    <motion.button onClick={onSelect} layout aria-pressed={selected}
      className={`card group flex min-h-0 min-w-0 flex-col justify-between rounded-lg px-3 py-2.5 text-left transition hover:border-slate-300 hover:shadow-sm ${alarm ? "alarm-pulse" : ""}`}
      style={{
        borderColor: alarm ? t.fg : undefined,
        background: alarm ? t.bg : undefined,
        // Selection uses outline so it never fights the alarm pulse (box-shadow); only the inspected card gets it.
        outline: selected ? "2px solid #0F172A" : "none", outlineOffset: 1,
      }}>
      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <span className="truncate text-[13px] font-semibold text-slate-900">{p.id}</span>
        {liveLabel && (
          <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium text-emerald-700">
            <i className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />{liveLabel}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <div className="mono text-[22px] font-medium leading-none tracking-tight text-slate-900">{p.wearPct.toFixed(0)}<span className="text-sm text-slate-400">%</span></div>
        <div className="mt-0.5 text-[11px] text-slate-500">wear time</div>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-0.5">
        <Pill tone={tone} pulse={alarm}>{TIER_LABEL[p.tier]}</Pill>
        <span className="max-w-full truncate pl-0.5 text-[10.5px] text-slate-400">{p.short}</span>
      </div>
    </motion.button>
  );
}

export function CohortPanel({ view, setView, ps, cohort, loading, error, onRetry, selected, onSelect, onAction, swap, liveLabel, action }: {
  view: CohortView; setView: (v: CohortView) => void; ps: Participant[]; cohort: Cohort | null; loading: boolean; error: string | null; onRetry: () => void;
  selected: string; onSelect: (id: string) => void; onAction: (p: Participant) => void; swap: SwapResult | null; liveLabel: string | null; action?: React.ReactNode;
}) {
  const swapView: SwapView | null = useMemo(() => {
    if (!swap || !cohort) return null;
    return { bandIdx: cohort.bands.findIndex((b) => b.band_id === swap.band_a), bandBIdx: cohort.bands.findIndex((b) => b.band_id === swap.band_b),
      cells: swap.cells_a, start: swap.window.start_index, end: swap.window.end_index };
  }, [swap, cohort]);
  const counts = { ON_TRACK: 0, AT_RISK: 0, QUARANTINED: 0 } as Record<Participant["tier"], number>;
  ps.forEach((p) => counts[p.tier]++);
  const VIEWS: [CohortView, string][] = [["adherence", "Daily adherence"], ["grid", "Cards"], ["heatmap", "Hourly heatmap"]];

  return (
    <section className="card flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="whitespace-nowrap text-sm font-semibold text-slate-900">Participant cohort</h2>
          <div className="flex shrink-0 rounded-md bg-slate-100 p-0.5" role="tablist">
            {VIEWS.map(([v, l]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition ${view === v ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"}`}>{l}</button>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {(Object.keys(counts) as Participant["tier"][]).map((t) => (
            <Pill key={t} tone={TIER_TONE[t]} dot={false}><span className="mono">{counts[t]}</span> {TIER_LABEL[t]}</Pill>
          ))}
          {action && <span className="ml-1.5 border-l border-slate-200 pl-3">{action}</span>}
        </div>
      </header>
      <div className="min-h-0 min-w-0 flex-1 p-3">
        {!cohort && error && !loading ? (
          <div className="grid h-full place-items-center rounded-lg border border-dashed border-slate-300 bg-slate-50/60">
            <div className="max-w-sm text-center">
              <div className="text-sm font-semibold text-slate-800">Cohort data unavailable</div>
              <div className="mt-1 text-xs leading-5 text-slate-500">The backend could not load the study data ({error}). Check that <span className="mono">data/tidy/biometrics.csv</span> and <span className="mono">motion.csv</span> exist, then retry.</div>
              <button onClick={onRetry} className="mt-3 h-7 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">Retry</button>
            </div>
          </div>
        ) : !cohort ? (
          <div className="grid h-full grid-cols-5 grid-rows-4 gap-2.5" aria-busy>
            {Array.from({ length: 20 }, (_, i) => <div key={i} className="skeleton rounded-lg" />)}
            <span className="sr-only">{loading ? "Loading cohort" : "Waiting"}</span>
          </div>
        ) : view === "grid" ? (
          <div className="grid h-full grid-cols-5 grid-rows-4 gap-2.5">
            {ps.map((p) => <Card key={p.id} p={p} selected={selected === p.id} onSelect={() => onSelect(p.id)} liveLabel={p.live ? liveLabel : null} />)}
          </div>
        ) : view === "adherence" ? (
          <AdherenceGrid ps={ps} days={cohort.days} selected={selected} onSelect={onSelect} onAction={onAction} />
        ) : (
          <div className="h-full overflow-y-auto overflow-x-hidden rounded-lg border border-slate-200 bg-white"><Heatmap cohort={cohort} swap={swapView} pulse={!!swap} /></div>
        )}
      </div>
      <footer className="truncate border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500">
        {MOCK ? "MOCK data for UI preview (not real)" : "Real 14-day Sensor Bio data"} · {cohort?.bands.length ?? "—"} anonymised bands · Exploratory research data integrity, not a diagnosis
      </footer>
    </section>
  );
}
