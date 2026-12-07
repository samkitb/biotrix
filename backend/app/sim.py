"""SIM_DEMO: synthetic 50 Hz PPG for two wearers (A, B). Output is SYNTHETIC and must be labelled SIMULATED."""
from __future__ import annotations

import math
import random
from typing import Optional

FS = 50
PACKET_SAMPLES = 10
DEVICE_ID = "SIM-BAND-01"

# Distinct pulse morphologies (fractions of one beat):
#   c1/rise/fall : systolic peak position, upstroke (rise) width, systolic decay width
#   notch_c/notch_d/notch_w : dicrotic notch position, depth, width
#   c2/a2/w2 : diastolic (reflected) wave position, amplitude, width
#   tau : diastolic run-off decay constant
# A = enrolled participant: fast upstroke, deep early notch, strong reflected wave.
# B = imposter: slow upstroke, late shallow notch, weak reflected wave, long run-off.
WEARERS = {
    "A": dict(hr=68.0, c1=0.15, rise=0.055, fall=0.11, notch_c=0.33, notch_d=0.30, notch_w=0.03,
              c2=0.43, a2=0.55, w2=0.075, tau=0.18),
    "B": dict(hr=83.0, c1=0.30, rise=0.14, fall=0.22, notch_c=0.62, notch_d=0.06, notch_w=0.05,
              c2=0.70, a2=0.15, w2=0.12, tau=0.45),
}


def pulse(phi: float, w: dict) -> float:
    d = phi - w["c1"]
    width = w["rise"] if d < 0 else w["fall"]
    sys_wave = math.exp(-(d / width) ** 2)
    runoff = 0.25 * math.exp(-max(phi - w["c1"], 0.0) / w["tau"]) * (1 - math.exp(-(phi / 0.08) ** 2))
    dia = w["a2"] * math.exp(-((phi - w["c2"]) / w["w2"]) ** 2)
    notch = w["notch_d"] * math.exp(-((phi - w["notch_c"]) / w["notch_w"]) ** 2)
    return sys_wave + runoff + dia - notch


class Sim:
    def __init__(self, start_ms: Optional[float] = None, wearer: str = "A", seed: Optional[int] = None):
        import time
        self.rng = random.Random(seed)
        self.wearer = wearer          # requested wearer; applied at next beat boundary
        self._active = wearer         # wearer of the beat currently being generated
        self.cursor_ms = float(start_ms if start_ms is not None else time.time() * 1000)
        self.n = 0                    # sample counter
        self.phase = 0.0
        self.rr = 0.9
        self.hr_offset = 0.0         # stage demo: shift heart rate via /api/sim/hr (baseline check-in)
        self._new_beat()
        self.burst_until_ms = 0.0
        self.random_bursts = False   # stage demo: motion only via /api/sim/motion

    def _new_beat(self) -> None:
        self._active = self.wearer
        w = WEARERS[self._active]
        hr = w["hr"] + self.hr_offset + self.rng.uniform(-3, 3)
        self.rr = 60.0 / hr * (1 + self.rng.uniform(-0.04, 0.04))

    def set_wearer(self, w: str) -> None:
        self.wearer = w

    def toggle(self) -> str:
        self.wearer = "B" if self.wearer == "A" else "A"
        return self.wearer

    def motion(self, seconds: float = 4.0) -> None:
        self.burst_until_ms = max(self.burst_until_ms, self.cursor_ms + seconds * 1000)

    def in_burst(self, t_ms: float) -> bool:
        return t_ms < self.burst_until_ms

    def next_packet(self) -> dict:
        """Generate the next 10-sample packet (200 ms of data) starting at the sim cursor."""
        samples = []
        t0 = self.cursor_ms
        burst_any = False
        for i in range(PACKET_SAMPLES):
            t = t0 + i * 1000.0 / FS
            if self.random_bursts and self.n % FS == 0 and self.rng.random() < 1 / 60:
                self.burst_until_ms = max(self.burst_until_ms, t + self.rng.uniform(2.5, 4.5) * 1000)
            burst = self.in_burst(t)
            burst_any |= burst
            w = WEARERS[self._active]
            p = pulse(self.phase, w)
            resp = 0.15 * math.sin(2 * math.pi * 0.25 * (self.n / FS))
            noise = self.rng.gauss(0, 0.03)
            if burst:
                noise += self.rng.gauss(0, 0.8)
            samples.append([int(round(t)), round(20000.0 - 900.0 * (p + resp + noise), 3)])
            self.n += 1
            self.phase += 1.0 / (self.rr * FS)
            if self.phase >= 1.0:
                self.phase -= 1.0
                self._new_beat()
        self.cursor_ms = t0 + PACKET_SAMPLES * 1000.0 / FS
        snr = (4 + self.rng.gauss(0, 1)) if burst_any else (18 + self.rng.gauss(0, 1.5))
        hr = WEARERS[self._active]["hr"] + self.hr_offset
        return {"type": "ppg", "device_id": DEVICE_ID, "samples": samples,
                "snr_db": round(snr, 2), "hr_bpm": round(hr + self.rng.uniform(-2, 2), 1)}

    def advance_to(self, now_ms: float) -> list:
        """Emit all packets due up to now_ms (wall clock)."""
        out = []
        if now_ms - self.cursor_ms > 2000:      # fell behind (e.g. process suspended): skip ahead
            self.cursor_ms = now_ms - 400
        while self.cursor_ms + PACKET_SAMPLES * 1000.0 / FS <= now_ms:
            out.append(self.next_packet())
        return out
