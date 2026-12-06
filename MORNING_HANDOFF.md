# Morning Handoff: Wearer Integrity MVP

All work is local on branch `samkit/mvp`. Nothing has been pushed.

## Update (Dec 5): Command Center revamp + imposter bug fix

**Imposter bug, root cause.**
- In SIM_DEMO, enrollment captured whichever wearer was streaming. Enrolling while the sim was on B made B the template, so B "verified" at cosine 1.000.
- **Fix:** SIM enrollment always switches the sim to A and builds the template from a clean 20 s capture of A (`_sim_enroll` in `backend/app/main.py`).

**Signal changes.**
- **Morphologies:** A and B now have genuinely distinct pulse shapes (`backend/app/sim.py`). A has a fast upstroke, a deep early dicrotic notch and a strong reflected wave. B has a slow upstroke, a late shallow notch and a long run-off. The raw shape cosine is under 0.8.
- **Scoring:** Match confidence is now `98 × (cos / enrolled_self_cos)^1.6` with EMA 0.5 (`backend/app/signal_engine.py`).
  - A scores about 98 (`VERIFIED`).
  - B scores about 35–46 (`UNVERIFIED_WEARER`, shown as QUARANTINED), with cos about 0.52–0.56. It drops within about 4 s.
  - Motion bursts give SNR about 4 dB, so the status is `MOTION_GATED`.
- **Random motion bursts are now OFF in the sim.** Motion only comes from the Motion Burst button, so the stage swap can't be masked.

**Tests.**
- `cd backend && ../.venv/bin/python -m pytest -q` gives **31 passed**. New tests:
  - A is VERIFIED at 88–98 and B is QUARANTINED at 25–55, across 5 seeds.
  - The morphology-distinctness test.
  - Enrolling while B streams still locks A.
- `tests/e2e_check.py`: 35/35. `npm run build` and `npm run lint` are clean.

**UI.** It's now a single zero-scroll 16:9 screen (`frontend/src/components/command/`).
- **Header:** 4 KPIs (study integrity, protected trial value at $120k/participant, active exceptions, signed blocks) plus all demo controls.
- **Left:** the 20-participant Cohort Grid, with Population Table and 14-Day Heatmap toggles.
  - SUBJ-NN maps to the real anonymised band NN. SUBJ-01 also carries the live stream.
- **Right, top to bottom:**
  - The Pulse Ghost, with divergence shading that flares crimson.
  - A triage card with QUARANTINED (AUTO), a demo SMS button (toast plus activity log only, nothing is sent), and EXPORT 21 CFR PART 11 AUDIT (downloads a JSON of the signed chain, public key, verification result and anomaly report).
  - The hash chain with Tamper and Verify.

**Cohort swap.**
- "Simulate 14d Cohort Swap" splices a **24 h** window of one real band into another.
- It retries up to 6 random pairs to show one the model catches. 24 h windows were caught 5 of 8 times in my spot check; 12 h windows only 1 of 8.
- If none is caught, the card honestly reads **SWAP INJECTED · MISSED**.
- The toast quotes the real benchmark (49% detection over 108 pairs).

## Quick start
```bash
# Terminal 1: backend (from the repo root)
cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# Terminal 2: frontend. Use the production build; the Turbopack dev server hung on first request on this Mac.
cd frontend && npm install && npm run build && npm run start -- -p 3002   # open http://localhost:3002
```
- **SIM DEMO works immediately.** No band or phone is needed.
- **Port 3000** is held by an `ssh` forward on this Mac, so use 3002.
- **E2E self-check:** `./.venv/bin/python tests/e2e_check.py` takes about 90 s and covers 35 checks.

## Demo script (3 minutes, one screen)
> SIM DEMO is **synthetic PPG**. The cohort is **real** 14-day Sensor Bio API data. Say both on stage. Frame it as exploratory research data integrity and wearer attribution, and never as a diagnosis.

