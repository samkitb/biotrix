/* DEV-ONLY MOCK (NEXT_PUBLIC_MOCK=1). Everything here is fabricated locally. */
import type { Block, Benchmark, ChainVerify, Cohort, Frame, Hello, Recordings, State, SwapResult } from "./types";

type Listener = (m: Hello | Frame | { type: "state"; state: State } | { type: "chain_reset" }) => void;

const PUB = "9f3ac1d27be84a60" + "1c5de0b97a3f42e8d1b6c05a7e9f2431b8d60c4a52e7f913";
let rs = 1234567;
const rnd = () => { rs = (rs * 1664525 + 1013904223) % 4294967296; return rs / 4294967296; };
const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join("");

const st: State = {
  mode: "SIM_DEMO", replay_file: null, sim_wearer: "A", enrolled: false, participant_id: null,
  verify_threshold: 60, snr_gate_db: 10, chain_length: 0, public_key_hex: PUB, live_clients: 1, ingest_connected: false,
};
let template: number[] | null = null;
let chain: Block[] = [];
let motionUntil = 0;
let conf = 50;
let t0 = Date.now();
const listeners = new Set<Listener>();
let timer: ReturnType<typeof setInterval> | null = null;

function beatShape(w: "A" | "B"): number[] {
  const p = w === "A" ? [0.18, 0.07, 1, 0.47, 0.1, 0.45] : [0.26, 0.11, 1, 0.63, 0.14, 0.22];
  const raw = Array.from({ length: 50 }, (_, i) => {
    const f = i / 50;
    return p[2] * Math.exp(-(((f - p[0]) / p[1]) ** 2)) + p[5] * Math.exp(-(((f - p[3]) / p[4]) ** 2));
  });
  const m = raw.reduce((a, b) => a + b, 0) / 50;
  const sd = Math.sqrt(raw.reduce((a, b) => a + (b - m) ** 2, 0) / 50);
  return raw.map((v) => (v - m) / sd);
}

function mkBlock(status: Block["status"], c: number | null): Block {
  const prev = chain[chain.length - 1];
  return {
    index: prev ? prev.index + 1 : 0, timestamp_ms: Date.now(), device_id: "SIM-BAND-01",
    participant_id: st.participant_id, window_hash: hex(64), n_samples: 250, confidence: c, status,
    prev_hash: prev ? prev.block_hash : "0".repeat(64), block_hash: hex(64), signature: hex(128),
  };
}

function frame(): Frame {
  const now = Date.now();
  const t = (now - t0) / 1000;
  const motion = now < motionUntil;
  const snr = motion ? 4 + rnd() : 18 + (rnd() - 0.5) * 3;
  const live = beatShape(st.sim_wearer).map((v) => v + (rnd() - 0.5) * (motion ? 0.9 : 0.12));
  let status: Frame["status"] = "ACQUIRING";
  let sim: number | null = null;
  let c: number | null = null;
  if (t < 4) status = "ACQUIRING";
  else if (motion) { status = "MOTION_GATED"; c = conf; }
  else if (!template) status = "NOT_ENROLLED";
  else {
    const target = st.sim_wearer === "A" ? 96 : 8;
    conf += (target - conf) * 0.35;
    c = conf;
    sim = st.sim_wearer === "A" ? 0.985 - rnd() * 0.01 : 0.42 + rnd() * 0.1;
    status = conf >= st.verify_threshold ? "VERIFIED" : "UNVERIFIED_WEARER";
  }
  let audit: Block | null = null;
  if (Math.round(t) % 5 === 0) {
    const bs: Block["status"] = status === "VERIFIED" ? "VERIFIED" : status === "UNVERIFIED_WEARER" ? "QUARANTINED"
      : status === "MOTION_GATED" ? "GATED" : status === "NOT_ENROLLED" ? "UNENROLLED" : "NO_SIGNAL";
    audit = mkBlock(bs, c);
    chain.push(audit);
    if (chain.length > 2000) chain.shift();
    st.chain_length = chain.length;
  }
  const waveform = Array.from({ length: 250 }, (_, i) => {
    const ph = ((t * 1.15 * 50 + i) % 52) / 52;
    return Math.exp(-(((ph - 0.18) / 0.08) ** 2)) * 0.8 + 0.3 * Math.exp(-(((ph - 0.47) / 0.1) ** 2)) - 0.3 + (rnd() - 0.5) * (motion ? 0.5 : 0.05);
  });
  return {
    type: "frame", timestamp_ms: now, mode: st.mode, simulated: true, status, confidence: c, similarity: sim,
    snr_db: t < 4 ? null : snr, hr_bpm: t < 4 ? null : (st.sim_wearer === "A" ? 68 : 83) + (st.sim_hr_offset ?? 0), participant_id: st.participant_id,
    sim_wearer: st.sim_wearer, live_beat: t < 4 ? null : live, template_beat: template, waveform, audit_block: audit,
  };
}

