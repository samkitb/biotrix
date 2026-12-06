"""FastAPI app: REST + WebSockets + one background loop (~20 Hz)."""
from __future__ import annotations

import asyncio
import hmac
import json
import threading
import time
from contextlib import asynccontextmanager
from typing import Any, Optional

from fastapi import Body, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import config, replay, sdk_token
from .cohort_engine import CohortEngine
from .crypto_chain import STATUS_MAP, Chain
from .signal_engine import NotEnoughBeats, SignalEngine
from .sim import Sim

BLOCK_EVERY_MS = 5000
ANALYZE_EVERY_MS = 1000
LIVE_STALE_MS = 3000


class AppState:
    def __init__(self):
        self.mode = "SIM_DEMO"
        self.replay_file: Optional[str] = None
        self.sim_wearer = "A"
        self.sim_hr_offset = 0.0
        self.engine = SignalEngine()
        self.chain = Chain(config.MAX_BLOCKS)
        self.sim: Optional[Sim] = Sim(wearer="A")
        self.replayer: Optional[replay.Replayer] = None
        self.clients: set = set()
        self.ingest_count = 0
        self.last_analysis_ms = 0.0
        self.last_block_ms = 0.0
        self.last_live_packet_ms = 0.0
        self.live_fh = None
        self.live_latest_fh = None
        self.last_frame: Optional[dict] = None
        self.template_source: Optional[str] = None   # mode the template was enrolled in
        self.template_device: Optional[str] = None   # band it was enrolled on
        self.live_device: Optional[str] = None       # device_id from the bridge's latest packet

    # ---- band / link info for the UI
    def device(self) -> Optional[str]:
        if self.mode == "SIM_DEMO":
            return "SIM-BAND-01"
        if self.mode == "LIVE":
            return self.live_device
        return "REPLAY"

    def link(self, now_ms: float) -> tuple[str, Optional[int]]:
        """SIM / REPLAY, or for LIVE: NO_BRIDGE (phone app not connected), NO_DATA (connected, band silent), STREAMING."""
        if self.mode != "LIVE":
            return ("SIM" if self.mode == "SIM_DEMO" else "REPLAY"), None
        age = int(now_ms - self.last_live_packet_ms) if self.last_live_packet_ms else None
        if self.ingest_count == 0:
            return "NO_BRIDGE", age
        if age is None or age > LIVE_STALE_MS:
            return "NO_DATA", age
        return "STREAMING", age

    # ---- views
    def state_dict(self) -> dict:
        e = self.engine
        return {"mode": self.mode, "replay_file": self.replay_file, "sim_wearer": self.sim_wearer,
                "enrolled": e.template is not None,
                "participant_id": e.template.participant_id if e.template else None,
                "verify_threshold": e.verify_threshold, "snr_gate_db": e.snr_gate_db,
                "chain_length": len(self.chain), "public_key_hex": self.chain.public_key_hex,
                "live_clients": len(self.clients), "ingest_connected": self.ingest_count > 0,
                "device_id": self.device(), "template_source": self.template_source if e.template else None,
                "template_device": self.template_device if e.template else None,
                "sim_hr_offset": self.sim_hr_offset}

    # ---- modes
    def close_recording(self) -> None:
        for fh in (self.live_fh, self.live_latest_fh):
            try:
                if fh:
                    fh.close()
            except OSError:
                pass
        self.live_fh = self.live_latest_fh = None

    def set_mode(self, mode: str, file: Optional[str] = None) -> None:
        self.close_recording()
        self.engine.reset_signal()
        self.last_analysis_ms = 0.0
        self.sim = self.replayer = None
        self.replay_file = None
        self.mode = mode
        now = time.time() * 1000
        if mode == "SIM_DEMO":
            self.sim = Sim(wearer=self.sim_wearer)
            self.sim.hr_offset = self.sim_hr_offset
        elif mode == "REPLAY":
            path = replay.safe_path(file) if file else replay.default_file()
            self.replayer = replay.Replayer(path)
            self.replay_file = path.name
        elif mode == "LIVE":
            config.RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
            self.live_fh = open(config.RECORDINGS_DIR / f"session_{int(now)}.jsonl", "a")
            self.live_latest_fh = open(config.RECORDINGS_DIR / replay.LATEST_NAME, "w")
            self.last_live_packet_ms = 0.0
            self.live_device = None

    def live_packet(self, p: dict) -> None:
        if self.mode != "LIVE":
            return
        now = time.time() * 1000
        self.last_live_packet_ms = now
        if p.get("device_id"):
            self.live_device = str(p["device_id"])
        line = json.dumps({**p, "recv_ms": int(now)}) + "\n"
        for fh in (self.live_fh, self.live_latest_fh):
            if fh:
                fh.write(line)
                fh.flush()
        self.engine.add_packet(p)

    # ---- one loop iteration; returns a frame when analysis ran
    def step(self, now_ms: float) -> Optional[dict]:
        if self.mode == "SIM_DEMO" and self.sim:
            for p in self.sim.advance_to(now_ms):
                self.engine.add_packet(p)
        elif self.mode == "REPLAY" and self.replayer:
            for p in self.replayer.advance_to(now_ms):
                self.engine.add_packet(p)
        if now_ms - self.last_analysis_ms < ANALYZE_EVERY_MS:
            return None
        self.last_analysis_ms = now_ms
        return self.make_frame(now_ms)

    def make_frame(self, now_ms: float, engine_now: Optional[float] = None) -> dict:
        e = self.engine
        f = e.update(engine_now)
        engine_ts = f["timestamp_ms"]
        f["timestamp_ms"] = int(now_ms)
        if self.mode == "LIVE" and now_ms - self.last_live_packet_ms > LIVE_STALE_MS:
            f.update(status="NO_PULSE", confidence=None, similarity=None, snr_db=None, hr_bpm=None,
                     live_beat=None, waveform=[])
        simulated = self.mode == "SIM_DEMO" or (self.mode == "REPLAY" and "sim" in (self.replay_file or ""))
        link, age = self.link(now_ms)
        f.update({"type": "frame", "mode": self.mode, "simulated": simulated,
                  "device_id": self.device(), "link": link, "last_packet_age_ms": age,
                  "participant_id": e.template.participant_id if e.template else None,
                  "sim_wearer": self.sim_wearer if self.mode == "SIM_DEMO" else None,
                  "audit_block": None})
        if self.last_block_ms == 0.0:
            self.last_block_ms = now_ms
        elif now_ms - self.last_block_ms >= BLOCK_EVERY_MS:
            self.last_block_ms = now_ms
            wh, n = e.window_hash(engine_ts or None)
            f["audit_block"] = self.chain.append(
                device_id=e.device_id if self.mode != "SIM_DEMO" else "SIM-BAND-01",
                participant_id=f["participant_id"], window_hash=wh, n_samples=n,
                confidence=f["confidence"], status=STATUS_MAP[f["status"]],
                timestamp_ms=int(now_ms))
        self.last_frame = f
        return f


