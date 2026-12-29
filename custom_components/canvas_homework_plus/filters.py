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



def submission_owner(submission: dict[str, Any]) -> str | None:
    """Which student a submission belongs to, when that is known."""
    for key in ("student_id", "user_id"):
        value = submission.get(key)
        if value not in (None, ""):
            return str(value)
    return None


def index_submissions(
    submissions: list[dict[str, Any]],
) -> tuple[dict[tuple[str, str], dict[str, Any]], dict[str, dict[str, Any]]]:
    """Index submissions by (student, assignment) and, for rows without an owner, by assignment."""
    by_student: dict[tuple[str, str], dict[str, Any]] = {}
    unowned: dict[str, dict[str, Any]] = {}
    for item in submissions:
        if not isinstance(item, dict) or item.get("assignment_id") in (None, ""):
            continue
        assignment_id = str(item["assignment_id"])
        owner = submission_owner(item)
        if owner is None:
            unowned.setdefault(assignment_id, item)
        else:
            by_student.setdefault((owner, assignment_id), item)
    return by_student, unowned


def submission_for(
    index: tuple[dict[tuple[str, str], dict[str, Any]], dict[str, dict[str, Any]]],
    student_id: Any,
    assignment_id: Any,
) -> dict[str, Any] | None:
    """Find one student's submission for an assignment, never a sibling's."""
    by_student, unowned = index
    found = by_student.get((str(student_id), str(assignment_id)))
    if found is not None:
        return found
    return unowned.get(str(assignment_id))


def assignment_students(assignment: dict[str, Any]) -> list[str]:
    """Students who should see this assignment."""
    ids = assignment.get("student_ids")
    if isinstance(ids, list) and ids:
        return list(dict.fromkeys(str(value) for value in ids if value not in (None, "")))
    if assignment.get("student_id") not in (None, ""):
        return [str(assignment["student_id"])]
    return []


def merge_shared_courses(
    courses: list[dict[str, Any]],
    assignments: list[dict[str, Any]],
    submissions: list[dict[str, Any]],
    options: dict[str, Any] | None,
    now: datetime | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Collapse records that repeat because two students share a course.

    courses: one row per (student, course) as fetched, each tagged with student_id.
    assignments: one row per (student, assignment) as fetched, each tagged with student_id.
    Returns courses unique by course id (with student_ids listing who is enrolled),
    assignments unique by (course id, assignment id) (with student_ids listing who
    should see it under the current options), and submissions unique by
    (student, course id, assignment id).
    """
    current = now or datetime.now(timezone.utc)
    hidden = {str(course_id) for course_id in (options or {}).get(CONF_HIDDEN_COURSES) or []}

    merged_courses: dict[str, dict[str, Any]] = {}
    for course in courses:
        if not isinstance(course, dict) or course.get("id") in (None, ""):
            continue
        course_id = str(course["id"])
        if course_id in hidden:
            continue
        entry = merged_courses.get(course_id)
        if entry is None:
            entry = dict(course)
            entry["student_ids"] = []
            merged_courses[course_id] = entry
        owners = course.get("student_ids") if isinstance(course.get("student_ids"), list) else []
        if course.get("student_id") not in (None, ""):
            owners = [*owners, course["student_id"]]
        for owner in owners:
            if str(owner) not in entry["student_ids"]:
                entry["student_ids"].append(str(owner))
    for entry in merged_courses.values():
        if entry["student_ids"]:
            entry["student_id"] = entry["student_ids"][0]

    merged_submissions: list[dict[str, Any]] = []
    seen_submissions: set[tuple[str, str, str]] = set()
    for submission in submissions:
        if not isinstance(submission, dict):
            continue
        course_id = str(submission.get("course_id") or "")
        if course_id and course_id not in merged_courses:
            continue
        owner = submission_owner(submission) or ""
        key = (owner, course_id, str(submission.get("assignment_id")))
        if key in seen_submissions:
            continue
        seen_submissions.add(key)
        merged_submissions.append(submission)
    index = index_submissions(merged_submissions)

    merged_assignments: dict[tuple[str, str], dict[str, Any]] = {}
    order: list[tuple[str, str]] = []
    for assignment in assignments:
        if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
            continue
        course_id = str(assignment.get("course_id") or "")
        if course_id not in merged_courses:
            continue
        key = (course_id, str(assignment["id"]))
        owners = assignment_students(assignment) or list(merged_courses[course_id]["student_ids"])
        entry = merged_assignments.get(key)
        if entry is None:
            entry = dict(assignment)
            entry["_owners"] = []
            merged_assignments[key] = entry
            order.append(key)
        for owner in owners:
            if owner not in entry["_owners"]:
                entry["_owners"].append(owner)

    kept: list[dict[str, Any]] = []
    for key in order:
        entry = merged_assignments[key]
        owners = entry.pop("_owners")
        visible = [
            owner
            for owner in owners
            if keep_assignment(entry, submission_for(index, owner, entry["id"]), options, current)
        ]
        if not visible:
            continue
        entry["student_ids"] = visible
        if len(visible) == 1:
            entry["student_id"] = visible[0]
        else:
            entry.pop("student_id", None)
        kept.append(entry)

    return list(merged_courses.values()), kept, merged_submissions


def apply_submission_state(
    assignment: dict[str, Any],
    submission: dict[str, Any] | None,
) -> None:
    """Copy one student's submission state onto their copy of an assignment."""
    if not submission:
        return
    assignment["missing"] = bool(assignment.get("missing") or submission.get("missing"))
    assignment["late"] = bool(assignment.get("late") or submission.get("late"))
    assignment["submitted_at"] = assignment.get("submitted_at") or submission.get("submitted_at")
    assignment["score"] = assignment.get("score", submission.get("score"))
    assignment["grade"] = assignment.get("grade", submission.get("grade"))
    assignment["workflow_state"] = submission.get("workflow_state")
