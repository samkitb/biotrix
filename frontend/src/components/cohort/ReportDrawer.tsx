"use client";
import { AnimatePresence, motion } from "framer-motion";
import { C } from "@/lib/colors";
import type { SwapResult } from "@/lib/types";

const pct = (v: number | null) => (v == null ? "--" : (v * 100).toFixed(0) + "%");

export function ReportDrawer({ result, onClose }: { result: SwapResult | null; onClose: () => void }) {
  return (
    <AnimatePresence>
      {result && (
        <motion.aside key="drawer" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
          transition={{ type: "spring", stiffness: 260, damping: 30 }}
          className="fixed bottom-0 right-0 top-0 z-50 flex w-[420px] max-w-full flex-col border-l border-[#FF2A5F]/40 bg-[#080A0E]/95 shadow-[-20px_0_60px_rgba(255,42,95,0.12)] backdrop-blur">
          <header className="flex items-center justify-between border-b border-[#1A1D24] px-4 py-3">
            <span className="mono text-[11px] font-bold tracking-[0.25em] text-[#FF2A5F]">AUDIT INTEGRITY REPORT</span>
            <button onClick={onClose} aria-label="Close report" className="mono rounded-sm border border-[#2A2F3A] px-2 py-0.5 text-xs text-zinc-400 hover:text-white">✕</button>
          </header>
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            <h3 className="text-base font-semibold leading-snug text-zinc-100">{result.report.title}</h3>
            <div className="mono text-[10px] text-zinc-500">
              {result.band_a} worn by {result.band_b} · {result.window.start_local} → {result.window.end_local} · {result.hours} h
            </div>
            <ul className="space-y-2">
              {result.report.lines.map((l, i) => (
                <li key={i} className="flex gap-2 text-[13px] leading-5 text-zinc-300">
                  <span className="mono mt-0.5 text-[10px] text-[#FF2A5F]">{String(i + 1).padStart(2, "0")}</span>{l}
                </li>
              ))}
            </ul>
            <div>
              <div className="mono mb-2 text-[10px] uppercase tracking-[0.25em] text-zinc-500">Run metrics</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ["Precision", pct(result.metrics.precision)],
                  ["Recall", pct(result.metrics.recall)],
                  ["Detected", result.metrics.detected ? "YES" : "NO"],
                  ["Latency", result.metrics.latency_h == null ? "--" : result.metrics.latency_h + " h"],
                  ["Swapped worn h", String(result.metrics.swapped_worn_hours)],
                  ["False-alarm h", String(result.metrics.false_alarm_hours)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-sm border border-[#1A1D24] bg-black/30 px-3 py-2">
                    <div className="mono text-[9px] uppercase tracking-[0.2em] text-zinc-500">{k}</div>
                    <div className="mono text-lg" style={{ color: k === "Detected" ? (result.metrics.detected ? C.cyan : C.crimson) : "#e5e7eb" }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="mono mb-2 text-[10px] uppercase tracking-[0.25em] text-zinc-500">Benchmark ({result.benchmark.n_pairs} pairs)</div>
              <div className="mono grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-zinc-400">
                <span>detection</span><span className="text-right text-zinc-200">{pct(result.benchmark.detection_rate)}</span>
                <span>precision</span><span className="text-right text-zinc-200">{pct(result.benchmark.mean_precision)}</span>
                <span>recall</span><span className="text-right text-zinc-200">{pct(result.benchmark.mean_recall)}</span>
                <span>median latency</span><span className="text-right text-zinc-200">{result.benchmark.median_latency_h ?? "--"} h</span>
                <span>ROC AUC</span><span className="text-right text-zinc-200">{result.benchmark.roc_auc.toFixed(3)}</span>
                <span>clean false-alarm</span><span className="text-right text-zinc-200">{(result.benchmark.clean_false_alarm_rate * 100).toFixed(1)}%</span>
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
