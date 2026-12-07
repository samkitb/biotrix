export type Status = "ACQUIRING"|"NO_PULSE"|"NOT_ENROLLED"|"MOTION_GATED"|"VERIFIED"|"UNVERIFIED_WEARER";
export type State = { mode: "SIM_DEMO"|"LIVE"|"REPLAY"; replay_file: string|null; sim_wearer: "A"|"B";
  enrolled: boolean; participant_id: string|null; verify_threshold: number; snr_gate_db: number;
  chain_length: number; public_key_hex: string; live_clients: number; ingest_connected: boolean;
  device_id?: string|null; template_source?: State["mode"]|null; template_device?: string|null; sim_hr_offset?: number };
export type Block = { index: number; timestamp_ms: number; device_id: string; participant_id: string|null;
  window_hash: string /*sha256 hex of raw samples*/; n_samples: number; confidence: number|null;
  status: "VERIFIED"|"QUARANTINED"|"GATED"|"UNENROLLED"|"NO_SIGNAL";
  prev_hash: string; block_hash: string; signature: string /*ed25519 hex*/; tampered?: boolean };
export type ChainVerify = { ok: boolean; length: number; valid_count: number; first_break: number|null;
  blocks: { index: number; hash_ok: boolean; sig_ok: boolean; link_ok: boolean; valid: boolean;
            reason: "OK"|"HASH_MISMATCH"|"SIGNATURE_INVALID"|"BROKEN_LINK"|"UNTRUSTED_UPSTREAM" }[] };

export type Link = "SIM"|"REPLAY"|"NO_BRIDGE"|"NO_DATA"|"STREAMING";
export type Frame = { type: "frame"; timestamp_ms: number; mode: State["mode"]; simulated: boolean;
  status: Status; confidence: number|null /*0–100 smoothed*/; similarity: number|null /*cosine*/;
  snr_db: number|null; hr_bpm: number|null; participant_id: string|null; sim_wearer: "A"|"B"|null;
  live_beat: number[]|null /*50 pts, z-scored*/; template_beat: number[]|null /*50 pts*/;
  waveform: number[] /*last 5 s filtered PPG, 50 Hz → 250 pts, scaled to [-1,1]; [] if none*/;
  audit_block: Block|null /*present on the frame that sealed a block, every 5 s*/;
  device_id?: string|null; link?: Link; last_packet_age_ms?: number|null };

export type Hello = { type: "hello"; state: State; chain: Block[]; template_beat: number[]|null };

export type Benchmark = { n_pairs: number; detection_rate: number; mean_precision: number; mean_recall: number;
  median_latency_h: number|null; roc_auc: number; clean_false_alarm_rate: number;
  false_windows_per_band_week: number; threshold: number; method: string };
export type Cohort = { start_local: "2026-11-20T00:00"; hours: number; days: string[] /*14 YYYY-MM-DD*/;
  bands: { band_id: string /*"u01"*/; label: string /*"BAND 01"*/; eligible: boolean;
    cells: string /*336 chars: "0" off-wrist, "1" worn, "2" worn+flagged (no swap)*/;
    scores: (number|null)[] /*336 rolling scores, 2 decimals*/;
    baseline: { resting_hr: number|null; hrv_ms: number|null; resp_rate: number|null;
                worn_hours_w1: number; worn_hours_w2: number } }[];
  threshold: number; benchmark: Benchmark };
export type SwapResult = { band_a: string; band_b: string; hours: number;
  window: { start_index: number; end_index: number /*exclusive*/; start_local: string; end_local: string };
  cells_a: string /*336 chars, same codes; plus "3" = swapped hour not flagged, "4" = swapped & flagged*/;
  scores_a: (number|null)[]; flagged_indices: number[];
  anomaly_windows: { start_index: number; end_index: number }[];
  metrics: { precision: number|null; recall: number|null; detected: boolean; latency_h: number|null;
             swapped_worn_hours: number; false_alarm_hours: number };
  report: { title: string; lines: string[] /*plain-English audit report, 6–10 lines*/ };
  benchmark: Benchmark };

export type Recordings = { files: { name: string; bytes: number; modified_ms: number }[] };
