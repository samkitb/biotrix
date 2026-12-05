"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { C } from "@/lib/colors";
import type { Cohort } from "@/lib/types";

export type SwapView = { bandIdx: number; bandBIdx: number; cells: string; start: number; end: number };
export type ArcGeom = { x1: number; y1: number; x2: number; y2: number; xs: number; xe: number };

const LABEL_W = 214;
const HEAD_H = 46;
const ROW_H = 24;
const HOURS = 336;
export const HEATMAP_GEOM = { LABEL_W, HEAD_H, ROW_H };

function cellColor(code: string, score: number | null, thr: number): string {
  switch (code) {
    case "0": return "#15181F";
    case "1": { const a = 0.18 + 0.5 * Math.min(1, Math.max(0, (score ?? 0) / Math.max(thr, 0.1))); return `rgba(0,240,255,${a.toFixed(2)})`; }
    case "2": return "#FF2A5F";
    case "3": return "rgba(167,139,250,0.35)";
    case "4": return "#FF5C84";
    default: return "#15181F";
  }
}

const CODE_NAMES: Record<string, string> = {
  "0": "OFF-WRIST", "1": "WORN", "2": "WORN · FLAGGED", "3": "SWAPPED · not flagged", "4": "SWAPPED · FLAGGED",
};

export function Heatmap({ cohort, swap, pulse, onArc }: {
  cohort: Cohort; swap: SwapView | null; pulse: boolean; onArc?: (a: ArcGeom | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(900);
  const [tip, setTip] = useState<{ x: number; y: number; text: string[] } | null>(null);
  const n = cohort.bands.length;
  const H = HEAD_H + n * ROW_H + 8;
  const cw = Math.max(1, (w - LABEL_W - 8) / HOURS);

  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 900));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = useMemo(() => cohort.bands.map((b, i) => (swap && swap.bandIdx === i ? swap.cells : b.cells)), [cohort, swap]);

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = w + "px"; canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, H);
    const gx = (h: number) => LABEL_W + h * cw;
    ctx.textBaseline = "middle";

    cohort.bands.forEach((b, r) => {
      const y = HEAD_H + r * ROW_H;
      ctx.globalAlpha = b.eligible ? 1 : 0.4;
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#cfd5e2"; ctx.textAlign = "left";
      ctx.fillText(b.label, 4, y + ROW_H / 2);
      ctx.fillStyle = "#6b7280"; ctx.font = "9px 'JetBrains Mono', monospace";
      const bl = b.baseline;
      ctx.fillText(
        `${bl.resting_hr == null ? "--" : bl.resting_hr.toFixed(0)}bpm ${bl.hrv_ms == null ? "--" : bl.hrv_ms.toFixed(0)}ms ${bl.resp_rate == null ? "--" : bl.resp_rate.toFixed(1)}br`,
        64, y + ROW_H / 2);
      const cells = rows[r];
      for (let h = 0; h < HOURS; h++) {
        ctx.fillStyle = cellColor(cells[h], b.scores[h], cohort.threshold);
        ctx.fillRect(gx(h), y + 1, Math.max(0.5, cw - 0.4), ROW_H - 2);
        if (cells[h] === "3") {
          ctx.strokeStyle = C.violet; ctx.lineWidth = 1;
          ctx.strokeRect(gx(h) + 0.5, y + 1.5, Math.max(0.5, cw - 1.4), ROW_H - 3);
        }
      }
      ctx.globalAlpha = 1;
    });

    ctx.textAlign = "left";
    for (let d = 0; d < 14; d++) {
      const x = gx(d * 24);
      ctx.strokeStyle = d === 7 ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.12)";
      ctx.lineWidth = d === 7 ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(x, HEAD_H - 14); ctx.lineTo(x, H - 8); ctx.stroke();
      ctx.fillStyle = "#8a93a6"; ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillText((cohort.days[d] ?? "").slice(5), x + 3, HEAD_H - 6);
    }
    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#9aa3b5";
    ctx.fillText("WEEK 1 · BASELINE (fit + calibrate)", gx(0) + 3, 10);
    ctx.fillStyle = C.amber;
    ctx.fillText("WEEK 2 · TEST WEEK", gx(168) + 6, 10);
    ctx.fillStyle = "#6b7280"; ctx.font = "9px 'JetBrains Mono', monospace";
    ctx.fillText("BAND   rest HR / HRV / resp", 4, HEAD_H - 6);
  }, [cohort, rows, w, H, cw]);

  useEffect(() => {
    if (!onArc) return;
    if (!swap) { onArc(null); return; }
    const mid = (swap.start + swap.end) / 2;
    onArc({
      x1: LABEL_W + mid * cw, y1: HEAD_H + swap.bandBIdx * ROW_H + ROW_H / 2,
      x2: LABEL_W + mid * cw, y2: HEAD_H + swap.bandIdx * ROW_H + ROW_H / 2,
      xs: LABEL_W + swap.start * cw, xe: LABEL_W + swap.end * cw,
    });
  }, [swap, cw, onArc]);

  const onMove = (e: React.MouseEvent) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const r = Math.floor((y - HEAD_H) / ROW_H), h = Math.floor((x - LABEL_W) / cw);
    if (r < 0 || r >= n || h < 0 || h >= HOURS) { setTip(null); return; }
    const b = cohort.bands[r];
    const sc = b.scores[h];
    setTip({
      x: x + 14, y: y + 14,
      text: [
        b.label + (b.eligible ? "" : " (ineligible)"),
        `${cohort.days[Math.floor(h / 24)] ?? ""} ${String(h % 24).padStart(2, "0")}:00 local`,
        CODE_NAMES[rows[r][h]] ?? rows[r][h],
        sc == null ? "score --" : `score ${sc.toFixed(2)} vs thr ${cohort.threshold.toFixed(2)}`,
      ],
    });
  };

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden" style={{ height: H }} onMouseMove={onMove} onMouseLeave={() => setTip(null)}>
      <canvas ref={canvasRef} className="absolute left-0 top-0" />
      {swap && (
        <div className={`pointer-events-none absolute rounded-sm border border-[#FF2A5F] ${pulse ? "animate-pulse" : ""}`}
          style={{ left: LABEL_W + swap.start * cw - 1, width: (swap.end - swap.start) * cw + 2, top: HEAD_H + swap.bandIdx * ROW_H, height: ROW_H, boxShadow: "0 0 18px rgba(255,42,95,0.8)" }} />
      )}
      {tip && (
        <div className="mono pointer-events-none absolute z-20 rounded-sm border border-[#2A2F3A] bg-[#0B0D12]/95 px-2 py-1.5 text-[10px] leading-4 text-zinc-300 shadow-lg"
          style={{ left: Math.min(tip.x, w - 200), top: tip.y }}>
          {tip.text.map((t, i) => <div key={i} className={i === 0 ? "font-bold text-zinc-100" : ""}>{t}</div>)}
        </div>
      )}
    </div>
  );
}
