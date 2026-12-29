"""Shape Canvas records with the parent's homework options."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

try:
    from .const import (
        CONF_COURSE_COLORS,
        CONF_DAYS_AHEAD,
        CONF_HIDDEN_COURSES,
        CONF_OVERDUE_MODE,
        CONF_SHOW_COMPLETED,
        DEFAULT_DAYS_AHEAD,
        MAX_DAYS_AHEAD,
        DEFAULT_OVERDUE_MODE,
        DEFAULT_SHOW_COMPLETED,
        OVERDUE_DUE_DATE,
        OVERDUE_HIDDEN,
        OVERDUE_MISSING,
    )
except ImportError:  # Direct test loads do not use the package path.
    from const import (
        CONF_COURSE_COLORS,
        CONF_DAYS_AHEAD,
        CONF_HIDDEN_COURSES,
        CONF_OVERDUE_MODE,
        CONF_SHOW_COMPLETED,
        DEFAULT_DAYS_AHEAD,
        MAX_DAYS_AHEAD,
        DEFAULT_OVERDUE_MODE,
        DEFAULT_SHOW_COMPLETED,
        OVERDUE_DUE_DATE,
        OVERDUE_HIDDEN,
        OVERDUE_MISSING,
    )


def bounded_int(options: dict[str, Any] | None, key: str, default: int, low: int, high: int) -> int:
    try:
        value = int((options or {}).get(key, default))
    except (TypeError, ValueError):
        return default
    return max(low, min(high, value))


def overdue_mode(options: dict[str, Any] | None) -> str:
    mode = str((options or {}).get(CONF_OVERDUE_MODE) or DEFAULT_OVERDUE_MODE)
    if mode in {OVERDUE_DUE_DATE, OVERDUE_MISSING, OVERDUE_HIDDEN}:
        return mode
    return DEFAULT_OVERDUE_MODE


def saved_students(entry_data: dict[str, Any] | None) -> list[dict[str, Any]]:
    rows = []
    for student in (entry_data or {}).get("students") or []:
        if not isinstance(student, dict) or student.get("id") in (None, ""):
            continue
        item = dict(student)
        item["id"] = str(item["id"])
        label = str(item.get("display_name") or item.get("name") or item["id"]).strip()
        item["display_name"] = label or item["id"]
        rows.append(item)
    return rows[:3]


def with_display_names(students: list[dict[str, Any]], saved: list[dict[str, Any]]) -> list[dict[str, Any]]:
    labels = {row["id"]: row["display_name"] for row in saved}
    shaped = []
    for student in students:
        item = dict(student)
        student_id = str(item.get("id"))
        if labels.get(student_id):
            item["name"] = labels[student_id]
            item["short_name"] = labels[student_id]
        shaped.append(item)
    return shaped


def visible_courses(courses: list[dict[str, Any]], options: dict[str, Any] | None) -> list[dict[str, Any]]:
    hidden = {str(course_id) for course_id in (options or {}).get(CONF_HIDDEN_COURSES) or []}
    colors = (options or {}).get(CONF_COURSE_COLORS) or {}
    shown = []
    for course in courses:
        course_id = str(course.get("id"))
        if course_id in hidden:
            continue
        item = dict(course)
        color = str(colors.get(course_id) or "").strip() if isinstance(colors, dict) else ""
        if len(color) == 7 and color.startswith("#"):
            item["color"] = color
        shown.append(item)
    return shown


def submission_done(assignment: dict[str, Any], submission: dict[str, Any] | None) -> bool:
    record = submission or {}
    state = record.get("workflow_state") or assignment.get("workflow_state")
    if state in {"submitted", "graded"}:
        return True
    if record.get("submitted_at") or assignment.get("submitted_at"):
        return True
    if record.get("score") is not None or assignment.get("score") is not None:
        return True
    grade = record.get("grade", assignment.get("grade"))
    return grade not in (None, "")


def parse_due(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def keep_assignment(
    assignment: dict[str, Any],
    submission: dict[str, Any] | None,
    options: dict[str, Any] | None,
    now: datetime,
) -> bool:
    """Decide whether a parent should see this assignment."""
    missing = bool(assignment.get("missing") or (submission or {}).get("missing"))
    if not (options or {}).get(CONF_SHOW_COMPLETED, DEFAULT_SHOW_COMPLETED) and not missing:
        if submission_done(assignment, submission):
            return False

    due = parse_due(assignment.get("due_at"))
    days_ahead = bounded_int(options, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, MAX_DAYS_AHEAD)
    mode = overdue_mode(options)
    today = now.astimezone(timezone.utc).date()

    if due is None:
        return missing and mode != OVERDUE_HIDDEN

    due_day = due.astimezone(timezone.utc).date()
    if due_day < today:
        if mode == OVERDUE_HIDDEN:
            return False
        if mode == OVERDUE_MISSING:
            return missing
        return True
    return due_day <= today + timedelta(days=days_ahead)


def filter_homework(
    assignments: list[dict[str, Any]],
    submissions: list[dict[str, Any]],
    options: dict[str, Any] | None,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    current = now or datetime.now(timezone.utc)
    by_assignment = {
        str(item.get("assignment_id")): item
        for item in submissions
        if isinstance(item, dict) and item.get("assignment_id") not in (None, "")
    }
    hidden = {str(course_id) for course_id in (options or {}).get(CONF_HIDDEN_COURSES) or []}
    kept = []
    for assignment in assignments:
        if str(assignment.get("course_id") or "") in hidden:
            continue
        submission = by_assignment.get(str(assignment.get("id")))
        if keep_assignment(assignment, submission, options, current):
            kept.append(assignment)
    return kept
