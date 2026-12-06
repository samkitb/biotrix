# CONTRACTS.md: Wearer Integrity MVP (locked by Lead)

Read this instead of exploring other directories. If a contract change is truly needed, report it to the Lead in your final report. Do not silently diverge.

## 0. Ground rules for every agent
- **Ownership:**
  - `backend/` belongs to backend-agent.
  - `frontend/` belongs to frontend-agent.
  - `tests/` and `MORNING_HANDOFF.md` belong to qa-agent.
  - `ios/`, `CONTRACTS.md`, `docs/` and `pull/` belong to the Lead.
  - Never edit outside your own directory.
- **No git operations.** No commit, push or branch switching, and no GitHub issue comments. Ignore the Issue #1 and push rules in `CLAUDE.md`: the owner said local commits only, done by the Lead.
- **Never read or print `data/tidy/_id_map.json` or anything in `data/raw/`.** They contain participants' real identities. Only read `data/tidy/*.csv`, which is anonymized as `u01`…`u21`.
- **Never print or log secrets from `.env`:** `SENSORBIO_API_KEY` and `SENSORBIO_SDK_KEY`.
- **Python:** use the repo venv `./.venv/bin/python`. It is Python 3.15 and already has fastapi, uvicorn[standard], numpy, scipy, scikit-learn, pandas, cryptography, httpx, pytest and websockets. Don't create another venv.
- **Ports:**
  - 8000 is the backend, run by QA and the Lead.
  - backend-agent self-tests on 8001.
  - 3000 is the frontend. frontend-agent self-tests on 3001.
  - Kill any server you start before you finish.
- **Honesty:**
  - SIM_DEMO data is synthetic, and the UI must label it `SIMULATED`.
  - Cohort metrics come from real per-minute data with artificially spliced swaps. Report the numbers as they come out. Don't tune on the test week.
  - No "FDA compliant" claims. Use "designed for 21 CFR Part 11 / ALCOA+ audit trails".

## 1. Data already pulled (Sensor Bio REST API, Nov 17–Dec 5 2026)
- Location: `data/tidy/`. The folder is gitignored.
- There are 21 anonymized users with data. Call them **bands** in the UI, `u01`…`u21`, ranked by data volume.
- 14 users have 5 or more days of data in both weeks.
- Wear days in the core window (Nov 20–Dec 3):

  | Users | Days |
  |---|---|
  | u01–u06 | 14 |
  | u07, u09, u11, u12, u20 | 12 |
  | u08, u10, u14 | 13 |
  | u13, u15 | 9 |
  | u18 | 8 |
  | u16 | 7 |
  | u17 | 5 |
  | u19, u21 | 3 |

- Timestamps:
  - `time_utc` and `time_local` are ISO strings ending in `+00:00`.
  - `time_local` is already shifted by the user's timezone offset, so parse it with `utc=True`, then `.tz_localize(None)` to get naive **local** time. Most users are at -360 (CST).
  - `timestamp` is epoch ms UTC.
- Empty cells mean missing.

| file | columns | rows | notes |
|---|---|---|---|
| `biometrics.csv` | user,timestamp,tz_offset_mins,state,bpm,spo2,brpm,hrv,resting_bpm,resting_hrv,time_utc,time_local | 69,852 | Snapshot every 1–3 minutes while worn. `bpm` is always present. `hrv` (ms) and `brpm`/`spo2` are present about 40–80% of the time. `resting_*` are mostly empty. |
| `motion.csv` | user,time_utc,time_local,timezone_offset_mins,intensity | 273,329 | Per-minute accelerometer-derived intensity. Heavy-tailed (0…1.4e7), 22% zeros. **Always use `log1p(intensity)`.** |
| `steps.csv` | user,timestamp,steps,distance,total_step_calories,time_utc | 33,508 | Step intervals. No `time_local`: apply that user's biometrics tz offset (-360) if needed. |
| `sleep_nights.csv` | user,date,awake_duration_in_mins,light_sleep_duration_in_mins,deep_sleep_duration_in_mins,total_sleep_duration_in_mins,total_time_in_bed_in_mins,number_of_awakenings,fall_asleep_latency_in_mins,sleep_score,rem_sleep_duration_in_mins | 200 | One row per night per user (20 users). |
| `sleep_stages.csv` | user,date,status,start_time,end_time | 6,163 | `status` is one of `awake`, `light_sleep`, `deep_sleep`, `rem_sleep`. Times are ISO with offset. |
| `daily_scores.csv` | user,date,activity,recovery,sleep,sleep_secs,recovery_stage | 315 | |
| `profiles.csv` | user,gender,age,height_cm,weight_kg,device | 21 | `device` = `kairos_wristband` |

