"""Mint a short-lived Sensor Bio Mobile SDK token (HTTP/2) from the server-held SDK key. Never logs the token."""
from __future__ import annotations

import httpx

from . import config


class SdkTokenError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _pick(d: dict, *keys, default=None):
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return default


async def mint_sdk_token() -> dict:
    if not config.SENSORBIO_SDK_KEY:
        raise SdkTokenError(503, "SENSORBIO_SDK_KEY is not configured")
    try:
        async with httpx.AsyncClient(http2=True, timeout=20.0) as client:
            r = await client.post(f"{config.SENSORBIO_API_BASE}/sdk/v1/token",
                                  headers={"Authorization": f"SDKKey {config.SENSORBIO_SDK_KEY}"}, json={})
    except httpx.HTTPError as e:
        raise SdkTokenError(502, f"upstream request failed: {type(e).__name__}")
    if r.status_code >= 400:
        raise SdkTokenError(502, f"upstream returned HTTP {r.status_code}")
    try:
        d = r.json()
    except ValueError:
        raise SdkTokenError(502, "upstream returned non-JSON")
    if isinstance(d, dict) and isinstance(d.get("data"), dict):
        d = d["data"]
    token = _pick(d, "sdk_token", "sdkToken", "token", "access_token")
    if not token:
        raise SdkTokenError(502, "upstream response had no token field")
    return {"sdk_token": token,
            "organization_id": _pick(d, "organization_id", "organizationId", "org_id", default=""),
            "expires_in_seconds": int(_pick(d, "expires_in_seconds", "expiresInSeconds", "expires_in", default=0))}
