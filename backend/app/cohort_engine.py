"""Cohort wearer-integrity engine on real per-minute biometrics/motion (artificially spliced swaps).

Method (CONTRACTS section 6): hourly features -> per-band ridge model (HR ~ motion + circadian) fit on
baseline days 0-4 -> robust-z hour score -> 5 h centered rolling mean -> ONE global threshold at the
97.5th percentile of calibration days 5-6 (pooled) -> flagged runs >= 3 h (gaps <= 1 h merged).
Week 2 (days 7-13) is test only and never used to pick the threshold.
"""
from __future__ import annotations

import json
import math
import os
from typing import Optional

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from .config import CACHE_DIR, TIDY_DIR

START = pd.Timestamp("2026-11-20 00:00")
N_HOURS = 336
BASE_END = 120      # days 0-4 baseline
CAL_END = 168       # days 5-6 calibration
W2_START = 168      # week 2 test
ROLL = 5
MIN_WORN = 60
FEATS = ["hr_mean", "hr_p10", "hrv_med", "brpm_med", "spo2_med", "mot", "n_bio", "n_mot", "still_frac"]
CACHE_VER = 3
METHOD = ("Per-band HR~motion+circadian ridge model on days 1-5, robust z over HR residuals/HRV/respiration, "
          "5 h rolling mean, global 97.5th-percentile threshold from days 6-7; swaps spliced into week 2 "
          "(real data, artificial swaps).")