1. **Open.** Point at the KPI strip, then at the 20-card grid of real participants: wear %, RHR/HRV, 14-day wear sparkline, and the ON TRACK / AT RISK tiers.
2. **Enroll SUBJ-01.** The Pulse Ghost locks the template. VERIFIED at about 98%, and the calm cyan "auto-signing" bar shows.
3. **Trigger Band Swap.** Within about 4 s, SUBJ-01 pulses crimson WEARER MISMATCH in the grid. Confidence is about 40% and cosine about 0.53. The triage card slides in, the exceptions KPI goes to 1, and $120k shows AT RISK. Click **Dispatch Participant SMS** (demo only, nothing is sent), then **Export 21 CFR Part 11 Audit**.
4. **Restore SUBJ-01**, then **Motion Burst**. The status goes amber MOTION GATED, so verification pauses rather than raising a false alarm.
5. **Tamper Block**, then **Verify Chain** for the crimson domino.
6. **Simulate 14d Cohort Swap.** Two real participants get SWAP DETECTED badges, and the inspector shows the anomaly score timeline plus the forensic report. Optionally flip to the Population Table (risk-sorted) or the 14-Day Heatmap.

## Verification summary (QA run, 2026-12-05 ~02:50)
| Check | Result | Evidence |
|---|---|---|
| Backend pytest | PASS | 23 passed |
| E2E `tests/e2e_check.py` (2 full runs) | PASS | 35/35 both runs, exit 0 |
| Health, state, ws hello, ≥1 frame/s, `simulated=true` | PASS | max frame gap 1041 ms |
| Enroll → VERIFIED, conf ≥ 85 within 10 s | PASS | 0.3 s, conf 98.1 |
| Swap → UNVERIFIED_WEARER within 10 s | PASS | 4.0 s, conf 40.9 |
| Swap back → VERIFIED, then motion → MOTION_GATED | PASS | SNR 3.9 dB |
| Audit blocks about every 5 s, all Block fields present | PASS | gaps of 5118 to 5132 ms |
| Chain verify ok, then tamper → domino, then reset | PASS | SIG_INVALID@2, BROKEN_LINK@3, UNTRUSTED_UPSTREAM@4 |
| `/api/cohort` and `/api/cohort/simulate-swap` shape and metrics | PASS | 21 bands, 11 eligible |
| REPLAY `sample_sim_session.jsonl` → frames, then back to SIM | PASS | path traversal rejected with 400 |
| LIVE + local `/ws/ingest`, 20 s of synthetic 50 Hz packets | PASS | ACQUIRING → VERIFIED, 100/100 lines recorded |
| `/api/sdk/token` with no or wrong secret → 401 | PASS | the real token call was **not** repeated |
| Frontend `npm run build` | PASS | exit 0 |
| Frontend `npm run lint` | PASS | exit 0 |
| Frontend `next start`, GET `/` → 200 | PASS | served on :3002 because :3000 was taken by ssh |
| iOS `xcodebuild` (Simulator and generic device, unsigned) | PASS (per Lead) | not run by QA; untested with a real band |

## Real cohort numbers (from the e2e run, matching the backend author's report)
| n_pairs | detection_rate | mean_precision | mean_recall | median_latency_h | roc_auc | clean_false_alarm_rate | false_windows/band-week | threshold |
|---|---|---|---|---|---|---|---|---|
| 108 | 0.49 | 0.28 | 0.32 | 1.0 | 0.74 | 0.087 | 2.09 | 2.38 |

**What this means.** For each ordered pair of eligible bands, we replaced 12 real hours of band A's week-2 data with band B's real data from the same clock hours, which is what it would look like if someone else wore A's band. We then scored those hours with A's own baseline model. The swap was detected about half the time (49%). When it was detected, it was flagged roughly 1 hour in. Swapped hours rank above clean hours with an AUC of 0.74. Clean hours are falsely flagged about 9% of the time, which works out to about 2 false anomaly windows per band per week. Only 11 of the 21 bands are eligible under the 60-worn-hour baseline rule, which gives 108 pairs. That is fewer than the 110 possible ordered pairs, probably because a couple of pairs have no valid overlap window, but QA did not confirm this. These numbers come from **per-minute summary data** (HR, HRV, respiration and motion intensity), not raw PPG. They are an honest, modest baseline for passive re-identification. They are not evidence for the beat-morphology verifier shown on the Live tab, which so far has been validated only on synthetic signals.

