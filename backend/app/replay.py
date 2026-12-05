"""REPLAY: stream a recordings/*.jsonl file with original inter-packet timing, rebased to now, looping."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

from .config import RECORDINGS_DIR
from .sim import Sim

SAMPLE_NAME = "sample_sim_session.jsonl"
LATEST_NAME = "latest_session.jsonl"


def ensure_sample() -> Path:
    """Generate the (simulated) sample session if missing: 60 s of wearer A."""
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    f = RECORDINGS_DIR / SAMPLE_NAME
    if not f.exists():
        sim = Sim(start_ms=1_796_400_000_000, wearer="A", seed=11)
        sim.random_bursts = False
        with f.open("w") as fh:
            t = sim.cursor_ms
            for _ in range(300):  # 300 * 200 ms
                p = sim.next_packet()
                p["recv_ms"] = int(sim.cursor_ms)
                fh.write(json.dumps(p) + "\n")
    return f


def default_file() -> Path:
    latest = RECORDINGS_DIR / LATEST_NAME
    if latest.exists() and latest.stat().st_size > 0:
        return latest
    return ensure_sample()


def safe_path(name: str) -> Path:
    if "/" in name or "\\" in name or ".." in name or not name:
        raise ValueError("invalid file name")
    p = RECORDINGS_DIR / name
    if not p.is_file():
        raise FileNotFoundError(name)
    return p


def list_recordings() -> list[dict]:
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    out = []
    for p in sorted(RECORDINGS_DIR.glob("*.jsonl")):
        st = p.stat()
        out.append({"name": p.name, "bytes": st.st_size, "modified_ms": int(st.st_mtime * 1000)})
    return out


def _packet_time(p: dict) -> Optional[float]:
    if p.get("samples"):
        return float(p["samples"][0][0])
    if p.get("timestamp_ms") is not None:
        return float(p["timestamp_ms"])
    return None


class Replayer:
    def __init__(self, path: Path):
        self.name = path.name
        self.packets: list[dict] = []
        for line in path.read_text().splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                d = json.loads(line)
            except json.JSONDecodeError:
                continue
            for p in (d if isinstance(d, list) else [d]):
                if _packet_time(p) is not None:
                    self.packets.append(p)
        self.packets.sort(key=lambda p: _packet_time(p))
        if not self.packets:
            raise ValueError("recording has no packets")
        self.t_first = _packet_time(self.packets[0])
        last = _packet_time(self.packets[-1])
        self.length_ms = max(last - self.t_first, 1.0) + 200.0
        self.i = 0
        self.loop_offset = None  # wall_ms - t_first for current loop
        self.loop_no = 0

    def advance_to(self, now_ms: float) -> list[dict]:
        """Packets due by wall time now_ms, timestamps rebased to now and looped."""
        if self.loop_offset is None:
            self.loop_offset = now_ms - self.t_first
        out = []
        while True:
            if self.i >= len(self.packets):
                self.i = 0
                self.loop_offset += self.length_ms
                self.loop_no += 1
                # continue; next iteration decides if the first packet is due
            p = self.packets[self.i]
            t = _packet_time(p) + self.loop_offset
            if t > now_ms:
                break
            out.append(self._rebase(p, self.loop_offset))
            self.i += 1
            if len(out) > 200:
                break
        return out

    @staticmethod
    def _rebase(p: dict, offset: float) -> dict:
        q = dict(p)
        q.pop("recv_ms", None)
        if q.get("samples"):
            q["samples"] = [[t + offset, v] for t, v in q["samples"]]
        if q.get("timestamp_ms") is not None:
            q["timestamp_ms"] = q["timestamp_ms"] + offset
        return q
