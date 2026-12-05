# Morning Handoff: Wearer Integrity MVP

All work is local on branch `samkit/mvp`. Nothing has been pushed.

## Quick start
```bash
# Terminal 1: backend (from the repo root)
cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# Terminal 2: frontend
cd frontend && npm install && npm run dev        # then open http://localhost:3000
```
- **SIM DEMO works immediately.** No band or phone is needed. The default mode is `SIM_DEMO`, and the UI labels it `SIMULATED`.
- **Port 3000 conflict.** Last night an `ssh` process was already listening on `*:3000` on this Mac, probably a port forward. If `npm run dev` complains, close that tunnel or run `npx next dev -p 3001`.
- **E2E self-check.** Start the backend, then from the repo root run `./.venv/bin/python tests/e2e_check.py`. It takes about 90 s and covers 35 checks. Afterwards it leaves the backend in SIM_DEMO with an empty chain and deletes its own synthetic `QA` recordings.

## Demo script (3 minutes)
> Everything on the Live tab in SIM DEMO is **synthetic PPG** from two simulated wearers, A and B. Say so on stage.

1. **Live tab.** Point at the waveform, HR and SNR. Status shows `NOT_ENROLLED`, and blocks seal every 5 s.
2. **Enroll.** After about 8 s of signal, click Enroll. Status goes to `VERIFIED` with confidence around 98. The cancelable template beat appears.
3. **Swap wearer.** Status goes to `UNVERIFIED_WEARER` in about 4 s, with confidence under 50. The audit blocks turn `QUARANTINED`.
4. **Swap back, then trigger a motion burst.** Status goes to `MOTION_GATED` because SNR drops to about 4 dB. Scoring pauses, and those blocks are `GATED`, not falsely quarantined.
5. **Tamper, then verify.** Tamper with one QUARANTINED block, which flips it to VERIFIED, then click Verify. The tampered block shows `SIGNATURE_INVALID`, the next block shows `BROKEN_LINK`, and every block after that shows `UNTRUSTED_UPSTREAM`. That's the domino effect. Use the line "designed for 21 CFR Part 11 / ALCOA+ audit trails", and never "compliant".
6. **Cohort tab.** Show the 21-band × 336-hour heatmap from real data. Click **Simulate swap**. It splices another band's real hours into band A, and the flagged hours and the plain-English **audit report** appear.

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
