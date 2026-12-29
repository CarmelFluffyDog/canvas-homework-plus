"""Serve the homework & parent grades cards and register the Lovelace module once."""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import CARD_SCRIPT, CARD_SCRIPT_URL, CARD_STATIC_PATH, CARD_VERSION

_LOGGER = logging.getLogger(__name__)


def _resources(hass: HomeAssistant):
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    resources = getattr(lovelace, "resources", None)
    if resources is None and isinstance(lovelace, dict):
        resources = lovelace.get("resources")
    return resources


async def async_register_cards(hass: HomeAssistant) -> None:
    frontend_dir = Path(__file__).parent / "frontend"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(CARD_STATIC_PATH, str(frontend_dir), True)]
    )

    resources = _resources(hass)
    registered = False
    wanted = f"{CARD_SCRIPT_URL}?v={CARD_VERSION}"
    if resources and getattr(resources, "async_items", None):
        if not getattr(resources, "loaded", True):
            await resources.async_load()
            resources.loaded = True
        keep_id = None
        stale: list[str] = []
        for item in list(resources.async_items()):
            url = str(item.get("url", ""))
            item_id = item.get("id")
            if url.split("?")[0] == CARD_SCRIPT_URL:
                if keep_id is None:
                    keep_id = item_id
                    if url != wanted and item_id and getattr(resources, "async_update_item", None):
                        await resources.async_update_item(item_id, {"res_type": "module", "url": wanted})
                elif item_id:
                    stale.append(item_id)
            elif item_id and (
                url.startswith("/canvas/frontend/")
                or url.startswith("/canvas/custom-canvas-homework")
                or CARD_SCRIPT in url and CARD_STATIC_PATH not in url
            ):
                stale.append(item_id)
        if keep_id is None and getattr(resources, "async_create_item", None):
            await resources.async_create_item({"res_type": "module", "url": wanted})
            keep_id = "created"
        if getattr(resources, "async_delete_item", None):
            for item_id in stale:
                if item_id != keep_id:
                    try:
                        await resources.async_delete_item(item_id)
                    except Exception:  # pylint: disable=broad-except
                        _LOGGER.debug("Could not remove an old Canvas card resource")
        registered = keep_id is not None

    if not registered:
        add_extra_js_url(hass, wanted)
        _LOGGER.debug("Loaded Canvas Homework Plus cards through extra JavaScript")
