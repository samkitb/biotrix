import numpy as np
import pytest

from app.signal_engine import NotEnoughBeats, SignalEngine, make_projection, cosine
from app.sim import Sim

T0 = 1_796_400_000_000


def make_sim(wearer="A", seed=3):
    s = Sim(start_ms=T0, wearer=wearer, seed=seed)
    s.random_bursts = False
    return s


def drive(eng, sim, seconds):
    """Feed simulated packets (5/s) and analyse once per simulated second. No wall clock."""
    frames = []
    for _ in range(int(seconds)):
        for _ in range(5):
            eng.add_packet(sim.next_packet())
        frames.append(eng.update(sim.cursor_ms))
    return frames


def test_not_enrolled_then_enroll_verifies_within_10s():
    eng, sim = SignalEngine(), make_sim()
    frames = drive(eng, sim, 12)
    assert frames[0]["status"] == "ACQUIRING"
    assert frames[-1]["status"] == "NOT_ENROLLED"
    res = eng.enroll(10, now_ms=sim.cursor_ms)
    assert res["n_beats"] >= 6 and len(res["template_beat"]) == 50 and len(res["salt_fingerprint"]) == 16
    frames = drive(eng, sim, 10)
    assert frames[-1]["confidence"] >= 85 and frames[-1]["status"] == "VERIFIED"
    assert frames[-1]["live_beat"] is not None and len(frames[-1]["waveform"]) == 250


def test_swap_to_B_unverified_within_8s():
    eng, sim = SignalEngine(), make_sim()
    drive(eng, sim, 12)
    eng.enroll(10, now_ms=sim.cursor_ms)
    assert drive(eng, sim, 10)[-1]["confidence"] >= 85
    sim.set_wearer("B")
    frames = drive(eng, sim, 8)
    assert frames[-1]["confidence"] < 30
    assert frames[-1]["status"] == "UNVERIFIED_WEARER"


def test_motion_burst_is_gated_and_freezes_ema():
    eng, sim = SignalEngine(), make_sim()
    drive(eng, sim, 12)
    eng.enroll(10, now_ms=sim.cursor_ms)
    before = drive(eng, sim, 6)[-1]["confidence"]
    sim.motion(4)
    frames = drive(eng, sim, 4)
    assert any(f["status"] == "MOTION_GATED" for f in frames)
    gated = [f for f in frames if f["status"] == "MOTION_GATED"]
    assert all(abs(f["confidence"] - before) < 1e-6 for f in gated)
    after = drive(eng, sim, 10)
    assert after[-1]["status"] == "VERIFIED"


def test_enroll_without_beats_raises():
    eng = SignalEngine()
    with pytest.raises(NotEnoughBeats):
        eng.enroll(15)
    sim = make_sim()
    drive(eng, sim, 2)
    with pytest.raises(NotEnoughBeats):
        eng.enroll(15, now_ms=sim.cursor_ms)


def test_mode_reset_keeps_template():
    eng, sim = SignalEngine(), make_sim()
    drive(eng, sim, 12)
    eng.enroll(10, now_ms=sim.cursor_ms)
    eng.reset_signal()
    assert eng.template is not None and eng.ema is None and not eng.history and not eng.buf


def test_cancelable_template_properties():
    R1, R2 = make_projection("salt-1"), make_projection("salt-2")
    assert np.allclose(R1 @ R1.T, np.eye(50), atol=1e-9)
    rng = np.random.default_rng(0)
    a, b = rng.standard_normal(50), rng.standard_normal(50)
    assert cosine(R1 @ a, R1 @ b) == pytest.approx(cosine(a, b), abs=1e-9)
    assert not np.allclose(R1 @ a, R2 @ a)
    assert np.allclose(make_projection("salt-1"), R1)


def test_different_salts_give_different_v_proj_and_reconstruction():
    sim = make_sim()
    e1, e2 = SignalEngine(), SignalEngine()
    drive(e1, sim, 12)
    e2.buf, e2.snr_hist, e2.history = e1.buf, e1.snr_hist, list(e1.history)
    r1 = e1.enroll(10, salt="s1", now_ms=sim.cursor_ms)
    r2 = e2.enroll(10, salt="s2", now_ms=sim.cursor_ms)
    assert r1["salt_fingerprint"] != r2["salt_fingerprint"]
    assert not np.allclose(e1.template.v_proj, e2.template.v_proj)
    assert np.allclose(r1["template_beat"], r2["template_beat"], atol=1e-3)  # same beat, different projection
    assert np.linalg.norm(e1.template.v_proj) == pytest.approx(np.linalg.norm(e2.template.v_proj))