There is no raw PPG or accelerometer waveform in the pulled data. The REST raw stream was empty. Raw PPG comes only live, from the Mobile SDK, via `/ws/ingest`.

## 2. Backend layout (backend-agent)
```
backend/requirements.txt
backend/app/{__init__,config,signal_engine,crypto_chain,sim,replay,cohort_engine,sdk_token,main}.py
backend/tests/test_*.py        # pytest unit tests for the backend's own modules
```
- Run with `cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`.
- CORS: allow all origins.
- `config.py` loads `../.env` itself, with no python-dotenv. `ROOT` = the repo root.
- `BRIDGE_SECRET` comes from env, otherwise it is generated once into `backend/.secrets/bridge_secret` (chmod 600). The Lead adds `backend/.secrets/` and `recordings/` to `.gitignore`.

## 3. REST API (base `http://localhost:8000`)
All bodies are JSON. Errors are `{"detail": str}` with a 4xx status.

| method & path | body | response |
|---|---|---|
| GET `/api/health` | – | `{"ok":true}` |
| GET `/api/state` | – | `State` (below) |
| POST `/api/mode` | `{"mode":"SIM_DEMO"\|"LIVE"\|"REPLAY","file"?:str}` | `State`. `file` is a name inside `recordings/`. Reject `/` and `..`. |
| GET `/api/recordings` | – | `{"files":[{"name":str,"bytes":int,"modified_ms":int}]}` |
| POST `/api/enroll` | `{"participant_id"?:str="PARTICIPANT 01","seconds"?:int=15,"salt"?:str}` | `{"enrolled":true,"participant_id","n_beats":int,"salt_fingerprint":str(16 hex),"template_beat":[50 floats]}`. 409 if fewer than 6 clean beats are available. |
| POST `/api/enroll/clear` | – | `{"enrolled":false}` |
| POST `/api/sim/swap` | `{"wearer"?:"A"\|"B"}` (omit = toggle) | `{"wearer":"A"\|"B"}` |
| POST `/api/sim/motion` | `{"seconds"?:float=4}` | `{"ok":true}`. Forces a motion-artifact burst with low SNR. |
| POST `/api/config` | `{"verify_threshold"?:float,"snr_gate_db"?:float}` | `{"verify_threshold","snr_gate_db"}` |
| GET `/api/chain?limit=50` | – | `{"public_key_hex":str,"length":int,"blocks":[Block]}` (newest last) |
| GET `/api/chain/verify` | – | `ChainVerify` |
| POST `/api/chain/tamper/{block_index}` | `{"field"?:"status"\|"confidence"}` (default `status`) | `{"tampered_index":int,"field":str,"old":any,"new":any}`. 404 for a bad index. |
| POST `/api/chain/reset` | – | `{"length":0}` |
| GET `/api/chain/export` | – | full `{"public_key_hex","blocks":[Block]}` |
| POST `/api/sdk/token` | header `X-Bridge-Secret` | `{"sdk_token":str,"organization_id":str,"expires_in_seconds":int}`. It proxies `POST {SENSORBIO_API_BASE}/sdk/v1/token` with `Authorization: SDKKey <SENSORBIO_SDK_KEY>` and body `{}`. Use **HTTP/2** (httpx `http2=True`). Return 401 for a bad secret and 503 if there is no SDK key. Never log the token. |
| GET `/api/cohort` | – | `Cohort` |
| GET `/api/cohort/benchmark` | – | `Benchmark` |
| POST `/api/cohort/simulate-swap` | `{"band_a"?:str,"band_b"?:str,"start_index"?:int,"hours"?:int=12,"seed"?:int}` | `SwapResult`. Omitted bands mean a random eligible pair. |

