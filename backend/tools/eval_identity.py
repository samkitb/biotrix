"""Wearer-verification benchmark: false-accept / false-reject on a cohort of look-alike wearers.

The SIM's wearers A and B were built to look very different (cosine ~0.55), so they say nothing about
real people, whose z-scored wrist beats mostly look alike (cosine ~0.85-0.97). This tool draws a cohort
of synthetic wearers whose pulse parameters all sit in a narrow, realistic range, then for every
(owner, other) pair:

  * enrolls the owner from a clean capture (session 1),
  * GENUINE: the owner again in a *new* session (re-worn: small parameter drift, other noise seed, HR shift),
  * IMPOSTOR: the other wearer on the same enrolled band,

driving the real SignalEngine once per second, and counts readings after a settling period.

    cd backend && python -m tools.eval_identity            # synthetic cohort
    cd backend && python -m tools.eval_identity --n 16 --seed 7

Real-data mode (a Live recording from recordings/, with known who-wore-it times, seconds from start):

    python -m tools.eval_identity --recording ../recordings/session_X.jsonl \
        --enroll 10-40 --genuine 45-100 --impostor 120-200

It prints a suggested MATCH_COS (equal-error cutoff on the raw cosines); put it in ../.env as MATCH_COS=<value>
and restart the backend. Numbers from the synthetic cohort are only a sanity check; the real recording decides.
"""
from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import numpy as np

from app import sim as simmod
from app.signal_engine import NotEnoughBeats, SignalEngine, cosine

T0 = 1_796_400_000_000
SETTLE_S = 10          # readings in the first seconds of a test are not counted
ENROLL_S = 30

# Narrow, overlapping ranges: one smooth systolic hump, a small notch, a diastolic shoulder.
RANGES = dict(c1=(0.17, 0.23), rise=(0.065, 0.095), fall=(0.12, 0.17), notch_c=(0.38, 0.46),
              notch_d=(0.03, 0.12), notch_w=(0.035, 0.05), c2=(0.48, 0.56), a2=(0.22, 0.42),
              w2=(0.08, 0.11), tau=(0.20, 0.32))
DRIFT = 0.04           # re-worn session: each parameter moves by up to 4% of its range


def cohort(n: int, seed: int) -> list[dict]:
    r = random.Random(seed)
    out = []
    for _ in range(n):
        p = {k: r.uniform(*v) for k, v in RANGES.items()}
        p["hr"] = r.uniform(60, 82)
        out.append(p)
    return out


def drift(p: dict, r: random.Random) -> dict:
    q = dict(p)
    for k, (lo, hi) in RANGES.items():
        q[k] = p[k] + r.uniform(-DRIFT, DRIFT) * (hi - lo)
    q["hr"] = p["hr"] + r.uniform(-6, 6)
    return q


def shape_cos(a: dict, b: dict) -> float:
    phi = np.linspace(0, 1, 200, endpoint=False)
    x = np.array([simmod.pulse(t, a) for t in phi])
    y = np.array([simmod.pulse(t, b) for t in phi])
    return cosine(x - x.mean(), y - y.mean())


class Feed:
    """A Sim with arbitrary pulse parameters and a noise level closer to a real wrist sensor."""

    def __init__(self, params: dict, start_ms: float, seed: int, noise: float = 0.05):
        key = f"_eval_{id(self)}"
        simmod.WEARERS[key] = params
        self.key = key
        self.s = simmod.Sim(start_ms=start_ms, wearer=key, seed=seed)
        self.s.random_bursts = False
        self.noise = noise
        self.r = random.Random(seed + 1)

    def packet(self) -> dict:
        p = self.s.next_packet()
        # extra sensor noise + slow baseline wander (the SIM's own noise is very low)
        p["samples"] = [[t, v + 900.0 * (self.r.gauss(0, self.noise) + 0.1 * np.sin(t / 3100.0))]
                        for t, v in p["samples"]]
        return p

    @property
    def t(self) -> float:
        return self.s.cursor_ms

    def close(self) -> None:
        simmod.WEARERS.pop(self.key, None)


def run(eng: SignalEngine, feed: Feed, seconds: int) -> list[dict]:
    frames = []
    for _ in range(seconds):
        for _ in range(5):
            eng.add_packet(feed.packet())
        frames.append(eng.update(feed.t))
    return frames


def judged(frames: list[dict]) -> list[bool]:
    """True = accepted (VERIFIED), False = rejected; readings that weren't a verdict are skipped."""
    return [f["status"] == "VERIFIED" for f in frames[SETTLE_S:] if f["status"] in ("VERIFIED", "UNVERIFIED_WEARER")]


