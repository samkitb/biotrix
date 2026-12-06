import type { Cohort, Frame, SwapResult } from "./types";
import { TONE, type Tone } from "./colors";

export const STUDY_ID = "SB-DCT-2026";
export const N_PARTICIPANTS = 20;
export const VALUE_PER_PARTICIPANT = 120_000; // Phase 3 per-participant cost benchmark (USD)
export const LIVE_SUBJ = "SUBJ-01";

export type Tier = "ON_TRACK" | "AT_RISK" | "QUARANTINED";
export const TIER_TONE: Record<Tier, Tone> = { ON_TRACK: "ok", AT_RISK: "warn", QUARANTINED: "bad" };
export const TIER_COLOR: Record<Tier, string> = { ON_TRACK: TONE.ok.fg, AT_RISK: TONE.warn.fg, QUARANTINED: TONE.bad.fg };
export const TIER_LABEL: Record<Tier, string> = { ON_TRACK: "On Track", AT_RISK: "At Risk", QUARANTINED: "Quarantined" };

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
    const daily = new Array(14).fill(0);
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h];
      if (c !== "0") { worn++; daily[Math.floor(h / 24)]++; }
      if (c === "2" || c === "4") flagged++;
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
      restingHr: b.baseline.resting_hr, hrv: b.baseline.hrv_ms, daily, integrity: integ, tier, reason, short, live,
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
  return { integrity, quarantined, flagged, exceptions: quarantined + flagged, protectedValue: n * VALUE_PER_PARTICIPANT, atRisk: quarantined * VALUE_PER_PARTICIPANT };
}

export const tierRank: Record<Tier, number> = { QUARANTINED: 0, AT_RISK: 1, ON_TRACK: 2 };

export function fmtMoney(v: number) {
  return v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`;
}
