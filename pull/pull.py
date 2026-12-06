"""Pull Sensor Bio data for every org member -> data/raw/<user_id>/<endpoint>.json"""
import os, sys, json, time, datetime as dt, pathlib, httpx

def load_env():
    p = pathlib.Path(__file__).resolve().parent.parent / ".env"
    if p.exists():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1); os.environ.setdefault(k.strip(), v.strip().strip('"\''))
load_env()
KEY = os.environ.get("SENSORBIO_API_KEY")
if not KEY: sys.exit("Set SENSORBIO_API_KEY in .env")
BASE = "https://api.sensorbio.com"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw"
DAYS = int(os.environ.get("DAYS", 15))
client = httpx.Client(http2=True, base_url=BASE, headers={"Authorization": f"APIKey {KEY}"}, timeout=60)

def get(path, **params):
    params = {k: v for k, v in params.items() if v is not None}
    for attempt in range(4):
        r = client.get(path, params=params)
        if r.status_code == 429: time.sleep(2 ** attempt); continue
        if r.status_code == 204: return None
        if r.status_code >= 400:
            return {"_error": r.status_code, "_body": r.text[:300]}
        return r.json()
    return {"_error": 429}

def save(uid, name, data):
    if data is None: return
    d = OUT / uid; d.mkdir(parents=True, exist_ok=True)
    (d / f"{name}.json").write_text(json.dumps(data))

def paged(path, uid):
    """oldest-first paging: last-timestamp=0 for page 1, then max timestamp of previous page"""
    rows, last = [], 0
    for _ in range(500):
        d = get(path, user_id=uid, limit=500, **{"last-timestamp": last})
        if d is None: break
        if isinstance(d, dict) and "_error" in d: return d if not rows else rows
        items = d if isinstance(d, list) else next((v for v in d.values() if isinstance(v, list)), [])
        if not items: break
        rows += items
        ts = [i.get(k) for i in items if isinstance(i, dict) for k in ("timestamp", "timestamp_ms") if i.get(k)]
        if not ts or max(ts) <= last: break
        last = max(ts)
    return rows or None

def main():
    ids = get("/v1/organizations/users/ids")
    if isinstance(ids, dict) and "_error" in ids: sys.exit(f"users/ids failed: {ids}")
    ids = ids if isinstance(ids, list) else next(v for v in ids.values() if isinstance(v, list))
    OUT.mkdir(parents=True, exist_ok=True)
    save("_org", "users", get("/v1/organizations/users", page=1, items_per_page=500))
    print(f"{len(ids)} users")
    today = dt.date.today()
    days = [(today - dt.timedelta(d)) for d in range(DAYS)]
    for n, uid in enumerate(ids, 1):
        uid = str(uid.get("user_id") if isinstance(uid, dict) else uid)
        save(uid, "user", get("/v1/user", user_id=uid))
        save(uid, "device_info", get("/v1/device-info", user_id=uid))
        e = today.isoformat()
        save(uid, "sleep_granular_month", get("/v1/sleep/details/granular", user_id=uid, date=e, granularity="month"))
        save(uid, "steps_month", get("/v1/step/details", user_id=uid, date=e, granularity="month"))
        save(uid, "recovery_month", get("/v1/scores/recovery/details", user_id=uid, date=e, granularity="month"))
        save(uid, "calories_month", get("/v1/calorie/details", user_id=uid, date=e, granularity="month"))
        for k, path in [("biometrics", "/v1/biometrics"), ("steps", "/v1/steps"), ("activities", "/v1/activities")]:
            save(uid, k, paged(path, uid))
        daily = {"scores": [], "sleep_day": [], "insights": []}
        for d in days:
            ds = d.isoformat()
            for k, path in [("scores", "/v1/scores"), ("sleep_day", "/v1/sleep/details/day"), ("insights", "/v1/insights")]:
                r = get(path, user_id=uid, date=ds)
                if r is not None: daily[k].append({"date": ds, "data": r})
        for k, v in daily.items(): save(uid, k, v or None)
        # high-frequency stream: max 6h per call; skip users with no device
        hf = []
        dev = json.loads((OUT / uid / "device_info.json").read_text()) if (OUT / uid / "device_info.json").exists() else {}
        if dev.get("devices"):
            for d in days:
                s0 = int(dt.datetime.combine(d, dt.time.min, dt.timezone.utc).timestamp() * 1000)
                for h in range(4):
                    a0 = s0 + h * 21600000
                    r = get("/v1/timeseries/biometrics/cm", user_id=uid, start_timestamp_ms=a0, end_timestamp_ms=a0 + 21600000 - 1)
                    if r is not None and "_error" not in r: hf.append({"start_ms": a0, "data": r})
        save(uid, "timeseries_cm", hf or None)
        print(f"[{n}/{len(ids)}] {uid} done", flush=True)

if __name__ == "__main__": main()
