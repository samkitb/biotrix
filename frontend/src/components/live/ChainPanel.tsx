"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { blockTone, TONE, type Tone } from "@/lib/colors";
import { Btn } from "@/components/ui/Btn";
import { LockIcon, Pill } from "@/components/ui/Tag";
import { Panel } from "@/components/ui/Panel";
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

function Connector({ color, dashed, offset }: { color: string; dashed: boolean; offset: boolean }) {
  return (
    <svg width="100%" height="12" className="block" style={{ marginLeft: offset ? 24 : 0 }} aria-hidden>
      <line x1="20" y1="0" x2="20" y2="12" stroke={color} strokeWidth="1.5" strokeDasharray={dashed ? "4 3" : undefined} className={dashed ? "dash-flow" : ""} />
    </svg>
  );
}

function confText(conf: number | null, status: Block["status"]): string {
  if (conf != null) return `${conf.toFixed(1)}%`;
  return status === "UNENROLLED" ? "awaiting enrollment" : status === "NO_SIGNAL" ? "no signal" : "—";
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
        setSweep(`Chain intact · ${v.length} blocks verified`);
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
    <Panel title="Ed25519 Audit Chain" className="relative flex h-full min-h-0 flex-col overflow-hidden"
      right={
        <div className="flex shrink-0 items-center gap-1.5">
          <Btn small variant="warn" onClick={tamper} disabled={chain.length < 3}>Tamper block</Btn>
          <Btn small variant="primary" onClick={verify} disabled={busy || chain.length === 0}>Verify chain</Btn>
          <Btn small variant="ghost" onClick={reset}>Reset</Btn>
        </div>}>
      {err && <div className="border-b border-red-200 bg-red-50 px-4 py-1 text-xs text-red-700">{err}</div>}
      <AnimatePresence>
        {sweep && (
          <motion.div key="sweep" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="relative overflow-hidden border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-center text-xs font-medium text-emerald-800">
            <motion.span className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-emerald-200/70 to-transparent"
              initial={{ left: "-33%" }} animate={{ left: "100%" }} transition={{ duration: 1.1, ease: "easeInOut" }} />
            <span className="relative">✓ {sweep}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-slate-50/50 px-3 py-2">
        {shown.length === 0 && <div className="py-10 text-center text-xs text-slate-400">No blocks sealed yet. A block is signed every 5 s.</div>}
        <AnimatePresence initial={false}>
          {shown.map((b, i) => {
            const fg = forged[b.index];
            const reason = flipped[b.index];
            const isForged = !!fg;
            const status = (fg?.status as Block["status"] | undefined) ?? b.status;
            const conf = fg?.confidence ?? b.confidence;
            const tone: Tone = reason ? "bad" : isForged ? "warn" : blockTone(status);
            const t = TONE[tone];
            const quarantined = b.status === "QUARANTINED";
            const newer = shown[i - 1];
            return (
              <motion.div key={b.index} layout="position"
                initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}>
                {i > 0 && <Connector color={TONE[blockTone(newer.status === "QUARANTINED" || quarantined ? "QUARANTINED" : b.status)].fg + "99"} dashed={quarantined || newer.status === "QUARANTINED"} offset={quarantined} />}
                <motion.div animate={reason ? { x: [0, -4, 4, 0] } : {}} transition={{ duration: 0.3 }}
                  className="relative min-w-0 rounded-lg border bg-white px-3 py-1.5 shadow-xs"
                  style={{ marginLeft: quarantined ? 24 : 0, borderColor: tone === "neutral" ? "#E2E8F0" : t.fg + "66", borderLeft: `3px solid ${t.fg}`, background: reason ? t.bg : "#FFFFFF" }}>
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="mono text-xs font-semibold text-slate-900">#{b.index}</span>
                      <span className="mono truncate text-[11px] text-slate-500">{trunc(b.block_hash)}</span>
                    </span>
                    <Pill tone={tone}>{reason ?? (isForged ? "Tampered (unverified)" : STATUS_LABEL[status] ?? status)}</Pill>
                  </div>
                  <div className="mt-1 flex min-w-0 items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">Confidence <span className="mono font-medium text-slate-800">{confText(conf, status)}</span>
                      {isForged && fg?.status && <span className="text-amber-700"> (forged {fg.status})</span>}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="flex items-center gap-1 text-slate-400"><LockIcon size={10} /> Signed</span>
                      <span className="mono text-slate-500">{fmtTime(b.timestamp_ms)}</span>
                    </span>
                  </div>
                </motion.div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <footer className="flex min-w-0 items-center gap-2 border-t border-slate-200 px-4 py-1.5 text-[11px] text-slate-500">
        <LockIcon size={10} /> Public key <span className="mono truncate text-slate-700">{pubKey ? pubKey.slice(0, 24) + "…" : "—"}</span>
      </footer>
    </Panel>
  );
}
