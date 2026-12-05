"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { C } from "@/lib/colors";
import { Btn } from "@/components/ui/Btn";
import type { State } from "@/lib/types";

const MODES: { id: State["mode"]; label: string }[] = [
  { id: "SIM_DEMO", label: "SIM DEMO" },
  { id: "LIVE", label: "LIVE SDK" },
  { id: "REPLAY", label: "REPLAY" },
];

export function ControlBar({ state, setState, offline }: { state: State | null; setState: (s: State) => void; offline: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [file, setFile] = useState("");
  const [pid, setPid] = useState("PARTICIPANT 01");
  const mode = state?.mode;

  useEffect(() => {
    if (mode !== "REPLAY") return;
    let alive = true;
    api.recordings().then((r) => {
      if (!alive) return;
      setFiles(r.files.map((f) => f.name));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 6000);
    return () => clearTimeout(t);
  }, [msg]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key); setMsg(null);
    try { await fn(); if (ok) setMsg({ text: ok, err: false }); }
    catch (e) { setMsg({ text: (e as Error).message, err: true }); }
    finally { setBusy(null); }
  };

  const setMode = (m: State["mode"], f?: string) => run("mode", async () => setState(await api.setMode(m, f)));
  const disabled = offline || !state;
  const sim = mode === "SIM_DEMO";

  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <div className="flex overflow-hidden rounded-sm border border-[#1A1D24]" role="group" aria-label="Mode">
        {MODES.map((m) => (
          <button key={m.id} disabled={disabled || busy === "mode"}
            onClick={() => (m.id === "REPLAY" ? setMode("REPLAY", file || files[0]) : setMode(m.id))}
            className={`mono px-3 py-1.5 text-[11px] tracking-widest transition ${mode === m.id ? "bg-[#00F0FF]/15 text-[#00F0FF]" : "text-zinc-500 hover:text-zinc-200"}`}>
            {m.label}
          </button>
        ))}
      </div>
      {mode === "REPLAY" && (
        <select value={file || state?.replay_file || ""} onChange={(e) => { setFile(e.target.value); setMode("REPLAY", e.target.value); }}
          className="mono rounded-sm border border-[#1A1D24] bg-black/50 px-2 py-1.5 text-[11px] text-zinc-300">
          {!files.length && <option value="">no recordings</option>}
          {files.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      )}
      <span className="h-5 w-px bg-[#1A1D24]" />
      <input value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Participant ID"
        className="mono w-[150px] rounded-sm border border-[#1A1D24] bg-black/40 px-2 py-1.5 text-[11px] text-zinc-300 outline-none focus:border-[#00F0FF]/50" />
      <Btn tone="cyan" disabled={disabled || busy === "enroll"} onClick={() => run("enroll", async () => {
        await api.enroll(pid.trim() || undefined);
      }, "Template locked")}>{busy === "enroll" ? "Enrolling…" : "Enroll Wearer"}</Btn>
      <Btn disabled={disabled || !state?.enrolled} onClick={() => run("clear", () => api.clear())}>Clear</Btn>
      {sim && (
        <>
          <span className="h-5 w-px bg-[#1A1D24]" />
          <Btn tone="crimson" disabled={disabled} onClick={() => run("swap", () => api.swap())}>Trigger Band Swap</Btn>
          <Btn tone="amber" disabled={disabled} onClick={() => run("motion", () => api.motion(4))}>Motion Burst</Btn>
          <span className="mono ml-1 text-[10px] uppercase tracking-widest text-zinc-500">
            sim wearer:{" "}
            <span style={{ color: state?.sim_wearer === "B" ? C.crimson : C.cyan }}>
              {state?.sim_wearer === "B" ? "B · IMPOSTER" : "A · ENROLLED PARTICIPANT"}
            </span>
          </span>
        </>
      )}
      {msg && (
        <span className="mono ml-auto max-w-[360px] truncate rounded-sm border px-2 py-1 text-[10px]" title={msg.text}
          style={{ color: msg.err ? C.crimson : C.cyan, borderColor: (msg.err ? C.crimson : C.cyan) + "55", background: (msg.err ? C.crimson : C.cyan) + "10" }}>
          {msg.err ? "ERROR · " : ""}{msg.text}
        </span>
      )}
    </div>
  );
}
