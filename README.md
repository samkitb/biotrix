# Wearer Integrity · Sensor Bio

**Is the person wearing the band the person who enrolled?** Wearer Integrity answers that continuously and passively from the band's own PPG signal. It signs every verdict into a tamper-evident Ed25519 audit chain.

Built for **Hack the Waveform** (SHP × Sensor Bio, Austin, Dec 2026).

---

## The goal

Decentralised clinical trials and remote research studies increasingly rely on wearables. They all share a blind spot: **the data is attributed to a participant, but nothing proves that participant was wearing the band.**

- A band handed to a partner, a roommate, or a "healthier" stand-in corrupts the dataset silently.
- At a Phase 3 cost of roughly **$120k per participant**, one quietly swapped band can invalidate a very expensive record.
- Regulators expect **21 CFR Part 11**-style audit trails for electronic records, but wearables give you no proof of who generated the data.

Wearer Integrity closes that gap with three ideas:

1. **Your pulse shape is a signature.** Every person's PPG beat has a characteristic morphology: systolic upstroke, dicrotic notch, diastolic reflected wave. We enrol it once and compare every live beat against it.
2. **Never store raw biometrics.** The enrolled template is stored only as a *cancelable* projection: a random orthogonal rotation that preserves similarity. It can be revoked and re-issued like a password.
3. **Make every verdict provable.** Every 5 s window is signed with Ed25519 and hash-linked to the previous block, so any after-the-fact edit is detectable.

> Scope: exploratory research **data integrity and wearer attribution**. This is **not** a medical device and makes no diagnosis.

---

## What it does

### Tab 1 · Live Wearer Auth (the stage demo)
- **Pulse Ghost**: the enrolled template is drawn as a soft "ghost". The live beat is overlaid on it, and the area between them shows morphology divergence.
- **Status banner**: shows `VERIFIED` (emerald), `IMPOSTER DETECTED` (red) or `MOTION GATED` (amber). Next to it are the live match confidence, cosine similarity, signal quality (SNR) and heart rate.
- **Actions**:
  - **Enroll Wearer** locks a template.
  - **Pulse Art** creates a shareable Pulse ID card.
  - **Trigger Swap** hands the band to a different simulated wearer.
  - **Motion Burst** injects motion artefact; verification pauses instead of raising a false alarm.
- **Audit chain strip**: shows the newest 3 signed blocks, with **Tamper Block**, then **Verify Chain**, to watch the break cascade.
  - The tampered block fails its signature.
  - The next block shows a broken link.
  - Everything after that becomes untrusted.

### Tab 2 · 20-Band Study (scale)
- **Real 14-day Sensor Bio data** from 21 anonymised bands. SUBJ-01…20 map to bands 01…20.
- **KPIs**: study integrity (% attributable worn hours), protected trial value, active exceptions, signed blocks.
- **Cohort grid, table and 14-day heatmap**. Each participant is *On Track*, *At Risk* or *Quarantined*, with a one-line reason such as "38h flagged" or "Low wear".
- **Participant inspector**: wear time, resting HR, HRV, integrity, and the hourly attribution-anomaly score over 336 h.
- **Issue resolution**:
  - Quarantine alerts, plus *Review / Flag* for At Risk hours.
  - Demo-only participant SMS. Nothing is sent.
  - **21 CFR Part 11 audit export**: a JSON file with the signed blocks, the public key, the chain verification result and an anomaly report.
- **Simulate 14-day swap**: splices 24 h of one real band into another participant's record, then shows whether the cohort model catches it.

### Pulse ID card
A 1080×1350 social-ready PNG of the wearer's own heartbeat, rendered entirely in the browser. It shows:
- The systolic peak and dicrotic notch landmarks.
- Systolic rise time and notch depth.
- The Ed25519 seal.

---

## How it works

```
Sensor Bio band ──BLE──▶ iOS bridge (SDK) ──/ws/ingest──▶ FastAPI backend ──/ws/client──▶ Next.js UI
                                                    │
                     simulator / replay (demo) ─────┘
```

**Live verification** (`backend/app/signal_engine.py`)
1. Band-pass filter the raw PPG at 0.5–8 Hz (Butterworth).
2. Slice beats foot-to-foot, resample each to 50 points and z-score them. A signal-quality gate (SNR ≥ 10 dB) rejects motion.
3. **Enrol**: average about 10 s of clean beats, then store only `R · template`, where `R` is a salted random orthogonal 50×50 matrix (the cancelable template).
4. **Verify**: compute the cosine between the live beat and the template in the projected space; the rotation preserves cosine.
   - Confidence = `98 · min(cos / enrolled_self_cos, 1)^1.6`, smoothed with an EMA.
   - At or above 60% the status is `VERIFIED`. Below it the status is `UNVERIFIED_WEARER` and the windows are signed *Quarantined*.

**Audit chain** (`backend/app/crypto_chain.py`)
- Every 5 s a block is sealed. It holds the SHA-256 of the raw window, the status, the confidence and `prev_hash`.
- The block is Ed25519-signed over its canonical JSON.
- Verification re-hashes each block, re-checks each signature and walks every link.

**Cohort model** (`backend/app/cohort_engine.py`)
- **Model:** a per-band model of heart rate against motion and circadian rhythm, fitted on days 1–5. A robust z-score of the HR residuals, HRV and respiration is rolled over 5 h and thresholded using days 6–7.
- **Benchmark:** artificial swaps spliced into week 2 of real data, across 108 pairs.
  - Detection 49%, ROC AUC 0.74, median detection latency 1 h.
  - The clean-hour false-alarm rate is about 9%.
  - It is a slow, population-level screen. The live PPG check is the fast, per-beat one.

---

## Quick start

