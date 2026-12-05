"""Pull accelerometer-derived movement intensity (deprecated endpoint, ends 2026-09-30 per docs) for hackathon users."""
import sys, json, pathlib, datetime as dt
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pull

ROOT = pathlib.Path(__file__).resolve().parent.parent
users = list(json.loads((ROOT / "data/tidy/_id_map.json").read_text()))
first, last = dt.date(2026, 11, 17), dt.date(2026, 12, 5)
H = 21600000
starts = []
d = first
while d <= last:
    s0 = int(dt.datetime.combine(d, dt.time.min, dt.timezone.utc).timestamp() * 1000)
    starts += [s0 + i * H for i in range(4)]; d += dt.timedelta(1)
now = int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)
starts = [s for s in starts if s + H < now]

import threading, time, httpx
_tl = threading.local()
def client():
    if not hasattr(_tl, "c"):
        _tl.c = httpx.Client(http2=True, base_url=pull.BASE, headers={"Authorization": f"APIKey {pull.KEY}"}, timeout=60)
    return _tl.c

def one(args):
    uid, s = args
    params = {"user_id": uid, "start_timestamp_ms": s, "end_timestamp_ms": s + H - 1}
    for attempt in range(6):
        try:
            r = client().get("/v1/timeseries/activity-normalized", params=params)
        except httpx.HTTPError:
            _tl.c = None; del _tl.c; time.sleep(1 + attempt); continue
        if r.status_code == 429: time.sleep(2 ** attempt); continue
        if r.status_code == 204: return uid, s, None
        if r.status_code >= 400: return uid, s, {"_error": r.status_code}
        return uid, s, r.json()
    return uid, s, {"_error": "network"}

def run(uid):
    pts, errs = [], 0
    for s in starts:
        _, _, r = one((uid, s))
        if isinstance(r, dict) and "_error" in r: errs += 1
        elif r and r.get("data"): pts += r["data"]
    pull.save(uid, "motion", pts or None)
    print(f"{uid[:6]} points={len(pts)} errors={errs}", flush=True)

with ThreadPoolExecutor(3) as ex: list(ex.map(run, users))
print("done")
