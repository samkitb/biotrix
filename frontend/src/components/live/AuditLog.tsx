"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { blockTone, TONE, type Tone } from "@/lib/colors";
import { Btn } from "@/components/ui/Btn";
import { LockIcon } from "@/components/ui/Tag";
import type { Block, ChainVerify } from "@/lib/types";

const REASON: Record<ChainVerify["blocks"][number]["reason"], string> = {
  OK: "OK", HASH_MISMATCH: "Hash mismatch", SIGNATURE_INVALID: "Signature invalid", BROKEN_LINK: "Broken link", UNTRUSTED_UPSTREAM: "Untrusted upstream",
};
const STATUS_LABEL: Record<Block["status"], string> = {
  VERIFIED: "Verified", QUARANTINED: "Quarantined", GATED: "Motion gated", UNENROLLED: "Not enrolled", NO_SIGNAL: "No signal",
};
const PLAIN: Record<Block["status"], string> = {
  VERIFIED: "Enrolled wearer confirmed",
  QUARANTINED: "Different wearer · excluded from dataset",
  GATED: "Too much motion · not attributable",
  UNENROLLED: "No template enrolled yet",
  NO_SIGNAL: "Band off-wrist or no pulse",
};
type Filter = "ALL" | "VERIFIED" | "QUARANTINED" | "OTHER";
type Forged = { status?: string; confidence?: number };
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false });