```bash
# 1. Backend (Python venv at repo root)
cd backend && caffeinate -i ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

```bash
# 2. Frontend (production build)
cd frontend && npm install && npm run build && npm run start -- -p 3002
```

Open **http://localhost:3002**.
- Simulation mode works immediately, with no band or phone. In Simulation mode SUBJ-01 is enrolled automatically.
- **LIVE SDK** mode takes real PPG from the iOS bridge app (`ios/SensorBioBridge`).
- **Replay** mode plays back a recording.

> Tip (macOS): run the backend from a visible terminal (`caffeinate -i`). A backgrounded Python process can be throttled by App Nap, which shows up as "No signal" blocks.

For the data pull scripts (`pull/`), copy `.env.example` to `.env` and add your own Sensor Bio keys. `.env`, `data/` and `recordings/` are gitignored.

## Tests

```bash
cd backend && ../.venv/bin/python -m pytest -q        # 31 tests: signal, chain, cohort, API
```
```bash
./.venv/bin/python tests/e2e_check.py                 # end-to-end check against a running backend
```
```bash
cd frontend && npm run lint && npm run build
```

The signal tests check, across 5 seeds:
- The enrolled wearer stays at **88–98% VERIFIED**.
- A swapped-in wearer drops to **25–55% QUARANTINED** within about 8 s.
- Motion is gated.

## 3-minute demo script
1. **Live Wearer Auth.** The banner shows VERIFIED at about 98%; the ghost and the live beat overlap.
2. **Trigger Swap.** Within about 4 s the banner reads IMPOSTER DETECTED at about 40%, the divergence fills red and new blocks seal as *Quarantined*.
3. **Restore Wearer**, then **Motion Burst**. The banner turns amber MOTION GATED, so verification pauses instead of raising a false alarm.
4. **Tamper Block**, then **Verify Chain**, for the red cascade.
5. **Pulse Art.** Type a name and download the card.
6. **20-Band Study.** Show the KPIs, then click an At Risk card to explain the reason, then **Simulate 14-day swap**. The swap is detected, quarantined, and can be exported as an audit record.

Say on stage: the live signal in Simulation mode is **synthetic PPG**; the cohort is **real Sensor Bio data**.

## Repository layout

| Path | What |
|---|---|
| `backend/app/` | FastAPI app: signal engine, simulator, replay, Ed25519 chain, cohort model, SDK token |
| `backend/tests/` | pytest suite |
| `frontend/src/components/command/` | Command center: tabs, live auth view, cohort panel, inspector, Pulse ID modal |
| `frontend/src/components/live/` | Pulse Ghost canvas, audit chain strip |
| `frontend/src/lib/` | API client, types, study/KPI logic, Pulse ID renderer, colour tokens |
| `ios/SensorBioBridge/` | iOS app that streams band PPG to `/ws/ingest` |
| `pull/` | Sensor Bio API data pull + flatten scripts |
| `tests/e2e_check.py` | End-to-end self-check |
| `CONTRACTS.md` | API / WebSocket contracts |
| `MORNING_HANDOFF.md` | Detailed build log and handoff notes |

## Changelog

- **Data pull**: Sensor Bio API pull with fixed paging and a 6 h window; motion pull and flattening into anonymised hourly tables (u01–u21).
- **MVP**: FastAPI backend, live PPG verification, cancelable templates, Ed25519 chain, cohort model on real data, iOS SDK bridge, end-to-end QA.
- **Imposter fix**:
  - In simulation, enrolling while the second wearer streamed made that wearer the template. Enrolment now always locks the intended wearer.
  - The two wearers now have distinct pulse shapes.
  - Confidence now uses a calibrated power mapping.
- **Command center**: Clinical Light theme, a two-tab layout (Live Wearer Auth / 20-Band Study), At Risk review workflow, honest cohort-swap labelling, the Pulse ID card, and the compact audit chain strip.

## Privacy & data handling
- No raw biometrics are stored. Templates exist only as revocable random projections.
- Participant identities never leave the machine. Cohort data is anonymised (u01–u21), and the raw pulls and ID map are gitignored.
- The SMS action is a UI demo only and sends no messages.

## Original pitch & ideas

The team's original hackathon pitch and brainstorm, kept from `main`.

### The problem

Sensor Bio is a B2B company selling to clinical trials, pharma, and platforms like Noom. Right now, their dashboard only tells customers if a band is on a wrist, not if it is on the right wrist. In at-home drug trials, if a patient hands their band to a roommate, the FDA can throw out the data. In wellness programs, people game insurance rewards by swapping bands.

### The idea

We build a passive wearer-verification and chain-of-custody layer for Sensor Bio.

Offline (20-Band API): We use the 2-week summaries from all 20 hackathon bands to build user baselines and detect band-swaps across a trial cohort.

Live (Mobile SDK): We stream live raw PPG and signal quality (SNR) from our band to verify the wearer's pulse signature in real time and log every verified window to a tamper-evident audit trail.

### Why it wins

Built for the judges: It solves a real enterprise problem for Sensor Bio's actual buyers and uses their raw PPG stream, which is their main advantage over Apple Watch and Oura.

Stands out: Half the room is going to build an AI sleep or wellness coach. This is a clean B2B infrastructure play that hits Creativity (35 pts) and SDK/Biometric Data (25 pts).

The Live Demo: One of us wears the band on stage while the dashboard shows a live pulse waveform, a green "Verified" badge, and a signed audit log. Then we hand the band to a teammate or a judge, and the room watches the confidence score drop and flag an "Unauthorized Wearer" in real time.

### Brainstorm

- text message feature giving you nightly or morning recap
- vibrate notifications for message or email
- control other devices with wearable?? check data that tracks muscle or movement
- gamify it maybe like spotify wrapper or something
- INVRTL
- extract biometrics from waveform ppgs some sort of authentication thing
