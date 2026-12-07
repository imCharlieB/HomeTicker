import json
import logging

from fastapi import APIRouter
from pydantic import BaseModel

from ..core.paths import get_runtime_paths

router = APIRouter(prefix="/api/v1/display", tags=["display"])

_log = logging.getLogger(__name__)

_POWER_STATE_FILE = get_runtime_paths().runtime_cache / "display_power.json"


def _load_power_state() -> bool:
    try:
        if _POWER_STATE_FILE.exists():
            data = json.loads(_POWER_STATE_FILE.read_text())
            if isinstance(data, dict):
                return bool(data.get("on", True))
    except Exception:
        pass
    return True


def _save_power_state(on: bool) -> None:
    try:
        _POWER_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        _POWER_STATE_FILE.write_text(json.dumps({"on": on}))
    except Exception:
        pass


_display_on: bool = _load_power_state()


class DisplayPowerRequest(BaseModel):
    on: bool


@router.get("/power")
def get_display_power() -> dict:
    return {"on": _display_on}


@router.post("/power")
def set_display_power(body: DisplayPowerRequest) -> dict:
    """Record the display on/off state (used by the Home Assistant switch).

    The server no longer drives any physical output - the display device
    (e.g. Fully Kiosk) is controlled on its own side.
    """
    global _display_on
    _display_on = body.on
    _save_power_state(body.on)
    _log.info("Display %s", "ON" if body.on else "OFF")
    return {"on": _display_on}
