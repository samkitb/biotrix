import type { Frame } from "./types";

/**
 * Baseline check-in: "is this confirmed wearer's heart rate far from their own normal, for a while?"
 * A prompt for a person to check in (fleet / fitness-for-duty), NOT a diagnosis: heart rate moves with activity,
 * stress, illness, caffeine and medication, and nothing here detects impairment or intoxication.
 *
 * Only VERIFIED frames count, so a different person on the band never pollutes the baseline or raises a check-in.
 * Timings are short for a live demo; a deployment would learn over days and compare over minutes.
 */
export const LEARN_MS = 30_000;      // learn the baseline from this much verified time after enroll
export const WINDOW_MS = 20_000;     // "now" = median heart rate over this window
export const SUSTAIN_MS = 30_000;    // outside the normal range this long -> check-in suggested
export const CLEAR_MS = 15_000;      // back inside this long -> episode closes
export const MIN_BAND_BPM = 15;      // normal range is ± max(15 bpm, 20% of baseline)
export const BAND_FRAC = 0.2;

export type CheckIn = { start: number; end: number | null; peakDev: number; ackAt: number | null };
export type BaselineState = {
  key: string | null;
  learn: { t: number; hr: number }[];
  baseline: number | null;
  recent: { t: number; hr: number }[];
  now: number | null;
  current: number | null;
  outSince: number | null;
  inSince: number | null;
  active: CheckIn | null;
  history: CheckIn[];
  /** Status of the last frame when it could not be used (not the confirmed wearer, motion, no pulse). */
  paused: Frame["status"] | null;
};

export const EMPTY: BaselineState = { key: null, learn: [], baseline: null, recent: [], now: null, current: null,
  outSince: null, inSince: null, active: null, history: [], paused: null };

const median = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const bandFor = (baseline: number) => Math.max(MIN_BAND_BPM, BAND_FRAC * baseline);

/** Advance with one frame. `key` identifies the enrolled template (null = nobody enrolled); a new key relearns. */
export function step(s: BaselineState, f: Frame, key: string | null): BaselineState {
  if (key == null) return s.key == null ? s : EMPTY;
  if (key !== s.key) s = { ...EMPTY, key };
  const t = f.timestamp_ms;
  if (f.status !== "VERIFIED" || f.hr_bpm == null) return s.paused === f.status ? s : { ...s, paused: f.status };
  const hr = f.hr_bpm;
  if (s.baseline == null) {
    const learn = [...s.learn, { t, hr }];
    const done = t - learn[0].t >= LEARN_MS && learn.length >= 10;
    return { ...s, paused: null, now: t, learn, baseline: done ? median(learn.map((x) => x.hr)) : null };
  }
  const recent = [...s.recent.filter((x) => t - x.t <= WINDOW_MS), { t, hr }];
  const current = median(recent.map((x) => x.hr));
  const dev = current - s.baseline;
  const out = Math.abs(dev) >= bandFor(s.baseline);
  let { outSince, inSince, active, history } = s;
  if (out) {
    outSince ??= t; inSince = null;
    if (active) { if (Math.abs(dev) > Math.abs(active.peakDev)) active = { ...active, peakDev: dev }; }
    else if (t - outSince >= SUSTAIN_MS) active = { start: outSince, end: null, peakDev: dev, ackAt: null };
  } else {
    inSince ??= t; outSince = null;
    if (active && t - inSince >= CLEAR_MS) { history = [{ ...active, end: t }, ...history].slice(0, 20); active = null; }
  }
  return { ...s, paused: null, now: t, recent, current, outSince, inSince, active, history };
}

export type BaselineView =
  | { kind: "none" }
  | { kind: "learning"; progress: number }
  | { kind: "paused"; why: string; baseline: number | null }
  | { kind: "normal" | "watching" | "checkin"; baseline: number; current: number; dev: number; band: number; outForMs: number; active: CheckIn | null };

export function baselineView(s: BaselineState): BaselineView {
  if (s.key == null) return { kind: "none" };
  if (s.paused) {
    const why = s.paused === "UNVERIFIED_WEARER" ? "not the enrolled wearer, so not compared"
      : s.paused === "MOTION_GATED" ? "moving, waiting for a clean pulse" : "no clean pulse";
    return { kind: "paused", why, baseline: s.baseline };
  }
  if (s.baseline == null) return { kind: "learning", progress: s.learn.length ? Math.min(1, (s.now! - s.learn[0].t) / LEARN_MS) : 0 };
  if (s.current == null) return { kind: "learning", progress: 1 };
  const dev = s.current - s.baseline;
  const band = bandFor(s.baseline);
  const outForMs = s.outSince != null && s.now != null ? s.now - s.outSince : 0;
  const kind = s.active ? "checkin" : outForMs > 0 ? "watching" : "normal";
  return { kind, baseline: s.baseline, current: s.current, dev, band, outForMs, active: s.active };
}