```ts
type Status = "ACQUIRING"|"NO_PULSE"|"NOT_ENROLLED"|"MOTION_GATED"|"VERIFIED"|"UNVERIFIED_WEARER";
type State = { mode: "SIM_DEMO"|"LIVE"|"REPLAY"; replay_file: string|null; sim_wearer: "A"|"B";
  enrolled: boolean; participant_id: string|null; verify_threshold: number; snr_gate_db: number;
  chain_length: number; public_key_hex: string; live_clients: number; ingest_connected: boolean };
type Block = { index: number; timestamp_ms: number; device_id: string; participant_id: string|null;
  window_hash: string /*sha256 hex of raw samples*/; n_samples: number; confidence: number|null;
  status: "VERIFIED"|"QUARANTINED"|"GATED"|"UNENROLLED"|"NO_SIGNAL";
  prev_hash: string; block_hash: string; signature: string /*ed25519 hex*/; tampered?: boolean };
type ChainVerify = { ok: boolean; length: number; valid_count: number; first_break: number|null;
  blocks: { index: number; hash_ok: boolean; sig_ok: boolean; link_ok: boolean; valid: boolean;
            reason: "OK"|"HASH_MISMATCH"|"SIGNATURE_INVALID"|"BROKEN_LINK"|"UNTRUSTED_UPSTREAM" }[] };
```

### Chain semantics (exact)
- **Building a block:**
  - `body` = all Block fields except `block_hash`, `signature` and `tampered`.
  - `canonical(x)` = `json.dumps(x, sort_keys=True, separators=(",",":")).encode()`.
  - `block_hash` = `sha256(canonical(body))`.
  - `signature` = `Ed25519.sign(canonical({**body, "block_hash": block_hash}))`.
  - Genesis `prev_hash` is 64 zeros.
  - The keypair is generated at startup and kept in memory only.
- **Status mapping:**

  | Engine status | Block status |
  |---|---|
  | VERIFIED | VERIFIED |
  | UNVERIFIED_WEARER | QUARANTINED |
  | MOTION_GATED | GATED |
  | NOT_ENROLLED | UNENROLLED |
  | ACQUIRING, NO_PULSE | NO_SIGNAL |

- **Tamper** simulates an attacker who edits a field and **recomputes `block_hash`** but can't re-sign:
  - `status` flips QUARANTINED↔VERIFIED, and any other status becomes VERIFIED.
  - `confidence` is set to 99.9.
  - It sets `tampered: true`.
- **Verify, for each block i:**
  - `hash_ok` = the stored hash equals the recomputed hash.
  - `sig_ok` = the signature verifies.
  - `link_ok` = `prev_hash` equals the previous block's stored `block_hash`.
  - The first failing check sets `reason` (HASH_MISMATCH, then SIGNATURE_INVALID, then BROKEN_LINK).
  - Once any block is invalid, every later block whose own checks pass gets `valid:false` and `reason:"UNTRUSTED_UPSTREAM"`. That's the domino effect.
- Keep at most 2000 blocks.

## 4. WebSockets
### `/ws/ingest`: iPhone bridge → backend
- Query `?secret=<BRIDGE_SECRET>` is required unless the client host is 127.0.0.1 or ::1.
- Each text message is one JSON packet or a JSON array of packets.
- Packets are processed only while mode is LIVE.
- Every received packet is appended as one line (plus `"recv_ms"`) to `recordings/session_<epoch_ms>.jsonl`, with a new file each time LIVE starts, **and** to `recordings/latest_session.jsonl`, which is truncated when LIVE starts.

