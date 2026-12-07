import type { Block } from "./types";

/** Every audit record covers one 5 s window, sealed at timestamp_ms (window end). */
export const BLOCK_MS = 5000;
/** A mismatch episode survives this many non-matching, non-verified records in a row (motion or a dropout mid-swap). */
const BRIDGE_BLOCKS = 2;
/** A pause between records longer than this (backend restart, bridge gone) ends an episode. */
const BREAK_MS = 3 * BLOCK_MS;

export type Episode = {
  /** Start of the first mismatched window and end of the last one (epoch ms). */
  start: number;
  end: number;
  /** Time the pulse actually failed to match: mismatched records × 5 s (pauses inside the episode are not counted). */
  mismatchMs: number;
  device: string;
  pid: string | null;
  minConfidence: number | null;
  firstIndex: number;
  lastIndex: number;
  /** Still going: the newest record is a mismatch. */
  ongoing: boolean;
};

export type FlaggedSummary = {
  /** Time an enrolled wearer was being monitored (every record with a participant). */
  monitoredMs: number;
  verifiedMs: number;
  mismatchMs: number;
  /** No pulse or still acquiring while enrolled: usually the band is off the wrist. */
  noSignalMs: number;
  /** Paused for motion. */
  gatedMs: number;
  episodes: Episode[];
  /** Oldest record the totals cover. */
  since: number | null;
};

/** Group QUARANTINED records into episodes; newest episode first. Ignores records with no enrolled participant. */
export function summarizeFlagged(chain: Block[]): FlaggedSummary {
  const s: FlaggedSummary = { monitoredMs: 0, verifiedMs: 0, mismatchMs: 0, noSignalMs: 0, gatedMs: 0, episodes: [], since: null };
  let cur: Episode | null = null;
  let other = 0; // non-matching, non-verified records since cur's last mismatch
  let prevT: number | null = null;
  const close = () => { if (cur) s.episodes.push(cur); cur = null; other = 0; };

  for (const b of chain) {
    if (!b.participant_id) { close(); prevT = b.timestamp_ms; continue; }
    if (prevT != null && b.timestamp_ms - prevT > BREAK_MS) close();
    prevT = b.timestamp_ms;
    s.since ??= b.timestamp_ms - BLOCK_MS;
    s.monitoredMs += BLOCK_MS;
    if (b.status === "VERIFIED") { s.verifiedMs += BLOCK_MS; close(); continue; }
    if (b.status === "GATED") s.gatedMs += BLOCK_MS;
    if (b.status === "NO_SIGNAL") s.noSignalMs += BLOCK_MS;
    if (b.status !== "QUARANTINED") {
      if (cur && ++other > BRIDGE_BLOCKS) close();
      continue;
    }
    s.mismatchMs += BLOCK_MS;
    const e: Episode = cur && (cur as Episode).pid === b.participant_id && (cur as Episode).device === b.device_id
      ? cur
      : (close(), {
          start: b.timestamp_ms - BLOCK_MS, end: b.timestamp_ms, mismatchMs: 0, device: b.device_id, pid: b.participant_id,
          minConfidence: null, firstIndex: b.index, lastIndex: b.index, ongoing: false,
        });
    cur = e;
    other = 0;
    e.end = b.timestamp_ms;
    e.lastIndex = b.index;
    e.mismatchMs += BLOCK_MS;
    if (b.confidence != null) e.minConfidence = e.minConfidence == null ? b.confidence : Math.min(e.minConfidence, b.confidence);
  }
  const last = chain[chain.length - 1];
  if (cur && last && last.status === "QUARANTINED") (cur as Episode).ongoing = true;
  close();
  s.episodes.reverse();
  return s;
}

export function fmtDur(ms: number): string {
  const t = Math.round(ms / 1000);
  if (t < 60) return `${t} s`;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h} h ${m} min` : sec ? `${m} min ${sec} s` : `${m} min`;
}

/** One row per episode, for a coordinator's spreadsheet or a study exclusion log. */
export function flaggedCsv(s: FlaggedSummary): string {
  const iso = (t: number) => new Date(t).toISOString();
  const rows = [["start_utc", "end_utc", "mismatch_seconds", "band_id", "participant_id", "lowest_confidence", "first_record", "last_record", "ongoing"].join(",")];
  for (const e of s.episodes.slice().reverse())
    rows.push([iso(e.start), iso(e.end), Math.round(e.mismatchMs / 1000), e.device, e.pid ?? "", e.minConfidence?.toFixed(1) ?? "", e.firstIndex, e.lastIndex, e.ongoing].join(","));
  return rows.join("\n") + "\n";
}
