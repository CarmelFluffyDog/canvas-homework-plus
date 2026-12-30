"""Per-entry storage helper with one-time migration from legacy shared stores."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .filters import saved_students

_LOGGER = logging.getLogger(__name__)


def _legacy_student_ids(legacy: dict[str, Any]) -> set[str]:
    """Collect student IDs referenced in any of the three legacy store shapes."""
    ids: set[str] = set()
    for key in (legacy.get("snapshots") or {}):
        if isinstance(key, str) and ":" in key:
            ids.add(key.split(":", 1)[0])
    for map_key in ("seen", "done", "seen_graded"):
        mapping = legacy.get(map_key)
        if isinstance(mapping, dict):
            ids.update(str(sid) for sid in mapping if sid not in (None, ""))
    for key in (legacy.get("last_scores") or {}):
        if isinstance(key, str) and ":" in key:
            ids.add(key.split(":", 1)[0])
    return ids


def _filter_legacy_for_students(legacy: dict[str, Any], allowed: set[str]) -> dict[str, Any]:
    """Return a copy of legacy storage containing only records for allowed students."""
    filtered: dict[str, Any] = {}
    if isinstance(legacy.get("snapshots"), dict):
        filtered["snapshots"] = {
            key: value
            for key, value in legacy["snapshots"].items()
            if isinstance(key, str) and key.split(":", 1)[0] in allowed
        }
    for map_key in ("seen", "done", "seen_graded"):
        if isinstance(legacy.get(map_key), dict):
            filtered[map_key] = {
                str(sid): value
                for sid, value in legacy[map_key].items()
                if str(sid) in allowed
            }
    if isinstance(legacy.get("last_scores"), dict):
        filtered["last_scores"] = {
            key: value
            for key, value in legacy["last_scores"].items()
            if isinstance(key, str) and key.split(":", 1)[0] in allowed
        }
    for scalar_key in ("initialized", "done_seeded"):
        if scalar_key in legacy:
            filtered[scalar_key] = legacy[scalar_key]
    return filtered


def _entry_student_ids(entry: ConfigEntry, extra_student_ids: set[str] | None = None) -> set[str]:
    ids = {row["id"] for row in saved_students(getattr(entry, "data", None))}
    if extra_student_ids:
        ids.update(str(sid) for sid in extra_student_ids if sid not in (None, ""))
    return ids


def _domain_entries(hass: HomeAssistant) -> list[Any]:
    config_entries = getattr(hass, "config_entries", None)
    async_entries = getattr(config_entries, "async_entries", None)
    if callable(async_entries):
        try:
            entries = list(async_entries(DOMAIN))
            if entries:
                return entries
        except Exception:  # pylint: disable=broad-except
            pass
    return []


async def async_load_with_legacy_migration(
    hass: HomeAssistant,
    entry: ConfigEntry,
    store: Store,
    legacy_key: str,
    *,
    student_ids: set[str] | None = None,
) -> dict[str, Any] | None:
    """Load per-entry storage, migrating once from the legacy shared key if needed.

    When only one config entry exists, the legacy store is copied into the
    per-entry store and then removed once saved. When multiple entries exist,
    only records matching this entry's tracked students are migrated (or, if
    students cannot be identified, only the first config entry migrates), and
    the legacy store is left in place so other entries can still migrate their
    own students on first load; once an entry's own store is written, it never
    consults the legacy store again.
    """
    saved = await store.async_load()
    if isinstance(saved, dict):
        return saved

    legacy_store = Store(hass, 1, legacy_key)
    try:
        legacy = await legacy_store.async_load()
    except Exception as err:  # pylint: disable=broad-except
        _LOGGER.debug("Could not read legacy store %s: %s", legacy_key, err)
        return None
    if not isinstance(legacy, dict) or not legacy:
        return None

    entries = _domain_entries(hass)
    single_entry = len(entries) <= 1

    if single_entry:
        migrated = dict(legacy)
    else:
        entry_ids = _entry_student_ids(entry, student_ids)
        legacy_ids = _legacy_student_ids(legacy)
        if entry_ids and legacy_ids:
            overlap = entry_ids & legacy_ids
            if not overlap:
                return None
            migrated = _filter_legacy_for_students(legacy, overlap)
        elif entries and getattr(entries[0], "entry_id", None) == entry.entry_id:
            migrated = dict(legacy)
        else:
            return None

    try:
        await store.async_save(migrated)
    except Exception as err:  # pylint: disable=broad-except
        _LOGGER.debug("Could not save migrated store %s: %s", legacy_key, err)
        return migrated

    if single_entry and hasattr(legacy_store, "async_remove"):
        try:
            await legacy_store.async_remove()
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not remove legacy store %s: %s", legacy_key, err)

    return migrated
