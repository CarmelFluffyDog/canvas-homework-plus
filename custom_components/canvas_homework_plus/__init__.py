"""Canvas Homework Plus integration entry points."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.helpers import config_validation as cv
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse

from .const import DOMAIN, EVENT_WEEKLY_SUMMARY, PLATFORMS, SERVICE_WEEKLY_SUMMARY
from .coordinator import HomeworkCoordinator
from .frontend_setup import async_register_cards
from .grades import build_weekly_summary

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

_STORE = DOMAIN
_CARDS_FLAG = "cards_registered"
_SERVICE_FLAG = "services_registered"


def _bucket(hass: HomeAssistant) -> dict:
    return hass.data.setdefault(_STORE, {})


async def _ensure_cards(hass: HomeAssistant) -> None:
    bucket = _bucket(hass)
    if bucket.get(_CARDS_FLAG):
        return

    async def _register(_event=None) -> None:
        if _bucket(hass).get(_CARDS_FLAG):
            return
        await async_register_cards(hass)
        _bucket(hass)[_CARDS_FLAG] = True

    if hass.state is CoreState.running:
        await _register()
        return
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, _register)


def _ensure_services(hass: HomeAssistant) -> None:
    bucket = _bucket(hass)
    if bucket.get(_SERVICE_FLAG):
        return

    async def _handle_weekly_summary(call: ServiceCall) -> ServiceResponse:
        coordinators = [
            value for value in _bucket(hass).values() if isinstance(value, HomeworkCoordinator)
        ]
        combined_students = []
        combined_grades = []
        combined_missing = []
        combined_upcoming = []
        combined_summaries = []
        for coord in coordinators:
            data = coord.data or {}
            combined_students.extend(data.get("students") or [])
            combined_grades.extend(data.get("course_grades") or [])
            combined_missing.extend(data.get("missing_work") or [])
            combined_upcoming.extend(data.get("upcoming_big") or [])
            combined_summaries.extend(data.get("student_summaries") or [])

        result = build_weekly_summary(
            {
                "students": combined_students,
                "course_grades": combined_grades,
                "missing_work": combined_missing,
                "upcoming_big": combined_upcoming,
                "student_summaries": combined_summaries,
            }
        )
        if call.data.get("fire_event", True):
            hass.bus.async_fire(EVENT_WEEKLY_SUMMARY, result)
        return result

    hass.services.async_register(
        DOMAIN,
        SERVICE_WEEKLY_SUMMARY,
        _handle_weekly_summary,
        supports_response=SupportsResponse.OPTIONAL,
    )
    bucket[_SERVICE_FLAG] = True


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register the dashboard cards and services when the integration loads."""
    await _ensure_cards(hass)
    _ensure_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Start one parent account and its homework & grade sensors."""
    await _ensure_cards(hass)
    _ensure_services(hass)
    coordinator = HomeworkCoordinator(hass, entry)
    _bucket(hass)[entry.entry_id] = coordinator
    await coordinator.async_config_entry_first_refresh()
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_reload_after_options))
    return True


async def _reload_after_options(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Stop one parent account without removing the shared card module."""
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        _bucket(hass).pop(entry.entry_id, None)
    return unloaded
