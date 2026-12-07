# Original pitch & ideas (hackathon planning notes)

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