S = AppState()


def reset_state() -> AppState:
    global S
    S.close_recording()
    S = AppState()
    return S


# ------------------------------------------------------------------ broadcasting
async def broadcast(msg: dict) -> None:
    if not S.clients:
        return
    text = json.dumps(msg)
    clients = list(S.clients)

    async def send(ws):
        try:
            await asyncio.wait_for(ws.send_text(text), 2.0)
            return None
        except Exception:
            return ws
    for dead in await asyncio.gather(*(send(c) for c in clients)):
        if dead is not None:
            S.clients.discard(dead)


async def main_loop() -> None:
    while True:
        try:
            now = time.time() * 1000
            frame = S.step(now)
            if frame is not None:
                await broadcast(frame)
        except asyncio.CancelledError:
            raise
        except Exception as ex:  # keep the loop alive
            print("loop error:", type(ex).__name__, ex)
        await asyncio.sleep(0.05)


# ------------------------------------------------------------------ cohort (lazy, thread-safe)
_cohort: Optional[CohortEngine] = None
_cohort_lock = threading.Lock()
_cohort_error: Optional[str] = None


def _ensure_cohort_sync() -> CohortEngine:
    global _cohort, _cohort_error
    with _cohort_lock:
        if _cohort is None:
            c = CohortEngine()
            try:
                c.load()
            except Exception as ex:
                _cohort_error = f"{type(ex).__name__}: {ex}"
                raise
            _cohort = c
        return _cohort