## What I need from you this morning (in priority order)
1. **Run the iPhone bridge.**
   - Open `ios/SensorBioBridge/SensorBioBridge.xcodeproj` in Xcode.
   - Under Signing & Capabilities, select your **Personal Team** (your Apple ID).
   - Plug in the iPhone and click Run.
   - In the app, enter the backend URL `http://<Mac LAN IP>:8000` (get the IP with `ipconfig getifaddr en0`) and the bridge secret (`cat backend/.secrets/bridge_secret`).
   - Tap **Test connection**, then **Sign in**, then **Pair band**, and press the band's button to confirm.
   - In the web app, switch to **LIVE SDK**, then tap **Start streaming**.
   - Pairing the band to WaveBridge may disconnect it from the official Sensor Bio app.
   - The PPG stream only runs during the SDK recording that the app starts.
2. **Check the stream quality.** In the app, look at the **Timestamps** row (device ms vs phone clock) and the PPG samples/s. Tell the Lead if it shows phone clock, or fewer than 25 samples/s.
3. **Record and tune.**
   - Record 60 s of real PPG per teammate. LIVE mode records to `recordings/session_*.jsonl`.
   - Replay each one with `POST /api/mode {"mode":"REPLAY","file":"session_….jsonl"}`.
   - Tune `verify_threshold` (default 60) and `snr_gate_db` (default 10) with `POST /api/config`.
4. **Decide SIM or LIVE for the stage demo.** Keep SIM as the fallback either way.
5. **Keep `recordings/` and `data/` gitignored.** They hold participant biometrics, so keep it that way.

## Assumptions & deviations
- **Backend (from its author):**
  - The beat foot uses tangent intersection instead of argmin.
  - The status order is ACQUIRING → SNR gate → NO_PULSE.
  - The SNR gate uses the minimum SNR over the last 3 s.
  - `frame.timestamp_ms` is wall clock.
- **Frontend:**
  - Tampered-block marking is tracked client-side.
  - The chain panel shows the last 40 blocks.
- **Environment:**
  - The venv runs Python 3.15, not 3.11.
  - SensorBioSDK is 4.3.1, not 4.0.0.
- **Live signal:**
  - Live PPG is a single channel.
  - There is no live accelerometer, so motion gating uses SNR only.
  - `/ws/ingest` needs the bridge secret from any client that isn't on localhost.
- **QA observation:** for the first frames after a mode switch, while there is less than about 5 s of buffer, `waveform` can have 249 points instead of 250. It is always 250 after that. This is harmless.

## Known gaps / risks
- **iOS:** not tested with the real band. Pairing, the token path on the device, and the PPG rate and timestamps are all unverified.
- **LIVE ingest:** tested only with synthetic canonical packets from localhost. The secret-over-LAN path was not exercised.
- **REPLAY labeling:** REPLAY labels a file `simulated` only if its name contains "sim". The default replay is `latest_session.jsonl`, which is whatever LIVE last recorded. The e2e script deletes its own QA recordings so they won't be replayed as "real".
- **Cohort detection is modest:** about 49% detection and about 9% clean false-alarm hours. Present it as a baseline, not a product claim.
- **Ed25519 key:** it is ephemeral and regenerated on every backend run, so exported chains from earlier runs won't verify against a new key.
- **Cancelable template:** the template beat shown in the UI is reconstructed with the in-memory salt. After a restart, that reconstruction is gone by design.
- **Git:** nothing is pushed. All commits are local on branch `samkit/mvp`.
