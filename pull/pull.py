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
    """last-timestamp paging for biometrics/steps/activities"""
    rows, last = [], None
    for _ in range(200):
        d = get(path, user_id=uid, limit=500, **({"last-timestamp": last} if last else {}))
        if not d or "_error" in d: return d if not rows else rows
        items = d if isinstance(d, list) else next((v for v in d.values() if isinstance(v, list)), [])
        if not items: break
        rows += items
        ts = [i.get("timestamp_ms") or i.get("timestamp") for i in items if isinstance(i, dict)]
        ts = [t for t in ts if t]
        if not ts or min(ts) == last: break
        last = min(ts)
    return rows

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
        # high-frequency stream, one request per day (deprecated endpoint, may 4xx)
        hf = []
        for d in days:
            s = int(dt.datetime.combine(d, dt.time.min, dt.timezone.utc).timestamp() * 1000)
            r = get("/v1/timeseries/biometrics/cm", user_id=uid, start_timestamp_ms=s, end_timestamp_ms=s + 86400000 - 1)
            if r is not None: hf.append({"date": d.isoformat(), "data": r})
        save(uid, "timeseries_cm", hf or None)
        print(f"[{n}/{len(ids)}] {uid} done", flush=True)

if __name__ == "__main__": main()
