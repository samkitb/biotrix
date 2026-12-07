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
    assert frames[-1]["confidence"] < 40
    assert frames[-1]["similarity"] < 0.8
    assert frames[-1]["status"] == "UNVERIFIED_WEARER"


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
def test_wearer_A_verified_B_quarantined_across_seeds(seed):
    eng, sim = SignalEngine(), make_sim(seed=seed)
    drive(eng, sim, 15)
    eng.enroll(12, now_ms=sim.cursor_ms)
    a = drive(eng, sim, 10)[-1]
    assert a["status"] == "VERIFIED" and 88 <= a["confidence"] <= 98
    sim.set_wearer("B")
    b = drive(eng, sim, 10)[-1]
    assert b["status"] == "UNVERIFIED_WEARER" and b["confidence"] < 40
    sim.set_wearer("A")
    assert drive(eng, sim, 10)[-1]["status"] == "VERIFIED"


def test_A_and_B_morphologies_are_distinct():
    from app.sim import WEARERS, pulse
    phi = np.linspace(0, 1, 200, endpoint=False)
    a = np.array([pulse(p, WEARERS["A"]) for p in phi])
    b = np.array([pulse(p, WEARERS["B"]) for p in phi])
    assert cosine(a - a.mean(), b - b.mean()) < 0.8
    assert np.argmax(a) < np.argmax(b)           # A has the faster systolic upstroke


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


def _enrolled(seed):
    eng, sim = SignalEngine(), make_sim(seed=seed)
    drive(eng, sim, 15)
    eng.enroll(12, now_ms=sim.cursor_ms)
    assert drive(eng, sim, 10)[-1]["status"] == "VERIFIED"
    return eng, sim


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
def test_handoff_after_motion_judged_fresh(seed):
    """Band handed over during movement: the first reading after the gate lifts is already red,
    instead of decaying from the previous wearer's ~97 (old behaviour took ~6 more seconds)."""
    eng, sim = _enrolled(seed)
    sim.motion(4)
    sim.set_wearer("B")
    frames = drive(eng, sim, 16)
    st = [f["status"] for f in frames]
    last_gate = max(i for i, s in enumerate(st) if s == "MOTION_GATED")
    after = frames[last_gate + 1:]
    assert all(f["status"] != "VERIFIED" for f in after)
    first_red = next(i for i, f in enumerate(after) if f["status"] == "UNVERIFIED_WEARER")
    assert first_red <= 3
    assert after[first_red]["confidence"] < 50


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
def test_motion_same_wearer_no_false_alarm(seed):
    eng, sim = _enrolled(seed)
    sim.motion(4)
    frames = drive(eng, sim, 16)
    assert all(f["status"] != "UNVERIFIED_WEARER" for f in frames)
    assert frames[-1]["status"] == "VERIFIED" and frames[-1]["confidence"] >= 88


def test_sample_stall_then_new_wearer_judged_on_new_beats():
    """Band off-wrist / BLE drop: samples stop, then resume from a different wrist."""
    eng, sim = _enrolled(3)
    for _ in range(25):            # 5 s with no packets reaching the engine
        sim.next_packet()
    sim.set_wearer("B")
    frames = drive(eng, sim, 10)
    assert all(f["status"] != "VERIFIED" for f in frames)
    first_red = next(i for i, f in enumerate(frames) if f["status"] == "UNVERIFIED_WEARER")
    assert first_red <= 5 and frames[first_red]["confidence"] < 50


def test_match_confidence_maps_cutoff_to_threshold():
    from app.signal_engine import match_confidence, match_cutoff
    assert match_cutoff(0.995, 0.985) == 0.985
    assert match_confidence(0.985, 0.995, 0.985) == pytest.approx(60.0, abs=0.5)
    assert match_confidence(0.996, 0.995, 0.985) == 98.0
    assert match_confidence(0.95, 0.995, 0.985) < 5           # a look-alike wrist at 0.95 is rejected
    # The old ratio mapping accepted cosine 0.95 at ~93%; that is the real-band bug this replaces.
    assert 98 * (0.95 / 0.995) ** 1.6 > 90
    # A very noisy owner (own match 0.97) gets a cutoff 0.01 below their own match instead of constant alarms.
    assert match_cutoff(0.97, 0.985) == pytest.approx(0.96)


def test_lookalike_cohort_rejects_most_impostors():
    """Four synthetic wearers with similar pulse shapes (cosine ~0.9-0.99): the old mapping accepted ~100%."""
    from tools.eval_identity import synthetic
    res = synthetic(4, seed=1, test_s=30)
    assert res["false_accept"] < 0.6
    assert res["false_reject"] < 0.35