async def get_cohort() -> CohortEngine:
    try:
        return await asyncio.to_thread(_ensure_cohort_sync)
    except Exception as ex:
        raise HTTPException(503, f"cohort data unavailable: {type(ex).__name__}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await asyncio.to_thread(replay.ensure_sample)
    loop_task = asyncio.create_task(main_loop())
    cohort_task = asyncio.create_task(asyncio.to_thread(_safe_cohort))
    try:
        yield
    finally:
        loop_task.cancel()
        S.close_recording()
        try:
            await loop_task
        except asyncio.CancelledError:
            pass
        del cohort_task


def _safe_cohort():
    try:
        _ensure_cohort_sync()
    except Exception:
        pass


app = FastAPI(title="Wearer Integrity Backend", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# ------------------------------------------------------------------ models
class ModeReq(BaseModel):
    mode: str
    file: Optional[str] = None


class EnrollReq(BaseModel):
    participant_id: str = "PARTICIPANT 01"
    seconds: int = 15
    salt: Optional[str] = None


class SwapReq(BaseModel):
    wearer: Optional[str] = None


class MotionReq(BaseModel):
    seconds: float = 4.0


class HrReq(BaseModel):
    delta: float = 0.0


class ConfigReq(BaseModel):
    verify_threshold: Optional[float] = None
    snr_gate_db: Optional[float] = None


class TamperReq(BaseModel):
    field: str = "status"


class SimSwapReq(BaseModel):
    band_a: Optional[str] = None
    band_b: Optional[str] = None
    start_index: Optional[int] = None
    hours: int = 12
    seed: Optional[int] = None


# ------------------------------------------------------------------ REST
@app.get("/api/health")
async def health():
    return {"ok": True}


@app.get("/api/state")
async def get_state():
    return S.state_dict()


async def _push_state():
    await broadcast({"type": "state", "state": S.state_dict()})


@app.post("/api/mode")
async def post_mode(req: ModeReq):
    if req.mode not in ("SIM_DEMO", "LIVE", "REPLAY"):
        raise HTTPException(400, "mode must be SIM_DEMO, LIVE or REPLAY")
    try:
        S.set_mode(req.mode, req.file)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except FileNotFoundError:
        raise HTTPException(404, "recording not found")
    await _push_state()
    return S.state_dict()


@app.get("/api/recordings")
async def recordings():
    return {"files": replay.list_recordings()}


def _sim_enroll(req: "EnrollReq") -> dict:
    """SIM_DEMO: the enrolled participant is wearer A by definition.

    Previously enrollment captured whatever wearer was streaming, so enrolling while the sim was on
    B made the imposter the template (B then 'verified' at cosine 1.000). We now switch the sim back to
    A and build the template from a clean, motion-free 20 s capture of wearer A in a scratch engine.
    """
    S.sim_wearer = "A"
    if S.sim:
        S.sim.set_wearer("A")
    scratch_sim = Sim(start_ms=0, wearer="A")
    scratch_sim.random_bursts = False
    scratch = SignalEngine(S.engine.verify_threshold, S.engine.snr_gate_db)
    t = 0.0
    for _ in range(20 * 5):
        scratch.add_packet(scratch_sim.next_packet())
        t = scratch_sim.cursor_ms
        if int(t) % 1000 == 0:
            scratch.update(t)
    res = scratch.enroll(req.seconds, req.participant_id, req.salt, now_ms=t)
    S.engine.template = scratch.template
    S.engine.ema = None
    S.engine.last_sim = None
    return res


@app.post("/api/enroll")
async def enroll(req: Optional[EnrollReq] = Body(default=None)):
    req = req or EnrollReq()
    if not (3 <= req.seconds <= 30):
        raise HTTPException(400, "seconds must be 3..30")
    try:
        if S.mode == "SIM_DEMO":
            res = _sim_enroll(req)
        else:
            res = S.engine.enroll(req.seconds, req.participant_id, req.salt)
    except NotEnoughBeats as e:
        raise HTTPException(409, str(e))
    S.template_source, S.template_device = S.mode, S.device()
    await _push_state()
    return res


@app.post("/api/enroll/clear")
async def enroll_clear():
    S.engine.clear_template()
    await _push_state()
    return {"enrolled": False}


@app.post("/api/sim/swap")
async def sim_swap(req: Optional[SwapReq] = Body(default=None)):
    w = req.wearer if req else None
    if w is not None and w not in ("A", "B"):
        raise HTTPException(400, "wearer must be A or B")
    S.sim_wearer = w or ("B" if S.sim_wearer == "A" else "A")
    if S.sim:
        S.sim.set_wearer(S.sim_wearer)
    await _push_state()
    return {"wearer": S.sim_wearer}


@app.post("/api/sim/motion")
async def sim_motion(req: Optional[MotionReq] = Body(default=None)):
    secs = req.seconds if req else 4.0
    if S.sim:
        S.sim.motion(max(0.5, min(secs, 30.0)))
    return {"ok": True}


@app.post("/api/sim/hr")
async def sim_hr(req: Optional[HrReq] = Body(default=None)):
    """Stage demo: shift the simulated wearer's heart rate by delta bpm (0 resets). Sim mode only."""
    S.sim_hr_offset = max(-30.0, min(req.delta if req else 0.0, 60.0))
    if S.sim:
        S.sim.hr_offset = S.sim_hr_offset
    await broadcast({"type": "state", "state": S.state_dict()})
    return {"ok": True, "sim_hr_offset": S.sim_hr_offset}


@app.post("/api/config")
async def post_config(req: Optional[ConfigReq] = Body(default=None)):
    if req:
        if req.verify_threshold is not None:
            if not (0 <= req.verify_threshold <= 100):
                raise HTTPException(400, "verify_threshold must be 0..100")
            S.engine.verify_threshold = float(req.verify_threshold)
        if req.snr_gate_db is not None:
            if not (-20 <= req.snr_gate_db <= 60):
                raise HTTPException(400, "snr_gate_db out of range")
            S.engine.snr_gate_db = float(req.snr_gate_db)
    await _push_state()
    return {"verify_threshold": S.engine.verify_threshold, "snr_gate_db": S.engine.snr_gate_db}


@app.get("/api/chain")
async def get_chain(limit: int = Query(50, ge=1, le=config.MAX_BLOCKS)):
    return {"public_key_hex": S.chain.public_key_hex, "length": len(S.chain), "blocks": S.chain.tail(limit)}


@app.get("/api/chain/verify")
async def chain_verify():
    return S.chain.verify()


@app.post("/api/chain/tamper/{block_index}")
async def chain_tamper(block_index: int, req: Optional[TamperReq] = Body(default=None)):
    field = req.field if req else "status"
    if field not in ("status", "confidence"):
        raise HTTPException(400, "field must be status or confidence")
    try:
        return S.chain.tamper(block_index, field)
    except KeyError:
        raise HTTPException(404, "no such block")


@app.post("/api/chain/reset")
async def chain_reset():
    S.chain.reset()
    await broadcast({"type": "chain_reset"})
    await _push_state()
    return {"length": 0}


@app.get("/api/chain/export")
async def chain_export():
    return S.chain.export()


@app.post("/api/sdk/token")
async def sdk_token_endpoint(x_bridge_secret: Optional[str] = Header(default=None)):
    if not x_bridge_secret or not hmac.compare_digest(x_bridge_secret.encode(), config.BRIDGE_SECRET.encode()):
        raise HTTPException(401, "bad bridge secret")
    try:
        return await sdk_token.mint_sdk_token()
    except sdk_token.SdkTokenError as e:
        raise HTTPException(e.status, e.detail)


@app.get("/api/cohort")
async def cohort():
    return (await get_cohort()).cohort()


@app.get("/api/cohort/benchmark")
async def cohort_benchmark():
    return (await get_cohort()).benchmark


@app.post("/api/cohort/simulate-swap")
async def cohort_swap(req: Optional[SimSwapReq] = Body(default=None)):
    req = req or SimSwapReq()
    c = await get_cohort()
    try:
        return await asyncio.to_thread(c.simulate_swap, req.band_a, req.band_b, req.start_index,
                                       req.hours, req.seed)
    except ValueError as e:
        raise HTTPException(400, str(e))


# ------------------------------------------------------------------ WebSockets
@app.websocket("/ws/client")
async def ws_client(ws: WebSocket):
    await ws.accept()
    S.clients.add(ws)
    try:
        await ws.send_text(json.dumps({"type": "hello", "state": S.state_dict(), "chain": S.chain.tail(30),
                                       "template_beat": S.engine._template_beat()}))
        await _push_state()
        while True:
            await ws.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:
        pass
    finally:
        S.clients.discard(ws)


@app.websocket("/ws/ingest")
async def ws_ingest(ws: WebSocket, secret: Optional[str] = None):
    host = ws.client.host if ws.client else ""
    if host not in ("127.0.0.1", "::1"):
        if not secret or not hmac.compare_digest(secret.encode(), config.BRIDGE_SECRET.encode()):
            await ws.close(code=1008)
            return
    await ws.accept()
    S.ingest_count += 1
    await _push_state()
    try:
        while True:
            text = await ws.receive_text()
            try:
                d = json.loads(text)
            except ValueError:
                continue
            for p in (d if isinstance(d, list) else [d]):
                if isinstance(p, dict):
                    try:
                        S.live_packet(p)
                    except Exception:
                        pass
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        S.ingest_count = max(0, S.ingest_count - 1)
        await _push_state()
