"""Tests for parent grades data layer, history/trends, events, and weekly summary."""

from __future__ import annotations

import asyncio
import importlib.util
import sys
import types
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMPONENT = ROOT / "custom_components" / "canvas_homework_plus"
sys.path.insert(0, str(COMPONENT))

import api  # noqa: E402
import filters  # noqa: E402
import grades  # noqa: E402


def _load_sensor_module():
    for name in [
        "homeassistant",
        "homeassistant.components",
        "homeassistant.components.sensor",
        "homeassistant.config_entries",
        "homeassistant.core",
        "homeassistant.helpers",
        "homeassistant.helpers.entity_platform",
        "homeassistant.helpers.storage",
        "homeassistant.helpers.update_coordinator",
        "canvas_pkg",
    ]:
        sys.modules.setdefault(name, types.ModuleType(name))

    sys.modules["homeassistant.components.sensor"].SensorEntity = type("SensorEntity", (), {})
    sys.modules["homeassistant.config_entries"].ConfigEntry = type("ConfigEntry", (), {})
    sys.modules["homeassistant.core"].HomeAssistant = type("HomeAssistant", (), {})
    sys.modules["homeassistant.helpers.entity_platform"].AddEntitiesCallback = object
    sys.modules["homeassistant.helpers.storage"].Store = type("Store", (), {"__init__": lambda self, *a, **k: None})
    sys.modules["homeassistant.helpers.update_coordinator"].CoordinatorEntity = type(
        "CoordinatorEntity", (), {"__init__": lambda self, coordinator: setattr(self, "coordinator", coordinator)}
    )
    pkg = types.ModuleType("canvas_pkg")
    pkg.__path__ = [str(COMPONENT)]
    sys.modules["canvas_pkg"] = pkg
    spec = importlib.util.spec_from_file_location("canvas_pkg.sensor", COMPONENT / "sensor.py")
    sensor = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sensor)
    return sensor


def test_extract_grades_shared_courses_and_missing_grade() -> None:
    students = [
        {"id": "101", "name": "Maya Rivera", "short_name": "Maya"},
        {"id": "102", "name": "Jordan Rivera", "short_name": "Jordan"},
    ]
    raw_courses = [
        {
            "id": 500,
            "name": "Honors Band",
            "student_id": "101",
            "enrollments": [
                {"type": "student", "user_id": 101, "computed_current_score": 95.2, "computed_current_grade": "A"},
                {"type": "student", "user_id": 102, "computed_current_score": 81.0, "computed_current_grade": "B-"},
            ],
        },
        {
            "id": 500,
            "name": "Honors Band",
            "student_id": "102",
            "enrollments": [
                {"type": "student", "user_id": 101, "computed_current_score": 95.2, "computed_current_grade": "A"},
                {"type": "student", "user_id": 102, "computed_current_score": 81.0, "computed_current_grade": "B-"},
            ],
        },
        {
            "id": 501,
            "name": "Advisory",
            "student_id": "101",
            "enrollments": [{"type": "student", "user_id": 101, "computed_current_score": None, "computed_current_grade": None}],
        },
    ]
    shown_courses = [
        {"id": 500, "name": "Honors Band", "student_ids": ["101", "102"], "color": "#0072B2"},
        {"id": 501, "name": "Advisory", "student_ids": ["101"], "color": "#E69F00"},
    ]
    enrollments = {
        "102": [
            {
                "course_id": 500,
                "user_id": 102,
                "grades": {"current_score": 82.5, "current_grade": "B-"},
            }
        ]
    }
    records = grades.extract_course_grades(students, raw_courses, shown_courses, enrollments)
    by_pair = {(r["student_id"], r["course_id"]): r for r in records}

    # Maya gets her embedded course score; Jordan gets his direct enrollment score; neither leaks to the other.
    assert by_pair[("101", "500")]["current_score"] == 95.2
    assert by_pair[("101", "500")]["current_grade"] == "A"
    assert by_pair[("102", "500")]["current_score"] == 82.5
    assert by_pair[("102", "500")]["current_grade"] == "B-"

    # Hidden/no grade handled gracefully.
    assert by_pair[("101", "501")]["current_score"] is None
    assert by_pair[("101", "501")]["has_grade"] is False
    assert by_pair[("101", "501")]["grade_display"] == "No grade yet"


