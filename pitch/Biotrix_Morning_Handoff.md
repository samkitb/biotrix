# Morning Handoff — Biotrix

## What's Done

- **47.5s Keynote Reveal Video** (`biotrix_keynote_reveal.mp4`): Finalized and embedded in the deck.
- **Final Pitch Deck** (`Biotrix_Pitch_Final.pptx`): 10 slides (9 active + 1 hidden backup) matching the Clinical Light theme.
- **Final Pitch Story / Positioning:** We're pitching Biotrix as a drop-in SDK/API trust layer for Sensor Bio (not a standalone SaaS app). The deck introduces the universal wearable identity gap (FDA ALCOA+ attribution), plays the reveal video, shows the `+3 fields` JSON diff (`wearer_verified`, `confidence`, `ed25519_chain_hash`), frames our web app as a Reference Client Integration consuming those fields, and closes with real cited stats for Clinical Trials (88.6% wearable integrity) and Commercial Fleets (13% fatigue crashes) + Sensor Bio's raw PPG moat.

## What's Left / Focus for Tomorrow Morning

1. **Bulletproof the Live Band Swap (Top Priority):** Make sure the Sensor Bio V2 live stream connects reliably on `localhost` so we can pre-enroll you before walking on stage, hand the band over to me mid-demo, and reliably watch confidence drop from `>95%` to `<40%` and flip red within ~5–8 seconds.
2. **Verify Fallback Mode:** Make sure the 1-click `Simulation` / `Trigger Swap` button and `Verify Chain` / `20-Band Study` / `Pulse Art` tabs all work cleanly with zero console errors in case venue Bluetooth lags.
3. **UI Consistency Check:** Double-check that the web app header/branding matches our "Reference Client" framing (no conflicting standalone product names if we can avoid it).

---

# 3-Minute Pitch Outline & Script

## Outline

| Time | Slide | What Happens |
|---|---|---|
| 0:00 – 0:10 | Slide 1 (Cover) | Walk up, quick intro, set the stage |
| 0:10 – 0:30 | Slide 2 (Problem) | Universal wearable flaw + FDA ALCOA+ gap |
| 0:30 – 1:18 | Slide 3 (Video) | Play 47.5s `biotrix_keynote_reveal.mp4` (stay silent) |
| 1:18 – 1:40 | Slides 4–5 (SDK/API) | Explain how Biotrix plugs into Sensor Bio's SDK + the +3 fields |
| 1:40 – 2:30 | Slide 6 → Chrome | Cmd + Tab into live app, do the physical band swap, show Ed25519 + 20-band view |
| 2:30 – 2:50 | Slides 7–8 (Markets) | Clinical Trials (existing clients) → Commercial Fleets (new market) + Raw PPG Moat |
| 2:50 – 3:00 | Slide 9 (Closing) | Punchy one-liner close, open for Q&A |

## Script

### 0:00 – 0:10 | Slide 1 — Cover

*(Partner is already wearing the Sensor Bio V2 band, pre-enrolled and streaming green in full-screen Chrome behind PowerPoint.)*

"Hi everyone, we're [Name] and [Partner's Name], and we built Biotrix — continuous wearer identity and cryptographic chain of custody for Sensor Bio V2." **[CLICK]**

### 0:10 – 0:30 | Slide 2 — The Universal Problem

"Every wearable on the market today has the exact same blind spot: they verify skin contact, never human identity. You pair a band once, hand it to someone else, and it keeps streaming valid heart rate with zero alerts. That breaks the 'A' in ALCOA+ — global standards like FDA 21 CFR Part 11 require remote data to be attributable to the exact person who generated it. The moment a band leaves a clinic or a depot, trust breaks. So we built Biotrix." **[CLICK]**

### 0:30 – 1:18 | Slide 3 — Reveal Video (47.5s)

*(Video plays with audio. Both of you stay silent and let the video do the heavy lifting.)* **[CLICK]**

### 1:18 – 1:40 | Slides 4 & 5 — How Sensor Bio Ships It (SDK/API)

"Here's the key: we didn't just build a standalone website. Biotrix is a lightweight software module that drops straight into Sensor Bio's existing Mobile SDK or cloud pipeline. Because our salted orthogonal projection runs locally, raw PPG waveforms never even leave the device." **[CLICK to Slide 5]**

"For Sensor Bio's B2B customers, there's zero new hardware and zero new apps — they just read three new fields in the exact same REST API they already use: `wearer_verified`, `confidence`, and an `ed25519_chain_hash`." **[CLICK to Slide 6]**

### 1:40 – 2:30 | Slide 6 → Live Demo (Cmd + Tab to Full-Screen Chrome)

"To prove this works in real time, we built a reference clinical dashboard consuming those three API fields." **[CMD + TAB to Chrome]**

