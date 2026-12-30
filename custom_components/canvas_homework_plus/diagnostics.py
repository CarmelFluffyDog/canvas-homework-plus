"""Diagnostics with personal data and Canvas credentials removed."""

from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    CONF_ACCESS_TOKEN,
    CONF_ACCOUNT_ID,
    CONF_CANVAS_URL,
    CONF_STUDENTS,
    DOMAIN,
)

REDACT = {
    CONF_ACCESS_TOKEN,
    CONF_ACCOUNT_ID,
    CONF_CANVAS_URL,
    CONF_STUDENTS,
    "Authorization",
    "authorization",
    "title",
    "unique_id",
    "name",
    "short_name",
    "display_name",
    "sortable_name",
    "email",
    "login_id",
    "school_url",
    "html_url",
}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    coordinator = (hass.data.get(DOMAIN) or {}).get(entry.entry_id)
    snapshot = getattr(coordinator, "data", None) or {}
    raw_entry = {
        "title": entry.title,
        "unique_id": entry.unique_id,
        "data": dict(entry.data),
        "options": dict(entry.options),
    }
    return {
        "entry": async_redact_data(raw_entry, REDACT),
        "counts": {
            "students": len(snapshot.get("students") or []),
            "courses": len(snapshot.get("courses") or []),
            "assignments": len(snapshot.get("assignments") or []),
            "submissions": len(snapshot.get("submissions") or []),
        },
        "overdue_mode": snapshot.get("overdue_mode"),
    }
