"use client";
import { useEffect, useRef, useState } from "react";
import type { Frame, Status } from "@/lib/types";

export type Sample = { t: number; conf: number | null; status: Status; snr: number | null; sim: number | null; hr: number | null };

const KEEP_MS = 10 * 60_000; // 10 minutes of history
const STEP_MS = 1000;        // one sample per second

/** Down-samples the live frame stream to 1 Hz and keeps the last 10 minutes for the timeline. */
export function useHistory(frame: Frame | null) {
  const [samples, setSamples] = useState<Sample[]>([]);
  const last = useRef(0);
  useEffect(() => {
    if (!frame) return;
    const t = frame.timestamp_ms || Date.now();
    if (t - last.current < STEP_MS) return;
    last.current = t;
    const s: Sample = { t, conf: frame.confidence, status: frame.status, snr: frame.snr_db, sim: frame.similarity, hr: frame.hr_bpm };
    setSamples((xs) => [...xs.filter((x) => t - x.t <= KEEP_MS), s]);
  }, [frame]);
  return samples;
}