```jsonc
// Packet: canonical form sent by our iOS bridge (SDK ppg stream = (Int64 ts_ms, Float) per sample)
{ "type": "ppg", "device_id": "SB-…", "samples": [[1796400000000, 12345.6], …],  // 5–50 samples per packet
  "snr_db": 17.2, "hr_bpm": 71 }                                                 // snr/hr optional, latest values
// Also accepted (legacy/spec form): uniform channels, timestamp_ms = first sample
{ "device_id": "…", "timestamp_ms": 1796400000000, "sample_rate_hz": 50, "snr_db": 17.2, "hr_bpm": 71,
  "ppg_channels": { "green": [..], "red": [..], "ir": [..] } }   // primary = green, else first non-empty
// Optional scalar-only packets: {"type":"snr","snr_db":..} {"type":"hr","hr_bpm":..}
```

### `/ws/client`: backend → frontend (server push only)
- The first message is `{"type":"hello","state":State,"chain":[last 30 Blocks],"template_beat":[50]|null}`.
- Then one `frame` per second:

```ts
type Frame = { type: "frame"; timestamp_ms: number; mode: State["mode"]; simulated: boolean;
  status: Status; confidence: number|null /*0–100 smoothed*/; similarity: number|null /*cosine*/;
  snr_db: number|null; hr_bpm: number|null; participant_id: string|null; sim_wearer: "A"|"B"|null;
  live_beat: number[]|null /*50 pts, z-scored*/; template_beat: number[]|null /*50 pts*/;
  waveform: number[] /*last 5 s filtered PPG, 50 Hz → 250 pts, scaled to [-1,1]; [] if none*/;
  audit_block: Block|null /*present on the frame that sealed a block, every 5 s*/ };
```
- Other pushes: `{"type":"state","state":State}` after any mode, enroll or config change, and `{"type":"chain_reset"}`.

## 5. Signal engine (exact defaults)
- **Buffer:** the last 10 s of (t_ms, v). Resample onto a uniform 50 Hz grid with `np.interp`, after sorting and de-duplicating timestamps.
- **Filter:** `butter(3,[0.5,8.0],btype="bandpass",fs=50,output="sos")` with `sosfiltfilt`.
- **Polarity:** raw PPG is often inverted. Use whichever of `x` or `-x` has the larger `scipy.stats.skew`.
- **Peaks:** `find_peaks(x, distance=int(0.33*fs), prominence=0.3*np.std(x))`.
- **Beats:**
  - The foot is the argmin between consecutive peaks, and a beat runs foot→foot.
  - Keep beats 0.33–1.6 s long.
  - `np.interp` each to 50 points, then z-score.
  - Drop beats whose Pearson correlation with the window median beat is below 0.5.
- **Analysis:** once per second, over beats whose foot is in the last 5 s.
  - Under 4 s of data → `ACQUIRING`.
  - Fewer than 2 beats → `NO_PULSE`.
  - `snr_db` < `snr_gate_db` (default **10.0**) → `MOTION_GATED`. Don't score, and freeze the EMA.
- **Beat history:** a deque of (foot_t_ms, beat) for the last 30 s, de-duplicated by foot time. Enrollment uses the beats from the last `seconds`.
- **Cancelable template:**
  - `seed = int.from_bytes(sha256(salt).digest()[:8],"big")`.
  - `R = QR(np.random.default_rng(seed).standard_normal((50,50))).Q`.
  - `v` = the mean of the clean enrollment beats, then z-score.
  - **Store only** `v_proj = R@v` and the salt fingerprint (sha256(salt)[:16]). The salt stays in memory for the session.
  - `template_beat` for the UI = `R.T@v_proj`, reconstructed transiently. Document that this works only because the session holds the salt.
- **Calibration at enrollment:**
  - Split the enrollment beats into chunks of 4.
  - Each chunk's mean is z-scored and projected, and you take its cosine with `v_proj`.
  - `mu_g` = the mean of those cosines. `sd_g` = max(std, 0.01).