def synthetic(n: int, seed: int, test_s: int) -> dict:
    ppl = cohort(n, seed)
    r = random.Random(seed + 99)
    gen, imp, gconf, iconf, cross = [], [], [], [], []
    for i, owner in enumerate(ppl):
        eng = SignalEngine()
        f = Feed(owner, T0, seed=1000 + i)
        run(eng, f, ENROLL_S + 5)
        try:
            eng.enroll(ENROLL_S, f"P{i:02d}", now_ms=f.t)
        except NotEnoughBeats:
            f.close(); continue
        t = f.t
        f.close()
        # genuine: re-worn session
        eng.reset_signal()
        g = Feed(drift(owner, r), t, seed=2000 + i)
        fr = run(eng, g, test_s); t = g.t; g.close()
        gen += judged(fr); gconf += [x["confidence"] for x in fr[SETTLE_S:] if x["confidence"] is not None]
        for j, other in enumerate(ppl):
            if j == i:
                continue
            cross.append(shape_cos(owner, other))
            eng.reset_signal()
            o = Feed(drift(other, r), t, seed=3000 + 31 * i + j)
            fr = run(eng, o, test_s); t = o.t; o.close()
            imp += judged(fr); iconf += [x["confidence"] for x in fr[SETTLE_S:] if x["confidence"] is not None]
    return dict(people=n, cross_shape_cos=(float(np.min(cross)), float(np.median(cross)), float(np.max(cross))),
                false_reject=1 - float(np.mean(gen)), false_accept=float(np.mean(imp)),
                genuine_conf_median=float(np.median(gconf)), impostor_conf_median=float(np.median(iconf)),
                genuine_readings=len(gen), impostor_readings=len(imp))


def recording(path: Path, enroll: tuple, genuine: tuple, impostor: tuple) -> dict:
    """Replay a Live recording (one JSON packet per line) through the engine with known wearer times."""
    pk = [json.loads(l) for l in path.read_text().splitlines() if l.strip()]
    pk = [p for p in pk if p.get("samples") or p.get("ppg_channels")]
    t0 = min(s[0] for p in pk for s in p.get("samples", [[1e18]]))
    eng = SignalEngine()
    frames, next_t = [], t0 + 1000
    enrolled = False
    for p in pk:
        eng.add_packet(p)
        lt = eng.latest_t()
        while lt is not None and lt >= next_t:
            sec = (next_t - t0) / 1000
            if not enrolled and sec >= enroll[1]:
                eng.enroll(int(enroll[1] - enroll[0]), "OWNER", now_ms=next_t)
                enrolled = True
            fr = eng.update(next_t)
            frames.append((sec, fr))
            next_t += 1000
    pick = lambda a, b: [f for s, f in frames if a + SETTLE_S <= s <= b]
    g, i = pick(*genuine), pick(*impostor)
    gs = np.array([f["similarity"] for f in g if f.get("similarity") is not None])
    im = np.array([f["similarity"] for f in i if f.get("similarity") is not None])
    sug = None
    if len(gs) and len(im):
        # cutoff where owner rejects and impostor accepts are balanced (equal error), from the raw cosines
        ths = np.unique(np.concatenate([gs, im]))
        errs = [max(np.mean(gs < t), np.mean(im >= t)) for t in ths]
        best = min(errs)
        k = next(j for j, e in enumerate(errs) if e == best)          # lowest cutoff with the least error
        below = ths[ths < ths[k]]
        cut = (ths[k] + below.max()) / 2 if len(below) else ths[k]    # middle of the gap under it
        sug = dict(match_cos=round(float(cut), 4), error_at_cutoff=round(float(best), 3),
                   owner_cos_p5_median=[round(float(x), 4) for x in np.percentile(gs, [5, 50])],
                   other_cos_median_p95=[round(float(x), 4) for x in np.percentile(im, [50, 95])])
    return dict(suggested=sug, false_reject=1 - float(np.mean(judged([{}] * SETTLE_S + g) or [1])),
                false_accept=float(np.mean(judged([{}] * SETTLE_S + i) or [0])),
                genuine_sim=[f["similarity"] for f in g if f.get("similarity") is not None][:50],
                impostor_sim=[f["similarity"] for f in i if f.get("similarity") is not None][:50],
                genuine_conf=[f["confidence"] for f in g if f.get("confidence") is not None][:50],
                impostor_conf=[f["confidence"] for f in i if f.get("confidence") is not None][:50])


def _span(s: str) -> tuple:
    a, b = s.split("-")
    return float(a), float(b)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=12)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--test-s", type=int, default=40)
    ap.add_argument("--recording", type=Path)
    ap.add_argument("--enroll", type=_span)
    ap.add_argument("--genuine", type=_span)
    ap.add_argument("--impostor", type=_span)
    a = ap.parse_args()
    res = recording(a.recording, a.enroll, a.genuine, a.impostor) if a.recording else synthetic(a.n, a.seed, a.test_s)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
