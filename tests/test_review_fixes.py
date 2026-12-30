"""Unit tests for all five HACS catalog review fixes (v1.1.8)."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
import types
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMPONENT = ROOT / "custom_components" / "canvas_homework_plus"


class _FakeStore:
    """In-memory stand-in for homeassistant.helpers.storage.Store."""

    buckets: dict[str, dict] = {}

    def __init__(self, hass, version: int, key: str) -> None:
        self.hass = hass
        self.version = version
        self.key = key

    async def async_load(self):
        data = self.buckets.get(self.key)
        return json.loads(json.dumps(data)) if data is not None else None

    async def async_save(self, data) -> None:
        self.buckets[self.key] = json.loads(json.dumps(data))

    async def async_remove(self) -> None:
        self.buckets.pop(self.key, None)


def _load_package():
    """Load component modules with minimal Home Assistant stubs."""

    def mod(name: str, **attrs):
        m = types.ModuleType(name)
        for k, v in attrs.items():
            setattr(m, k, v)
        sys.modules[name] = m
        return m

    def _redact(data, to_redact):
        if isinstance(data, dict):
            return {
                k: ("**REDACTED**" if k in to_redact else _redact(v, to_redact))
                for k, v in data.items()
            }
        if isinstance(data, list):
            return [_redact(v, to_redact) for v in data]
        return data

    class _CoordinatorBase:
        def __init__(self, hass=None, logger=None, *, name=None, update_interval=None):
            self.hass = hass
            self.data = None

        def __class_getitem__(cls, item):
            return cls

    class _CoordinatorEntity:
        def __init__(self, coordinator):
            self.coordinator = coordinator

        async def async_added_to_hass(self):
            return None

        def _handle_coordinator_update(self):
            return None

    class _SensorEntity:
        pass

    class _StaticPathConfig:
        def __init__(self, url_path, path, cache_headers):
            self.url_path = url_path
            self.path = path
            self.cache_headers = cache_headers

    mod("homeassistant")
    mod("homeassistant.components")
    mod("homeassistant.components.diagnostics", async_redact_data=_redact)
    mod("homeassistant.components.frontend", add_extra_js_url=lambda hass, url: None)
    mod("homeassistant.components.http", StaticPathConfig=_StaticPathConfig)
    mod("homeassistant.components.sensor", SensorEntity=_SensorEntity)
    mod("homeassistant.config_entries", ConfigEntry=object)
    mod("homeassistant.core", HomeAssistant=object)
    mod("homeassistant.exceptions", ConfigEntryAuthFailed=Exception)
    mod("homeassistant.helpers")
    mod("homeassistant.helpers.aiohttp_client", async_get_clientsession=lambda hass: None)
    mod("homeassistant.helpers.entity_platform", AddEntitiesCallback=object)
    mod("homeassistant.helpers.storage", Store=_FakeStore)
    mod(
        "homeassistant.helpers.update_coordinator",
        CoordinatorEntity=_CoordinatorEntity,
        DataUpdateCoordinator=_CoordinatorBase,
        UpdateFailed=Exception,
    )

    pkg_name = "chp_review_pkg"
    pkg = types.ModuleType(pkg_name)
    pkg.__path__ = [str(COMPONENT)]
    sys.modules[pkg_name] = pkg

    loaded = {}
    for sub in ("const", "api", "filters", "grades", "storage", "diagnostics", "frontend_setup", "coordinator", "sensor"):
        spec = importlib.util.spec_from_file_location(f"{pkg_name}.{sub}", COMPONENT / f"{sub}.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[f"{pkg_name}.{sub}"] = module
        spec.loader.exec_module(module)
        loaded[sub] = module
    return loaded


MODS = _load_package()


def test_diagnostics_redacts_all_personal_data() -> None:
    """Fix 1: Diagnostics must redact token, account_id, students, canvas_url, title, unique_id, emails."""
    entry = types.SimpleNamespace(
        entry_id="entry_1",
        title="Canvas Homework Plus (Maya & Jordan)",
        unique_id="school.instructure.com:98765",
        data={
            "canvas_url": "https://school.instructure.com",
            "access_token": "super-secret-canvas-token",
            "account_id": "98765",
            "students": [
                {"id": "101", "name": "Maya Chen", "display_name": "Maya", "email": "maya@example.edu"},
                {"id": "102", "name": "Jordan Hale", "display_name": "Jordan"},
            ],
            "track_self": False,
        },
        options={"days_ahead": 30, "show_completed": False, "overdue_mode": "missing"},
    )
    coordinator = types.SimpleNamespace(
        data={
            "students": [{"id": "101", "name": "Maya Chen"}],
            "courses": [{"id": 201, "name": "Algebra"}],
            "assignments": [{"id": 1001, "name": "HW1"}],
            "submissions": [{"assignment_id": 1001}],
            "overdue_mode": "missing",
        }
    )
    hass = types.SimpleNamespace(data={MODS["const"].DOMAIN: {"entry_1": coordinator}})

    diag = asyncio.run(MODS["diagnostics"].async_get_config_entry_diagnostics(hass, entry))
    dumped = json.dumps(diag)
    for sensitive in (
        "super-secret-canvas-token",
        "school.instructure.com",
        "98765",
        "Maya",
        "Jordan",
        "maya@example.edu",
    ):
        assert sensitive not in dumped, f"Leaked {sensitive!r} in diagnostics: {dumped}"

    assert diag["entry"]["title"] == "**REDACTED**"
    assert diag["entry"]["unique_id"] == "**REDACTED**"
    assert diag["entry"]["data"]["access_token"] == "**REDACTED**"
    assert diag["entry"]["data"]["account_id"] == "**REDACTED**"
    assert diag["entry"]["data"]["canvas_url"] == "**REDACTED**"
    assert diag["entry"]["data"]["students"] == "**REDACTED**"
    assert diag["counts"] == {"students": 1, "courses": 1, "assignments": 1, "submissions": 1}


def test_frontend_setup_never_deletes_other_integrations_resources() -> None:
    """Fix 2: Only touch /canvas_homework_plus/frontend/ resources; leave /canvas/ and others untouched."""
    created = []
    updated = []
    deleted = []
    static_paths = []

    class Resources:
        loaded = True

        def async_items(self):
            return [
                {"id": "other1", "url": "/canvas/frontend/canvas-homework-cards.js?v=1.0"},
                {"id": "other2", "url": "/canvas/custom-canvas-homework.js"},
                {"id": "other3", "url": "/local/canvas-homework-cards.js"},
                {"id": "ours1", "url": "/canvas_homework_plus/frontend/canvas-homework-cards.js?v=1.1.7"},
                {"id": "ours_dup", "url": "/canvas_homework_plus/frontend/canvas-homework-cards.js?v=1.1.6"},
            ]

        async def async_update_item(self, item_id, payload):
            updated.append((item_id, payload))

        async def async_create_item(self, payload):
            created.append(payload)

        async def async_delete_item(self, item_id):
            deleted.append(item_id)

    class Http:
        async def async_register_static_paths(self, configs):
            static_paths.extend(configs)

    hass = types.SimpleNamespace(
        http=Http(),
        data={"lovelace": types.SimpleNamespace(resources=Resources())},
    )

    asyncio.run(MODS["frontend_setup"].async_register_cards(hass))
    assert len(static_paths) == 1
    assert created == []
    assert updated == [
        (
            "ours1",
            {
                "res_type": "module",
                "url": f"/canvas_homework_plus/frontend/canvas-homework-cards.js?v={MODS['const'].CARD_VERSION}",
            },
        )
    ]
    # Only our own duplicate is removed; all other integrations' resources stay untouched.
    assert deleted == ["ours_dup"], deleted


def test_storage_per_entry_and_single_entry_legacy_migration() -> None:
    """Fix 3a: Single entry migrates legacy grade_history, homework_seen, grades_seen and removes legacy."""
    _FakeStore.buckets.clear()
    domain = MODS["const"].DOMAIN
    _FakeStore.buckets[f"{domain}.grade_history"] = {
        "snapshots": {"101:201": [{"date": "2026-12-01", "score": 91.0, "grade": "A-"}]}
    }
    _FakeStore.buckets[f"{domain}.homework_seen"] = {
        "seen": {"101": ["1001"]},
        "done": {"101": []},
    }
    _FakeStore.buckets[f"{domain}.grades_seen"] = {
        "initialized": True,
        "seen_graded": {"101": ["9001"]},
        "last_scores": {"101:201": {"score": 91.0, "grade": "A-"}},
    }

    entry = types.SimpleNamespace(
        entry_id="entry_single",
        data={"students": [{"id": "101", "display_name": "Maya"}]},
        options={},
    )
    hass = types.SimpleNamespace(
        config_entries=types.SimpleNamespace(async_entries=lambda d: [entry]),
    )

    for suffix in ("grade_history", "homework_seen", "grades_seen"):
        legacy_key = f"{domain}.{suffix}"
        per_entry = _FakeStore(hass, 1, f"{legacy_key}.{entry.entry_id}")
        loaded = asyncio.run(
            MODS["storage"].async_load_with_legacy_migration(hass, entry, per_entry, legacy_key)
        )
        assert loaded is not None, suffix
        assert f"{legacy_key}.{entry.entry_id}" in _FakeStore.buckets
        assert legacy_key not in _FakeStore.buckets  # removed once safely saved

    assert _FakeStore.buckets[f"{domain}.grade_history.entry_single"]["snapshots"]["101:201"][0]["score"] == 91.0


def test_storage_multi_entry_isolation_and_matching_migration() -> None:
    """Fix 3b: Multiple entries use isolated per-entry keys and only migrate their matching students."""
    _FakeStore.buckets.clear()
    domain = MODS["const"].DOMAIN
    _FakeStore.buckets[f"{domain}.grade_history"] = {
        "snapshots": {
            "101:201": [{"date": "2026-12-01", "score": 91.0, "grade": "A-"}],
            "202:301": [{"date": "2026-12-01", "score": 84.0, "grade": "B"}],
        }
    }

    entry_a = types.SimpleNamespace(
        entry_id="entry_a",
        data={"students": [{"id": "101", "display_name": "Maya"}]},
        options={},
    )
    entry_b = types.SimpleNamespace(
        entry_id="entry_b",
        data={"students": [{"id": "202", "display_name": "Jordan"}]},
        options={},
    )
    entry_c = types.SimpleNamespace(
        entry_id="entry_c",
        data={"students": [{"id": "303", "display_name": "Samira"}]},
        options={},
    )
    hass = types.SimpleNamespace(
        config_entries=types.SimpleNamespace(async_entries=lambda d: [entry_a, entry_b, entry_c]),
    )

    store_a = _FakeStore(hass, 1, f"{domain}.grade_history.entry_a")
    store_b = _FakeStore(hass, 1, f"{domain}.grade_history.entry_b")
    store_c = _FakeStore(hass, 1, f"{domain}.grade_history.entry_c")

    loaded_a = asyncio.run(MODS["storage"].async_load_with_legacy_migration(hass, entry_a, store_a, f"{domain}.grade_history"))
    loaded_b = asyncio.run(MODS["storage"].async_load_with_legacy_migration(hass, entry_b, store_b, f"{domain}.grade_history"))
    loaded_c = asyncio.run(MODS["storage"].async_load_with_legacy_migration(hass, entry_c, store_c, f"{domain}.grade_history"))

    assert list(loaded_a["snapshots"].keys()) == ["101:201"]
    assert list(loaded_b["snapshots"].keys()) == ["202:301"]
    assert loaded_c is None
    # Each entry writes to its own isolated store without overwriting the others.
    assert set(_FakeStore.buckets[f"{domain}.grade_history.entry_a"]["snapshots"].keys()) == {"101:201"}
    assert set(_FakeStore.buckets[f"{domain}.grade_history.entry_b"]["snapshots"].keys()) == {"202:301"}
    assert f"{domain}.grade_history.entry_c" not in _FakeStore.buckets


def test_done_event_fires_with_default_show_completed_false() -> None:
    """Fix 4: canvas_homework_plus_done must fire when show_completed=False (the default)."""
    _FakeStore.buckets.clear()
    fired = []

    class Bus:
        def async_fire(self, name, payload):
            fired.append((name, payload))

    hass = types.SimpleNamespace(
        bus=Bus(),
        config_entries=types.SimpleNamespace(async_entries=lambda d: []),
    )
    entry = types.SimpleNamespace(
        entry_id="entry_done",
        data={
            "canvas_url": "https://school.instructure.com",
            "access_token": "tok",
            "students": [{"id": "101", "display_name": "Maya"}],
        },
        options={"show_completed": False, "days_ahead": 30, "overdue_mode": "missing"},
    )

    coordinator = MODS["coordinator"].HomeworkCoordinator(hass, entry)

    # First poll: assignment 1001 is open (unsubmitted), assignment 900 is already submitted in September.
    state = {"submitted_1001": False}

    class FakeApi:
        school_url = "https://school.instructure.com"

        async def enrollments_for(self, sid):
            return []

        async def courses_for(self, sid):
            return [{"id": 201, "name": "Algebra II", "student_id": "101"}]

        async def assignments_for(self, cid):
            return [
                {"id": 900, "course_id": 201, "name": "Old Sept HW", "due_at": "2026-09-10T15:00:00Z", "points_possible": 10},
                {"id": 1001, "course_id": 201, "name": "Quadratic graphs", "due_at": "2027-01-05T15:00:00Z", "points_possible": 25},
            ]

        async def submissions_for(self, cid, sid):
            subs = [
                {
                    "assignment_id": 900,
                    "course_id": 201,
                    "user_id": 101,
                    "workflow_state": "graded",
                    "submitted_at": "2026-09-10T14:00:00Z",
                    "score": 10,
                    "grade": "10",
                }
            ]
            if state["submitted_1001"]:
                subs.append(
                    {
                        "assignment_id": 1001,
                        "course_id": 201,
                        "user_id": 101,
                        "workflow_state": "submitted",
                        "submitted_at": "2026-12-30T15:00:00Z",
                        "score": None,
                        "grade": None,
                    }
                )
            else:
                subs.append(
                    {
                        "assignment_id": 1001,
                        "course_id": 201,
                        "user_id": 101,
                        "workflow_state": "unsubmitted",
                        "submitted_at": None,
                    }
                )
            return subs

    coordinator.api = FakeApi()
    coordinator.data = asyncio.run(coordinator._load_snapshot())
    assert [a["id"] for a in coordinator.data["assignments"]] == [1001]

    sensor_entity = MODS["sensor"].HomeworkChangeSensor(coordinator, entry, hass)
    asyncio.run(sensor_entity.async_added_to_hass())
    assert fired == [], f"First pass must not fire events, got {fired}"

    # Second poll: student submits assignment 1001. Because show_completed=False,
    # it disappears from displayed assignments, but done event MUST still fire!
    state["submitted_1001"] = True
    coordinator.data = asyncio.run(coordinator._load_snapshot())
    assert coordinator.data["assignments"] == [], "Displayed list should hide completed work when show_completed=False"
    asyncio.run(sensor_entity._async_note_changes())

    done_events = [p for name, p in fired if name == "canvas_homework_plus_done"]
    assert len(done_events) == 1, f"Expected 1 done event, got {fired}"
    assert done_events[0]["assignment_id"] == "1001"
    assert done_events[0]["submitted_at"] == "2026-12-30T15:00:00Z"

    # Third poll: no new changes -> must not re-fire
    fired.clear()
    asyncio.run(sensor_entity._async_note_changes())
    assert fired == []


def test_attributes_whitelist_excludes_calendar_ics_attachments_and_tokens() -> None:
    """Fix 5: No raw Canvas objects (calendar.ics, attachments, download/preview URLs, tokens) in attributes."""
    _FakeStore.buckets.clear()
    hass = types.SimpleNamespace(
        config_entries=types.SimpleNamespace(async_entries=lambda d: []),
    )
    entry = types.SimpleNamespace(
        entry_id="entry_slim",
        data={
            "canvas_url": "https://school.instructure.com",
            "access_token": "secret-tok",
            "students": [{"id": "101", "display_name": "Maya"}],
        },
        options={"show_completed": True, "days_ahead": 30, "overdue_mode": "missing"},
    )
    coordinator = MODS["coordinator"].HomeworkCoordinator(hass, entry)

    class LeakyApi:
        school_url = "https://school.instructure.com"

        async def enrollments_for(self, sid):
            return [
                {
                    "course_id": 201,
                    "user_id": 101,
                    "type": "StudentEnrollment",
                    "grades": {"current_score": 92.5, "current_grade": "A-"},
                }
            ]

        async def courses_for(self, sid):
            return [
                {
                    "id": 201,
                    "name": "Algebra II",
                    "student_id": "101",
                    "calendar": {"ics": "https://school.instructure.com/feeds/calendars/course_SECRET123.ics"},
                    "syllabus_body": "<p>huge syllabus</p>",
                    "uuid": "secret-uuid",
                    "enrollments": [{"type": "student", "user_id": 101, "computed_current_score": 92.5}],
                }
            ]

        async def assignments_for(self, cid):
            return [
                {
                    "id": 1001,
                    "course_id": 201,
                    "name": "Quadratic graphs",
                    "due_at": "2027-01-05T15:00:00Z",
                    "points_possible": 25,
                    "description": '<p>Solve problems <a href="https://school.instructure.com/files/9/download?verifier=SECRET">PDF</a></p>',
                    "html_url": "https://school.instructure.com/courses/201/assignments/1001?verifier=SHOULD_STRIP",
                    "submissions_download_url": "https://school.instructure.com/courses/201/assignments/1001/submissions?zip=1",
                    "rubric": [{"id": "r1", "description": "big rubric"}],
                }
            ]

        async def submissions_for(self, cid, sid):
            return [
                {
                    "assignment_id": 1001,
                    "course_id": 201,
                    "user_id": 101,
                    "workflow_state": "graded",
                    "submitted_at": "2026-12-29T12:00:00Z",
                    "graded_at": "2026-12-30T10:00:00Z",
                    "score": 23,
                    "grade": "23",
                    "preview_url": "https://school.instructure.com/courses/201/assignments/1001/submissions/101?preview=1&token=SECRET",
                    "body": "<p>Student essay body</p>",
                    "attachments": [
                        {
                            "id": 55,
                            "url": "https://school.instructure.com/files/55/download?verifier=SECRET_ATTACH",
                            "preview_url": "https://school.instructure.com/files/55/preview",
                        }
                    ],
                    "submission_comments": [
                        {
                            "id": 1,
                            "author_name": "Ms. Smith",
                            "comment": "Great work!",
                            "created_at": "2026-12-30T10:05:00Z",
                            "avatar_path": "/images/secret.png",
                            "attachments": [{"url": "https://school.instructure.com/files/99/download?verifier=SECRET_COMMENT"}],
                        }
                    ],
                    "assignment": {
                        "id": 1001,
                        "name": "Quadratic graphs",
                        "points_possible": 25,
                        "due_at": "2027-01-05T15:00:00Z",
                        "html_url": "https://school.instructure.com/courses/201/assignments/1001?token=SECRET_EMB",
                        "course_id": 201,
                    },
                }
            ]

    coordinator.api = LeakyApi()
    coordinator.data = asyncio.run(coordinator._load_snapshot())

    sensors = [
        MODS["sensor"].HomeworkCollectionSensor(coordinator, entry, key, name, singular)
        for key, name, singular in MODS["sensor"].COLLECTIONS
    ]
    sensors.append(MODS["sensor"].GradesCollectionSensor(coordinator, entry))
    sensors.append(MODS["sensor"].HomeworkChangeSensor(coordinator, entry, hass))

    all_attrs = {s._attr_name: s.extra_state_attributes for s in sensors}
    dumped = json.dumps(all_attrs)

    # Assert no forbidden keys or secret URLs appear anywhere in any sensor's attributes.
    def walk_keys(obj):
        if isinstance(obj, dict):
            for k, v in obj.items():
                yield k, v
                yield from walk_keys(v)
        elif isinstance(obj, list):
            for item in obj:
                yield from walk_keys(item)

    forbidden_keys = {"calendar", "ics", "attachments", "preview_url", "download_url", "submissions_download_url", "enrollments", "syllabus_body", "rubric", "body", "avatar_path"}
    for key, value in walk_keys(all_attrs):
        assert key not in forbidden_keys, f"Forbidden key {key!r} found in attributes"
        if isinstance(value, str) and ("url" in key.lower()):
            assert "verifier=" not in value and "token=" not in value and ".ics" not in value, f"Unsafe URL {value!r} in {key}"

    for secret in ("SECRET123", "SECRET_ATTACH", "SECRET_COMMENT", "SHOULD_STRIP", "SECRET_EMB", "feeds/calendars", ".ics", "verifier=", "token="):
        assert secret not in dumped, f"Leaked {secret!r} in sensor attributes"

    # Also verify required fields for the cards are intact:
    assert all_attrs["Canvas Courses"]["courses"][0]["name"] == "Algebra II"
    assert all_attrs["Canvas Assignments"]["assignments"][0]["html_url"] == "https://school.instructure.com/courses/201/assignments/1001"
    assert all_attrs["Canvas Assignments"]["assignments"][0]["description"] == "Solve problems PDF"
    assert all_attrs["Canvas Submissions"]["submissions"][0]["score"] == 23
    assert all_attrs["Canvas Grades"]["recently_graded"][0]["comments"][0]["comment"] == "Great work!"
    # No duplicate singular list on collection sensors, and no assignments list on event sensor:
    assert "assignment" not in all_attrs["Canvas Assignments"]
    assert "assignments" not in all_attrs["Canvas Homework Events"]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"ok {name}")
