"""data/raw -> data/tidy/*.csv (anonymized ids u01.., hackathon window only by default)"""
import json, os, pathlib, datetime as dt, hashlib
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
R, OUT = ROOT / "data" / "raw", ROOT / "data" / "tidy"
START, END = dt.date(2026, 11, 17), dt.date(2026, 12, 5)   # hackathon collection window (+ a little slack)
OUT.mkdir(parents=True, exist_ok=True)

def load(u, k):
    p = R / u / f"{k}.json"
    try: return json.loads(p.read_text())
    except Exception: return None

users = sorted(u.name for u in R.iterdir() if u.is_dir() and u.name != "_org")
def in_window(ts_ms):
    return pd.to_datetime(ts_ms, unit="ms", utc=True).dt.date.between(START, END)

# --- who has hackathon-era data? anonymize in order of data volume
vol = {}
for u in users:
    b = load(u, "biometrics")
    if isinstance(b, list) and b:
        df = pd.DataFrame(b)
        vol[u] = int(in_window(df["timestamp"]).sum())
ranked = [u for u, n in sorted(vol.items(), key=lambda x: -x[1]) if n > 0]
anon = {u: f"u{i+1:02d}" for i, u in enumerate(ranked)}
# private lookup (stays in gitignored data/), never commit
(OUT / "_id_map.json").write_text(json.dumps(anon, indent=1))

def add_user(df, u):
    df.insert(0, "user", anon[u]); return df

motion, bio, steps, acts, sleep_nights, sleep_stages, scores, recov, profile = [], [], [], [], [], [], [], [], []
for u in ranked:
    b = load(u, "biometrics")
    if isinstance(b, list) and b:
        df = pd.DataFrame(b).drop(columns=["additional_biometrics"], errors="ignore")
        df = df[in_window(df["timestamp"])]
        df["time_utc"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True)
        df["time_local"] = df["time_utc"] + pd.to_timedelta(df["tz_offset_mins"], unit="m")
        for c in ["spo2", "brpm", "hrv", "resting_bpm", "resting_hrv"]: df[c] = df[c].where(df[c] > 0)  # 0 == missing
        bio.append(add_user(df, u))
    mo = load(u, "motion")
    if isinstance(mo, list) and mo:
        df = pd.DataFrame(mo).drop_duplicates("timestamp_ms").rename(columns={"value": "intensity"})
        df = df[in_window(df["timestamp_ms"])]
        df["time_utc"] = pd.to_datetime(df["timestamp_ms"], unit="ms", utc=True)
        df["time_local"] = df["time_utc"] + pd.to_timedelta(df["timezone_offset_mins"], unit="m")
        motion.append(add_user(df[["time_utc", "time_local", "timezone_offset_mins", "intensity"]], u))
    s = load(u, "steps")
    if isinstance(s, list) and s:
        df = pd.DataFrame(s); df = df[in_window(df["timestamp"])]
        df["time_utc"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True); steps.append(add_user(df, u))
    a = load(u, "activities")
    if isinstance(a, list) and a:
        df = pd.DataFrame(a); df["time_utc"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True)
        df["detail"] = df["activities"].apply(lambda x: json.dumps(x) if x else None)
        acts.append(add_user(df.drop(columns=["activities"]), u))
    sg = load(u, "sleep_granular_month")
    if sg:
        df = pd.DataFrame(sg.get("sleep_detail_metric_date_datapoints", []))
        if len(df): sleep_nights.append(add_user(df, u))
    for e in load(u, "sleep_day") or []:
        for st in (e["data"] or {}).get("sleep_stages", []) or []:
            sleep_stages.append({"user": anon[u], "date": e["date"], **st})
    rows = []
    for e in load(u, "scores") or []:
        d = e["data"] or {}
        rows.append({"date": e["date"], "activity": d.get("activity", {}).get("value"), "recovery": d.get("recovery", {}).get("value"),
                     "sleep": d.get("sleep", {}).get("value"), "sleep_secs": d.get("sleep", {}).get("duration_secs"),
                     "recovery_stage": d.get("recovery", {}).get("stage")})
    if rows: scores.append(add_user(pd.DataFrame(rows), u))
    rc = load(u, "recovery_month")
    if rc: recov.append(add_user(pd.DataFrame(rc.get("score_datapoints", [])), u))
    usr = (load(u, "user") or {}).get("data", {}); dev = (load(u, "device_info") or {}).get("devices", [])
    profile.append({"user": anon[u], "gender": usr.get("gender"),
                    "age": (dt.date(2026, 12, 4) - dt.date.fromisoformat(usr["birthday"])).days // 365 if usr.get("birthday") else None,
                    "height_cm": usr.get("height"), "weight_kg": usr.get("weight"),
                    "device": dev[0]["type"] if dev else None})

def out(name, parts):
    if not parts: print(f"{name}: none"); return
    df = pd.concat(parts, ignore_index=True) if isinstance(parts[0], pd.DataFrame) else pd.DataFrame(parts)
    df.to_csv(OUT / f"{name}.csv", index=False); print(f"{name}: {len(df)} rows, {df['user'].nunique() if 'user' in df else '-'} users")

out("motion", motion); out("biometrics", bio); out("steps", steps); out("activities", acts)
out("sleep_nights", sleep_nights); out("sleep_stages", sleep_stages)
out("daily_scores", scores); out("recovery_daily", recov); out("profiles", profile)

cm = sum(len(c["data"].get("data") or []) for u in users for c in (load(u, "timeseries_cm") or []))
ins = sum(1 for u in users for e in (load(u, "insights") or []) if (e["data"].get("data") or {}).get("insights"))
print(f"high-frequency stream points across all users: {cm}; non-empty daily insights: {ins}")