/** Readable, searchable, sortable audit trail (EMA/FDA: human-readable, per-record, exportable). */
export function AuditLog({ chain, setChain, pubKey, onExport, exporting }: {
  chain: Block[]; setChain: (b: Block[]) => void; pubKey: string | undefined; onExport: () => void; exporting: boolean;
}) {
  const [forged, setForged] = useState<Record<number, Forged>>({});
  const [flipped, setFlipped] = useState<Record<number, string>>({});
  const [sweep, setSweep] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [newestFirst, setNewestFirst] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  const [prevLen, setPrevLen] = useState(chain.length);
  if (prevLen !== chain.length) {
    setPrevLen(chain.length);
    if (chain.length === 0) { setForged({}); setFlipped({}); setSweep(null); }
  }

  const counts = useMemo(() => {
    const c = { ALL: chain.length, VERIFIED: 0, QUARANTINED: 0, OTHER: 0 };
    chain.forEach((b) => { if (b.status === "VERIFIED") c.VERIFIED++; else if (b.status === "QUARANTINED") c.QUARANTINED++; else c.OTHER++; });
    return c;
  }, [chain]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const r = chain.filter((b) => {
      if (filter === "VERIFIED" && b.status !== "VERIFIED") return false;
      if (filter === "QUARANTINED" && b.status !== "QUARANTINED") return false;
      if (filter === "OTHER" && (b.status === "VERIFIED" || b.status === "QUARANTINED")) return false;
      if (!s) return true;
      return String(b.index).includes(s) || b.block_hash.includes(s) || STATUS_LABEL[b.status].toLowerCase().includes(s) || PLAIN[b.status].toLowerCase().includes(s);
    });
    // Render at most the 300 records nearest the chosen end; search reaches the full in-memory chain.
    return newestFirst ? r.slice(-300).reverse() : r.slice(0, 300);
  }, [chain, q, filter, newestFirst]);

  const tamper = async () => {
    const b = chain.length >= 3 ? chain[chain.length - 3] : null;
    if (!b || forged[b.index]) return;
    try {
      const r = await api.tamper(b.index);
      setForged((f) => ({ ...f, [b.index]: { [r.field]: r.new } as Forged }));
      setFlipped({}); setSweep({ ok: false, text: `Block #${b.index} edited after signing · run Verify` }); setOpen(b.index);
    } catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
  };

  const verify = async () => {
    setBusy(true); clearTimers(); setFlipped({}); setSweep(null);
    try {
      const v = await api.verify();
      if (v.ok) setSweep({ ok: true, text: `Chain intact · ${v.length} blocks verified` });
      else {
        setSweep({ ok: false, text: `Broken at #${v.first_break} · ${v.length - v.valid_count} blocks untrusted` });
        const order = v.blocks.filter((b) => v.first_break != null && b.index >= v.first_break).sort((a, b) => a.index - b.index);
        order.forEach((b, k) => timers.current.push(setTimeout(() => { if (!b.valid) setFlipped((f) => ({ ...f, [b.index]: REASON[b.reason] })); }, 90 * Math.min(k, 12))));
      }
      timers.current.push(setTimeout(() => setSweep(null), 8000));
    } catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const reset = async () => {
    try { await api.resetChain(); clearTimers(); setChain([]); setForged({}); setFlipped({}); setSweep(null); }
    catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
  };

  const FILTERS: [Filter, string][] = [["ALL", "All"], ["VERIFIED", "Verified"], ["QUARANTINED", "Quarantined"], ["OTHER", "Other"]];

  return (
    <section className="card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
      <header className="min-w-0 border-b border-slate-200 px-4 pb-2 pt-2.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="whitespace-nowrap text-sm font-semibold text-slate-900">Audit trail</h2>
          <span className="flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-500" title={pubKey}>
            <LockIcon size={10} /> Ed25519 · <span className="mono truncate">{pubKey ? pubKey.slice(0, 12) + "…" : "—"}</span>
          </span>
        </div>
        <div className="mt-2 flex min-w-0 items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search # / hash / status"
            className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400" />
          <button onClick={() => setNewestFirst((v) => !v)} className="h-7 shrink-0 rounded-md border border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
            {newestFirst ? "Newest ↓" : "Oldest ↓"}
          </button>
        </div>
        <div className="mt-2 flex min-w-0 flex-wrap gap-1">
          {FILTERS.map(([f, l]) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition ${filter === f ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
              {l} <span className="mono opacity-70">{counts[f]}</span>
            </button>
          ))}
        </div>
      </header>

      <AnimatePresence>
        {sweep && (
          <motion.div key={sweep.text} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className={`shrink-0 overflow-hidden border-b px-4 py-1.5 text-xs font-medium ${sweep.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
            {sweep.ok ? "✓ " : "⚠ "}{sweep.text}
          </motion.div>
        )}
      </AnimatePresence>

      <ol className="min-h-0 flex-1 overflow-y-auto">
        {chain.length === 0 && <li className="px-4 py-6 text-center text-xs text-slate-400">No records yet. One is signed every 5 s.</li>}
        {chain.length > 0 && rows.length === 0 && <li className="px-4 py-6 text-center text-xs text-slate-400">No records match.</li>}
        {rows.map((b) => {
          const f = forged[b.index], reason = flipped[b.index];
          const status = (f?.status as Block["status"] | undefined) ?? b.status;
          const conf = f?.confidence ?? b.confidence;
          const tone: Tone = reason ? "bad" : f ? "warn" : blockTone(status);
          const isOpen = open === b.index;
          return (
            <li key={b.index} className="border-b border-slate-100" style={{ background: reason ? TONE.bad.bg : f ? TONE.warn.bg : undefined }}>
              <button onClick={() => setOpen(isOpen ? null : b.index)} className="flex w-full min-w-0 items-center gap-2.5 px-4 py-1.5 text-left hover:bg-slate-50/80">
                <i className="h-6 w-[3px] shrink-0 rounded-full" style={{ background: TONE[tone].fg }} />
                <span className="mono w-9 shrink-0 text-[11px] text-slate-400">#{b.index}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium" style={{ color: tone === "neutral" ? "#475569" : TONE[tone].text }}>
                    {reason ?? (f ? "Edited after signing" : STATUS_LABEL[status])}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">{reason ? "Signature or link no longer verifies" : PLAIN[status]}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="mono block text-[11px] text-slate-700">{conf == null ? "—" : `${conf.toFixed(1)}%`}</span>
                  <span className="mono block text-[10px] text-slate-400">{fmtTime(b.timestamp_ms)}</span>
                </span>
              </button>
              {isOpen && (
                <dl className="mono grid grid-cols-[70px_1fr] gap-x-2 gap-y-0.5 px-4 pb-2 pl-[54px] text-[10.5px] text-slate-500">
                  <dt>device</dt><dd className="truncate text-slate-700">{b.device_id} · {b.participant_id ?? "—"}</dd>
                  <dt>window</dt><dd className="truncate text-slate-700">{b.n_samples} samples · sha256 {b.window_hash.slice(0, 16)}…</dd>
                  <dt>prev</dt><dd className="truncate text-slate-700">{b.prev_hash.slice(0, 24)}…</dd>
                  <dt>hash</dt><dd className="truncate text-slate-700">{b.block_hash.slice(0, 24)}…</dd>
                  <dt>signature</dt><dd className="truncate text-slate-700">{b.signature.slice(0, 24)}…</dd>
                </dl>
              )}
            </li>
          );
        })}
      </ol>

      <footer className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-slate-200 px-3 py-2">
        <Btn small variant="primary" onClick={verify} disabled={busy || chain.length === 0}>{busy ? "Verifying…" : "Verify chain"}</Btn>
        <Btn small onClick={onExport} disabled={exporting}>{exporting ? "Exporting…" : "Export"}</Btn>
        <span className="ml-auto flex gap-1">
          <Btn small variant="warn" onClick={tamper} disabled={chain.length < 3} title="Demo: edit a signed record to show tamper detection">Tamper (demo)</Btn>
          <Btn small variant="ghost" onClick={reset}>Reset</Btn>
        </span>
      </footer>
    </section>
  );
}
