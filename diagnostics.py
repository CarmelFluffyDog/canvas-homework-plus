"""Diagnostics with the Canvas access token removed."""

from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import CONF_ACCESS_TOKEN, DOMAIN

REDACT = {CONF_ACCESS_TOKEN, "Authorization", "authorization"}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    coordinator = (hass.data.get(DOMAIN) or {}).get(entry.entry_id)
    snapshot = getattr(coordinator, "data", None) or {}
    return {
        "entry": {
            "title": entry.title,
            "unique_id": entry.unique_id,
            "data": async_redact_data(dict(entry.data), REDACT),
            "options": dict(entry.options),
        },
        "counts": {
            "students": len(snapshot.get("students") or []),
            "courses": len(snapshot.get("courses") or []),
            "assignments": len(snapshot.get("assignments") or []),
            "submissions": len(snapshot.get("submissions") or []),
        },
        "overdue_mode": snapshot.get("overdue_mode"),
    }