def _hourly(df: pd.DataFrame, col_time: str, aggs: dict) -> pd.DataFrame:
    t = pd.to_datetime(df[col_time], utc=True).dt.tz_localize(None)
    df = df.assign(h=((t - START) // pd.Timedelta(hours=1)).astype(int))
    df = df[(df.h >= 0) & (df.h < N_HOURS)]
    return df


class BandModel:
    def __init__(self, feats: dict):
        worn = self._worn(feats)
        base = worn.copy()
        base[BASE_END:] = False
        self.ok = base.sum() >= 10
        if not self.ok:
            return
        mot = feats["mot"]
        self.mot_fill = float(np.nanmedian(mot[base])) if np.isfinite(mot[base]).any() else 0.0
        X = self._design(feats)
        self.beta_hr = self._ridge(X[base], feats["hr_mean"][base])
        self.beta_p10 = self._ridge(X[base], feats["hr_p10"][base])
        cols = self._cols(feats, X)
        self.center, self.scale = [], []
        for j, (arr, floor) in enumerate(zip(cols, (1.0, 1.0, 3.0, 0.5))):
            a = arr[base]
            a = a[np.isfinite(a)]
            if len(a) < 5:
                self.center.append(np.nan)
                self.scale.append(np.nan)
                continue
            med = float(np.median(a))
            self.center.append(med)
            self.scale.append(max(1.4826 * float(np.median(np.abs(a - med))), floor))

    @staticmethod
    def _worn(f) -> np.ndarray:
        return np.nan_to_num(f["n_bio"], nan=0.0) >= 1

    def _design(self, f) -> np.ndarray:
        h = np.arange(N_HOURS) % 24
        mot = np.where(np.isfinite(f["mot"]), f["mot"], self.mot_fill if hasattr(self, "mot_fill") else 0.0)
        return np.column_stack([np.ones(N_HOURS), mot, np.sin(2 * np.pi * h / 24), np.cos(2 * np.pi * h / 24)])

    @staticmethod
    def _ridge(X, y, lam=1e-3):
        return np.linalg.solve(X.T @ X + lam * np.eye(X.shape[1]), X.T @ y)

    def _cols(self, f, X):
        return [f["hr_mean"] - X @ self.beta_hr if hasattr(self, "beta_hr") else f["hr_mean"],
                f["hr_p10"] - X @ self.beta_p10 if hasattr(self, "beta_p10") else f["hr_p10"],
                f["hrv_med"], f["brpm_med"]]

    def rolling(self, f) -> np.ndarray:
        """Rolling score (NaN where not worn / no model)."""
        if not self.ok:
            return np.full(N_HOURS, np.nan)
        worn = self._worn(f)
        X = self._design(f)
        cols = self._cols(f, X)
        zs = []
        for arr, c, s in zip(cols, self.center, self.scale):
            if not np.isfinite(c):
                zs.append(np.full(N_HOURS, np.nan))
            else:
                zs.append(np.clip((arr - c) / s, -8, 8))
        Z = np.vstack(zs) ** 2
        with np.errstate(all="ignore"):
            valid = np.isfinite(Z)
            cnt = valid.sum(0)
            hs = np.where(cnt > 0, np.sqrt(np.where(valid, Z, 0).sum(0) / np.maximum(cnt, 1)), np.nan)
        hs = np.where(worn, hs, np.nan)
        r = pd.Series(hs).rolling(ROLL, center=True, min_periods=3).mean().to_numpy()
        return np.where(worn, r, np.nan)


def _windows(flag: np.ndarray, min_len=3, max_gap=1) -> list[tuple[int, int]]:
    f = flag.copy()
    n = len(f)
    i = 0
    while i < n:                       # fill gaps <= max_gap between flagged hours
        if not f[i]:
            j = i
            while j < n and not flag[j]:
                j += 1
            if 0 < i and j < n and (j - i) <= max_gap:
                f[i:j] = True
            i = j
        else:
            i += 1
    out, i = [], 0
    while i < n:
        if f[i]:
            j = i
            while j < n and f[j]:
                j += 1
            if j - i >= min_len:
                out.append((i, j))
            i = j
        else:
            i += 1
    return out


def _iso(idx: int) -> str:
    return (START + pd.Timedelta(hours=idx)).strftime("%Y-%m-%dT%H:%M")


class CohortEngine:
    def __init__(self, tidy_dir=TIDY_DIR):
        self.tidy = tidy_dir
        self.ready = False
        self.bands: dict[str, dict] = {}
        self.models: dict[str, BandModel] = {}
        self.roll: dict[str, np.ndarray] = {}
        self.eligible: list[str] = []
        self.threshold = float("nan")
        self.benchmark: dict = {}

    # ---------------------------------------------------------------- load
    def load(self) -> None:
        bio = pd.read_csv(self.tidy / "biometrics.csv", usecols=["user", "bpm", "brpm", "spo2", "hrv", "time_local"])
        mot = pd.read_csv(self.tidy / "motion.csv", usecols=["user", "time_local", "intensity"])
        bio = _hourly(bio, "time_local", {})
        mot = _hourly(mot, "time_local", {})
        mot["lm"] = np.log1p(mot["intensity"].astype(float))
        mot["still"] = (mot["intensity"] == 0).astype(float)
        gb = bio.groupby(["user", "h"])
        b = pd.DataFrame({"hr_mean": gb.bpm.mean(), "hr_p10": gb.bpm.quantile(0.1), "hrv_med": gb.hrv.median(),
                          "brpm_med": gb.brpm.median(), "spo2_med": gb.spo2.median(), "n_bio": gb.bpm.count()})
        gm = mot.groupby(["user", "h"])
        m = pd.DataFrame({"mot": gm.lm.mean(), "n_mot": gm.lm.count(), "still_frac": gm.still.mean()})
        allf = b.join(m, how="outer")
        users = sorted(set(bio.user) | set(mot.user))
        for u in users:
            feats = {k: np.full(N_HOURS, np.nan) for k in FEATS}
            if u in allf.index.get_level_values(0):
                sub = allf.loc[u]
                for k in FEATS:
                    feats[k][sub.index.to_numpy()] = sub[k].to_numpy(dtype=float)
            self.bands[u] = {"feats": feats}
        for u in users:
            self.models[u] = BandModel(self.bands[u]["feats"])
            self.roll[u] = self.models[u].rolling(self.bands[u]["feats"])
            f = self.bands[u]["feats"]
            worn = BandModel._worn(f)
            self.bands[u]["worn"] = worn
            self.bands[u]["w1"] = int(worn[:BASE_END].sum())
            self.bands[u]["w2"] = int(worn[W2_START:].sum())
            self.bands[u]["eligible"] = bool(self.bands[u]["w1"] >= MIN_WORN and self.bands[u]["w2"] >= MIN_WORN
                                           and self.models[u].ok)
        self.eligible = [u for u in users if self.bands[u]["eligible"]]
        pool = np.concatenate([self.roll[u][BASE_END:CAL_END] for u in self.eligible])
        pool = pool[np.isfinite(pool)]
        self.threshold = float(np.percentile(pool, 97.5))
        self._load_or_compute_benchmark()
        self.ready = True

    # ---------------------------------------------------------------- swap
    def _valid_starts(self, a: str, b: str, hours: int) -> list[int]:
        need = math.ceil(hours * 8 / 12)
        wa, wb = self.bands[a]["worn"], self.bands[b]["worn"]
        both = (wa & wb).astype(int)
        out = []
        for s in range(W2_START, N_HOURS - hours + 1):
            if wa[s:s + hours].sum() >= need and wb[s:s + hours].sum() >= need:
                out.append(s)
        return out

    def _pick_start(self, a, b, hours, rng) -> Optional[int]:
        valid = self._valid_starts(a, b, hours)
        if not valid:
            return None
        off = int(rng.integers(W2_START, N_HOURS - hours + 1))
        after = [s for s in valid if s >= off]
        return after[0] if after else valid[0]

    def _swap_eval(self, a: str, b: str, s: int, hours: int) -> dict:
        fa = {k: v.copy() for k, v in self.bands[a]["feats"].items()}
        fb = self.bands[b]["feats"]
        e = s + hours
        for k in FEATS:
            fa[k][s:e] = fb[k][s:e]
        roll = self.models[a].rolling(fa)
        worn = BandModel._worn(fa)
        flagged = np.isfinite(roll) & (roll > self.threshold) & worn
        wins = _windows(flagged)
        sw = np.zeros(N_HOURS, bool)
        sw[s:e] = True
        sw_worn = sw & worn
        w2 = np.zeros(N_HOURS, bool)
        w2[W2_START:] = True
        fl2 = flagged & w2
        tp = int((fl2 & sw_worn).sum())
        nfl = int(fl2.sum())
        nsw = int(sw_worn.sum())
        first = np.where(flagged & sw)[0]
        return dict(roll=roll, worn=worn, flagged=flagged, wins=wins, sw=sw, sw_worn=sw_worn,
                    precision=(tp / nfl if nfl else None), recall=(tp / nsw if nsw else None),
                    detected=any(ws < e and we > s for ws, we in wins),
                    latency_h=(int(first[0] - s) if len(first) else None),
                    swapped_worn_hours=nsw, false_alarm_hours=int((fl2 & ~sw).sum()))

    def simulate_swap(self, band_a=None, band_b=None, start_index=None, hours: int = 12, seed=None) -> dict:
        if not self.ready:
            raise RuntimeError("cohort not ready")
        rng = np.random.default_rng(seed)
        hours = int(hours)
        if not (1 <= hours <= 72):
            raise ValueError("hours must be 1..72")
        for x in (band_a, band_b):
            if x is not None and x not in self.bands:
                raise ValueError(f"unknown band {x}")
        if band_a is not None and band_a == band_b:
            raise ValueError("band_a and band_b must differ")
        for x in (band_a, band_b):
            if x is not None and not self.bands[x]["eligible"]:
                raise ValueError(f"band {x} is not eligible (needs >= {MIN_WORN} worn hours in baseline and week 2)")
        s = None
        for _ in range(200):
            a = band_a or self.eligible[int(rng.integers(len(self.eligible)))]
            b = band_b or self.eligible[int(rng.integers(len(self.eligible)))]
            if a == b:
                continue
            if start_index is not None:
                s = int(start_index)
                if not (W2_START <= s <= N_HOURS - hours):
                    raise ValueError(f"start_index must be within week 2 ({W2_START}..{N_HOURS - hours})")
            else:
                s = self._pick_start(a, b, hours, rng)
            if s is not None:
                break
        if s is None:
            raise ValueError("no valid swap window for that pair")
        r = self._swap_eval(a, b, s, hours)
        cells = []
        for i in range(N_HOURS):
            if r["sw"][i] and r["worn"][i]:
                cells.append("4" if r["flagged"][i] else "3")
            elif not r["worn"][i]:
                cells.append("0")
            else:
                cells.append("2" if r["flagged"][i] else "1")
        e = s + hours
        return {
            "band_a": a, "band_b": b, "hours": hours,
            "window": {"start_index": s, "end_index": e, "start_local": _iso(s), "end_local": _iso(e)},
            "cells_a": "".join(cells),
            "scores_a": _scores(r["roll"]),
            "flagged_indices": [int(i) for i in np.where(r["flagged"])[0]],
            "anomaly_windows": [{"start_index": int(x), "end_index": int(y)} for x, y in r["wins"]],
            "metrics": {"precision": _r(r["precision"]), "recall": _r(r["recall"]), "detected": bool(r["detected"]),
                        "latency_h": r["latency_h"], "swapped_worn_hours": r["swapped_worn_hours"],
                        "false_alarm_hours": r["false_alarm_hours"]},
            "report": self._report(a, b, s, hours, r),
            "benchmark": self.benchmark,
        }

    def _report(self, a, b, s, hours, r) -> dict:
        la, lb = _label(a), _label(b)
        bl = self.bands[a]
        m = self.models[a]
        bm = self.benchmark
        lines = [
            f"Audit window {_iso(s)} to {_iso(s + hours)} ({hours} h): {lb}'s data was spliced into {la}'s wristband "
            f"(simulated wearer swap on real recordings).",
            f"{la} was scored against its own baseline learned on days 1-5 ({bl['w1']} worn hours) using heart rate "
            f"adjusted for motion and time of day, HRV and respiration.",
        ]
        if r["detected"]:
            lat = f"first flagged {r['latency_h']} h after the swap began" if r["latency_h"] is not None else \
                "flagged around the swap edges"
            lines.append(f"Result: DETECTED. The audit flagged an anomaly window overlapping the swap; {lat}.")
        else:
            lines.append("Result: NOT DETECTED. No anomaly window overlapped the swap; the other wearer looked "
                         "physiologically similar to the baseline owner for these hours.")
        p, rc = r["precision"], r["recall"]
        lines.append(f"{r['swapped_worn_hours']} worn hours were swapped; hour-level recall "
                     f"{'n/a' if rc is None else f'{rc:.0%}'}, precision {'n/a' if p is None else f'{p:.0%}'}.")
        lines.append(f"{r['false_alarm_hours']} flagged hour(s) fell outside the swap in week 2 (false alarms).")
        lines.append(f"Flag threshold {self.threshold:.2f} is a single global value calibrated on days 6-7 only, "
                     f"never on the test week.")
        lines.append(f"Across {bm.get('n_pairs')} spliced pairs the fleet-level detection rate was "
                     f"{bm.get('detection_rate', 0):.0%} with ROC AUC {bm.get('roc_auc', 0):.2f}; clean false-alarm "
                     f"rate {bm.get('clean_false_alarm_rate', 0):.1%} of worn hours.")
        lines.append("Limits: hourly vitals only (no PPG waveform in this dataset), swaps are artificial, and "
                     "similar physiology between two people can evade detection.")
        return {"title": f"Wearer integrity audit: {la}", "lines": lines}

    # ---------------------------------------------------------------- benchmark
    def _csv_key(self) -> dict:
        return {"ver": CACHE_VER, "biometrics": os.stat(self.tidy / "biometrics.csv").st_mtime_ns,
                "motion": os.stat(self.tidy / "motion.csv").st_mtime_ns}

    def _load_or_compute_benchmark(self) -> None:
        cache = CACHE_DIR / "cohort_benchmark.json"
        key = self._csv_key()
        try:
            d = json.loads(cache.read_text())
            if d.get("key") == key and abs(d["benchmark"]["threshold"] - self.threshold) < 1e-9:
                self.benchmark = d["benchmark"]
                return
        except Exception:
            pass
        self.benchmark = self.compute_benchmark()
        try:
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps({"key": key, "benchmark": self.benchmark}))
        except OSError:
            pass

    def compute_benchmark(self, seed: int = 7, hours: int = 12) -> dict:
        rng = np.random.default_rng(seed)
        det, prec, rec, lat = [], [], [], []
        pos_scores = []
        for a in self.eligible:
            for b in self.eligible:
                if a == b:
                    continue
                s = self._pick_start(a, b, hours, rng)
                if s is None:
                    continue
                r = self._swap_eval(a, b, s, hours)
                det.append(r["detected"])
                if r["precision"] is not None:
                    prec.append(r["precision"])
                if r["recall"] is not None:
                    rec.append(r["recall"])
                if r["detected"] and r["latency_h"] is not None:
                    lat.append(r["latency_h"])
                sc = r["roll"][r["sw_worn"]]
                pos_scores.extend(sc[np.isfinite(sc)].tolist())
        neg, flagged_n, worn_n, wins_n = [], 0, 0, 0
        for u in self.eligible:
            rl = self.roll[u][W2_START:]
            worn = self.bands[u]["worn"][W2_START:]
            ok = np.isfinite(rl) & worn
            neg.extend(rl[ok].tolist())
            fl = ok & (rl > self.threshold)
            flagged_n += int(fl.sum())
            worn_n += int(worn.sum())
            wins_n += len(_windows(fl))
        y = np.r_[np.ones(len(pos_scores)), np.zeros(len(neg))]
        auc = float(roc_auc_score(y, np.r_[pos_scores, neg])) if pos_scores and neg else float("nan")
        return {
            "n_pairs": len(det),
            "detection_rate": round(float(np.mean(det)), 4) if det else 0.0,
            "mean_precision": round(float(np.mean(prec)), 4) if prec else 0.0,
            "mean_recall": round(float(np.mean(rec)), 4) if rec else 0.0,
            "median_latency_h": float(np.median(lat)) if lat else None,
            "roc_auc": round(auc, 4),
            "clean_false_alarm_rate": round(flagged_n / max(worn_n, 1), 4),
            "false_windows_per_band_week": round(wins_n / max(len(self.eligible), 1), 4),
            "threshold": round(self.threshold, 4),
            "method": METHOD,
        }

    # ---------------------------------------------------------------- views
    def cohort(self) -> dict:
        days = [(START + pd.Timedelta(days=i)).strftime("%Y-%m-%d") for i in range(14)]
        bands = []
        for u, bd in self.bands.items():
            roll, worn = self.roll[u], bd["worn"]
            flagged = np.isfinite(roll) & (roll > self.threshold) & worn
            cells = "".join("0" if not w else ("2" if f else "1") for w, f in zip(worn, flagged))
            f = bd["feats"]
            base = worn.copy()
            base[BASE_END:] = False

            def med(k):
                a = f[k][base]
                a = a[np.isfinite(a)]
                return round(float(np.median(a)), 1) if len(a) else None
            bands.append({"band_id": u, "label": _label(u), "eligible": bd["eligible"], "cells": cells,
                          "scores": _scores(roll),
                          "baseline": {"resting_hr": med("hr_p10"), "hrv_ms": med("hrv_med"),
                                       "resp_rate": med("brpm_med"),
                                       "worn_hours_w1": bd["w1"], "worn_hours_w2": bd["w2"]}})
        return {"start_local": "2026-11-20T00:00", "hours": N_HOURS, "days": days, "bands": bands,
                "threshold": round(self.threshold, 4), "benchmark": self.benchmark}


def _label(u: str) -> str:
    return "BAND " + u.lstrip("u")


def _r(x):
    return None if x is None else round(float(x), 4)


def _scores(a: np.ndarray) -> list:
    return [None if not np.isfinite(v) else round(float(v), 2) for v in a]
