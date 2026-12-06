"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { blockTone, TONE, type Tone } from "@/lib/colors";
import { Btn } from "@/components/ui/Btn";
import { LockIcon, Pill } from "@/components/ui/Tag";
import type { Block, ChainVerify } from "@/lib/types";

const REASON: Record<ChainVerify["blocks"][number]["reason"], string> = {
  OK: "OK", HASH_MISMATCH: "Hash mismatch", SIGNATURE_INVALID: "Signature invalid", BROKEN_LINK: "Broken link", UNTRUSTED_UPSTREAM: "Untrusted upstream",
};
const STATUS_LABEL: Record<Block["status"], string> = {
  VERIFIED: "Verified", QUARANTINED: "Quarantined", GATED: "Motion gated", UNENROLLED: "Not enrolled", NO_SIGNAL: "No signal",
};
type Forged = { status?: string; confidence?: number };
const trunc = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
const fmtTime = (ms: number) => new Date(ms).toISOString().slice(11, 19) + "Z";

function BlockCard({ b, forged, reason }: { b: Block; forged?: Forged; reason?: string }) {
  const status = (forged?.status as Block["status"] | undefined) ?? b.status;
  const conf = forged?.confidence ?? b.confidence;
  const tone: Tone = reason ? "bad" : forged ? "warn" : blockTone(status);
  const t = TONE[tone];
  return (
    <motion.div animate={reason ? { x: [0, -4, 4, 0] } : { x: 0 }} transition={{ duration: 0.3 }}
      className="min-w-0 flex-1 rounded-lg border bg-white px-3 py-2 shadow-xs [@media(max-height:900px)]:py-1.5"
      style={{ borderColor: tone === "neutral" ? "#E2E8F0" : t.fg + "66", borderLeft: `3px solid ${t.fg}`, background: reason ? t.bg : "#FFFFFF" }}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="mono text-xs font-semibold text-slate-900">#{b.index}</span>
        <Pill tone={tone}>{reason ?? (forged ? "Tampered (unverified)" : STATUS_LABEL[status] ?? status)}</Pill>
      </div>
      <div className="mono mt-1 truncate text-[11px] text-slate-500 [@media(max-height:900px)]:hidden">{trunc(b.block_hash)}</div>
      <div className="mt-0.5 flex min-w-0 items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="truncate">Conf <span className="mono font-medium text-slate-800">{conf == null ? "—" : `${conf.toFixed(1)}%`}</span></span>
        <span className="flex shrink-0 items-center gap-1"><LockIcon size={10} /><span className="mono">{fmtTime(b.timestamp_ms)}</span></span>
      </div>
    </motion.div>
  );
}

/** Compact horizontal chain: the newest 3 blocks (plus a pinned tampered block if it has scrolled out). */
export function ChainStrip({ chain, setChain, pubKey, onExport, exporting }: {
  chain: Block[]; setChain: (b: Block[]) => void; pubKey: string | undefined; onExport: () => void; exporting: boolean;
}) {
  const [forged, setForged] = useState<Record<number, Forged>>({});
  const [flipped, setFlipped] = useState<Record<number, string>>({});
  const [sweep, setSweep] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  const [prevLen, setPrevLen] = useState(chain.length);
  if (prevLen !== chain.length) {
    setPrevLen(chain.length);
    if (chain.length === 0) { setForged({}); setFlipped({}); setSweep(null); }
  }

  const newest = chain.slice(-3);
  const pinnedIdx = Object.keys(forged).map(Number).filter((i) => !newest.some((b) => b.index === i)).sort((a, b) => a - b)[0];
  const pinned = pinnedIdx != null ? chain.find((b) => b.index === pinnedIdx) : undefined;

  const tamper = async () => {
    // Forge the oldest of the 3 visible blocks so the audience sees exactly which one was altered.
    const b = chain.length >= 3 ? chain[chain.length - 3] : null;
    if (!b || forged[b.index]) return;
    try {
      const r = await api.tamper(b.index);
      setForged((f) => ({ ...f, [b.index]: { [r.field]: r.new } as Forged }));
      setFlipped({}); setSweep(null);
    } catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
  };

  const verify = async () => {
    setBusy(true); clearTimers(); setFlipped({}); setSweep(null);
    try {
      const v = await api.verify();
      if (v.ok) setSweep({ ok: true, text: `Chain intact · ${v.length} blocks verified` });
      else {
        setSweep({ ok: false, text: `Chain broken at #${v.first_break} · every later block untrusted` });
        const order = v.blocks.filter((b) => v.first_break != null && b.index >= v.first_break).sort((a, b) => a.index - b.index);
        order.forEach((b, k) => timers.current.push(setTimeout(() => { if (!b.valid) setFlipped((f) => ({ ...f, [b.index]: REASON[b.reason] })); }, 90 * Math.min(k, 12))));
      }
      timers.current.push(setTimeout(() => setSweep(null), 6000));
    } catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const reset = async () => {
    try { await api.resetChain(); clearTimers(); setChain([]); setForged({}); setFlipped({}); setSweep(null); }
    catch (e) { setSweep({ ok: false, text: (e as Error).message }); }
  };

  return (
    <section className="card min-w-0 rounded-xl">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 pt-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="whitespace-nowrap text-sm font-semibold text-slate-900">Ed25519 Audit Chain</h2>
          <span className="flex min-w-0 items-center gap-1.5 truncate text-[11px] text-slate-500">
            <LockIcon size={10} /> <span className="mono truncate">{pubKey ? pubKey.slice(0, 20) + "…" : "—"}</span> · block signed every 5 s
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <AnimatePresence>
            {sweep && (
              <motion.span key={sweep.text} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <Pill tone={sweep.ok ? "ok" : "bad"}>{sweep.ok ? "✓ " : ""}{sweep.text}</Pill>
              </motion.span>
            )}
          </AnimatePresence>
          <Btn small variant="warn" onClick={tamper} disabled={chain.length < 3}>Tamper Block</Btn>
          <Btn small variant="primary" onClick={verify} disabled={busy || chain.length === 0}>Verify Chain</Btn>
          <Btn small onClick={onExport} disabled={exporting}>{exporting ? "Exporting…" : "Export audit"}</Btn>
          <Btn small variant="ghost" onClick={reset}>Reset</Btn>
        </div>
      </header>
      <div className="flex min-w-0 items-stretch gap-2 px-4 pb-3 pt-2 [@media(max-height:900px)]:pb-2.5">
        {chain.length === 0 && <div className="w-full py-4 text-center text-xs text-slate-400">No blocks sealed yet. A block is signed every 5 s.</div>}
        {pinned && (
            <div key={`pin-${pinned.index}`} className="flex min-w-0 flex-1 items-center gap-2">
              <BlockCard b={pinned} forged={forged[pinned.index]} reason={flipped[pinned.index]} />
              <span className="shrink-0 text-slate-300">⋯</span>
            </div>
          )}
          {newest.map((b, i) => (
            <motion.div key={b.index} className="flex min-w-0 flex-1 items-center gap-2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
              {i > 0 && <span className="shrink-0 text-slate-300">→</span>}
              <BlockCard b={b} forged={forged[b.index]} reason={flipped[b.index]} />
            </motion.div>
          ))}
      </div>
    </section>
  );
}