def test_history_snapshot_retention_and_trends() -> None:
    today = date(2026, 12, 29)
    old_point = {"date": (today - timedelta(days=130)).isoformat(), "score": 70.0}
    pt_30d = {"date": (today - timedelta(days=30)).isoformat(), "score": 84.0}
    pt_7d = {"date": (today - timedelta(days=7)).isoformat(), "score": 88.5}
    pt_2d = {"date": (today - timedelta(days=2)).isoformat(), "score": 90.0}

    history_data = {"snapshots": {"101:201": [old_point, pt_30d, pt_7d, pt_2d]}}
    records = [
        {"student_id": "101", "course_id": "201", "current_score": 91.5},
        {"student_id": "101", "course_id": "202", "current_score": None},
    ]

    updated = grades.record_daily_snapshot(history_data, records, today=today, retention_days=120)
    snaps = updated["snapshots"]["101:201"]
    dates = [p["date"] for p in snaps]
    assert old_point["date"] not in dates  # pruned past 120 days
    assert today.isoformat() in dates
    assert records[0]["trend_7d"] == 3.0  # 91.5 - 88.5
    assert records[0]["trend_30d"] == 7.5  # 91.5 - 84.0
    assert records[1]["trend_7d"] is None
    assert records[1]["history"] == []
    # 21-day window: baseline is the 30-day-old snapshot (most recent on/before day -21).
    assert records[0]["trend_21d"] == 7.5  # 91.5 - 84.0
    assert records[0]["trend_21d_since"] is None
    assert records[1]["trend_21d"] is None


def test_trend_21d_partial_history_uses_oldest_snapshot() -> None:
    today = date(2026, 12, 29)
    first = today - timedelta(days=8)
    history_data = {"snapshots": {"101:201": [{"date": first.isoformat(), "score": 80.0}]}}
    records = [{"student_id": "101", "course_id": "201", "current_score": 86.0}]
    grades.record_daily_snapshot(history_data, records, today=today, retention_days=120)
    assert records[0]["trend_21d"] == 6.0
    assert records[0]["trend_21d_since"] == first.isoformat()
    # A single snapshot (today only) has no trend yet.
    fresh = [{"student_id": "101", "course_id": "303", "current_score": 90.0}]
    grades.record_daily_snapshot({"snapshots": {}}, fresh, today=today, retention_days=120)
    assert fresh[0]["trend_21d"] is None
    assert fresh[0]["trend_21d_since"] is None


def test_recently_graded_missing_and_upcoming_big() -> None:
    now = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)
    courses = [
        {"id": 201, "name": "Algebra II", "student_ids": ["101"], "color": "#0072B2"},
        {"id": 202, "name": "Biology", "student_ids": ["101"], "color": "#009E73"},
    ]
    assignments = [
        {
            "id": 1,
            "course_id": 201,
            "student_id": "101",
            "name": "Chapter 4 Quiz",
            "points_possible": 50,
            "due_at": "2026-12-27T20:00:00Z",
        },
        {
            "id": 2,
            "course_id": 202,
            "student_id": "101",
            "name": "Cell Lab Report",
            "points_possible": 40,
            "due_at": "2026-12-25T20:00:00Z",
        },
        {
            "id": 3,
            "course_id": 201,
            "student_id": "101",
            "name": "Midterm Exam",
            "points_possible": 100,
            "due_at": "2027-01-04T15:00:00Z",
        },
        {
            "id": 4,
            "course_id": 202,
            "student_id": "101",
            "name": "Reading Check",
            "points_possible": 10,
            "due_at": "2027-01-02T15:00:00Z",
        },
        {
            "id": 5,
            "course_id": 202,
            "student_id": "101",
            "name": "Far Future Project",
            "points_possible": 150,
            "due_at": "2027-02-01T15:00:00Z",
        },
    ]
    submissions = [
        {
            "assignment_id": 1,
            "course_id": 201,
            "student_id": "101",
            "score": 32,
            "grade": "D",
            "workflow_state": "graded",
            "graded_at": "2026-12-28T18:00:00Z",
            "submission_comments": [
                {"id": 9, "author_name": "Ms. Chen", "comment": "Please review factoring before the midterm.", "created_at": "2026-12-28T18:01:00Z"}
            ],
        },
        {
            "assignment_id": 2,
            "course_id": 202,
            "student_id": "101",
            "missing": True,
            "seconds_late": 4 * 86400,
            "workflow_state": "unsubmitted",
        },
    ]
    course_grades = [
        {"student_id": "101", "course_id": "201", "current_score": 88.0},
        {"student_id": "101", "course_id": "202", "current_score": 92.0},
    ]

    recent = grades.build_recently_graded(assignments, submissions, courses, course_grades)
    assert len(recent) == 1
    assert recent[0]["percent"] == 64.0
    assert recent[0]["course_average"] == 88.0
    assert recent[0]["comments"][0]["author"] == "Ms. Chen"

    missing = grades.build_missing_work(assignments, submissions, courses, now=now)
    assert len(missing) == 1
    assert missing[0]["days_late"] == 4
    assert missing[0]["points_possible"] == 40.0

    # The parent dataset now carries up to 60 days so the card can choose its own window.
    upcoming = grades.build_upcoming_big(assignments, submissions, courses, now=now)
    assert [u["assignment_id"] for u in upcoming] == ["5", "3", "4"]
    upcoming_14 = grades.build_upcoming_big(assignments, submissions, courses, now=now, days_ahead=14)
    assert [u["assignment_id"] for u in upcoming_14] == ["3", "4"]
    assert upcoming[1]["is_major"] is True
    assert upcoming[1]["major_tag"] == "Exam"
    assert upcoming[2]["is_major"] is False


