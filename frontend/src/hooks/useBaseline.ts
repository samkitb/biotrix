"use client";
import { useCallback, useState } from "react";
import { EMPTY, step, type BaselineState } from "@/lib/baseline";
import type { Frame } from "@/lib/types";

/** Tracks the confirmed wearer's heart rate against their own baseline. `key` changes whenever a new template is enrolled. */
export function useBaseline(frame: Frame | null, key: string | null) {
  const [s, setS] = useState<BaselineState>(EMPTY);
  // Advance once per new frame, during render (no effect round-trip).
  const [seen, setSeen] = useState<Frame | null>(null);
  if (frame !== seen) {
    setSeen(frame);
    if (frame) setS(step(s, frame, key));
  }
  const acknowledge = useCallback((t: number) => setS((x) => (x.active ? { ...x, active: { ...x.active, ackAt: t } } : x)), []);
  return { baseline: s, acknowledge };
}
