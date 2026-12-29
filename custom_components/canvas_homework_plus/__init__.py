"""Canvas Homework Plus integration entry points."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, HomeAssistant

from .const import DOMAIN, PLATFORMS
from .coordinator import HomeworkCoordinator
from .frontend_setup import async_register_cards

_STORE = DOMAIN
_CARDS_FLAG = "cards_registered"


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


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register the dashboard cards when the integration loads."""
    await _ensure_cards(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Start one parent account and its homework sensors."""
    await _ensure_cards(hass)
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
