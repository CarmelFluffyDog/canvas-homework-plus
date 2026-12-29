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



# --- Shared courses (two students in the same class) -------------------------

SHARED_NOW = datetime(2026, 12, 29, 14, 30, tzinfo=timezone.utc)


def _shared_fetch(duplicate_within_student: bool):
    """Fake what the coordinator collects for Maya (101) and Jordan (102).

    Both are in Physical Education (501). Maya also has Algebra II (201) and
    Jordan has Geometry (301). With duplicate_within_student, Canvas lists the
    shared course twice in each student's course list.
    """
    students = [{"id": "101"}, {"id": "102"}]
    courses_by_student = {
        "101": [{"id": 201, "name": "Algebra II"}, {"id": 501, "name": "Physical Education"}],
        "102": [{"id": 301, "name": "Geometry"}, {"id": 501, "name": "Physical Education"}],
    }
    course_assignments = {
        "201": [{"id": 1001, "name": "Quadratic graphs", "due_at": "2026-12-29T20:00:00Z", "points_possible": 25}],
        "301": [{"id": 2001, "name": "Triangle proofs", "due_at": "2026-12-29T19:30:00Z", "points_possible": 20}],
        "501": [
            {"id": 5001, "name": "Fitness log", "due_at": "2026-12-29T19:00:00Z", "points_possible": 20},
            {"id": 5002, "name": "Nutrition worksheet", "due_at": "2026-12-30T19:00:00Z", "points_possible": 15},
        ],
    }
    submissions_by_student_course = {
        ("101", "501"): [
            {"assignment_id": 5001, "user_id": 101, "workflow_state": "unsubmitted", "missing": True},
            {"assignment_id": 5002, "user_id": 101, "workflow_state": "submitted", "submitted_at": "2026-12-28T23:00:00Z"},
        ],
        ("102", "501"): [
            {"assignment_id": 5001, "user_id": 102, "workflow_state": "graded", "submitted_at": "2026-12-28T14:00:00Z", "score": 20},
            {"assignment_id": 5002, "user_id": 102, "workflow_state": "unsubmitted"},
        ],
        ("101", "201"): [{"assignment_id": 1001, "user_id": 101, "workflow_state": "unsubmitted"}],
        ("102", "301"): [{"assignment_id": 2001, "user_id": 102, "workflow_state": "unsubmitted"}],
    }
    courses, assignments, submissions = [], [], []
    tracked = {s["id"] for s in students}
    for student in students:
        sid = student["id"]
        listing = list(courses_by_student[sid])
        if duplicate_within_student:
            listing.append({"id": 501, "name": "Physical Education"})
        seen = set()
        for course in listing:
            key = str(course["id"])
            if key in seen:
                continue
            seen.add(key)
            courses.append({**course, "student_id": sid})
            for assignment in course_assignments[key]:
                assignments.append({**assignment, "course_id": course["id"], "course_name": course["name"], "student_id": sid})
            for submission in submissions_by_student_course[(sid, key)]:
                owner = submission.get("user_id")
                submissions.append({
                    **submission,
                    "course_id": course["id"],
                    "student_id": str(owner) if owner is not None and str(owner) in tracked else sid,
                })
    return courses, assignments, submissions


def test_shared_course_is_listed_once_per_student() -> None:
    for duplicate in (False, True):
        courses, assignments, submissions = _shared_fetch(duplicate)
        options = {"days_ahead": 30, "show_completed": True, "overdue_mode": "due_date"}
        shown_courses, shown_assignments, shown_submissions = filters.merge_shared_courses(
            filters.visible_courses(courses, options), assignments, submissions, options, now=SHARED_NOW
        )
        course_ids = [str(c["id"]) for c in shown_courses]
        assert sorted(course_ids) == ["201", "301", "501"], course_ids
        shared = next(c for c in shown_courses if str(c["id"]) == "501")
        assert shared["student_ids"] == ["101", "102"], shared

        keys = [(str(a["course_id"]), str(a["id"])) for a in shown_assignments]
        assert len(keys) == len(set(keys)), keys
        by_id = {str(a["id"]): a for a in shown_assignments}
        assert by_id["5001"]["student_ids"] == ["101", "102"]
        assert "student_id" not in by_id["5001"]
        assert by_id["1001"]["student_ids"] == ["101"] and by_id["1001"]["student_id"] == "101"
        assert by_id["2001"]["student_ids"] == ["102"] and by_id["2001"]["student_id"] == "102"

        index = filters.index_submissions(shown_submissions)
        maya = filters.submission_for(index, "101", 5001)
        jordan = filters.submission_for(index, "102", 5001)
        assert maya["missing"] is True and maya["workflow_state"] == "unsubmitted"
        assert jordan["workflow_state"] == "graded" and jordan["score"] == 20
        assert filters.submission_for(index, "101", 5002)["workflow_state"] == "submitted"
        assert filters.submission_for(index, "102", 5002)["workflow_state"] == "unsubmitted"
        pairs = [(filters.submission_owner(s), str(s["assignment_id"])) for s in shown_submissions]
        assert len(pairs) == len(set(pairs)), pairs


