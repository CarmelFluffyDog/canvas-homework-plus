"""Unit tests for the clean-room Canvas client and homework filters."""
from __future__ import annotations

import asyncio
import importlib.util
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components" / "canvas_homework_plus"
sys.path.insert(0, str(COMPONENT))


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, COMPONENT / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


api = load("api")
filters = load("filters")


def test_normalize_school_url_accepts_parent_input() -> None:
    assert api.normalize_school_url("myschool.instructure.com") == "https://myschool.instructure.com"
    assert (
        api.normalize_school_url("https://myschool.instructure.com/login/canvas")
        == "https://myschool.instructure.com"
    )
    assert (
        api.normalize_school_url("https://myschool.instructure.com/courses/12?foo=1")
        == "https://myschool.instructure.com"
    )


def test_normalize_school_url_rejects_bad_input() -> None:
    for value in ("", "   ", "not a host", "ftp://myschool.instructure.com"):
        try:
            api.normalize_school_url(value)
        except api.CanvasRequestError as err:
            assert err.code == "bad_url"
            continue
        raise AssertionError(f"expected invalid URL for {value!r}")


def test_account_key_is_stable() -> None:
    assert api.account_key("myschool.instructure.com", 42) == "myschool.instructure.com:42"
    assert api.account_key("https://myschool.instructure.com/login", "42") == "myschool.instructure.com:42"


def test_classify_status() -> None:
    assert api.classify_status(401) == "bad_token"
    assert api.classify_status(403) == "forbidden"
    assert api.classify_status(403, "Rate Limit Exceeded") == "rate_limit"
    assert api.classify_status(429) == "rate_limit"
    assert api.classify_status(503) == "unreachable"


def test_next_page_url_reads_link_header() -> None:
    header = (
        '<https://myschool.instructure.com/api/v1/courses?page=1&per_page=50>; rel="current",'
        '<https://myschool.instructure.com/api/v1/courses?page=2&per_page=50>; rel="next",'
        '<https://myschool.instructure.com/api/v1/courses?page=3&per_page=50>; rel="last"'
    )
    assert api.next_page_url(header) == "https://myschool.instructure.com/api/v1/courses?page=2&per_page=50"
    assert api.next_page_url(None) is None


def test_client_validates_self_and_observees() -> None:
    calls = []

    async def request(path, params, headers):
        calls.append(path)
        assert headers["Authorization"] == "Bearer secret-token"
        if path == "/api/v1/users/self":
            return 200, {"id": 7, "name": "Parent"}, None, ""
        if path == "/api/v1/users/self/observees":
            return 200, [{"id": 101, "name": "Maya Chen"}], None, ""
        return 404, {}, None, ""

    client = api.CanvasApi("myschool.instructure.com", "secret-token", request=request)
    profile = asyncio.run(client.current_user())
    observees = asyncio.run(client.observees())
    assert profile["id"] == 7
    assert observees[0]["name"] == "Maya Chen"
    assert calls == ["/api/v1/users/self", "/api/v1/users/self/observees"]


def test_client_follows_next_link() -> None:
    async def request(path, params, headers):
        if path == "/api/v1/users/self/observees" and not (params or {}).get("page"):
            return (
                200,
                [{"id": 101, "name": "Maya Chen"}],
                '<https://myschool.instructure.com/api/v1/users/self/observees?page=2>; rel="next"',
                "",
            )
        if path == "/api/v1/users/self/observees":
            return 200, [{"id": 102, "name": "Jordan Hale"}], None, ""
        return 404, {}, None, ""

    client = api.CanvasApi("https://myschool.instructure.com", "secret-token", request=request)
    observees = asyncio.run(client.observees())
    assert [row["id"] for row in observees] == [101, 102]


def test_client_retries_rate_limit(monkeypatch=None) -> None:
    attempts = {"count": 0}

    async def request(path, params, headers):
        attempts["count"] += 1
        if attempts["count"] == 1:
            return 429, {"errors": [{"message": "Rate Limit Exceeded"}]}, None, "Rate Limit Exceeded"
        return 200, {"id": 7, "name": "Parent"}, None, ""

    async def no_wait(_delay):
        return None

    original_sleep = api.asyncio.sleep
    api.asyncio.sleep = no_wait
    try:
        client = api.CanvasApi("https://myschool.instructure.com", "secret-token", request=request)
        profile = asyncio.run(client.current_user())
    finally:
        api.asyncio.sleep = original_sleep
    assert profile["id"] == 7
    assert attempts["count"] == 2


def test_client_maps_unauthorized_token() -> None:
    async def request(path, params, headers):
        return 401, {"errors": [{"message": "Invalid access token."}]}, None, ""

    client = api.CanvasApi("https://myschool.instructure.com", "bad", request=request)
    try:
        asyncio.run(client.current_user())
    except api.CanvasRequestError as err:
        assert err.code == "bad_token"
    else:
        raise AssertionError("expected bad_token")