def test_grade_events_fire_once_and_track_changes() -> None:
    students = [{"id": "101", "name": "Maya"}]
    course_grades = [
        {"student_id": "101", "student_name": "Maya", "course_id": "201", "course_name": "Algebra II", "current_score": 88.0, "current_grade": "B+"},
    ]
    recently_graded = [
        {
            "student_id": "101",
            "course_id": "201",
            "course_name": "Algebra II",
            "assignment_id": "1",
            "assignment_name": "Quiz 1",
            "score": 45.0,
            "points_possible": 50.0,
            "percent": 90.0,
            "grade": "A-",
            "graded_at": "2026-12-28T18:00:00Z",
        }
    ]

    # Baseline pass records state without firing events.
    events0, state = grades.detect_grade_events({}, course_grades, recently_graded, students)
    assert events0 == []
    assert state["initialized"] is True

    # Identical refresh fires nothing.
    events1, state = grades.detect_grade_events(state, course_grades, recently_graded, students)
    assert events1 == []

    # New graded item + course grade move fires one of each.
    course_grades[0]["current_score"] = 85.5
    course_grades[0]["current_grade"] = "B"
    recently_graded.append(
        {
            "student_id": "101",
            "course_id": "201",
            "course_name": "Algebra II",
            "assignment_id": "2",
            "assignment_name": "Quiz 2",
            "score": 35.0,
            "points_possible": 50.0,
            "percent": 70.0,
            "grade": "C-",
            "graded_at": "2026-12-29T14:00:00Z",
        }
    )
    events2, state = grades.detect_grade_events(state, course_grades, recently_graded, students)
    names = [name for name, _ in events2]
    assert names == ["canvas_homework_plus_graded", "canvas_homework_plus_grade_changed"]
    assert events2[0][1]["assignment_id"] == "2"
    assert events2[1][1]["delta"] == -2.5

    # Repeating the same snapshot fires nothing again.
    events3, state = grades.detect_grade_events(state, course_grades, recently_graded, students)
    assert events3 == []