- **Scoring:**
  - `sim` = cosine(`R@live_mean_beat`, `v_proj`).
  - `z = (mu_g - sim)/sd_g`.
  - `conf = 100/(1+exp(z-4))`.
  - EMA with alpha **0.35**.
  - `VERIFIED` if EMA ≥ `verify_threshold` (default **60**), else `UNVERIFIED_WEARER`.
  - Cosine is preserved by an orthogonal `R`, which is the point. Say so in docstrings.
- **Blocks:** every 5 s, seal a Block.
  - `window_hash` = sha256 of `canonical([[t,round(v,4)] …])` over raw samples in the last 5 s.
  - `device_id` comes from packets (sim: `SIM-BAND-01`).
  - Status and confidence come from the latest frame.
- **SIM_DEMO (`sim.py`):**
  - 50 Hz, packets of 10 samples every 200 ms through the **same** ingest path.
  - Per-beat pulse on phase φ∈[0,1): `a1·exp(-((φ-c1)/w1)²) + a2·exp(-((φ-c2)/w2)²)`.

    | Wearer | HR (bpm) | c1 | w1 | a1 | c2 | w2 | a2 |
    |---|---|---|---|---|---|---|---|
    | A | 68±3 | 0.18 | 0.07 | 1.0 | 0.47 | 0.10 | 0.45 |
    | B | 83±3 | 0.26 | 0.11 | 1.0 | 0.63 | 0.14 | 0.22 |

  - RR jitter ±4%.
  - Respiratory wander 0.25 Hz, amplitude 0.15.
  - White noise σ 0.03.
  - Output = `20000 - 900·pulse`. It is inverted like real raw PPG.
  - SNR is 18±1.5 dB normally. During a motion burst, add noise σ 0.8 and set SNR to 4±1.
  - Also do a random burst with probability 1/60 s.
  - The wearer swap takes effect on the next beat.
  - A must verify (EMA ≥ 85 within 10 s of enrolling) and B must fail (EMA < 30 within 8 s of swapping). Unit-test this.
- **REPLAY (`replay.py`):**
  - Stream a `recordings/*.jsonl` file with the original inter-packet timing.
  - Rebase sample timestamps to now and loop at the end.
  - The default file is `latest_session.jsonl` if it exists, otherwise `sample_sim_session.jsonl`, which the backend generates at startup from SIM (60 s, wearer A) if missing. Its name marks it as simulated.
- Mode switch clears the buffer, EMA and beat history, and keeps the template. The default mode is `SIM_DEMO`.

## 6. Cohort engine (exact method; real data, honest metrics)
- **Grid:** local hours from 2026-11-20 00:00 to 2026-12-04 00:00, which is 336 hours (14 days). Index 0 is Nov 20 00:00.
- **Splits:**
  - Week 1 is days 0–6: baseline fit on days 0–4 and threshold calibration on days 5–6.
  - Week 2 is days 7–13, the test week.
- **Hourly features per band:**
  - From biometrics: `hr_mean`, `hr_p10`, `hrv_med`, `brpm_med`, `spo2_med`, `n_bio`.
  - From motion: `mot = mean(log1p(intensity))`, `n_mot`, `still_frac`.
- **Worn hour:** `n_bio ≥ 1`.
- **Per-band model, fit on baseline days and worn hours only:**
  - Least squares `hr_mean ~ 1 + mot + sin(2πh/24) + cos(2πh/24)` with ridge 1e-3. Do the same for `hr_p10`.
  - Hourly feature vector: `[hr_resid, hr_p10_resid, hrv_med, brpm_med]`.
  - For each feature, take a robust center (median) and scale (1.4826·MAD, floor at 1.0 for HR terms, 3.0 for hrv and 0.5 for brpm).
  - Hour score = `sqrt(mean(clip(z,-8,8)²))` over the available features.
  - Rolling score = centered rolling mean over 5 hours, `min_periods=3`, over worn hours.