"Right now, [Partner] is wearing the Sensor Bio V2 band — you can see it's streaming live, green, Verified at over 95% confidence. We're going to test this live: he's taking the band off and handing it to me right now."

*(Partner slips band off and hands it to you; you snug it on and hold your wrist still. Keep talking while the PPG settles for 3–5 seconds.)*

"While the signal settles, look at the bottom: every five seconds, Biotrix signs a cryptographic Ed25519 block so any tampering is caught instantly. And right there — confidence just tanked, flipped red, and automatically quarantined this window."

*(If Bluetooth lags >8 seconds, click the 1-click simulated swap seamlessly. Quickly flash the 20-Band Study & Pulse Art tab for 5 seconds.)*

"Across a 20-participant study, coordinators see every swap in one view, while evolving Pulse Art rewards participants for keeping the band on." **[CMD + TAB back to PowerPoint, then CLICK to Slide 7]**

### 2:30 – 2:50 | Slides 7 & 8 — Why It Matters for Sensor Bio

"Because Biotrix lives at the SDK layer, it scales across verticals immediately. First, it defends Sensor Bio's existing clinical research clients — where wearables currently have the lowest data integrity of any remote trial tool at 88.6% — turning Sensor Bio into a premium, research-grade chain-of-custody tier." **[CLICK to Slide 8]**

"Second, it unlocks massive new markets like commercial fleets, where driver fatigue is a factor in 13% of large-truck crashes — giving dispatch software continuous proof of who's behind the wheel and early HRV fatigue trends. And here's the moat: Apple Watch, Whoop, and Oura lock down raw PPG. Sensor Bio unlocks it — making Biotrix exclusively possible on Sensor Bio hardware." **[CLICK to Slide 9]**

### 2:50 – 3:00 | Slide 9 — Closing

"One raw PPG stream. Continuous identity. Cryptographic proof. Thank you — we'd love to take your questions."

---

# Files & Sharing

**GitHub branch:** https://github.com/samkitb/sensorbio-hackathon/tree/samkit/pitch-deck (not merged into `main`)

| File | Path on the branch |
|---|---|
| Pitch deck (videos embedded, 10 slides: 9 active + 1 hidden backup) | `pitch/Biotrix_Pitch_Final.pptx` |
| PDF backup of the deck (opens anywhere) | `pitch/qa_slides/Biotrix_Pitch_Final.pdf` |
| 47.5s reveal video | `video/biotrix_keynote_reveal.mp4` |
| This handoff + script | `pitch/Biotrix_Morning_Handoff.md` |

**Get them:** open the branch on GitHub and download each file, or run `git fetch && git checkout samkit/pitch-deck`.

**Presenting rules**
- Open the deck in **desktop PowerPoint** (2019 / 365). Not Google Slides, Drive preview or a browser preview: they drop the Morph transitions and can break the embedded video.
- Only **one laptop** presents (the live demo needs the band and the app on that machine).
- Run the whole deck once on the stage laptop beforehand: check video sound and the Morph transitions.
- Slide 3 video starts on **click**.
- Hidden backup slide (recorded app clip): type **10** then **Return** during the show. Type **6** then **Return** to get back to the demo slide.
- Rebuild the deck: `python3 pitch/build_deck.py` (needs `pip install python-pptx lxml`), then `python3 pitch/validate_deck.py`.

# Open Items & Things to Double-Check

**Stats to verify before presenting (used as supplied, not independently checked)**
- 88.6% wearable data integrity (PMC, 2025) and ~24% of trial costs from compliance (IJAEM, 2025).
- 13% of large-truck crashes (FMCSA Large Truck Crash Causation Study). The deck says fatigue is "a factor in" these crashes, not "the primary factor".

**Script vs deck mismatches**
- Script says the video "plays automatically"; in the deck it starts on click.
- Script says raw PPG "never leaves the device"; slide 4 says raw PPG is "never stored". Pick one claim and use it in both places.
- Script says "exclusively possible on Sensor Bio hardware"; the deck says "that is what makes Biotrix possible" (softer, because some other wearables expose raw PPG). Prefer the deck wording.
- Slide 6 says "reference clinical dashboard"; the live app header may still say "Biotrix Command Center" (UI consistency item above).

**Other**
- The deck currently embeds `biotrix_keynote_reveal.mp4`; no `_2` version exists. The builder picks up `biotrix_keynote_reveal_2.mp4` automatically if it is added to `pitch/assets/` or `video/`.
- Partner's PR #4 (dashboard UI): the Study tab was only tested with `NEXT_PUBLIC_MOCK=1`. Run it once with the real `data/tidy/*.csv` before the demo.
- Compliance wording: never claim FDA clearance or diagnosis. Use "research-grade chain of custody" or "audit-grade".
