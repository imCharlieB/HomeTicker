import subprocess
from pathlib import Path

from fastapi import APIRouter

router = APIRouter(prefix="/api/v1/kiosk", tags=["kiosk"])

_frontend_dist = Path(__file__).resolve().parents[3] / "frontend" / "dist"


def _build_hash() -> str:
    parts: list[str] = []
    assets = list(_frontend_dist.glob("assets/index-*.js"))
    if assets:
        stem = assets[0].stem  # e.g. "index-B6vbyD6H"
        p = stem.split("-", 1)
        parts.append(p[1] if len(p) == 2 else stem)
    try:
        r = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            capture_output=True, text=True, timeout=3,
            cwd=Path(__file__).resolve().parents[3],
        )
        if r.returncode == 0 and r.stdout.strip():
            parts.append(r.stdout.strip())
    except Exception:
        pass
    return "-".join(parts) if parts else "unknown"


@router.get("/build-hash")
def build_hash() -> dict:
    """Return the current frontend build hash so clients can detect new deploys."""
    return {"hash": _build_hash()}


@router.post("/restart")
def restart_kiosk() -> dict:
    """No-op kept for older clients. Display clients pick up new config via build-hash / config reload."""
    return {"restarted": False}