def test_filter_hides_completed_and_hidden_courses() -> None:
    now = datetime(2026, 12, 29, 9, 30, tzinfo=timezone.utc)
    assignments = [
        {"id": 1, "course_id": 201, "due_at": "2026-12-29T15:00:00Z", "name": "Open"},
        {"id": 2, "course_id": 201, "due_at": "2026-12-30T15:00:00Z", "name": "Done"},
        {"id": 3, "course_id": 202, "due_at": "2026-12-29T15:00:00Z", "name": "Hidden"},
    ]
    submissions = [{"assignment_id": 2, "workflow_state": "submitted", "submitted_at": "2026-12-28T12:00:00Z"}]
    visible = filters.filter_homework(
        assignments,
        submissions,
        {"days_ahead": 7, "show_completed": False, "hidden_courses": ["202"], "overdue_mode": "missing"},
        now=now,
    )
    assert [item["id"] for item in visible] == [1]

    shown = filters.filter_homework(
        assignments,
        submissions,
        {"days_ahead": 7, "show_completed": True, "hidden_courses": ["202"], "overdue_mode": "missing"},
        now=now,
    )
    assert [item["id"] for item in shown] == [1, 2]


def test_overdue_modes() -> None:
    now = datetime(2026, 12, 29, 9, 30, tzinfo=timezone.utc)
    assignments = [
        {"id": 1, "course_id": 201, "due_at": "2026-12-28T15:00:00Z", "name": "Past due", "missing": False},
        {"id": 2, "course_id": 201, "due_at": "2026-12-28T15:00:00Z", "name": "Missing", "missing": True},
        {"id": 3, "course_id": 201, "due_at": "2026-12-29T15:00:00Z", "name": "Today"},
    ]
    submissions = [{"assignment_id": 2, "missing": True, "workflow_state": "unsubmitted"}]

    due_date = filters.filter_homework(assignments, submissions, {"overdue_mode": "due_date", "days_ahead": 7}, now=now)
    missing = filters.filter_homework(assignments, submissions, {"overdue_mode": "missing", "days_ahead": 7}, now=now)
    hidden = filters.filter_homework(assignments, submissions, {"overdue_mode": "hidden", "days_ahead": 7}, now=now)
    defaulted = filters.filter_homework(assignments, submissions, {"days_ahead": 7}, now=now)

    assert [item["id"] for item in due_date] == [1, 2, 3]
    assert [item["id"] for item in missing] == [2, 3]
    assert [item["id"] for item in hidden] == [3]
    assert [item["id"] for item in defaulted] == [2, 3]


def test_days_ahead_default_and_max() -> None:
    const = load("const")
    assert const.DEFAULT_DAYS_AHEAD == 30
    assert const.MAX_DAYS_AHEAD == 60
    # Missing option falls back to 30 days.
    assert filters.bounded_int({}, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 30
    assert filters.bounded_int(None, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 30
    # Values are clamped to 1..60.
    assert filters.bounded_int({"days_ahead": 90}, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 60
    assert filters.bounded_int({"days_ahead": 0}, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 1
    assert filters.bounded_int({"days_ahead": "45"}, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 45
    assert filters.bounded_int({"days_ahead": "abc"}, "days_ahead", const.DEFAULT_DAYS_AHEAD, 1, const.MAX_DAYS_AHEAD) == 30


def test_days_ahead_window_filters_assignments() -> None:
    now = datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc)
    assignments = [
        {"id": 1, "due_at": "2027-01-05T12:00:00Z"},
        {"id": 2, "due_at": "2027-01-20T12:00:00Z"},
        {"id": 3, "due_at": "2027-02-20T12:00:00Z"},
        {"id": 4, "due_at": "2027-03-20T12:00:00Z"},
    ]
    kept_default = filters.filter_homework(assignments, [], {}, now=now)
    assert [item["id"] for item in kept_default] == [1, 2]
    kept_max = filters.filter_homework(assignments, [], {"days_ahead": 60}, now=now)
    assert [item["id"] for item in kept_max] == [1, 2, 3]
    kept_huge = filters.filter_homework(assignments, [], {"days_ahead": 500}, now=now)
    assert [item["id"] for item in kept_huge] == [1, 2, 3]


def test_sensor_publishes_days_ahead_and_cards_default_30() -> None:
    root = COMPONENT
    sensor = (root / "sensor.py").read_text()
    assert '"days_ahead": (self.coordinator.data or {}).get("days_ahead")' in sensor
    coordinator = (root / "coordinator.py").read_text()
    assert '"days_ahead": bounded_int(options, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, MAX_DAYS_AHEAD)' in coordinator
    cards = (root / "frontend" / "canvas-homework-cards.js").read_text()
    assert "const DEFAULT_LOOK_AHEAD_DAYS = 30;" in cards
    assert "attributes?.days_ahead" in cards
    # Week navigation controls exist on the card and in the overlay.
    assert "data-week-step" in cards
    assert "data-week-jump" in cards
    assert "120000" in cards


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"ok {name}")
