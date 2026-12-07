"""Configuration. Loads ../.env itself (no python-dotenv). Never prints secrets."""
import os
import secrets
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT = BACKEND_DIR.parent
DATA_DIR = ROOT / "data"
TIDY_DIR = DATA_DIR / "tidy"
CACHE_DIR = DATA_DIR / "cache"
RECORDINGS_DIR = ROOT / "recordings"
SECRETS_DIR = BACKEND_DIR / ".secrets"


def _load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k.startswith("export "):
            k = k[7:].strip()
        v = v.strip().strip('"').strip("'")
        os.environ.setdefault(k, v)


_load_env(ROOT / ".env")

SENSORBIO_API_BASE = os.environ.get("SENSORBIO_API_BASE", "https://api.sensorbio.com").rstrip("/")
SENSORBIO_SDK_KEY = os.environ.get("SENSORBIO_SDK_KEY", "")


def _bridge_secret() -> str:
    env = os.environ.get("BRIDGE_SECRET")
    if env:
        return env
    f = SECRETS_DIR / "bridge_secret"
    if f.exists() and f.read_text().strip():
        return f.read_text().strip()
    SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    s = secrets.token_urlsafe(24)
    f.write_text(s)
    os.chmod(f, 0o600)
    return s


BRIDGE_SECRET = _bridge_secret()

# Signal engine defaults (CONTRACTS section 5)
FS = 50
DEFAULT_VERIFY_THRESHOLD = 60.0
DEFAULT_SNR_GATE_DB = 10.0
# Pulse-shape cosine (live 5 s mean beat vs. enrolled beat) that maps to the verify threshold (confidence 60).
# Look-alike wrists score ~0.95-0.99, so this must sit high. Calibrate per band/cohort with
# `python -m tools.eval_identity --recording ...` and set MATCH_COS in ../.env.
MATCH_COS = float(os.environ.get("MATCH_COS", "0.985"))
MAX_BLOCKS = 2000
