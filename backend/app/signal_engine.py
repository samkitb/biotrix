"""PPG signal engine: beat extraction, cancelable biometric template, wearer-verification scoring.

Wearer matching
---------------
A live reading is the cosine between the mean of the last ~5 s of beats (50 points, z-scored, time-normalised)
and the enrolled mean beat. Wrist beats from different people look alike after that normalisation
(cosine ~0.95-0.99), so the decision cutoff ``MATCH_COS`` (config / .env) sits high, about 0.985. The old
mapping (``98 * (cos / self_cos) ** 1.6 >= 60``, i.e. cosine >= ~0.72) was tuned on the SIM's very different
wearer B and accepted almost anyone on a real band. ``tools/eval_identity.py`` measures false-accept and
false-reject rates; derivative (VPG/APG) features and z-scoring against the owner's own spread were tried
there and made things worse (they amplify sensor noise), so they are not used.

At enrollment we also measure the owner's own out-of-sample match (each 5-beat chunk vs. a template from
the other beats): ``mu_g`` / ``sd_g``. If the owner's signal is so noisy that their own match sits near the
cutoff, the cutoff is lowered for them (``OWNER_MARGIN`` below ``mu_g``) rather than flagging them all day.

Cancelable template (privacy note)
----------------------------------
Enrollment stores only ``v_proj = R @ v`` where ``R`` is an orthogonal matrix derived from a secret salt
(QR of a seeded Gaussian matrix) and ``v`` is the z-scored mean enrollment beat.
Because ``R`` is orthogonal, ``cosine(R a, R b) == cosine(a, b)``: matching in the projected domain
is as accurate as matching raw beats, while a leaked ``v_proj`` can be revoked by re-enrolling with a
new salt (different salts give unrelated projections).  The UI ``template_beat`` is reconstructed
transiently as ``R.T @ v_proj``; this only works because the live session still holds the salt in
memory.  The raw enrollment beat is never stored.
"""
from __future__ import annotations

import hashlib
import json
import secrets
from collections import deque
from dataclasses import dataclass
from typing import Optional

import numpy as np
from scipy.signal import butter, find_peaks, sosfiltfilt
from scipy.stats import skew

from .config import DEFAULT_SNR_GATE_DB, DEFAULT_VERIFY_THRESHOLD, FS, MATCH_COS

N_BEAT = 50
BUFFER_MS = 10_000
HISTORY_MS = 45_000        # enrollment uses up to 30 s of clean beats
ENROLL_CHUNK = 5           # beats per enrollment chunk, about one live 5 s window
EMA_ALPHA = 0.5
# Match confidence = CONF_CEIL * exp(-0.49 * ((top - sim) / (top - cutoff)) ** 2) below `top` (the owner's own
# typical match), CONF_CEIL above it. sim == cutoff gives 60, the default verify threshold.
CONF_CEIL = 98.0
OWNER_MARGIN = 0.01        # a noisy owner's cutoff is at most this far below their own enrollment match
# A pause in clean signal (motion gate, band off-wrist, or a stall in incoming samples) usually means the
# band changed hands. After one, only beats from after the pause are compared, and the EMA restarts, so a
# new wearer is judged on their own beats instead of decaying from the previous wearer's score.
GAP_MS = 2000
_SOS = butter(3, [0.5, 8.0], btype="bandpass", fs=FS, output="sos")


class NotEnoughBeats(Exception):
    pass


# --------------------------------------------------------------------------- template maths
def make_projection(salt: str, n: int = N_BEAT) -> np.ndarray:
    seed = int.from_bytes(hashlib.sha256(salt.encode()).digest()[:8], "big")
    q, _ = np.linalg.qr(np.random.default_rng(seed).standard_normal((n, n)))
    return q


def salt_fingerprint(salt: str) -> str:
    return hashlib.sha256(salt.encode()).hexdigest()[:16]