const emit = (m: Parameters<Listener>[0]) => listeners.forEach((l) => l(m));

export function mockSubscribe(l: Listener): () => void {
  listeners.add(l);
  l({ type: "hello", state: { ...st }, chain: chain.slice(-30), template_beat: template });
  if (!timer) { t0 = Date.now(); timer = setInterval(() => emit(frame()), 1000); }
  return () => {
    listeners.delete(l);
    if (!listeners.size && timer) { clearInterval(timer); timer = null; }
  };
}

const pushState = () => emit({ type: "state", state: { ...st } });
const delay = <T,>(v: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(v), ms));

/* ---------- cohort ---------- */
const DAYS = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10));
const BENCH: Benchmark = {
  n_pairs: 182, detection_rate: 0.81, mean_precision: 0.74, mean_recall: 0.62, median_latency_h: 2, roc_auc: 0.89,
  clean_false_alarm_rate: 0.031, false_windows_per_band_week: 0.4, threshold: 2.4, method: "MOCK",
};
function mkCohort(): Cohort {
  const bands = Array.from({ length: 21 }, (_, b) => {
    const cov = b < 14 ? 0.8 : 0.35;
    let cells = ""; const scores: (number | null)[] = [];
    for (let h = 0; h < 336; h++) {
      const hod = h % 24;
      const worn = rnd() < cov && !(hod >= 1 && hod < 6 && rnd() < 0.2);
      const sc = worn ? 1 + rnd() * 1.4 + (rnd() < 0.02 ? 2 : 0) : null;
      cells += worn ? (sc! > 2.4 && h >= 168 ? "2" : "1") : "0";
      scores.push(sc ? Math.round(sc * 100) / 100 : null);
    }
    return {
      band_id: `u${String(b + 1).padStart(2, "0")}`, label: `BAND ${String(b + 1).padStart(2, "0")}`, eligible: b < 14, cells, scores,
      baseline: { resting_hr: 58 + Math.round(rnd() * 14), hrv_ms: 40 + Math.round(rnd() * 40), resp_rate: Math.round((13 + rnd() * 4) * 10) / 10, worn_hours_w1: 90, worn_hours_w2: 88 },
    };
  });
  return { start_local: "2026-11-20T00:00", hours: 336, days: DAYS, bands, threshold: 2.4, benchmark: BENCH };
}
let cohortCache: Cohort | null = null;

function mkSwap(a?: string, b?: string): SwapResult {
  const c = cohortCache ?? (cohortCache = mkCohort());
  const el = c.bands.filter((x) => x.eligible);
  const A = el.find((x) => x.band_id === a) ?? el[Math.floor(rnd() * el.length)];
  const B = el.find((x) => x.band_id === b && x.band_id !== A.band_id) ?? el.filter((x) => x !== A)[Math.floor(rnd() * (el.length - 1))];
  const start = 168 + 24 * Math.floor(rnd() * 5) + 8;
  const cells = A.cells.split("");
  const flagged: number[] = [];
  for (let h = start; h < start + 12; h++) {
    if (cells[h] === "0") continue;
    const f = h >= start + 2 && rnd() < 0.85;
    cells[h] = f ? "4" : "3";
    if (f) flagged.push(h);
  }
  const lat = flagged.length ? flagged[0] - start : null;
  return {
    band_a: A.band_id, band_b: B.band_id, hours: 12,
    window: { start_index: start, end_index: start + 12, start_local: `${DAYS[Math.floor(start / 24)]}T${String(start % 24).padStart(2, "0")}:00`, end_local: `${DAYS[Math.floor((start + 12) / 24)]}T${String((start + 12) % 24).padStart(2, "0")}:00` },
    cells_a: cells.join(""), scores_a: A.scores, flagged_indices: flagged,
    anomaly_windows: flagged.length ? [{ start_index: flagged[0], end_index: flagged[flagged.length - 1] + 1 }] : [],
    metrics: { precision: 0.91, recall: flagged.length / 12, detected: flagged.length > 0, latency_h: lat, swapped_worn_hours: 12, false_alarm_hours: 1 },
    report: { title: `MOCK AUDIT: ${A.label} worn by ${B.label} (SYNTHETIC)`, lines: [
      "MOCK DATA: generated locally, not from the backend.",
      `Window ${DAYS[Math.floor(start / 24)]} ${start % 24}:00 for 12 h.`,
      "Hourly physiology departed from the band's own baseline.",
      `Flagged ${flagged.length} of 12 swapped hours.`,
      lat !== null ? `First flag after ${lat} h.` : "No flag raised.",
      "Rolling score exceeded the week-1 calibrated threshold.",
      "Audit entry sealed; chain-of-custody unaffected.",
    ] },
    benchmark: BENCH,
  };
}

