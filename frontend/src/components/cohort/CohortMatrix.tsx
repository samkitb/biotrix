"use client";
import { useCallback, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { api } from "@/lib/api";
import { C } from "@/lib/colors";
import { useCohort } from "@/hooks/useCohort";
import { Btn } from "@/components/ui/Btn";
import { Panel } from "@/components/ui/Panel";
import { Heatmap, HEATMAP_GEOM, type ArcGeom, type SwapView } from "./Heatmap";
import { ReportDrawer } from "./ReportDrawer";
import type { SwapResult } from "@/lib/types";

type Arc = ArcGeom;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass rounded-md px-3 py-2.5">
      <div className="mono text-[9px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className="mono mt-1 text-2xl font-medium text-[#00F0FF]" style={{ textShadow: "0 0 12px rgba(0,240,255,0.35)" }}>{value}</div>
      {sub && <div className="mono text-[9px] text-zinc-600">{sub}</div>}
    </div>
  );
}

export function CohortMatrix({ active }: { active: boolean }) {
  const { cohort, error, loading, reload } = useCohort(active);
  const [selA, setSelA] = useState("");
  const [selB, setSelB] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<SwapResult | null>(null);
  const [swap, setSwap] = useState<SwapView | null>(null);
  const [arc, setArc] = useState<Arc | null>(null);
  const [pulse, setPulse] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const eligible = useMemo(() => cohort?.bands.filter((b) => b.eligible) ?? [], [cohort]);
  const onArc = useCallback((a: Arc | null) => setArc(a), []);

  const run = async () => {
    if (!cohort) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.simulateSwap(selA || undefined, selB || undefined);
      const bandIdx = cohort.bands.findIndex((b) => b.band_id === r.band_a);
      const bandBIdx = cohort.bands.findIndex((b) => b.band_id === r.band_b);
      setResult(r); setDrawerOpen(true);
      setSwap({ bandIdx, bandBIdx, cells: r.cells_a, start: r.window.start_index, end: r.window.end_index });
      setPulse(true); setTimeout(() => setPulse(false), 4000);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (error) {
    return (
      <Panel className="p-8 text-center">
        <div className="mono text-sm text-[#FF2A5F]">COHORT UNAVAILABLE · {error}</div>
        <Btn className="mt-4" tone="cyan" onClick={reload}>Retry</Btn>
      </Panel>
    );
  }
  if (!cohort) {
    return (
      <div className="space-y-4" aria-busy>
        <div className="mono text-[11px] tracking-widest text-zinc-500">{loading ? "COMPUTING COHORT MODEL · first load can take ~30 s…" : "WAITING…"}</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-[74px] rounded-md" />)}</div>
        <div className="space-y-1">{Array.from({ length: 21 }, (_, i) => <div key={i} className="skeleton h-[20px] rounded-sm" style={{ opacity: 1 - i * 0.03 }} />)}</div>
      </div>
    );
  }

  const bm = cohort.benchmark;
  const { HEAD_H, ROW_H } = HEATMAP_GEOM;
  const arcPath = arc ? (() => {
    const x = arc.x1, y1 = arc.y1 + 0, y2 = arc.y2;
    const dir = y2 > y1 ? 1 : -1;
    const bulge = 70 + Math.abs(y2 - y1) * 0.15;
    return `M ${x} ${y1} C ${x + bulge} ${y1 + dir * 20}, ${x + bulge} ${y2 - dir * 20}, ${x} ${y2}`;
  })() : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Detection rate" value={(bm.detection_rate * 100).toFixed(0) + "%"} sub={`${bm.n_pairs} swap pairs`} />
        <Stat label="Precision" value={(bm.mean_precision * 100).toFixed(0) + "%"} />
        <Stat label="Recall" value={(bm.mean_recall * 100).toFixed(0) + "%"} />
        <Stat label="Median latency" value={bm.median_latency_h == null ? "--" : bm.median_latency_h.toFixed(1) + " h"} />
        <Stat label="ROC AUC" value={bm.roc_auc.toFixed(3)} />
        <Stat label="Clean false-alarm" value={(bm.clean_false_alarm_rate * 100).toFixed(1) + "%"} sub={`thr ${bm.threshold.toFixed(2)}`} />
      </div>
      <p className="mono text-[10px] leading-4 text-zinc-500">
        Real per-minute data from {cohort.bands.length} bands; swaps are synthetic splices of real hours from another band. Threshold calibrated on week 1 only.
      </p>

      <Panel title="Cohort matrix · 336 hourly cells × band"
        right={
          <div className="flex items-center gap-2">
            <select value={selA} onChange={(e) => setSelA(e.target.value)} aria-label="Band A" className="mono rounded-sm border border-[#1A1D24] bg-black/50 px-1.5 py-1 text-[10px] text-zinc-300">
              <option value="">A: random</option>{eligible.map((b) => <option key={b.band_id} value={b.band_id}>{b.label}</option>)}
            </select>
            <span className="mono text-[10px] text-zinc-600">←</span>
            <select value={selB} onChange={(e) => setSelB(e.target.value)} aria-label="Band B" className="mono rounded-sm border border-[#1A1D24] bg-black/50 px-1.5 py-1 text-[10px] text-zinc-300">
              <option value="">B: random</option>{eligible.map((b) => <option key={b.band_id} value={b.band_id}>{b.label}</option>)}
            </select>
            <Btn tone="crimson" onClick={run} disabled={busy} className="!px-4 !py-2 !text-xs font-bold">{busy ? "Simulating…" : "Simulate Band Swap"}</Btn>
            {result && !drawerOpen && <Btn small onClick={() => setDrawerOpen(true)}>Report</Btn>}
          </div>
        }>
        {err && <div className="mono border-b border-[#FF2A5F]/30 bg-[#FF2A5F]/10 px-3 py-1 text-[10px] text-[#FF2A5F]">{err}</div>}
        <div className="relative overflow-x-auto p-2">
          <div className="relative">
            <Heatmap cohort={cohort} swap={swap} pulse={pulse} onArc={onArc} />
            {arc && arcPath && (
              <svg className="pointer-events-none absolute left-0 top-0 h-full w-full overflow-visible" aria-hidden>
                <defs>
                  <linearGradient id="arcg" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={C.violet} /><stop offset="1" stopColor={C.crimson} />
                  </linearGradient>
                </defs>
                <motion.path key={`${arc.x1}-${arc.y1}-${arc.y2}`} d={arcPath} fill="none" stroke="url(#arcg)" strokeWidth="2.5"
                  style={{ filter: "drop-shadow(0 0 6px #FF2A5F)" }}
                  initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.9, ease: "easeOut" }} />
                <circle cx={arc.x1} cy={arc.y1} r="4" fill={C.violet} /><circle cx={arc.x2} cy={arc.y2} r="4" fill={C.crimson} />
                <text x={arc.xe + 8} y={HEAD_H + 10 + 0 * ROW_H} fill={C.crimson} fontSize="10" fontFamily="var(--font-mono)">
                  {result ? `${result.band_b} → ${result.band_a}` : ""}
                </text>
              </svg>
            )}
          </div>
          <div className="mono mt-2 flex flex-wrap gap-4 px-1 text-[10px] text-zinc-500">
            <Legend c="#15181F" t="off-wrist" /><Legend c="rgba(0,240,255,0.5)" t="worn" /><Legend c={C.crimson} t="flagged" />
            <Legend c="rgba(167,139,250,0.35)" t="swapped, not flagged" border={C.violet} /><Legend c="#FF5C84" t="swapped & flagged" />
          </div>
        </div>
      </Panel>
      <ReportDrawer result={drawerOpen ? result : null} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}

function Legend({ c, t, border }: { c: string; t: string; border?: string }) {
  return <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: c, border: border ? `1px solid ${border}` : undefined }} />{t}</span>;
}
