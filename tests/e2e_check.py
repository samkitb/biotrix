#!/usr/bin/env python3
"""End-to-end check against a running backend (default http://127.0.0.1:8000).

Usage (from repo root):
    ./.venv/bin/python tests/e2e_check.py [--base http://127.0.0.1:8000]

Prints one PASS/FAIL line per check; exits 1 if any check fails.
Does NOT call the real Sensor Bio token endpoint (only the 401 path).
Leaves the backend in SIM_DEMO with a fresh chain, and deletes the synthetic QA
LIVE recordings it created (device_id "QA") unless --keep-recordings is given.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import math
import random
import sys
import time
from pathlib import Path

import httpx
import websockets

ROOT = Path(__file__).resolve().parents[1]
RECORDINGS = ROOT / "recordings"
BLOCK_FIELDS = ("index", "timestamp_ms", "device_id", "participant_id", "window_hash", "n_samples",
                "confidence", "status", "prev_hash", "block_hash", "signature")
BENCH_KEYS = ("n_pairs", "detection_rate", "mean_precision", "mean_recall", "median_latency_h", "roc_auc",
              "clean_false_alarm_rate", "false_windows_per_band_week", "threshold", "method")
PULSE_STATUSES = {"NOT_ENROLLED", "VERIFIED", "UNVERIFIED_WEARER", "MOTION_GATED"}

RESULTS: list[tuple[str, bool, str]] = []
KEEP_RECORDINGS = False


def check(name: str, ok: bool, detail: str = "") -> bool:
    RESULTS.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  -- {detail}" if detail else ""), flush=True)
    return bool(ok)


class Collector:
    """Reads /ws/client in the background and keeps every message with a receive time."""

    def __init__(self, ws_url: str):
        self.ws_url = ws_url
        self.msgs: list[tuple[float, dict]] = []
        self.hello: dict | None = None
        self._task: asyncio.Task | None = None

    async def start(self):
        self.ws = await websockets.connect(self.ws_url, max_size=2 ** 24)
        first = json.loads(await asyncio.wait_for(self.ws.recv(), 5))
        self.hello = first
        self._task = asyncio.create_task(self._run())

    async def _run(self):
        try:
            async for raw in self.ws:
                self.msgs.append((time.time(), json.loads(raw)))
        except Exception:
            pass

    def frames(self, since: float = 0.0) -> list[dict]:
        return [m for t, m in self.msgs if t >= since and m.get("type") == "frame"]

    async def wait_for(self, pred, timeout: float, since: float) -> dict | None:
        end = time.time() + timeout
        while time.time() < end:
            for f in self.frames(since):
                if pred(f):
                    return f
            await asyncio.sleep(0.2)
        return None

    async def stop(self):
        await self.ws.close()
        if self._task:
            await asyncio.wait([self._task], timeout=2)


def summarize(frames: list[dict]) -> str:
    return ",".join(f"{f['status']}:{f.get('confidence')}" for f in frames[-8:])


def pulse_wave(t_s: float, state: dict) -> float:
    """Pulse-like synthetic PPG (two-gaussian beat, ~70 bpm with jitter, inverted like raw PPG)."""
    phase = state["phase"]
    dt = t_s - state["last_t"]
    state["last_t"] = t_s
    phase += dt / state["rr"]
    if phase >= 1.0:
        phase -= 1.0
        state["rr"] = (60.0 / 70.0) * (1 + random.uniform(-0.03, 0.03))
    state["phase"] = phase
    p = (math.exp(-((phase - 0.2) / 0.08) ** 2) + 0.4 * math.exp(-((phase - 0.5) / 0.11) ** 2))
    resp = 0.12 * math.sin(2 * math.pi * 0.25 * t_s)
    return 30000.0 - 1000.0 * (p + resp + random.gauss(0, 0.02))


async def main(base: str) -> int:
    ws_base = base.replace("http://", "ws://").replace("https://", "wss://")
    async with httpx.AsyncClient(base_url=base, timeout=30) as c:
        # ---------------------------------------------------------------- health / state
        try:
            r = await c.get("/api/health")
            check("health", r.status_code == 200 and r.json().get("ok") is True, f"{r.status_code} {r.text[:60]}")
        except Exception as e:
            check("health", False, repr(e))
            return 1
        r = await c.get("/api/state")
        st = r.json()
        keys = {"mode", "replay_file", "sim_wearer", "enrolled", "participant_id", "verify_threshold",
                "snr_gate_db", "chain_length", "public_key_hex", "live_clients", "ingest_connected"}
        check("state shape", r.status_code == 200 and keys <= set(st), f"missing={keys - set(st)}")

        # ---------------------------------------------------------------- reset to clean SIM_DEMO
        await c.post("/api/sim/swap", json={"wearer": "A"})
        await c.post("/api/enroll/clear")
        await c.post("/api/config", json={"verify_threshold": 60, "snr_gate_db": 10})
        await c.post("/api/mode", json={"mode": "SIM_DEMO"})
        await c.post("/api/chain/reset")
        t_mode = time.time()

        col = Collector(f"{ws_base}/ws/client")
        await col.start()
        h = col.hello or {}
        check("ws/client hello", h.get("type") == "hello" and isinstance(h.get("state"), dict)
              and isinstance(h.get("chain"), list) and "template_beat" in h, f"keys={sorted(h)}")

        # ---------------------------------------------------------------- frame rate
        t0 = time.time()
        await asyncio.sleep(6.0)
        fr = col.frames(t0 + 0.5)
        span = time.time() - (t0 + 0.5)
        rate = len(fr) / span
        fgaps = [b["timestamp_ms"] - a["timestamp_ms"] for a, b in zip(fr, fr[1:])]
        check("frames >=1/s", len(fr) >= 4 and fgaps and max(fgaps) <= 1300,
              f"{len(fr)} frames in {span:.1f}s ({rate:.2f}/s), max gap {max(fgaps) if fgaps else None} ms")
        check("frames simulated=true in SIM_DEMO", fr and all(f.get("simulated") is True and f.get("mode") == "SIM_DEMO"
                                                               for f in fr), f"n={len(fr)}")

        # ---------------------------------------------------------------- enroll -> VERIFIED
        await asyncio.sleep(max(0.0, 8.0 - (time.time() - t_mode)))
        er = None
        for _ in range(4):
            er = await c.post("/api/enroll", json={"participant_id": "QA PARTICIPANT", "seconds": 8})
            if er.status_code == 200:
                break
            await asyncio.sleep(2)
        ej = er.json() if er is not None else {}
        check("enroll 200", er is not None and er.status_code == 200 and ej.get("enrolled") is True
              and len(ej.get("template_beat") or []) == 50 and len(ej.get("salt_fingerprint", "")) == 16,
              f"{er.status_code if er else None} n_beats={ej.get('n_beats')}")
        t_en = time.time()
        f = await col.wait_for(lambda f: f["status"] == "VERIFIED" and (f.get("confidence") or 0) >= 85, 10, t_en)
        check("VERIFIED conf>=85 within 10s of enroll", f is not None,
              f"after {f['timestamp_ms'] / 1000 - t_en:.1f}s conf={f['confidence']}" if f else summarize(col.frames(t_en)))

        # ---------------------------------------------------------------- swap -> UNVERIFIED_WEARER
        r = await c.post("/api/sim/swap", json={"wearer": "B"})
        t_sw = time.time()
        check("sim/swap B", r.status_code == 200 and r.json().get("wearer") == "B", r.text[:60])
        f = await col.wait_for(lambda f: f["status"] == "UNVERIFIED_WEARER" and f.get("sim_wearer") == "B", 10, t_sw)
        check("UNVERIFIED_WEARER within 10s of swap", f is not None,
              f"after {f['timestamp_ms'] / 1000 - t_sw:.1f}s conf={f['confidence']}" if f else summarize(col.frames(t_sw)))

        # ---------------------------------------------------------------- swap back + motion -> MOTION_GATED
        await c.post("/api/sim/swap", json={"wearer": "A"})
        t_back = time.time()
        f = await col.wait_for(lambda f: f["status"] == "VERIFIED", 15, t_back)
        check("re-VERIFIED after swap back", f is not None,
              f"after {f['timestamp_ms'] / 1000 - t_back:.1f}s" if f else summarize(col.frames(t_back)))
        r = await c.post("/api/sim/motion", json={"seconds": 4})
        t_mo = time.time()
        f = await col.wait_for(lambda f: f["status"] == "MOTION_GATED", 8, t_mo)
        check("MOTION_GATED after /api/sim/motion", r.status_code == 200 and f is not None,
              f"snr={f['snr_db']}" if f else summarize(col.frames(t_mo)))
        await asyncio.sleep(5)  # let the burst finish

        wl = sorted({len(f.get("waveform") or []) for f in col.frames(t_mode + 7)})
        check("frame waveform 250 pts once >5s buffered", wl == [250], f"lengths seen={wl}")

        # ---------------------------------------------------------------- audit blocks
        blk_frames = [(m["timestamp_ms"], m["audit_block"]) for m in col.frames(t_mode) if m.get("audit_block")]
        gaps = [b[0] - a[0] for a, b in zip(blk_frames, blk_frames[1:])]
        check("audit blocks every ~5s", len(blk_frames) >= 4 and all(4000 <= g <= 6500 for g in gaps),
              f"n={len(blk_frames)} gaps_ms={gaps[:6]}")
        bad = [b["index"] for _, b in blk_frames if not all(k in b for k in BLOCK_FIELDS)]
        check("audit blocks have all Block fields", blk_frames and not bad, f"bad={bad[:5]}")
        statuses = sorted({b["status"] for _, b in blk_frames})
        check("block statuses cover VERIFIED/QUARANTINED", {"VERIFIED", "QUARANTINED"} <= set(statuses), str(statuses))

        # ---------------------------------------------------------------- chain verify / tamper / domino
        v = (await c.get("/api/chain/verify")).json()
        check("chain/verify ok before tamper", v.get("ok") is True and v.get("first_break") is None
              and v.get("valid_count") == v.get("length"), f"len={v.get('length')} valid={v.get('valid_count')}")
        ch = (await c.get("/api/chain", params={"limit": 50})).json()
        idxs = [b["index"] for b in ch["blocks"]]
        ti = idxs[-3] if len(idxs) >= 3 else idxs[0]
        tr = await c.post(f"/api/chain/tamper/{ti}", json={"field": "status"})
        tj = tr.json()
        check("tamper 200", tr.status_code == 200 and tj.get("tampered_index") == ti and tj.get("old") != tj.get("new"),
              json.dumps(tj)[:120])
        r404 = await c.post("/api/chain/tamper/999999", json={})
        check("tamper bad index 404", r404.status_code == 404, str(r404.status_code))
        v = (await c.get("/api/chain/verify")).json()
        by = {b["index"]: b for b in v["blocks"]}
        after = [i for i in by if i > ti + 1]
        ok_dom = (v.get("ok") is False and v.get("first_break") == ti
                  and by[ti]["reason"] == "SIGNATURE_INVALID" and by[ti]["hash_ok"] and not by[ti]["sig_ok"]
                  and (ti + 1 not in by or by[ti + 1]["reason"] == "BROKEN_LINK")
                  and all(by[i]["reason"] == "UNTRUSTED_UPSTREAM" and not by[i]["valid"] for i in after)
                  and all(by[i]["valid"] for i in by if i < ti))
        check("verify domino (SIG_INVALID@i, BROKEN_LINK@i+1, UNTRUSTED_UPSTREAM after, ok=false)", ok_dom,
              f"i={ti} reasons={[(i, by[i]['reason']) for i in sorted(by) if i >= ti][:5]}")
        rr = await c.post("/api/chain/reset")
        st = (await c.get("/api/state")).json()
        check("chain/reset", rr.status_code == 200 and rr.json().get("length") == 0 and st["chain_length"] <= 1,
              f"chain_length now {st['chain_length']}")
        check("chain_reset pushed on ws", any(m.get("type") == "chain_reset" for _, m in col.msgs), "")

        # ---------------------------------------------------------------- cohort
        r = await c.get("/api/cohort", timeout=120)
        co = r.json() if r.status_code == 200 else {}
        bands = co.get("bands", [])
        ok = (r.status_code == 200 and co.get("hours") == 336 and len(co.get("days", [])) == 14 and bands
              and all(len(b["cells"]) == 336 and set(b["cells"]) <= set("012") and len(b["scores"]) == 336
                      for b in bands)
              and set(BENCH_KEYS) <= set(co.get("benchmark", {})))
        bm = co.get("benchmark", {})
        n_elig = sum(1 for b in bands if b.get("eligible"))
        check("cohort shape", ok, f"bands={len(bands)} eligible={n_elig}")
        print("      benchmark: " + json.dumps({k: bm.get(k) for k in BENCH_KEYS if k != "method"}), flush=True)
        r = await c.post("/api/cohort/simulate-swap", json={"seed": 7}, timeout=120)
        sw = r.json() if r.status_code == 200 else {}
        m = sw.get("metrics", {})
        w = sw.get("window", {})
        ok = (r.status_code == 200 and len(sw.get("cells_a", "")) == 336 and set(sw["cells_a"]) <= set("01234")
              and len(sw.get("scores_a", [])) == 336 and w.get("end_index", 0) - w.get("start_index", 0) == sw.get("hours")
              and {"precision", "recall", "detected", "latency_h", "swapped_worn_hours", "false_alarm_hours"} <= set(m)
              and 6 <= len(sw.get("report", {}).get("lines", [])) <= 10 and set(BENCH_KEYS) <= set(sw.get("benchmark", {})))
        check("cohort/simulate-swap shape+metrics", ok,
              f"{sw.get('band_a')}<-{sw.get('band_b')} win={w.get('start_index')}-{w.get('end_index')} metrics={m}")

        # ---------------------------------------------------------------- REPLAY
        r = await c.post("/api/mode", json={"mode": "REPLAY", "file": "sample_sim_session.jsonl"})
        t_rp = time.time()
        check("mode REPLAY", r.status_code == 200 and r.json().get("mode") == "REPLAY"
              and r.json().get("replay_file") == "sample_sim_session.jsonl", r.text[:100])
        await asyncio.sleep(7)
        fr = [f for f in col.frames(t_rp) if f["mode"] == "REPLAY"]
        check("REPLAY produces frames", len(fr) >= 5 and any(f["status"] != "ACQUIRING" for f in fr)
              and all(f["simulated"] for f in fr), f"n={len(fr)} statuses={sorted({f['status'] for f in fr})}")
        rbad = await c.post("/api/mode", json={"mode": "REPLAY", "file": "../CONTRACTS.md"})
        check("REPLAY rejects path traversal", rbad.status_code in (400, 404), str(rbad.status_code))
        r = await c.post("/api/mode", json={"mode": "SIM_DEMO"})
        check("back to SIM_DEMO", r.status_code == 200 and r.json().get("mode") == "SIM_DEMO", "")

        # ---------------------------------------------------------------- LIVE + synthetic ingest
        r = await c.post("/api/mode", json={"mode": "LIVE"})
        t_lv = time.time()
        latest = RECORDINGS / "latest_session.jsonl"
        size0 = latest.stat().st_size if latest.exists() else -1
        check("mode LIVE", r.status_code == 200 and r.json().get("mode") == "LIVE", f"latest size at start={size0}")
        sent = 0
        st_w = {"phase": 0.0, "last_t": time.time(), "rr": 60 / 70}
        async with websockets.connect(f"{ws_base.replace('localhost', '127.0.0.1')}/ws/ingest") as ing:
            await asyncio.sleep(0.3)
            st = (await c.get("/api/state")).json()
            check("ingest_connected in state", st.get("ingest_connected") is True, "")
            t_next = time.time()
            ts = int(time.time() * 1000)
            end = time.time() + 20
            while time.time() < end:
                samples = []
                for _ in range(10):
                    ts += 20
                    samples.append([ts, round(pulse_wave(ts / 1000.0, st_w), 2)])
                await ing.send(json.dumps({"type": "ppg", "device_id": "QA", "samples": samples,
                                           "snr_db": 18, "hr_bpm": 70}))
                sent += 1
                t_next += 0.2
                await asyncio.sleep(max(0.0, t_next - time.time()))
        fr = [f for f in col.frames(t_lv) if f["mode"] == "LIVE"]
        stats = [f["status"] for f in fr]
        check("LIVE frames leave ACQUIRING (pulse detected)", any(s in PULSE_STATUSES for s in stats),
              f"sent={sent} packets; statuses={stats}")
        hrs = [f["hr_bpm"] for f in fr if f.get("hr_bpm")]
        check("LIVE frames simulated=false", fr and all(f["simulated"] is False for f in fr), f"hr_bpm seen={hrs[-3:]}")
        lines = latest.read_text().count("\n") if latest.exists() else 0
        check("recordings/latest_session.jsonl grows", latest.exists() and latest.stat().st_size > max(size0, 0)
              and lines >= sent * 0.9, f"{lines} lines for {sent} packets")
        r = await c.post("/api/mode", json={"mode": "SIM_DEMO"})
        check("back to SIM_DEMO after LIVE", r.json().get("mode") == "SIM_DEMO", "")
        # Remove the synthetic QA recordings so REPLAY's default doesn't pick them up as "real" data.
        if not KEEP_RECORDINGS:
            for fp in [latest, *RECORDINGS.glob("session_*.jsonl")]:
                try:
                    if fp.stat().st_mtime >= t_lv - 1 and all(json.loads(ln).get("device_id") == "QA"
                                                              for ln in fp.read_text().splitlines() if ln.strip()):
                        fp.unlink()
                except (OSError, ValueError):
                    pass

        # ---------------------------------------------------------------- SDK token auth (never with real secret)
        r = await c.post("/api/sdk/token")
        check("sdk/token without secret -> 401", r.status_code == 401, str(r.status_code))
        r = await c.post("/api/sdk/token", headers={"X-Bridge-Secret": "wrong-secret"})
        check("sdk/token wrong secret -> 401", r.status_code == 401, str(r.status_code))

        await col.stop()
        await c.post("/api/enroll/clear")
        await c.post("/api/chain/reset")

    n_fail = sum(1 for _, ok, _ in RESULTS if not ok)
    print(f"\n{len(RESULTS) - n_fail}/{len(RESULTS)} checks passed", flush=True)
    return 1 if n_fail else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    ap.add_argument("--keep-recordings", action="store_true", help="keep the synthetic QA LIVE recordings")
    a = ap.parse_args()
    KEEP_RECORDINGS = a.keep_recordings
    sys.exit(asyncio.run(main(a.base)))