export const mockApi = {
  state: async () => delay({ ...st }),
  setMode: async (mode: State["mode"], file?: string) => { st.mode = mode; st.replay_file = file ?? null; pushState(); return delay({ ...st }); },
  recordings: async (): Promise<Recordings> => delay({ files: [{ name: "sample_sim_session.jsonl", bytes: 48211, modified_ms: Date.now() }, { name: "latest_session.jsonl", bytes: 91000, modified_ms: Date.now() }] }),
  enroll: async (participant_id?: string) => {
    if (st.mode === "REPLAY" && rnd() < 0) throw new Error("x");
    template = beatShape(st.sim_wearer);
    st.enrolled = true; st.participant_id = participant_id || "PARTICIPANT 01"; conf = 90; pushState();
    return delay({ enrolled: true as const, participant_id: st.participant_id, n_beats: 14, salt_fingerprint: hex(16), template_beat: template });
  },
  clear: async () => { template = null; st.enrolled = false; st.participant_id = null; pushState(); return delay({ enrolled: false as const }); },
  swap: async (w?: "A" | "B") => { st.sim_wearer = w ?? (st.sim_wearer === "A" ? "B" : "A"); pushState(); return delay({ wearer: st.sim_wearer }); },
  motion: async (s = 4) => { motionUntil = Date.now() + s * 1000; return delay({ ok: true }); },
  simHr: async (delta: number) => { st.sim_hr_offset = delta; pushState(); return delay({ ok: true, sim_hr_offset: delta }); },
  chain: async () => delay({ public_key_hex: PUB, length: chain.length, blocks: chain.slice(-50) }),
  exportChain: async () => delay({ public_key_hex: PUB, blocks: chain.slice() }),
  verify: async (): Promise<ChainVerify> => {
    let broken = false;
    const blocks = chain.map((b) => {
      const own = !b.tampered;
      const valid = own && !broken;
      const reason: ChainVerify["blocks"][number]["reason"] = !own ? "SIGNATURE_INVALID" : broken ? "UNTRUSTED_UPSTREAM" : "OK";
      if (!own) broken = true;
      return { index: b.index, hash_ok: true, sig_ok: own, link_ok: true, valid, reason };
    });
    const fb = blocks.find((b) => !b.valid);
    return delay({ ok: !fb, length: chain.length, valid_count: blocks.filter((b) => b.valid).length, first_break: fb ? fb.index : null, blocks }, 200);
  },
  tamper: async (i: number) => {
    const b = chain.find((x) => x.index === i);
    if (!b) throw Object.assign(new Error("block not found"), { status: 404 });
    const old = b.status; b.status = old === "QUARANTINED" ? "VERIFIED" : "VERIFIED"; b.tampered = true; b.confidence = 99.9;
    return delay({ tampered_index: i, field: "status", old, new: b.status });
  },
  resetChain: async () => { chain = []; st.chain_length = 0; emit({ type: "chain_reset" }); return delay({ length: 0 as const }); },
  cohort: async () => { await delay(null, 1800); return (cohortCache ??= mkCohort()); },
  simulateSwap: async (a?: string, b?: string) => delay(mkSwap(a, b), 400),
};