def zscore(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    s = x.std()
    return (x - x.mean()) / (s if s > 1e-12 else 1.0)


def match_cutoff(mu_g: float, match_cos: float = MATCH_COS) -> float:
    """Cosine that maps to confidence 60 for this owner: MATCH_COS, lowered only for a very noisy owner."""
    return min(match_cos, mu_g - OWNER_MARGIN)


def match_confidence(sim: float, mu_g: float, match_cos: float = MATCH_COS) -> float:
    cut = match_cutoff(mu_g, match_cos)
    top = max(mu_g, cut + 0.005)
    if sim >= top:
        return CONF_CEIL
    return float(CONF_CEIL * np.exp(-0.49 * ((top - sim) / (top - cut)) ** 2))


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na < 1e-12 or nb < 1e-12:
        return 0.0
    return float(a @ b / (na * nb))


@dataclass
class Template:
    participant_id: str
    salt: str
    fingerprint: str
    R: np.ndarray
    v_proj: np.ndarray
    mu_g: float
    sd_g: float
    n_beats: int

    def reconstruct(self) -> np.ndarray:
        return self.R.T @ self.v_proj


# --------------------------------------------------------------------------- packet helpers
def normalize_packet(p: dict) -> dict:
    """-> {samples: [(t_ms, v)], snr_db, hr_bpm, device_id}. Accepts canonical and legacy forms."""
    out = {"samples": [], "snr_db": None, "hr_bpm": None, "device_id": p.get("device_id")}
    if p.get("snr_db") is not None:
        out["snr_db"] = float(p["snr_db"])
    if p.get("hr_bpm") is not None:
        out["hr_bpm"] = float(p["hr_bpm"])
    if p.get("type") == "ppg" or "samples" in p:
        out["samples"] = [(float(t), float(v)) for t, v in p.get("samples", [])]
    elif "ppg_channels" in p:
        ch = p["ppg_channels"] or {}
        arr = ch.get("green") or next((v for v in ch.values() if v), None) or []
        fs = float(p.get("sample_rate_hz", FS))
        t0 = float(p.get("timestamp_ms", 0))
        out["samples"] = [(t0 + i * 1000.0 / fs, float(v)) for i, v in enumerate(arr)]
    return out


def estimate_snr_db(x: np.ndarray, fs: int = FS) -> float:
    """Spectral SNR: power near the cardiac peak (+2nd harmonic) vs rest of 0.5-8 Hz."""
    x = x - x.mean()
    if len(x) < 64:
        return 0.0
    w = np.hanning(len(x))
    sp = np.abs(np.fft.rfft(x * w)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / fs)
    band = (f >= 0.5) & (f <= 8.0)
    cand = (f >= 0.7) & (f <= 3.0)
    if not cand.any() or sp[cand].max() <= 0:
        return 0.0
    f0 = f[cand][np.argmax(sp[cand])]
    sig = (np.abs(f - f0) <= 0.2) | (np.abs(f - 2 * f0) <= 0.3)
    s = sp[band & sig].sum()
    n = sp[band & ~sig].sum()
    return float(np.clip(10 * np.log10(max(s, 1e-12) / max(n, 1e-12)), -10, 40))


def _canonical(x) -> bytes:
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()


# --------------------------------------------------------------------------- engine
class SignalEngine:
    def __init__(self, verify_threshold: float = DEFAULT_VERIFY_THRESHOLD,
                 snr_gate_db: float = DEFAULT_SNR_GATE_DB):
        self.verify_threshold = verify_threshold
        self.snr_gate_db = snr_gate_db
        self.template: Optional[Template] = None
        self.device_id = "UNKNOWN"
        self.reset_signal()

    # ---- lifecycle
    def reset_signal(self) -> None:
        """Clears buffer, EMA and beat history. Keeps the template."""
        self.buf: deque = deque()          # (t_ms, v)
        self.snr_hist: deque = deque()     # (t_ms, snr)
        self.hr_latest: Optional[tuple] = None
        self.history: list = []            # (foot_t_ms, beat[50]) sorted
        self.ema: Optional[float] = None
        self.last_sim: Optional[float] = None
        self.last_status = "ACQUIRING"
        self.resume_t: Optional[float] = None  # only beats with foot >= this count after a pause
        self.gap = False                        # a pause happened; restart the EMA on the next reading

    def _mark_gap(self, t: float) -> None:
        self.resume_t = t
        self.gap = True

    def clear_template(self) -> None:
        self.template = None
        self.ema = None
        self.last_sim = None

    # ---- ingest
    def add_packet(self, p: dict) -> None:
        n = normalize_packet(p)
        if n["device_id"]:
            self.device_id = n["device_id"]
        self.add_samples(n["samples"], n["snr_db"], n["hr_bpm"])

    def add_samples(self, samples, snr_db=None, hr_bpm=None) -> None:
        if samples and self.buf:
            first = min(t for t, _ in samples)
            if first - self.buf[-1][0] > GAP_MS:   # samples stopped arriving (band off, BLE drop)
                self._mark_gap(float(first))
        for t, v in samples:
            self.buf.append((float(t), float(v)))
        if not self.buf:
            return
        latest = max(t for t, _ in samples) if samples else self.buf[-1][0]
        if snr_db is not None:
            self.snr_hist.append((latest, float(snr_db)))
        if hr_bpm is not None:
            self.hr_latest = (latest, float(hr_bpm))
        latest = max(latest, self.buf[-1][0])
        cut = latest - BUFFER_MS
        while self.buf and self.buf[0][0] < cut:
            self.buf.popleft()
        while self.snr_hist and self.snr_hist[0][0] < latest - 6000:
            self.snr_hist.popleft()

    def latest_t(self) -> Optional[float]:
        return max((t for t, _ in self.buf), default=None) if self.buf else None

    # ---- beat extraction
    def _grid(self, now: float):
        arr = np.array([(t, v) for t, v in self.buf if t >= now - BUFFER_MS and t <= now + 1])
        if len(arr) < 2:
            return None
        t, idx = np.unique(arr[:, 0], return_index=True)
        v = arr[idx, 1]
        if len(t) < 2 or t[-1] - t[0] < 1000:
            return None
        tg = np.arange(t[0], t[-1] + 1e-6, 1000.0 / FS)
        return tg, np.interp(tg, t, v), t[-1] - t[0]

    def _filter(self, x: np.ndarray):
        if len(x) < 60:
            return None
        y = sosfiltfilt(_SOS, x - x.mean())
        if skew(-y) > skew(y):
            y = -y
        return y

    @staticmethod
    def _foot(y: np.ndarray, p0: int, p1: int) -> float:
        """Foot of the pulse preceding peak p1 (searched between peaks p0 and p1).

        Spec: argmin between consecutive peaks.  The diastolic valley is nearly flat, so a raw argmin
        jitters by +-0.15 beat and smears the beat shape; we therefore take the valley *level*
        (argmin) and place the foot where the tangent at the steepest upstroke meets that level
        (classic intersecting-tangent foot), clamped to [valley, upstroke].  Returns a fractional index.
        """
        seg = y[p0:p1 + 1]
        v = int(np.argmin(seg))
        up = seg[v:]
        if len(up) < 3:
            return float(p0 + v)
        d = np.diff(up)
        m = int(np.argmax(d))
        if d[m] <= 1e-12:
            return float(p0 + v)
        f = m - (up[m] - up[0]) / d[m]
        return float(p0 + v + min(max(f, 0.0), m))

    def _beats(self, tg: np.ndarray, y: np.ndarray):
        """-> list of (foot_t_ms, end_t_ms, beat50 z-scored), correlation-filtered."""
        fs = FS
        sd = np.std(y)
        if sd < 1e-12:
            return []
        peaks, _ = find_peaks(y, distance=int(0.33 * fs), prominence=0.3 * sd)
        if len(peaks) < 3:
            return []
        feet = [self._foot(y, p0, p1) for p0, p1 in zip(peaks[:-1], peaks[1:])]
        beats = []
        for f0, f1 in zip(feet[:-1], feet[1:]):
            dur = (f1 - f0) / fs
            if not (0.33 <= dur <= 1.6):
                continue
            pos = np.linspace(f0, f1, N_BEAT)
            b = zscore(np.interp(pos, np.arange(len(y)), y))
            beats.append((float(np.interp(f0, np.arange(len(tg)), tg)),
                          float(np.interp(f1, np.arange(len(tg)), tg)), b))
        if len(beats) < 2:
            return beats
        med = np.median(np.stack([b for _, _, b in beats]), axis=0)
        keep = []
        for tb in beats:
            b = tb[2]
            c = np.corrcoef(b, med)[0, 1] if b.std() > 0 and med.std() > 0 else 0.0
            if c >= 0.5:
                keep.append(tb)
        return keep

    def _snr_effective(self, now: float, y: Optional[np.ndarray]) -> Optional[float]:
        recent = [s for t, s in self.snr_hist if t >= now - 3000]
        if recent:
            return float(min(recent))
        if y is not None:
            return estimate_snr_db(y[-int(5 * FS):])
        return None

    def _add_history(self, beats, now: float, snr_ok: bool) -> None:
        if not snr_ok:
            return
        for ft, et, b in beats:
            if et > now - 500:        # not yet settled (filter edge effects)
                continue
            if any(abs(ft - h[0]) < 250 for h in self.history[-6:]):
                continue
            self.history.append((ft, b))
        self.history.sort(key=lambda h: h[0])
        self.history = [h for h in self.history if h[0] >= now - HISTORY_MS]

    # ---- analysis
    def update(self, now_ms: Optional[float] = None) -> dict:
        """Run one analysis pass (call once per second). Returns frame fields."""
        now = now_ms if now_ms is not None else self.latest_t()
        out = {"timestamp_ms": int(now) if now is not None else 0, "status": "ACQUIRING",
               "confidence": None, "similarity": None, "snr_db": None, "hr_bpm": None,
               "live_beat": None, "template_beat": self._template_beat(), "waveform": []}
        if now is None:
            return self._finish(out)
        g = self._grid(now)
        if g is None:
            return self._finish(out)
        tg, x, span = g
        y = self._filter(x)
        if y is None:
            return self._finish(out)
        out["waveform"] = self._waveform(y)
        recent_snr = [s for t, s in self.snr_hist]
        out["snr_db"] = round(recent_snr[-1], 1) if recent_snr else round(estimate_snr_db(y[-250:]), 1)
        snr_eff = self._snr_effective(now, y)
        gated = snr_eff is not None and snr_eff < self.snr_gate_db
        beats = self._beats(tg, y)
        self._add_history(beats, now, snr_ok=not gated)
        if gated:
            self._mark_gap(now)
        start = now - 5000 if self.resume_t is None else max(now - 5000, self.resume_t)
        win = [b for ft, et, b in beats if ft >= start]
        if win:
            out["live_beat"] = [round(float(v), 3) for v in zscore(np.mean(win, axis=0))]
        durs = [(et - ft) / 1000 for ft, et, _ in beats if ft >= now - 5000]
        if self.hr_latest and now - self.hr_latest[0] < 5000:
            out["hr_bpm"] = round(self.hr_latest[1], 1)
        elif durs:
            out["hr_bpm"] = round(60.0 / float(np.median(durs)), 1)
        if self.ema is not None:
            out["confidence"] = round(self.ema, 1)

        if span < 4000:
            out["status"] = "ACQUIRING"
        elif gated:
            out["status"] = "MOTION_GATED"
        elif len(win) < 2:
            if not beats:
                self._mark_gap(now)              # nothing pulse-like in the buffer: off-wrist
                out["status"] = "NO_PULSE"
            else:
                out["status"] = "ACQUIRING" if self.gap else "NO_PULSE"   # settling after a pause
            if self.gap:
                out["confidence"] = None
        elif self.template is None:
            out["status"] = "NOT_ENROLLED"
        else:
            if self.gap:                         # first clean reading after a pause: judge it fresh
                self.ema = None
                self.gap = False
            tp = self.template
            sim = cosine(tp.R @ zscore(np.mean(win, axis=0)), tp.v_proj)
            conf = match_confidence(sim, tp.mu_g)
            self.ema = conf if self.ema is None else EMA_ALPHA * conf + (1 - EMA_ALPHA) * self.ema
            self.last_sim = sim
            out["similarity"] = round(sim, 4)
            out["confidence"] = round(self.ema, 1)
            out["status"] = "VERIFIED" if self.ema >= self.verify_threshold else "UNVERIFIED_WEARER"
        if out["status"] == "MOTION_GATED" and self.last_sim is not None:
            out["similarity"] = round(self.last_sim, 4)
        return self._finish(out)

    def _finish(self, out: dict) -> dict:
        self.last_status = out["status"]
        return out

    @staticmethod
    def _waveform(y: np.ndarray) -> list:
        w = y[-250:]
        m = float(np.max(np.abs(w))) or 1.0
        return [round(float(v) / m, 3) for v in w]

    def _template_beat(self):
        if self.template is None:
            return None
        return [round(float(v), 4) for v in self.template.reconstruct()]

    # ---- enrollment
    def enroll(self, seconds: int = 30, participant_id: str = "PARTICIPANT 01",
               salt: Optional[str] = None, now_ms: Optional[float] = None) -> dict:
        now = now_ms if now_ms is not None else self.latest_t()
        if now is None:
            raise NotEnoughBeats("no signal")
        g = self._grid(now)
        if g is not None:
            tg, x, _ = g
            y = self._filter(x)
            if y is not None:
                recent = [s for t, s in self.snr_hist if t >= now - 3000]
                ok = not (recent and min(recent) < self.snr_gate_db)
                self._add_history(self._beats(tg, y), now, ok)
        beats = [b for ft, b in self.history if ft >= now - seconds * 1000]
        if len(beats) < 6:
            raise NotEnoughBeats(f"only {len(beats)} clean beats available (need 6)")
        salt = salt or secrets.token_hex(16)
        R = make_projection(salt)
        v_proj = R @ zscore(np.mean(beats, axis=0))
        # Owner's own spread: each ~5-beat chunk (about one live window) against a template built from the
        # *other* enrollment beats, so the numbers are out-of-sample like a live reading.
        k = ENROLL_CHUNK if len(beats) >= 2 * ENROLL_CHUNK else max(2, len(beats) // 3)
        cos = []
        for i in range(0, len(beats) - k + 1, k):
            rest = beats[:i] + beats[i + k:]
            cos.append(cosine(zscore(np.mean(beats[i:i + k], axis=0)), zscore(np.mean(rest, axis=0))))
        mu_g = float(np.median(cos))      # median: one noisy chunk shouldn't lower the owner's cutoff
        sd_g = float(np.std(cos))
        self.template = Template(participant_id, salt, salt_fingerprint(salt), R, v_proj,
                                 mu_g, sd_g, len(beats))
        self.ema = None
        self.last_sim = None
        return {"enrolled": True, "participant_id": participant_id, "n_beats": len(beats),
                "salt_fingerprint": self.template.fingerprint,
                "self_match": round(mu_g, 4), "match_cutoff": round(match_cutoff(mu_g), 4),
                "template_beat": self._template_beat()}

    # ---- audit window
    def window_hash(self, now_ms: Optional[float] = None) -> tuple[str, int]:
        now = now_ms if now_ms is not None else self.latest_t()
        if now is None:
            return hashlib.sha256(_canonical([])).hexdigest(), 0
        pts = [[int(t), round(v, 4)] for t, v in self.buf if t > now - 5000]
        return hashlib.sha256(_canonical(pts)).hexdigest(), len(pts)