def test_shared_course_completed_filter_is_per_student() -> None:
    courses, assignments, submissions = _shared_fetch(True)
    options = {"days_ahead": 30, "show_completed": False, "overdue_mode": "due_date"}
    _courses, shown, _subs = filters.merge_shared_courses(
        filters.visible_courses(courses, options), assignments, submissions, options, now=SHARED_NOW
    )
    by_id = {str(a["id"]): a for a in shown}
    # Fitness log: Maya is missing (kept), Jordan is graded (hidden) -> only Maya.
    assert by_id["5001"]["student_ids"] == ["101"], by_id["5001"]
    assert by_id["5001"]["student_id"] == "101"
    # Nutrition worksheet: Maya turned it in (hidden), Jordan has not -> only Jordan.
    assert by_id["5002"]["student_ids"] == ["102"], by_id["5002"]


def test_shared_course_hidden_course_removed_for_everyone() -> None:
    courses, assignments, submissions = _shared_fetch(False)
    options = {"days_ahead": 30, "show_completed": True, "hidden_courses": ["501"]}
    shown_courses, shown, subs = filters.merge_shared_courses(
        filters.visible_courses(courses, options), assignments, submissions, options, now=SHARED_NOW
    )
    assert all(str(c["id"]) != "501" for c in shown_courses)
    assert all(str(a["course_id"]) != "501" for a in shown)
    assert all(str(s.get("course_id")) != "501" for s in subs)


def _load_sensor_module():
    """Load sensor.py with small stand-ins for Home Assistant modules."""
    import types

    def module(name, **attrs):
        mod = types.ModuleType(name)
        for key, value in attrs.items():
            setattr(mod, key, value)
        sys.modules[name] = mod
        return mod

    class _CoordinatorBase:
        def __init__(self, *args, **kwargs):
            pass

    class _SensorBase:
        pass

    module("homeassistant")
    module("homeassistant.components")
    module("homeassistant.components.sensor", SensorEntity=_SensorBase)
    module("homeassistant.config_entries", ConfigEntry=object)
    module("homeassistant.core", HomeAssistant=object)
    module("homeassistant.helpers")
    module("homeassistant.helpers.entity_platform", AddEntitiesCallback=object)
    module("homeassistant.helpers.storage", Store=object)
    module("homeassistant.helpers.update_coordinator", CoordinatorEntity=_CoordinatorBase)
    package = types.ModuleType("chp_pkg")
    package.__path__ = [str(COMPONENT)]
    sys.modules["chp_pkg"] = package
    spec = importlib.util.spec_from_file_location("chp_pkg.sensor", COMPONENT / "sensor.py")
    sensor = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sensor)
    return sensor


def test_shared_course_events_fire_once_per_student() -> None:
    sensor = _load_sensor_module()
    fired = []

    class Bus:
        def async_fire(self, name, payload):
            fired.append((name, payload["student_id"], payload["assignment_id"], payload.get("score")))

    class Hass:
        bus = Bus()

        def async_create_task(self, coro):
            asyncio.run(coro)

    class Store:
        async def async_save(self, data):
            return None

    courses, assignments, submissions = _shared_fetch(True)
    options = {"days_ahead": 30, "show_completed": True, "overdue_mode": "due_date"}
    shown_courses, shown, subs = filters.merge_shared_courses(
        filters.visible_courses(courses, options), assignments, submissions, options, now=SHARED_NOW
    )
    students = [{"id": "101", "name": "Maya"}, {"id": "102", "name": "Jordan"}]

    entity = sensor.HomeworkChangeSensor.__new__(sensor.HomeworkChangeSensor)
    entity._hass = Hass()
    entity._store = Store()
    entity._ready = True
    entity._seen = {}
    entity._done = {}

    class Coordinator:
        data = {"students": students, "assignments": [{"id": 1001, "course_id": 201, "student_id": "101", "student_ids": ["101"]}], "submissions": []}

    entity.coordinator = Coordinator()
    asyncio.run(entity._async_note_changes())  # first pass only remembers
    assert fired == []

    entity.coordinator.data = {"students": students, "assignments": shown, "submissions": subs}
    asyncio.run(entity._async_note_changes())
    new_events = sorted((s, a) for name, s, a, _ in fired if name == "canvas_homework_plus_new")
    done_events = sorted((s, a, score) for name, s, a, score in fired if name == "canvas_homework_plus_done")
    assert new_events == [("101", "5001"), ("101", "5002"), ("102", "2001"), ("102", "5001"), ("102", "5002")], new_events
    # Only Jordan finished the fitness log; Maya is missing. Only Maya turned in the worksheet.
    assert done_events == [("101", "5002", None), ("102", "5001", 20)], done_events

    fired.clear()
    asyncio.run(entity._async_note_changes())  # nothing changed, nothing fires again
    assert fired == [], fired


def test_card_dedupes_shared_course_rows() -> None:
    cards = (COMPONENT / "frontend" / "canvas-homework-cards.js").read_text()
    assert "seenAssignments" in cards
    assert "submissionsByStudent" in cards
    assert "assignmentStudents(assignment, course)" in cards
    coordinator = (COMPONENT / "coordinator.py").read_text()
    assert "merge_shared_courses(" in coordinator

if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"ok {name}")