def test_weekly_summary_content() -> None:
    now = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)
    snapshot = {
        "students": [{"id": "101", "name": "Maya Rivera", "short_name": "Maya"}],
        "course_grades": [
            {"student_id": "101", "course_id": "201", "course_name": "Algebra II", "current_score": 88.5, "current_grade": "B+", "trend_7d": -3.2},
            {"student_id": "101", "course_id": "202", "course_name": "Biology", "current_score": 94.0, "current_grade": "A", "trend_7d": 1.5},
        ],
        "missing_work": [
            {"student_id": "101", "course_name": "Biology", "assignment_name": "Cell Lab Report", "points_possible": 40.0, "days_late": 3},
        ],
        "upcoming_big": [
            {"student_id": "101", "course_name": "Algebra II", "assignment_name": "Midterm Exam", "points_possible": 100.0, "due_at": "2027-01-03T15:00:00Z", "is_major": True},
        ],
        "student_summaries": [
            {"student_id": "101", "student_name": "Maya", "overall_average": 91.2},
        ],
    }
    summary = grades.build_weekly_summary(snapshot, now=now)
    assert len(summary["students"]) == 1
    text = summary["summary_text"]
    assert "Maya (Avg 91.2%)" in text
    assert "Algebra II -3.2%" in text
    assert "Cell Lab Report (40 pts)" in text
    assert "Midterm Exam (Algebra II, 100 pts)" in text


def test_enrollments_endpoint_403_fallback() -> None:
    async def fake_request(path, params, headers):
        if "/enrollments" in path:
            return 403, {"message": "forbidden"}, None, "forbidden"
        return 200, [], None, "[]"

    client = api.CanvasApi("school.instructure.com", "token", request=fake_request)
    rows = asyncio.run(client.enrollments_for("101"))
    assert rows == []


def test_grade_sensors_unique_ids_and_attributes() -> None:
    sensor = _load_sensor_module()

    class Entry:
        entry_id = "entry1"

    class Coordinator:
        data = {
            "course_grades": [
                {
                    "student_id": "101",
                    "student_name": "Maya",
                    "course_id": "201",
                    "course_name": "Algebra II",
                    "current_score": 91.4,
                    "current_grade": "A-",
                    "grade_display": "A- (91.4%)",
                    "has_grade": True,
                    "trend_7d": 1.2,
                    "trend_30d": 3.4,
                    "color": "#0072B2",
                }
            ],
            "student_summaries": [
                {
                    "student_id": "101",
                    "student_name": "Maya",
                    "overall_average": 91.4,
                    "missing_count": 1,
                    "missing_points": 25.0,
                    "recently_graded_count": 4,
                    "recently_graded_7d_count": 2,
                    "graded_course_count": 1,
                    "total_course_count": 1,
                    "upcoming_big_count": 2,
                }
            ],
        }

    course_sensor = sensor.CourseGradeSensor(Coordinator(), Entry(), "101", "201", "Maya", "Algebra II")
    assert course_sensor._attr_unique_id == "entry1_grade_101_201"
    assert course_sensor.native_value == 91.4
    assert course_sensor.extra_state_attributes["letter_grade"] == "A-"
    assert course_sensor.extra_state_attributes["trend_7d"] == 1.2
    assert "trend_21d" in course_sensor.extra_state_attributes
    assert "trend_30d" in course_sensor.extra_state_attributes

    summary_sensor = sensor.StudentGradeSummarySensor(Coordinator(), Entry(), "101", "Maya")
    assert summary_sensor._attr_unique_id == "entry1_grade_summary_101"
    assert summary_sensor.native_value == 91.4
    assert summary_sensor.extra_state_attributes["missing_count"] == 1