- **Threshold:**
  - A **single global** threshold, at the 97.5th percentile of rolling scores on the **calibration days, pooled across bands**.
  - Never use week 2 to pick it.
  - Flagged = rolling score > threshold.
  - Anomaly windows = flagged runs of 3 hours or more, merging gaps of 1 hour or less.
- **Eligible bands:** at least 60 worn hours on baseline days and at least 60 worn hours in week 2.
- **Swap:**
  - Pick a 12-hour start in week 2 where A **and** B are both worn for at least 8 of the 12 hours. With no `start_index`, choose the earliest valid start at or after the seeded random offset.
  - Replace A's hourly raw features (`hr_mean, hr_p10, hrv_med, brpm_med, mot, n_bio, …`) for those hours with B's features from the **same clock hours**. Physically, that's B wearing A's band.
  - Rescore with **A's** model.
- **Per-run metrics, over week-2 worn hours:**
  - hour-level `precision` and `recall`, with recall over the swapped worn hours
  - `detected` (some anomaly window overlaps the swap)
  - `latency_h` (first flagged swap hour minus the swap start, or null)
  - `false_alarm_hours` (flagged hours outside the swap)
- **Benchmark:** run all ordered eligible pairs (A≠B), seed 7. Report:
  - `n_pairs`
  - `detection_rate`
  - `mean_precision` and `mean_recall`
  - `median_latency_h`
  - `roc_auc`: sklearn, comparing swapped-hour rolling scores against clean week-2 worn-hour rolling scores of all bands
  - `clean_false_alarm_rate`: flagged ÷ worn week-2 hours, with no swap
  - `false_windows_per_band_week`
  - the `threshold` value
- Cache the benchmark in `data/cache/cohort_benchmark.json`, keyed by the CSV mtimes. It must compute in under 60 s.

```ts
type Cohort = { start_local: "2026-11-20T00:00"; hours: 336; days: string[] /*14 YYYY-MM-DD*/;
  bands: { band_id: string /*"u01"*/; label: string /*"BAND 01"*/; eligible: boolean;
    cells: string /*336 chars: "0" off-wrist, "1" worn, "2" worn+flagged (no swap)*/;
    scores: (number|null)[] /*336 rolling scores, 2 decimals*/;
    baseline: { resting_hr: number|null; hrv_ms: number|null; resp_rate: number|null;
                worn_hours_w1: number; worn_hours_w2: number } }[];
  threshold: number; benchmark: Benchmark };
type Benchmark = { n_pairs: number; detection_rate: number; mean_precision: number; mean_recall: number;
  median_latency_h: number|null; roc_auc: number; clean_false_alarm_rate: number;
  false_windows_per_band_week: number; threshold: number; method: string };
type SwapResult = { band_a: string; band_b: string; hours: number;
  window: { start_index: number; end_index: number /*exclusive*/; start_local: string; end_local: string };
  cells_a: string /*336 chars, same codes; plus "3" = swapped hour not flagged, "4" = swapped & flagged*/;
  scores_a: (number|null)[]; flagged_indices: number[];
  anomaly_windows: { start_index: number; end_index: number }[];
  metrics: { precision: number|null; recall: number|null; detected: boolean; latency_h: number|null;
             swapped_worn_hours: number; false_alarm_hours: number };
  report: { title: string; lines: string[] /*plain-English audit report, 6–10 lines*/ };
  benchmark: Benchmark };
```

## 7. iOS bridge (Lead): `ios/SensorBioBridge`
- SwiftUI app with `SensorBioSDK` 4.3.1.
- It mints a token through `POST /api/sdk/token`, then `registerUser`, `beginPairing`, and `recordActivity`, which starts the PPG stream.
- It subscribes to `sensorBio.ppg`, `.snr` and `.hr`, batches every 200 ms into the canonical Packet, and sends it to `ws://<mac-lan-ip>:8000/ws/ingest?secret=…`.
