"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { blockColor, C } from "@/lib/colors";
import { Btn } from "@/components/ui/Btn";
import { LockIcon } from "@/components/ui/Tag";
import { Panel } from "@/components/ui/Panel";
import type { Block, ChainVerify } from "@/lib/types";

const REASON: Record<ChainVerify["blocks"][number]["reason"], string> = {
  OK: "OK", HASH_MISMATCH: "HASH MISMATCH", SIGNATURE_INVALID: "SIGNATURE INVALID", BROKEN_LINK: "BROKEN LINK", UNTRUSTED_UPSTREAM: "UNTRUSTED UPSTREAM",
};
type Forged = { status?: string; confidence?: number };

const trunc = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
const fmtTime = (ms: number) => new Date(ms).toISOString().slice(11, 19) + "Z";

function Connector({ color, dashed, offset }: { color: string; dashed: boolean; offset: boolean }) {
  return (
    <svg width="100%" height="22" className="block" style={{ marginLeft: offset ? 28 : 0 }} aria-hidden>
      <line x1="24" y1="0" x2="24" y2="22" stroke={color} strokeWidth="1.5" strokeDasharray={dashed ? "4 3" : undefined}
        style={{ filter: `drop-shadow(0 0 4px ${color})` }} className={dashed ? "dash-flow" : ""} />
      <circle cx="24" cy="11" r="2" fill={color} />
    </svg>
  );
}

export function ChainPanel({ chain, setChain, pubKey }: { chain: Block[]; setChain: (b: Block[]) => void; pubKey: string | undefined }) {
  const [forged, setForged] = useState<Record<number, Forged>>({});
  const [flipped, setFlipped] = useState<Record<number, string>>({});
  const [sweep, setSweep] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const shown = chain.slice(-40).reverse();
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  // Reset local decorations when the chain empties (backend chain_reset) - adjust state during render.
  const [prevLen, setPrevLen] = useState(chain.length);
  if (prevLen !== chain.length) {
    setPrevLen(chain.length);
    if (chain.length === 0) { setForged({}); setFlipped({}); setSweep(null); }
  }

  const tamper = async () => {
    setErr(null);
    const candidates = chain.slice(0, Math.max(0, chain.length - 2)).slice(-38).filter((b) => !forged[b.index]);
    if (!candidates.length) { setErr("Need a block older than the newest 2"); return; }
    const b = candidates[Math.floor(Math.random() * candidates.length)];
    try {
      const r = await api.tamper(b.index);
      setForged((f) => ({ ...f, [b.index]: { [r.field]: r.new } as Forged }));
      setFlipped({}); setSweep(null);
    } catch (e) { setErr((e as Error).message); }
  };

  const verify = async () => {
    setErr(null); setBusy(true); clearTimers(); setFlipped({}); setSweep(null);
    try {
      const v = await api.verify();
      if (v.ok) {
        setSweep(`CHAIN INTACT · ${v.length} blocks verified`);
        timers.current.push(setTimeout(() => setSweep(null), 4500));
      } else {
        const order = v.blocks.filter((b) => v.first_break != null && b.index >= v.first_break).sort((a, b) => a.index - b.index);
        order.forEach((b, k) => {
          timers.current.push(setTimeout(() => {
            if (!b.valid) setFlipped((f) => ({ ...f, [b.index]: REASON[b.reason] }));
          }, 120 * k));
        });
      }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const reset = async () => {
    setErr(null);
    try { await api.resetChain(); clearTimers(); setChain([]); setForged({}); setFlipped({}); setSweep(null); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <Panel title="Living Hash Chain" className="relative flex h-full min-h-[520px] flex-col overflow-hidden"
      right={<span className="mono text-[10px] text-zinc-500">{chain.length} blocks</span>}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[#1A1D24] px-3 py-2">
        <Btn small tone="amber" onClick={tamper} disabled={chain.length < 3}>Tamper Block</Btn>
        <Btn small tone="cyan" onClick={verify} disabled={busy || chain.length === 0}>Verify Chain</Btn>
        <Btn small onClick={reset} className="ml-auto">Reset Chain</Btn>
      </div>
      {err && <div className="mono border-b border-[#FF2A5F]/30 bg-[#FF2A5F]/10 px-3 py-1 text-[10px] text-[#FF2A5F]">{err}</div>}
      <AnimatePresence>
        {sweep && (
          <motion.div key="sweep" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mono relative overflow-hidden border-b border-[#00F0FF]/40 bg-[#00F0FF]/10 px-3 py-2 text-center text-[11px] font-bold tracking-[0.2em] text-[#00F0FF]">
            <motion.span className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-[#00F0FF]/40 to-transparent"
              initial={{ left: "-33%" }} animate={{ left: "100%" }} transition={{ duration: 1.1, ease: "easeInOut" }} />
            {sweep}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {shown.length === 0 && <div className="mono py-10 text-center text-[11px] text-zinc-600">No blocks sealed yet. A block seals every 5 s.</div>}
        <AnimatePresence initial={false}>
          {shown.map((b, i) => {
            const fg = forged[b.index];
            const reason = flipped[b.index];
            const isForged = !!fg;
            const status = (fg?.status as Block["status"] | undefined) ?? b.status;
            const conf = fg?.confidence ?? b.confidence;
            const color = reason ? C.crimson : isForged ? C.amber : blockColor(status);
            const quarantined = b.status === "QUARANTINED";
            const newer = shown[i - 1];
            return (
              <motion.div key={b.index} layout="position"
                initial={{ opacity: 0, y: -40, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 28 }}>
                {i > 0 && <Connector color={blockColor(newer.status === "QUARANTINED" || b.status === "QUARANTINED" ? "QUARANTINED" : b.status)} dashed={quarantined || newer.status === "QUARANTINED"} offset={quarantined} />}
                <motion.div animate={reason ? { x: [0, -5, 5, 0] } : {}} transition={{ duration: 0.3 }}
                  className="glass relative rounded-md p-2.5"
                  style={{ marginLeft: quarantined ? 28 : 0, borderColor: color + "88", boxShadow: `0 0 16px ${color}1f, inset 0 0 18px ${color}0a` }}>
                  <div className="flex items-center justify-between">
                    <span className="mono text-[11px] font-bold" style={{ color }}>#{b.index}</span>
                    <span className="mono rounded-sm border px-1.5 py-px text-[9px] tracking-widest" style={{ color, borderColor: color + "66" }}>
                      {reason ?? (isForged ? "TAMPERED (unverified)" : status)}
                    </span>
                  </div>
                  <div className="mono mt-1.5 text-[11px] text-zinc-300">{trunc(b.block_hash)}</div>
                  <div className="mono mt-1 flex items-center justify-between text-[10px] text-zinc-500">
                    <span>conf <span className="text-zinc-300">{conf == null ? "--" : conf.toFixed(1)}</span>{isForged && fg?.status && <span style={{ color: C.amber }}> (forged {fg.status})</span>}</span>
                    <span>{fmtTime(b.timestamp_ms)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 text-[#00F0FF]/80">
                    <LockIcon size={10} />
                    <span className="mono text-[9px] tracking-[0.2em]">Ed25519 SIGNED</span>
                  </div>
                </motion.div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <footer className="mono flex items-center gap-2 border-t border-[#1A1D24] px-3 py-2 text-[10px] text-zinc-500">
        <LockIcon size={10} /> PUBKEY <span className="text-zinc-300">{pubKey ? pubKey.slice(0, 16) : "--"}</span>
      </footer>
    </Panel>
  );
}
