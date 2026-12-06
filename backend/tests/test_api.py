import pytest
from fastapi.testclient import TestClient

from app import config, main


@pytest.fixture()
def client():
    main.reset_state()
    return TestClient(main.app)   # no lifespan: background loop is not started


def test_health_state(client):
    assert client.get("/api/health").json() == {"ok": True}
    s = client.get("/api/state").json()
    assert s["mode"] == "SIM_DEMO" and s["enrolled"] is False and s["sim_wearer"] == "A"
    assert s["verify_threshold"] == 60 and s["snr_gate_db"] == 10 and len(s["public_key_hex"]) == 64


def test_mode_switch_and_errors(client):
    assert client.post("/api/mode", json={"mode": "REPLAY"}).json()["replay_file"]
    assert client.post("/api/mode", json={"mode": "REPLAY", "file": "../x"}).status_code == 400
    assert client.post("/api/mode", json={"mode": "REPLAY", "file": "nope.jsonl"}).status_code == 404
    assert client.post("/api/mode", json={"mode": "BOGUS"}).status_code == 400
    assert client.post("/api/mode", json={"mode": "SIM_DEMO"}).json()["mode"] == "SIM_DEMO"
    assert any(f["name"] == "sample_sim_session.jsonl" for f in client.get("/api/recordings").json()["files"])


def test_enroll_409_without_signal_outside_sim(client):
    client.post("/api/mode", json={"mode": "LIVE"})
    assert client.post("/api/enroll", json={}).status_code == 409
    assert client.post("/api/enroll").status_code == 409
    main.S.close_recording()


def test_sim_enroll_while_imposter_streaming_locks_wearer_A(client):
    """Regression: enrolling while sim wearer B streamed used to make B the template."""
    client.post("/api/sim/swap", json={"wearer": "B"})
    r = client.post("/api/enroll", json={"participant_id": "SUBJ-01"})
    assert r.status_code == 200 and r.json()["n_beats"] >= 6
    assert client.get("/api/state").json()["sim_wearer"] == "A"


def test_enroll_ok_and_clear(client):
    sim = main.S.sim                          # feed simulated packets directly, no sleeping
    sim.random_bursts = False
    for _ in range(60):
        main.S.engine.add_packet(sim.next_packet())
    main.S.engine.update(sim.cursor_ms)
    r = client.post("/api/enroll", json={"seconds": 15})
    # engine "now" for enroll is latest sample time, so beats are found
    assert r.status_code == 200 and r.json()["n_beats"] >= 6 and len(r.json()["template_beat"]) == 50
    assert client.get("/api/state").json()["enrolled"] is True
    assert client.post("/api/enroll/clear").json() == {"enrolled": False}


def test_swap_motion_config(client):
    assert client.post("/api/sim/swap").json() == {"wearer": "B"}
    assert client.post("/api/sim/swap", json={"wearer": "A"}).json() == {"wearer": "A"}
    assert client.post("/api/sim/swap", json={"wearer": "Z"}).status_code == 400
    assert client.post("/api/sim/motion", json={"seconds": 2}).json() == {"ok": True}
    assert client.post("/api/config", json={"verify_threshold": 70}).json() == {"verify_threshold": 70.0,
                                                                                "snr_gate_db": 10.0}


def test_chain_endpoints(client):
    S = main.S
    for i in range(4):
        S.chain.append(device_id="D", participant_id=None, window_hash="0" * 64, n_samples=1,
                       confidence=None, status="NO_SIGNAL")
    assert client.get("/api/chain?limit=2").json()["length"] == 4
    assert len(client.get("/api/chain?limit=2").json()["blocks"]) == 2
    assert client.get("/api/chain/verify").json()["ok"] is True
    assert client.post("/api/chain/tamper/99").status_code == 404
    t = client.post("/api/chain/tamper/1").json()
    assert t["tampered_index"] == 1 and t["field"] == "status"
    v = client.get("/api/chain/verify").json()
    assert v["ok"] is False and v["first_break"] == 1
    assert [b["reason"] for b in v["blocks"]] == ["OK", "SIGNATURE_INVALID", "BROKEN_LINK", "UNTRUSTED_UPSTREAM"]
    assert len(client.get("/api/chain/export").json()["blocks"]) == 4
    assert client.post("/api/chain/reset").json() == {"length": 0}


def test_frames_seal_blocks_with_simulated_time(client):
    S = main.S
    t = 1_796_400_000_000.0
    frames = []
    S.sim.cursor_ms = t
    for _ in range(14 * 20):
        t += 50
        f = S.step(t)
        if f:
            frames.append(f)
    blocks = [f["audit_block"] for f in frames if f["audit_block"]]
    assert len(frames) >= 12 and len(blocks) >= 2
    assert frames[-1]["simulated"] is True and frames[-1]["sim_wearer"] == "A"
    assert S.chain.verify()["ok"]


def test_sdk_token_requires_secret(client):
    assert client.post("/api/sdk/token").status_code == 401
    assert client.post("/api/sdk/token", headers={"X-Bridge-Secret": "wrong"}).status_code == 401


def test_cohort_endpoints(client):
    c = client.get("/api/cohort").json()
    assert c["hours"] == 336 and c["bands"] and "benchmark" in c
    assert "roc_auc" in client.get("/api/cohort/benchmark").json()
    r = client.post("/api/cohort/simulate-swap", json={"seed": 2}).json()
    assert len(r["cells_a"]) == 336 and "report" in r
    assert client.post("/api/cohort/simulate-swap", json={"band_a": "zz"}).status_code == 400
