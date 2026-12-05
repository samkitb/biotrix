"use client";
import { useState } from "react";
import { C } from "@/lib/colors";
import { MOCK } from "@/lib/config";
import { useWearerSocket, type Conn } from "@/hooks/useWearerSocket";
import { LiveMonitor } from "@/components/live/LiveMonitor";
import { CohortMatrix } from "@/components/cohort/CohortMatrix";
import { Tag } from "@/components/ui/Tag";

const TABS = [
  { id: "live", label: "LIVE WEARER MONITOR" },
  { id: "cohort", label: "COHORT MATRIX" },
] as const;

function ConnDot({ conn }: { conn: Conn }) {
  const color = conn === "open" ? C.cyan : conn === "connecting" ? C.amber : C.crimson;
  const label = conn === "open" ? (MOCK ? "MOCK LINK" : "LINK ESTABLISHED") : conn === "connecting" ? "CONNECTING" : "BACKEND OFFLINE";
  return (
    <span className="mono flex items-center gap-2 text-[10px] tracking-widest" style={{ color }}>
      <span className={`inline-block h-2 w-2 rounded-full ${conn !== "open" ? "animate-pulse" : ""}`} style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      {label}
    </span>
  );
}

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("live");
  const ws = useWearerSocket();
  const alert = tab === "live" && ws.frame?.status === "UNVERIFIED_WEARER";

  return (
    <div className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-10 pt-4">
      {alert && <div className="vignette-crimson" aria-hidden />}
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-[#1A1D24] pb-3">
        <div>
          <h1 className="mono text-xl font-bold tracking-[0.35em] text-zinc-100">
            WEARER <span className="text-[#00F0FF]" style={{ textShadow: "0 0 14px rgba(0,240,255,0.6)" }}>INTEGRITY</span>
          </h1>
          <p className="mt-1 text-xs tracking-wide text-zinc-500">Sensor Bio · Chain of custody for clinical-grade wear</p>
        </div>
        <nav className="flex gap-1" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`mono border-b-2 px-4 py-2 text-[11px] tracking-[0.2em] transition ${tab === t.id ? "border-[#00F0FF] text-[#00F0FF]" : "border-transparent text-zinc-500 hover:text-zinc-200"}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          {MOCK && <Tag color={C.violet}>MOCK DATA</Tag>}
          {ws.frame?.simulated && <Tag color={C.amber} pulse>Simulated signal</Tag>}
          <ConnDot conn={ws.conn} />
        </div>
      </header>

      {ws.conn === "offline" && (
        <div className="mono mb-4 rounded-sm border border-[#FF2A5F]/50 bg-[#FF2A5F]/10 px-4 py-3 text-center text-xs tracking-[0.25em] text-[#FF2A5F]">
          BACKEND OFFLINE · retrying with backoff…
        </div>
      )}

      <div hidden={tab !== "live"}><LiveMonitor ws={ws} /></div>
      <div hidden={tab !== "cohort"}><CohortMatrix active={tab === "cohort"} /></div>
    </div>
  );
}
