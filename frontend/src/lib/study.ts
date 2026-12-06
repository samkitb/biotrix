import type { Cohort, Frame, SwapResult } from "./types";
import { TONE, type Tone } from "./colors";

export const STUDY_ID = "SB-DCT-2026";
export const N_PARTICIPANTS = 20;
export const VALUE_PER_PARTICIPANT = 120_000; // Phase 3 per-participant cost benchmark (USD)
export const LIVE_SUBJ = "SUBJ-01";

export type Tier = "ON_TRACK" | "AT_RISK" | "QUARANTINED";
export const TIER_TONE: Record<Tier, Tone> = { ON_TRACK: "ok", AT_RISK: "warn", QUARANTINED: "bad" };
export const TIER_COLOR: Record<Tier, string> = { ON_TRACK: TONE.ok.fg, AT_RISK: TONE.warn.fg, QUARANTINED: TONE.bad.fg };
export const TIER_LABEL: Record<Tier, string> = { ON_TRACK: "On track", AT_RISK: "Watch", QUARANTINED: "Action needed" };

export type Participant = {
  id: string;            // SUBJ-01..SUBJ-20
  bandId: string;        // u01..u20 (anonymised Sensor Bio band)
  idx: number;           // row index in cohort.bands
  eligible: boolean;
  wearPct: number;       // worn hours / 336
  wornHours: number;
  flaggedHours: number;
  restingHr: number | null;
  hrv: number | null;
  daily: number[];       // 14 daily worn-hours (0..24) for sparkline
  dailyFlag: number[];   // 14 daily flagged hours
  dailySwap: number[];   // 14 daily hours inside a simulated swap
  lastWornHour: number;  // index (0..335) of the most recent worn hour, -1 if never
  longestGapH: number;   // longest run of off-wrist hours
  wornLast72: number;    // worn hours in the final 72 h
  integrity: number;     // % of worn hours attributable (not flagged / swapped)
  tier: Tier;
  reason: string;
  short: string;         // 1-2 word reason for grid cards
  live: boolean;
  swap: "A" | "B" | null; // part of a simulated cohort swap
};

export const subjId = (i: number) => `SUBJ-${String(i + 1).padStart(2, "0")}`;

export function buildParticipants(cohort: Cohort | null, frame: Frame | null, swap: SwapResult | null): Participant[] {
  if (!cohort) return [];
  const bands = cohort.bands.slice(0, N_PARTICIPANTS);
  return bands.map((b, i) => {
    const id = subjId(i);
    const isA = swap?.band_a === b.band_id, isB = swap?.band_b === b.band_id;
    const cells = isA && swap ? swap.cells_a : b.cells;
    let worn = 0, flagged = 0, swapped = 0;
    const daily = new Array(14).fill(0), dailyFlag = new Array(14).fill(0), dailySwap = new Array(14).fill(0);
    let lastWornHour = -1, gap = 0, longestGapH = 0, wornLast72 = 0;
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h], d = Math.floor(h / 24);
      if (c !== "0") { worn++; daily[d]++; lastWornHour = h; gap = 0; if (h >= cells.length - 72) wornLast72++; }
      else { gap++; longestGapH = Math.max(longestGapH, gap); }
      if (c === "2" || c === "4") { flagged++; dailyFlag[d]++; }
      if (c === "3" || c === "4") dailySwap[d]++;
      if (c === "3") swapped++; // swapped hour the model missed: still not attributable
    }
    const bad = flagged + swapped;
    const integrity = worn ? Math.max(0, (100 * (worn - bad)) / worn) : 0;
    const wearPct = (100 * worn) / cells.length;
    const live = id === LIVE_SUBJ;
    let tier: Tier = "ON_TRACK", reason = "Wear & attribution nominal", short = "Nominal";
    if (wearPct < 60) { tier = "AT_RISK"; reason = `Low wear time (${wearPct.toFixed(0)}%)`; short = "Low wear"; }
    else if (integrity < 92) { tier = "AT_RISK"; reason = `${flagged} h flagged by attribution model`; short = `${flagged}h flagged`; }
    if (isA || isB) { tier = "QUARANTINED"; short = "Band swap"; reason = isA ? `Band worn by ${subjId(cohort.bands.findIndex((x) => x.band_id === swap!.band_b))}` : `Wore ${subjId(cohort.bands.findIndex((x) => x.band_id === swap!.band_a))}'s band`; }
    let integ = integrity;
    if (live && frame?.status === "UNVERIFIED_WEARER") {
      tier = "QUARANTINED"; reason = "Live wearer mismatch"; short = "Wearer mismatch"; integ = frame.confidence ?? 0;
    } else if (live && frame?.status === "MOTION_GATED" && tier === "ON_TRACK") {
      tier = "AT_RISK"; reason = "Motion gated (SNR below gate)"; short = "Motion gated";
    }
    return {
      id, bandId: b.band_id, idx: i, eligible: b.eligible, wearPct, wornHours: worn, flaggedHours: flagged,
      restingHr: b.baseline.resting_hr, hrv: b.baseline.hrv_ms, daily, dailyFlag, dailySwap, lastWornHour, longestGapH, wornLast72, integrity: integ, tier, reason, short, live,
      swap: isA ? "A" : isB ? "B" : null,
    };
  });
}

export function studyKpis(ps: Participant[]) {
  const n = ps.length || N_PARTICIPANTS;
  const integrity = ps.length ? ps.reduce((s, p) => s + p.integrity, 0) / n : 0;
  const quarantined = ps.filter((p) => p.tier === "QUARANTINED").length;
  const flagged = ps.filter((p) => p.tier === "AT_RISK").length;
  // Exceptions = every participant needing data-manager action (quarantined + at risk); $ at risk = quarantined only.
  const wear = ps.length ? ps.reduce((s, p) => s + p.wearPct, 0) / n : 0;
  const coverage72 = ps.length ? (100 * ps.reduce((s, p) => s + p.wornLast72, 0)) / (72 * n) : 0;
  // Study health: one score that rolls up attribution, wear and recent data coverage (higher is better).
  const health = ps.length ? Math.round(0.5 * integrity + 0.3 * Math.min(100, wear / 0.8) + 0.2 * Math.min(100, coverage72 / 0.8)) : 0;
  const healthTier: Tier = health >= 85 && !quarantined ? "ON_TRACK" : health >= 70 ? "AT_RISK" : "QUARANTINED";
  return { integrity, quarantined, flagged, exceptions: quarantined + flagged, protectedValue: n * VALUE_PER_PARTICIPANT, atRisk: quarantined * VALUE_PER_PARTICIPANT,
    wear, coverage72, health, healthTier };
}

export const tierRank: Record<Tier, number> = { QUARANTINED: 0, AT_RISK: 1, ON_TRACK: 2 };

export function fmtMoney(v: number) {
  return v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`;
}

export function fmtHour(days: string[], h: number) {
  if (h < 0) return "never";
  const d = days[Math.floor(h / 24)] ?? "";
  return `${d.slice(5)} ${String(h % 24).padStart(2, "0")}:00`;
}
