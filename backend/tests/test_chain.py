from app.crypto_chain import GENESIS, Chain


def make(n=6):
    c = Chain()
    for i in range(n):
        c.append(device_id="D", participant_id="P", window_hash="ab" * 32, n_samples=250,
                 confidence=90.0, status="QUARANTINED" if i == 2 else "VERIFIED", timestamp_ms=1000 + i)
    return c


def test_append_and_verify_ok():
    c = make()
    assert c.blocks[0]["prev_hash"] == GENESIS
    v = c.verify()
    assert v["ok"] and v["length"] == 6 and v["valid_count"] == 6 and v["first_break"] is None
    assert all(b["reason"] == "OK" for b in v["blocks"])


def test_tamper_domino():
    c = make()
    r = c.tamper(2)
    assert r["old"] == "QUARANTINED" and r["new"] == "VERIFIED"
    v = c.verify()
    reasons = [b["reason"] for b in v["blocks"]]
    assert reasons[:2] == ["OK", "OK"]
    assert reasons[2] == "SIGNATURE_INVALID"
    assert reasons[3] == "BROKEN_LINK"
    assert reasons[4:] == ["UNTRUSTED_UPSTREAM"] * 2
    assert not v["ok"] and v["first_break"] == 2 and v["valid_count"] == 2
    assert v["blocks"][2]["hash_ok"] and not v["blocks"][2]["sig_ok"]


def test_tamper_last_block_and_confidence():
    c = make(3)
    r = c.tamper(2, "confidence")
    assert r["new"] == 99.9
    v = c.verify()
    assert v["blocks"][2]["reason"] == "SIGNATURE_INVALID" and len(v["blocks"]) == 3


def test_max_blocks_and_reset():
    c = Chain(max_blocks=5)
    for _ in range(8):
        c.append(device_id="D", participant_id=None, window_hash="0" * 64, n_samples=1,
                 confidence=None, status="NO_SIGNAL")
    assert len(c) == 5 and c.blocks[-1]["index"] == 7
    assert c.verify()["ok"]
    c.reset()
    assert len(c) == 0