def test_parent_rows_use_embedded_assignment_when_outside_homework_window() -> None:
    """Graded/missing submissions whose assignment is not in the loaded list still get names and points."""
    now = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)
    courses = [{"id": 201, "name": "Algebra II", "student_ids": ["101"], "color": "#0072B2"}]
    # The loaded assignment list only has an upcoming item; older graded/missing work is absent.
    assignments = [
        {"id": 50, "course_id": 201, "student_id": "101", "name": "Unit 6 Quiz", "points_possible": 20,
         "due_at": "2027-01-08T15:00:00Z"},
    ]
    submissions = [
        {
            "assignment_id": 123456, "course_id": 201, "user_id": 101, "student_id": "101",
            "score": 24, "grade": "24", "workflow_state": "graded", "graded_at": "2026-12-20T18:00:00Z",
            "assignment": {"id": 123456, "name": "Linear Equations Homework", "points_possible": 30,
                           "due_at": "2026-12-18T20:00:00Z", "grading_type": "points",
                           "html_url": "https://school.example/courses/201/assignments/123456"},
        },
        {
            "assignment_id": 654321, "course_id": 201, "user_id": 101, "student_id": "101",
            "score": None, "missing": True, "workflow_state": "unsubmitted", "seconds_late": 3 * 86400,
            "assignment": {"id": 654321, "name": "Slope Worksheet", "points_possible": 25,
                           "due_at": "2026-12-15T20:00:00Z"},
        },
        {
            "assignment_id": 777777, "course_id": 201, "user_id": 101, "student_id": "101",
            "missing": True, "workflow_state": "unsubmitted",
            "assignment": {"id": 777777, "name": "Practice (ungraded)", "points_possible": 0},
        },
        {
            # Nothing known about this one at all.
            "assignment_id": 888888, "course_id": 201, "user_id": 101, "student_id": "101",
            "missing": True, "workflow_state": "unsubmitted",
        },
    ]
    recent = grades.build_recently_graded(assignments, submissions, courses, [])
    assert len(recent) == 1
    assert recent[0]["assignment_name"] == "Linear Equations Homework"
    assert recent[0]["score"] == 24.0
    assert recent[0]["points_possible"] == 30.0
    assert recent[0]["percent"] == 80.0
    assert recent[0]["html_url"].endswith("/assignments/123456")

    missing = grades.build_missing_work(assignments, submissions, courses, now=now)
    by_id = {m["assignment_id"]: m for m in missing}
    assert by_id["654321"]["assignment_name"] == "Slope Worksheet"
    assert by_id["654321"]["points_possible"] == 25.0
    assert by_id["654321"]["score"] == 0.0
    assert by_id["654321"]["days_late"] == 3
    assert by_id["777777"]["points_possible"] == 0.0
    assert by_id["888888"]["assignment_name"] == "Untitled assignment"
    assert by_id["888888"]["points_possible"] is None
    assert not any(m["assignment_name"].startswith("Assignment ") for m in missing)
    assert sum(float(m["points_possible"] or 0) for m in missing) == 25.0

    # Lookup by assignment id still works when the course id on the listed assignment differs.
    listed = [{"id": 123456, "course_id": 999, "name": "Linear Equations Homework", "points_possible": 30}]
    plain = [{k: v for k, v in submissions[0].items() if k != "assignment"}]
    recent2 = grades.build_recently_graded(listed, plain, courses, [])
    assert recent2[0]["assignment_name"] == "Linear Equations Homework"
    assert recent2[0]["points_possible"] == 30.0


def test_recently_graded_score_is_points_awarded_not_points_possible() -> None:
    courses = [{"id": 201, "name": "Algebra II", "student_ids": ["101"]}]
    assignments = [
        {"id": 1, "course_id": 201, "name": "Quiz", "points_possible": 30, "grading_type": "points"},
        {"id": 2, "course_id": 201, "name": "Essay", "points_possible": 50, "grading_type": "letter_grade"},
        {"id": 3, "course_id": 201, "name": "Lab check", "points_possible": 10, "grading_type": "pass_fail"},
        {"id": 4, "course_id": 201, "name": "Excused work", "points_possible": 10, "grading_type": "points"},
        {"id": 5, "course_id": 201, "name": "Hidden score", "points_possible": 40, "grading_type": "points"},
        {"id": 6, "course_id": 201, "name": "Late penalty", "points_possible": 20, "grading_type": "points"},
    ]
    base = {"course_id": 201, "student_id": "101", "workflow_state": "graded"}
    submissions = [
        {**base, "assignment_id": 1, "score": 24, "grade": "24", "graded_at": "2026-12-28T10:00:00Z"},
        {**base, "assignment_id": 2, "score": 41, "grade": "B-", "graded_at": "2026-12-27T10:00:00Z"},
        {**base, "assignment_id": 3, "score": 10, "grade": "complete", "graded_at": "2026-12-26T10:00:00Z"},
        {**base, "assignment_id": 4, "score": None, "grade": None, "excused": True, "graded_at": "2026-12-25T10:00:00Z"},
        {**base, "assignment_id": 5, "score": None, "grade": None, "graded_at": "2026-12-24T10:00:00Z"},
        # Late penalty: Canvas score is already net of points_deducted.
        {**base, "assignment_id": 6, "score": 16, "entered_score": 18, "points_deducted": 2, "grade": "16",
         "graded_at": "2026-12-23T10:00:00Z"},
    ]
    course_grades = [{"student_id": "101", "course_id": "201", "current_score": 96.0}]
    rows = {r["assignment_id"]: r for r in grades.build_recently_graded(assignments, submissions, courses, course_grades)}
    quiz = rows["1"]
    assert quiz["score"] == 24.0 and quiz["points_possible"] == 30.0 and quiz["percent"] == 80.0
    assert quiz["score_display"] == "points"
    # Low-score flag: 80% is 16 below the 96% class average, so the "15+ below avg" rule uses real scores.
    assert quiz["course_average"] == 96.0
    assert quiz["course_average"] - quiz["percent"] >= 15
    assert rows["2"]["score_display"] == "letter" and rows["2"]["grade"] == "B-" and rows["2"]["percent"] == 82.0
    assert rows["3"]["score_display"] == "pass_fail" and rows["3"]["grade"] == "complete"
    assert rows["4"]["score_display"] == "excused" and rows["4"]["percent"] is None
    hidden = rows["5"]
    assert hidden["score"] is None and hidden["percent"] is None and hidden["score_display"] == "unscored"
    assert rows["6"]["score"] == 16.0 and rows["6"]["percent"] == 80.0

    # Score missing but numeric posted grade present: use the grade, never points_possible.
    numeric_grade = [{**base, "assignment_id": 1, "score": None, "grade": "21", "graded_at": "2026-12-28T10:00:00Z"}]
    row = grades.build_recently_graded(assignments, numeric_grade, courses, [])[0]
    assert row["score"] == 21.0 and row["percent"] == 70.0


