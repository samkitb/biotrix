"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CARD_H, CARD_W, drawPulseCard, loadCardFonts, type CardInput } from "@/lib/pulseId";
import { Btn } from "@/components/ui/Btn";

type Props = {
  open: boolean; onClose: () => void; template: number[] | null; hr: number | null;
  pubKey: string | null; block: { index: number; block_hash: string } | null; defaultName: string;
};

function renderToBlob(input: CardInput): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = CARD_W; c.height = CARD_H; // exact 1080x1350 export
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas unavailable"));
  drawPulseCard(ctx, input, 1);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("PNG encode failed"))), "image/png"));
}

export function PulseIdModal({ open, onClose, template, hr, pubKey, block, defaultName }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [name, setName] = useState(defaultName);
  const [fontsReady, setFontsReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Freeze the inputs at open time so the card doesn't jitter with every live frame.
  const [snap, setSnap] = useState<{ template: number[]; hr: number | null; pubKey: string | null; block: Props["block"]; date: Date } | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && template) setSnap({ template: template.slice(), hr, pubKey, block, date: new Date() });
  }

  useEffect(() => { let live = true; loadCardFonts().then(() => { if (live) setFontsReady(true); }); return () => { live = false; }; }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 1800); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const input: CardInput | null = snap ? { ...snap, name: name.trim() || defaultName } : null;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !input || !fontsReady) return;
    c.width = CARD_W * 2; c.height = CARD_H * 2; // crisp 2x preview
    const ctx = c.getContext("2d");
    if (ctx) drawPulseCard(ctx, input, 2);
  });

  const download = async () => {
    if (!input) return;
    try {
      const blob = await renderToBlob(input);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `pulse-id-${(input.name || "card").replace(/[^\w-]+/g, "_")}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setToast("PNG downloaded");
    } catch (e) { setToast(`Download failed · ${(e as Error).message}`); }
  };

  const copy = async () => {
    if (!input) return;
    try {
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") throw new Error("Clipboard images not supported in this browser");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": renderToBlob(input) })]);
      setToast("Copied!");
    } catch (e) { setToast(`Copy failed · ${(e as Error).message}`); }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="pulse-id" className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/30 p-6 backdrop-blur-[2px]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <motion.div role="dialog" aria-modal aria-label="Pulse ID Card"
            initial={{ y: 16, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 16, scale: 0.98 }} transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="card relative flex max-h-full w-[min(560px,100%)] flex-col gap-3 rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900">Pulse ID Card</h2>
                <p className="text-xs text-slate-500">Your enrolled heartbeat morphology as a shareable credential</p>
              </div>
              <button onClick={onClose} aria-label="Close" className="rounded-md px-2 py-1 text-lg leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700">×</button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-600">Display name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder={defaultName}
                className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200" />
            </label>
            <div className="flex min-h-0 justify-center">
              {input ? (
                <canvas ref={canvasRef} className="aspect-[4/5] h-auto max-h-[calc(100vh-280px)] w-auto max-w-full rounded-xl" />
              ) : (
                <div className="flex aspect-[4/5] w-full items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-500">Enroll a wearer to generate a Pulse ID</div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">1080 × 1350 PNG · rendered on-device</span>
              <div className="flex gap-2">
                <Btn onClick={copy} disabled={!input}>Copy image</Btn>
                <Btn variant="primary" onClick={download} disabled={!input}>Download PNG</Btn>
              </div>
            </div>
            <AnimatePresence>
              {toast && (
                <motion.div key={toast} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                  className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg">{toast}</motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
