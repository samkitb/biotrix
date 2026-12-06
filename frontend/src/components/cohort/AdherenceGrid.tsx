"use client";
import { useMemo, useState } from "react";
import { TONE } from "@/lib/colors";
import { fmtHour, TIER_LABEL, TIER_TONE, tierRank, type Participant } from "@/lib/study";
import { Pill } from "@/components/ui/Tag";

type Sort = "status" | "wear" | "integrity" | "id";

/** Wear-hours shade: light = little data, deep = full day. */
function dayColor(h: number) {
  if (h === 0) return "#F1F5F9";
  const k = Math.min(1, h / 20);
  return `rgba(16,185,129,${(0.15 + 0.7 * k).toFixed(2)})`;
}

function SortTh({ id, sort, setSort, children, className = "" }: { id: Sort; sort: Sort; setSort: (s: Sort) => void; children: React.ReactNode; className?: string }) {
  return (
    <th className={`cursor-pointer select-none whitespace-nowrap px-1 py-2 font-medium hover:text-slate-900 ${sort === id ? "text-slate-900" : ""} ${className}`} onClick={() => setSort(id)}>
      {children}{sort === id ? " ↑" : ""}
    </th>
  );
}

/**
 * Participant × day adherence grid (the default view in research wearable portals):
 * one row per participant, one cell per study day, flags marked on the day they happened.
 */
export function AdherenceGrid({ ps, days, selected, onSelect, onAction }: {
  ps: Participant[]; days: string[]; selected: string; onSelect: (id: string) => void; onAction: (p: Participant) => void;
}) {
  const [sort, setSort] = useState<Sort>("status");
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const rows = useMemo(() => ps.slice().sort((a, b) => {
    switch (sort) {
      case "wear": return a.wearPct - b.wearPct;
      case "integrity": return a.integrity - b.integrity;
      case "id": return a.id.localeCompare(b.id);
      default: return tierRank[a.tier] - tierRank[b.tier] || a.integrity - b.integrity;
    }
  }), [ps, sort]);

  return (
    <div className="relative h-full overflow-y-auto overflow-x-hidden rounded-lg border border-slate-200 bg-white" onMouseLeave={() => setTip(null)}>
      <table className="w-full table-fixed border-separate border-spacing-0 text-[12.5px]">
        <colgroup>
          <col className="w-[92px]" /><col className="w-[118px]" />
          {days.map((d) => <col key={d} />)}
          <col className="w-[56px]" /><col className="w-[62px]" /><col className="w-[92px]" /><col className="w-[78px]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] text-slate-500">
          <tr>
            <SortTh sort={sort} setSort={setSort} id="id" className="pl-3 text-left">Participant</SortTh>
            <SortTh sort={sort} setSort={setSort} id="status" className="text-left">Status</SortTh>
            {days.map((d, i) => (
              <th key={d} className={`px-0 py-2 text-center font-medium ${i === 7 ? "border-l border-slate-300" : ""}`} title={d}>
                <span className="mono text-[10px]">{d.slice(8)}</span>
              </th>
            ))}
            <SortTh sort={sort} setSort={setSort} id="wear" className="text-right">Wear</SortTh>
            <SortTh sort={sort} setSort={setSort} id="integrity" className="text-right">Integrity</SortTh>
            <th className="px-1 py-2 text-left font-medium">Last data</th>
            <th className="py-2 pr-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const tone = TIER_TONE[p.tier];
            const sel = selected === p.id;
            return (
              <tr key={p.id} onClick={() => onSelect(p.id)} className={`cursor-pointer transition ${sel ? "bg-slate-100" : "hover:bg-slate-50"}`}>
                <td className="border-b border-slate-100 py-1.5 pl-3 font-medium text-slate-900" style={{ boxShadow: sel ? "inset 3px 0 0 #0F172A" : undefined }}>
                  <span className="whitespace-nowrap">{p.id}{p.live && <i title="Live band" className="ml-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 align-middle" />}</span>
                </td>
                <td className="border-b border-slate-100 px-1"><Pill tone={tone} pulse={p.tier === "QUARANTINED"}>{TIER_LABEL[p.tier]}</Pill></td>
                {p.daily.map((h, d) => {
                  const fl = p.dailyFlag[d], sw = p.dailySwap[d];
                  return (
                    <td key={d} className={`border-b border-slate-100 px-[1.5px] py-1 ${d === 7 ? "border-l border-l-slate-300" : ""}`}
                      onMouseEnter={(e) => {
                        const r = (e.currentTarget.closest("div") as HTMLDivElement).getBoundingClientRect(), c = e.currentTarget.getBoundingClientRect();
                        setTip({ x: c.left - r.left + c.width / 2, y: c.bottom - r.top + (e.currentTarget.closest("div") as HTMLDivElement).scrollTop + 4,
                          lines: [`${p.id} · ${days[d]}`, `${h} h worn (${Math.round((100 * h) / 24)}%)`, ...(fl ? [`${fl} h flagged`] : []), ...(sw ? [`${sw} h in simulated swap`] : [])] });
                      }}>
                      <div className="relative h-[18px] rounded-[3px]" style={{ background: dayColor(h), boxShadow: sw ? `inset 0 0 0 2px ${TONE.bad.fg}` : undefined }}>
                        {fl > 0 && <i className="absolute right-[2px] top-[2px] h-[6px] w-[6px] rounded-full" style={{ background: sw ? TONE.bad.fg : TONE.warn.fg }} />}
                      </div>
                    </td>
                  );
                })}
                <td className="mono border-b border-slate-100 px-1 text-right text-[11.5px]" style={{ color: p.wearPct < 60 ? TONE.warn.text : "#334155" }}>{p.wearPct.toFixed(0)}%</td>
                <td className="mono border-b border-slate-100 px-1 text-right text-[11.5px]" style={{ color: TONE[tone].text }}>{p.integrity.toFixed(1)}</td>
                <td className="mono border-b border-slate-100 px-1 text-[11px] text-slate-500">{fmtHour(days, p.lastWornHour)}</td>
                <td className="border-b border-slate-100 py-1 pr-3 text-right">
                  {p.tier !== "ON_TRACK" && (
                    <button onClick={(e) => { e.stopPropagation(); onSelect(p.id); onAction(p); }}
                      className="h-6 whitespace-nowrap rounded-md border px-2 text-[11px] font-medium transition"
                      style={{ borderColor: TONE[tone].fg + "66", color: TONE[tone].text, background: TONE[tone].bg }}>
                      {p.tier === "QUARANTINED" ? "Resolve" : "Review"}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="sticky bottom-0 flex items-center gap-4 border-t border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5"><i className="h-3 w-5 rounded-[3px]" style={{ background: dayColor(4) }} /><i className="h-3 w-5 rounded-[3px]" style={{ background: dayColor(20) }} /> hours worn per day</span>
        <span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full" style={{ background: TONE.warn.fg }} /> flagged hours</span>
        <span className="flex items-center gap-1.5"><i className="h-3 w-5 rounded-[3px]" style={{ boxShadow: `inset 0 0 0 2px ${TONE.bad.fg}` }} /> swap window</span>
        <span className="ml-auto">Week 1 baseline │ Week 2 test</span>
      </div>
      {tip && (
        <div className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] leading-4 text-slate-600 shadow-md" style={{ left: tip.x, top: tip.y }}>
          {tip.lines.map((l, i) => <div key={i} className={i === 0 ? "font-semibold text-slate-900" : ""}>{l}</div>)}
        </div>
      )}
    </div>
  );
}
