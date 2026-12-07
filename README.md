<div align="center">

# Biotrix

### Continuous wearer identity and a cryptographic chain of custody for Sensor Bio V2

**Is the person wearing the band the person who enrolled?**<br>
Biotrix answers that on every heartbeat, from the band's own raw PPG signal, and signs every verdict into a tamper-evident audit chain.

🥈 **2nd place · Hack the Waveform** (SHP × Sensor Bio, Austin, Dec 2026)

<a href="https://raw.githubusercontent.com/samkitb/sensorbio-hackathon/main/docs/media/biotrix_reveal.mp4">
  <img src="docs/media/biotrix_reveal_poster.png" alt="Watch the 61-second Biotrix reveal video" width="720">
</a>

**[▶ Open the 61 s reveal video (mp4)](https://raw.githubusercontent.com/samkitb/sensorbio-hackathon/main/docs/media/biotrix_reveal.mp4)** · [Quick start](#quick-start) · [How it works](#how-it-works) · [Live demo script](#3-minute-demo-script)

</div>

---

## The problem

Remote studies and decentralized clinical trials rely on wearables. They all share one blind spot: **the data is attributed to a participant, but nothing proves that participant was the one wearing the band.**

- Pair a band once and any wrist produces valid-looking heart rate, with no alert.
- Hand the band to a partner or a roommate and the dataset is silently corrupted.
- Regulated studies (FDA 21 CFR Part 11, ALCOA+) need data that is **attributable** to a person. Today a band can tell you it is on *a* wrist, not on the *right* wrist.

Biotrix is built to fill that gap as a drop-in layer for Sensor Bio's SDK and API. This repository contains the working reference client, the verification backend and the iOS bridge.

> **Scope:** exploratory research on data integrity and wearer attribution. Biotrix is **not a medical device**, has no FDA clearance, and makes no diagnosis.

## See it work

A different person puts on the band. Within seconds the pulse shape stops matching, the banner turns red, and new records are signed as *Quarantined*:

<p align="center"><img src="docs/media/biotrix_swap.gif" alt="Band hand-off: confidence drops and the wearer is flagged" width="720"></p>

| Live Wearer Auth: verified | Live Wearer Auth: after a swap |
|---|---|
| <img src="docs/screenshots/biotrix_live_verified.png" alt="Verified wearer at 98%"> | <img src="docs/screenshots/biotrix_live_swap.png" alt="Different wearer detected at 37%"> |

<p align="center"><img src="docs/screenshots/biotrix_study.png" alt="20-Band Study view: cohort adherence, integrity and issue resolution" width="900"></p>

## Three ideas

1. **Your pulse shape is a signature.** Every beat has a characteristic morphology: systolic upstroke, dicrotic notch, diastolic reflected wave. We enroll it once and compare every live beat against it.
2. **Never store raw biometrics.** The enrolled template is kept only as a *cancelable* projection (a salted random orthogonal rotation that preserves similarity). It can be revoked and re-issued like a password.
3. **Make every verdict provable.** Every 5 s window is signed with Ed25519 and hash-linked to the previous block, so any after-the-fact edit is detectable.

## What's in the app

The web app is a **reference client**: it shows what a Sensor Bio customer gets when they read Biotrix's verification fields from the API they already use. It is not meant to be a standalone product.

### Live Wearer Auth

- **Pulse Ghost.** The enrolled template is a soft ghost. The live beat is drawn over it and the area between them shows how much the shape diverges.
- **Status banner.** `Verified`, `Different wearer detected`, `Re-checking wearer` or `Motion gated`, with live confidence, signal quality (SNR) and heart rate.
- **Band status.** Shows each link in the chain: iPhone bridge, band ID, on wrist, who is wearing it. A failing step explains what to do next.
- **Why this verdict.** Shape match, signal quality, motion and plausible heart rate, each with its own pass or fail.
- **Real-time alerts.** Band connects or disconnects, comes off the wrist, someone else puts it on, the owner is confirmed again.
- **Flagged time.** How long the pulse did not match the enrolled wearer, as totals and an episode list, with a CSV export for study exclusion logs.
- **Baseline check-in.** Compares the confirmed wearer's heart rate with their own baseline and prompts a human to check in. It is a prompt, not a diagnosis.
- **Audit trail.** Searchable, filterable list of signed blocks, with **Tamper (demo)** and **Verify chain** to watch a break cascade.
- **Pulse Art.** A shareable 1080×1350 card of the wearer's own heartbeat, rendered in the browser.

### 20-Band Study

- Real 14-day data from 21 anonymised Sensor Bio bands (SUBJ-01 to 20).
- Study health score, attributable worn hours, wear time, data coverage, open issues, trial value protected.
- Daily adherence grid, cards and an hourly heatmap, with a participant inspector (wear time, resting HR, HRV, integrity, anomaly score over 336 h).
- Issue resolution with an exportable **21 CFR Part 11-style audit record**: signed blocks, public key, chain verification and anomaly report.
- **Simulate 14-day swap** splices 24 h of one real band into another participant's record and shows whether the cohort model catches it.

## How it works

```mermaid
flowchart LR
  B[Sensor Bio V2 band] -- BLE --> I[iOS bridge · Sensor Bio SDK]
  I -- "/ws/ingest" --> API[FastAPI backend]
  S[Simulator / replay] --> API
  API -- "/ws/client" --> UI[Next.js reference client]
  API --> C[(Ed25519 audit chain)]
```

**Live verification** ([`backend/app/signal_engine.py`](backend/app/signal_engine.py))
1. Band-pass filter the raw PPG at 0.5–8 Hz.
2. Slice beats foot to foot, resample each to 50 points and z-score them. A signal-quality gate (SNR ≥ 10 dB) rejects motion and loose contact.
3. **Enroll:** average about 30 s of clean beats and store only `R · template`, where `R` is a salted random orthogonal 50×50 matrix.
4. **Verify:** compute the cosine between the live beat and the template in the projected space (the rotation preserves cosine). Confidence is mapped from that cosine against an explicit cutoff, `MATCH_COS` (default `0.985`), which equals exactly the 60% verify threshold.
5. **Handoffs:** after any pause (motion, off wrist, a gap in samples) only beats from after the pause are compared, so a new wearer is judged fresh instead of inheriting the last wearer's score.

**Audit chain** ([`backend/app/crypto_chain.py`](backend/app/crypto_chain.py))
- Every 5 s a block is sealed with the SHA-256 of the raw window, status, confidence and `prev_hash`, then Ed25519-signed over its canonical JSON.
- Verification re-hashes each block, re-checks each signature and walks every link.

**Cohort model** ([`backend/app/cohort_engine.py`](backend/app/cohort_engine.py))
- A per-band model of heart rate against motion and circadian rhythm, fitted on days 1–5, with a robust z-score of residuals, HRV and respiration rolled over 5 h.
- On 108 artificial swaps spliced into week 2 of real data: 49% detection, ROC AUC 0.74, median latency 1 h, about 9% clean-hour false alarms. It is a slow, population-level screen. The per-beat PPG check is the fast one.

### Integration shape

For a Sensor Bio client, Biotrix adds three fields to the payload they already read:

```jsonc
{
  "device_id": "SB-V2-0142",
  "heart_rate": 68,
  "hrv_ms": 54,
  "biotrix": {                       // the +3 fields
    "wearer_verified": true,
    "confidence": 0.96,
    "ed25519_chain_hash": "0x9f3a…e41b"
  }
}
```

Full API and WebSocket contracts are in [`CONTRACTS.md`](CONTRACTS.md).

## Quick start

You need Python 3.11+ and Node 20+. Simulation mode needs no band, phone or API keys.

```bash
# 1. Backend
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

```bash
# 2. Frontend (in a second terminal)
cd frontend && npm install && npm run build && npm run start -- -p 3002
```

Open **http://localhost:3002**.

| Mode | What it uses |
|---|---|
| **Simulation** | Synthetic PPG. Works immediately, SUBJ-01 is auto-enrolled. |
| **Live SDK** | Real PPG from the iOS bridge app in [`ios/SensorBioBridge`](ios/SensorBioBridge). |
| **Replay** | Plays back a recording. |

> On macOS, run the backend from a visible terminal, ideally with `caffeinate -i`. A backgrounded Python process can be throttled by App Nap and show up as "No signal" blocks.

### Live band (iOS bridge)

1. Open `ios/SensorBioBridge` in Xcode and run it on an iPhone (iOS 18+). It uses the Sensor Bio iOS SDK.
2. Put the phone and your computer on the same network. In the app, enter `http://<your-computer-ip>:8000` and the bridge secret.
3. The bridge secret is generated on first backend start in `backend/.secrets/bridge_secret` (gitignored). You can also set `BRIDGE_SECRET`.
4. Tap **Pair band**, then switch the web app to **Live SDK** and enroll the wearer.

### Configuration

Copy `.env.example` to `.env` (gitignored) and fill in only what you need:

| Variable | Used for |
|---|---|
| `SENSORBIO_API_KEY` | The data pull scripts in `pull/`. |
| `SENSORBIO_SDK_KEY` | Live SDK mode (token issued to the iOS bridge). |
| `BRIDGE_SECRET` | Shared secret for the bridge. Auto-generated if unset. |
| `MATCH_COS` | Identity cutoff. Tune it with `backend/tools/eval_identity.py`. |

`data/`, `recordings/` and `backend/.secrets/` are gitignored. **Never commit API keys or raw participant data.**

## Tests

```bash
cd backend && ../.venv/bin/python -m pytest -q      # signal, chain, cohort and API tests
```
```bash
./.venv/bin/python tests/e2e_check.py               # end-to-end check against a running backend
```
```bash
cd frontend && npm run lint && npm run build
```

`backend/tools/eval_identity.py` measures false accepts and false rejects on a synthetic cohort or on a live recording, and suggests a `MATCH_COS` for your setup.

## 3-minute demo script

1. **Live Wearer Auth.** Verified at about 98%, ghost and live beat overlap.
2. **Simulate swap.** Within seconds the banner turns red, the divergence fills in and new blocks seal as *Quarantined*.
3. **Restore wearer**, then **Simulate motion.** The banner goes amber and verification pauses instead of raising a false alarm.
4. **Tamper (demo)**, then **Verify chain.** Watch the break cascade.
5. **Pulse Art.** Type a name and download the card.
6. **20-Band Study.** Show the KPIs, open an issue, then **Simulate 14-day swap**.

The live signal in Simulation mode is **synthetic PPG**. The cohort is **real Sensor Bio data**.

## Known limitations

We would rather you hear these from us.

- **Look-alike wearers.** Real wrist beats from different people are very similar once normalised. On a synthetic look-alike cohort the strict cutoff still accepts about 40% of other people while wrongly flagging the owner 7–11% of the time. Tune `MATCH_COS` per deployment and treat Biotrix as a strong signal for audit review, not a verdict.
- **The cohort model is slow and modest.** 49% detection at AUC 0.74 on artificial swaps. It is a screen, not proof.
- **Heart rate only for the baseline check-in.** Frames do not carry RR intervals or HRV yet, and the demo timings are short constants.
- **Handoff time.** A real handoff passes through motion or an off-wrist gap, so red typically arrives around 10 s after the band changes wrists. The instant simulated swap is faster because it has no pause.
- **Tested on a small number of real wearers.** Live results beyond the simulator are early.

## Repository layout

| Path | What |
|---|---|
| `backend/app/` | FastAPI app: signal engine, simulator, replay, Ed25519 chain, cohort model, SDK token |
| `backend/tools/` | Identity evaluation and tuning (`eval_identity.py`) |
| `backend/tests/` | pytest suite |
| `frontend/src/components/` | Reference client: command center, live views, cohort panel, inspector |
| `frontend/src/lib/` | API client, types, study and KPI logic, Pulse Art renderer |
| `ios/SensorBioBridge/` | iOS app that streams band PPG to `/ws/ingest` |
| `pull/` | Sensor Bio API data pull and flatten scripts |
| `tests/e2e_check.py` | End-to-end self-check |
| `docs/` | Screenshots, reveal video and the [original hackathon pitch notes](docs/ORIGINAL_PITCH.md) |
| `CONTRACTS.md` | API and WebSocket contracts |

## Privacy and data handling

- No raw biometrics are stored. Templates exist only as revocable random projections.
- Cohort data is anonymised (u01 to u21). Raw pulls and the ID map are gitignored and never leave the machine.
- The SMS action in the study view is a UI demo and sends no messages.

## Acknowledgements

Built at **Hack the Waveform** with data and hardware from [Sensor Bio](https://sensorbio.com). Second place.