def test_upcoming_big_window_and_embedded_assignments() -> None:
    now = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)
    courses = [{"id": 201, "name": "Algebra II", "student_ids": ["101"]}]
    assignments = [
        {"id": 10, "course_id": 201, "student_id": "101", "name": "Homework", "points_possible": 10,
         "due_at": "2027-01-05T15:00:00Z"},
        {"id": 11, "course_id": 201, "student_id": "101", "name": "Semester Exam", "points_possible": 100,
         "due_at": "2027-02-10T15:00:00Z"},
    ]
    submissions = [
        {"assignment_id": 12, "course_id": 201, "student_id": "101", "workflow_state": "unsubmitted",
         "assignment": {"id": 12, "name": "Research Project", "points_possible": 60, "due_at": "2027-01-20T15:00:00Z"}},
    ]
    upcoming = grades.build_upcoming_big(assignments, submissions, courses, now=now)
    ids = [u["assignment_id"] for u in upcoming]
    assert ids == ["11", "12", "10"], ids
    project = next(u for u in upcoming if u["assignment_id"] == "12")
    assert project["assignment_name"] == "Research Project" and project["points_possible"] == 60.0
    assert project["student_id"] == "101" and project["major_tag"] == "Project"
    within_14 = [u for u in upcoming if u["due_at"] <= "2027-01-12"]
    assert [u["assignment_id"] for u in within_14] == ["10"]


def test_submissions_request_includes_assignment_and_keeps_includes_across_pages() -> None:
    calls = []

    async def request(path, params, headers):
        calls.append((path, params))
        if isinstance(params, list) or (isinstance(params, dict) and params.get("page") == "2"):
            return 200, [{"assignment_id": 2}], None, ""
        link = (
            '<https://school.instructure.com/api/v1/courses/201/students/submissions?student_ids[]=101'
            '&include[]=submission_comments&include[]=assignment&page=2&per_page=50>; rel="next"'
        )
        return 200, [{"assignment_id": 1}], link, ""

    client = api.CanvasApi("https://school.instructure.com", "token", request=request)
    rows = asyncio.run(client.submissions_for(201, 101))
    assert [r["assignment_id"] for r in rows] == [1, 2]
    assert calls[0][1]["include[]"] == ["submission_comments", "assignment"]
    second = calls[1][1]
    includes = [v for k, v in second if k == "include[]"] if isinstance(second, list) else [second.get("include[]")]
    assert includes == ["submission_comments", "assignment"], second

if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"ok {name}")
