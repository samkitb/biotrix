"""Ed25519-signed hash chain of audit blocks (designed for 21 CFR Part 11 / ALCOA+ audit trails).

Keypair is generated at startup and held in memory only.
"""
import hashlib
import json
import time
from typing import Any, Optional

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives import serialization

GENESIS = "0" * 64
BODY_FIELDS = ("index", "timestamp_ms", "device_id", "participant_id", "window_hash",
               "n_samples", "confidence", "status", "prev_hash")

STATUS_MAP = {
    "VERIFIED": "VERIFIED",
    "UNVERIFIED_WEARER": "QUARANTINED",
    "MOTION_GATED": "GATED",
    "NOT_ENROLLED": "UNENROLLED",
    "ACQUIRING": "NO_SIGNAL",
    "NO_PULSE": "NO_SIGNAL",
}


def canonical(x: Any) -> bytes:
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()


def _hash_body(body: dict) -> str:
    return hashlib.sha256(canonical(body)).hexdigest()


def _body_of(block: dict) -> dict:
    return {k: block[k] for k in BODY_FIELDS}


class Chain:
    def __init__(self, max_blocks: int = 2000):
        self.max_blocks = max_blocks
        self._priv = Ed25519PrivateKey.generate()
        self._pub: Ed25519PublicKey = self._priv.public_key()
        self.public_key_hex = self._pub.public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()
        self.blocks: list[dict] = []
        self._next_index = 0

    def __len__(self) -> int:
        return len(self.blocks)

    def append(self, *, device_id: str, participant_id: Optional[str], window_hash: str,
               n_samples: int, confidence: Optional[float], status: str,
               timestamp_ms: Optional[int] = None) -> dict:
        prev = self.blocks[-1]["block_hash"] if self.blocks else GENESIS
        body = {
            "index": self._next_index,
            "timestamp_ms": int(timestamp_ms if timestamp_ms is not None else time.time() * 1000),
            "device_id": device_id,
            "participant_id": participant_id,
            "window_hash": window_hash,
            "n_samples": int(n_samples),
            "confidence": None if confidence is None else round(float(confidence), 2),
            "status": status,
            "prev_hash": prev,
        }
        block_hash = _hash_body(body)
        sig = self._priv.sign(canonical({**body, "block_hash": block_hash})).hex()
        block = {**body, "block_hash": block_hash, "signature": sig}
        self.blocks.append(block)
        self._next_index += 1
        if len(self.blocks) > self.max_blocks:
            self.blocks = self.blocks[-self.max_blocks:]
        return block

    def reset(self) -> None:
        self.blocks = []
        self._next_index = 0

    def tail(self, n: int) -> list[dict]:
        return self.blocks[-n:] if n > 0 else []

    def export(self) -> dict:
        return {"public_key_hex": self.public_key_hex, "blocks": list(self.blocks)}

    def find(self, index: int) -> Optional[dict]:
        for b in self.blocks:
            if b["index"] == index:
                return b
        return None

    def tamper(self, index: int, field: str = "status") -> dict:
        """Attacker edits a field and recomputes block_hash, but cannot re-sign."""
        b = self.find(index)
        if b is None:
            raise KeyError(index)
        if field == "confidence":
            old, new = b["confidence"], 99.9
            b["confidence"] = new
        else:
            field = "status"
            old = b["status"]
            new = "VERIFIED" if old == "QUARANTINED" else ("QUARANTINED" if old == "VERIFIED" else "VERIFIED")
            b["status"] = new
        b["block_hash"] = _hash_body(_body_of(b))  # recomputed; signature left stale
        b["tampered"] = True
        return {"tampered_index": index, "field": field, "old": old, "new": new}

    def verify(self) -> dict:
        return verify_blocks(self.blocks, self.public_key_hex)


def verify_blocks(blocks: list[dict], public_key_hex: str) -> dict:
    pub = Ed25519PublicKey.from_public_bytes(bytes.fromhex(public_key_hex))
    out = []
    first_break = None
    broken = False
    valid_count = 0
    prev_hash = None
    for i, b in enumerate(blocks):
        hash_ok = _hash_body(_body_of(b)) == b["block_hash"]
        try:
            pub.verify(bytes.fromhex(b["signature"]),
                       canonical({**_body_of(b), "block_hash": b["block_hash"]}))
            sig_ok = True
        except (InvalidSignature, ValueError):
            sig_ok = False
        # first block in a (possibly truncated) list: accept genesis or any prev
        link_ok = True if prev_hash is None else (b["prev_hash"] == prev_hash)
        if i == 0 and b["index"] == 0:
            link_ok = b["prev_hash"] == GENESIS
        own_ok = hash_ok and sig_ok and link_ok
        if not hash_ok:
            reason = "HASH_MISMATCH"
        elif not sig_ok:
            reason = "SIGNATURE_INVALID"
        elif not link_ok:
            reason = "BROKEN_LINK"
        elif broken:
            reason = "UNTRUSTED_UPSTREAM"
        else:
            reason = "OK"
        valid = reason == "OK"
        if not own_ok and first_break is None:
            first_break = b["index"]
        if not own_ok or not valid:
            broken = True
        if valid:
            valid_count += 1
        out.append({"index": b["index"], "hash_ok": hash_ok, "sig_ok": sig_ok,
                    "link_ok": link_ok, "valid": valid, "reason": reason})
        prev_hash = b["block_hash"]
    return {"ok": first_break is None, "length": len(blocks), "valid_count": valid_count,
            "first_break": first_break, "blocks": out}
