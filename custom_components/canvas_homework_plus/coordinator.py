"""Refresh Canvas homework and grades on a timer and keep the latest snapshot."""

from __future__ import annotations

import html
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import ERR_BAD_TOKEN, CanvasApi, CanvasRequestError
from .const import (
    CONF_ACCESS_TOKEN,
    CONF_CANVAS_URL,
    CONF_DAYS_AHEAD,
    CONF_REFRESH_MINUTES,
    CONF_TRACK_SELF,
    DEFAULT_DAYS_AHEAD,
    DEFAULT_REFRESH_MINUTES,
    DOMAIN,
    MAX_DAYS_AHEAD,
)
from .filters import (
    apply_submission_state,
    assignment_students,
    bounded_int,
    index_submissions,
    merge_shared_courses,
    overdue_mode,
    saved_students,
    submission_for,
    visible_courses,
    with_display_names,
)
from .grades import (
    build_missing_work,
    build_recently_graded,
    build_student_summaries,
    build_upcoming_big,
    extract_course_grades,
    record_daily_snapshot,
)
from .storage import async_load_with_legacy_migration

_LOGGER = logging.getLogger(__name__)

_TAG_RE = re.compile(r"<[^>]+>")
_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_WS_RE = re.compile(r"\s+")
_MAX_DESCRIPTION_CHARS = 240
_UNSAFE_URL_FRAGMENTS = (".ics", "/download", "/preview", "/files/", "calendar")


def _clean_description(value: Any) -> str | None:
    """Strip HTML and cap assignment descriptions to keep HA attributes small and safe."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = _SCRIPT_STYLE_RE.sub(" ", value)
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text)
    text = _WS_RE.sub(" ", text).strip()
    if not text:
        return None
    if len(text) > _MAX_DESCRIPTION_CHARS:
        return f"{text[:_MAX_DESCRIPTION_CHARS].rstrip()}…"
    return text


def _safe_assignment_url(
    raw_url: Any,
    school_url: str,
    course_id: Any,
    assignment_id: Any,
) -> str | None:
    """Return a clean Canvas web URL with no query tokens, calendar feeds, or download paths."""
    fallback = (
        f"{school_url}/courses/{course_id}/assignments/{assignment_id}"
        if school_url and course_id not in (None, "") and assignment_id not in (None, "")
        else None
    )
    if not isinstance(raw_url, str) or not raw_url.strip():
        return fallback
    parts = urlsplit(raw_url.strip())
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        return fallback
    lower_path = parts.path.lower()
    if any(fragment in lower_path for fragment in _UNSAFE_URL_FRAGMENTS):
        return fallback
    return f"{parts.scheme}://{parts.netloc}{parts.path}"


def slim_student(student: dict[str, Any]) -> dict[str, Any]:
    """Whitelist only the student fields used by the cards and sensors."""
    sid = str(student.get("id"))
    name = student.get("name") or student.get("short_name") or f"Student {sid}"
    short_name = student.get("short_name") or name
    return {
        "id": sid,
        "name": name,
        "short_name": short_name,
    }


def slim_course(course: dict[str, Any]) -> dict[str, Any]:
    """Whitelist only the course fields used by the cards (never calendar/ics or enrollments)."""
    item: dict[str, Any] = {
        "id": course.get("id"),
        "name": course.get("name"),
        "student_ids": list(course.get("student_ids") or []),
    }
    if course.get("student_id") not in (None, ""):
        item["student_id"] = str(course["student_id"])
    if course.get("color"):
        item["color"] = course["color"]
    return item


def slim_assignment(assignment: dict[str, Any], school_url: str) -> dict[str, Any]:
    """Whitelist only the assignment fields used by the cards and events."""
    course_id = assignment.get("course_id")
    assignment_id = assignment.get("id")
    owners = list(assignment.get("student_ids") or [])
    item: dict[str, Any] = {
        "id": assignment_id,
        "course_id": course_id,
        "course_name": assignment.get("course_name"),
        "name": assignment.get("name"),
        "due_at": assignment.get("due_at"),
        "points_possible": assignment.get("points_possible"),
        "html_url": _safe_assignment_url(assignment.get("html_url"), school_url, course_id, assignment_id),
        "student_ids": owners,
    }
    description = _clean_description(assignment.get("description"))
    if description:
        item["description"] = description
    if assignment.get("color"):
        item["color"] = assignment["color"]
    if len(owners) == 1:
        item["student_id"] = owners[0]
        for field in ("missing", "late", "submitted_at", "score", "grade", "workflow_state"):
            if field in assignment and assignment[field] is not None:
                item[field] = assignment[field]
    return item


def slim_submission(submission: dict[str, Any]) -> dict[str, Any]:
    """Whitelist only the submission fields used by the cards (no attachments, URLs, or bodies)."""
    item: dict[str, Any] = {
        "assignment_id": submission.get("assignment_id"),
        "course_id": submission.get("course_id"),
        "workflow_state": submission.get("workflow_state"),
        "submitted_at": submission.get("submitted_at"),
        "graded_at": submission.get("graded_at"),
        "missing": bool(submission.get("missing")),
        "late": bool(submission.get("late")),
        "excused": bool(submission.get("excused")),
        "score": submission.get("score"),
        "grade": submission.get("grade"),
    }
    if submission.get("student_id") not in (None, ""):
        item["student_id"] = str(submission["student_id"])
    return item


def _merge_unfiltered_assignments(
    assignments: list[dict[str, Any]],
    shown_courses: list[dict[str, Any]],
    school_url: str,
) -> list[dict[str, Any]]:
    """Build a slim, unfiltered assignment list for visible courses so done events always fire."""
    course_students = {
        str(course["id"]): list(course.get("student_ids") or [])
        for course in shown_courses
        if isinstance(course, dict) and course.get("id") not in (None, "")
    }
    merged: dict[tuple[str, str], dict[str, Any]] = {}
    order: list[tuple[str, str]] = []
    for assignment in assignments:
        if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
            continue
        course_id = str(assignment.get("course_id") or "")
        if course_id not in course_students:
            continue
        key = (course_id, str(assignment["id"]))
        owners = assignment_students(assignment) or list(course_students[course_id])
        entry = merged.get(key)
        if entry is None:
            entry = dict(assignment)
            entry["student_ids"] = []
            merged[key] = entry
            order.append(key)
        for owner in owners:
            if owner not in entry["student_ids"]:
                entry["student_ids"].append(owner)
    return [slim_assignment(merged[key], school_url) for key in order]


class HomeworkCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Own the Canvas snapshot used by every sensor."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        minutes = bounded_int(entry.options, CONF_REFRESH_MINUTES, DEFAULT_REFRESH_MINUTES, 5, 180)
        super().__init__(hass, _LOGGER, name=DOMAIN, update_interval=timedelta(minutes=minutes))
        self.entry = entry
        self.api = CanvasApi(
            entry.data[CONF_CANVAS_URL],
            entry.data[CONF_ACCESS_TOKEN],
            session=async_get_clientsession(hass),
        )
        self._history_legacy_key = f"{DOMAIN}.grade_history"
        self._history_store = Store(hass, 1, f"{DOMAIN}.grade_history.{entry.entry_id}")
        self._history_data: dict[str, Any] | None = None

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self._load_snapshot()
        except CanvasRequestError as err:
            if err.code == ERR_BAD_TOKEN:
                raise ConfigEntryAuthFailed("Canvas rejected the saved access token") from err
            raise UpdateFailed(err.code) from err

    async def _load_history(self, student_ids: set[str] | None = None) -> dict[str, Any]:
        if self._history_data is not None:
            return self._history_data
        try:
            saved = await async_load_with_legacy_migration(
                self.hass,
                self.entry,
                self._history_store,
                self._history_legacy_key,
                student_ids=student_ids,
            )
            self._history_data = saved if isinstance(saved, dict) else {"snapshots": {}}
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not restore grade history: %s", err)
            self._history_data = {"snapshots": {}}
        return self._history_data

    async def _load_snapshot(self) -> dict[str, Any]:
        saved = saved_students(self.entry.data)
        students = await self._students(saved)
        courses: list[dict[str, Any]] = []
        assignments: list[dict[str, Any]] = []
        submissions: list[dict[str, Any]] = []
        enrollments_by_student: dict[str, list[dict[str, Any]]] = {}
        tracked = {str(student["id"]) for student in students}
        assignments_by_course: dict[str, list[dict[str, Any]]] = {}

        for student in students:
            student_id = str(student["id"])
            enrollments_by_student[student_id] = await self.api.enrollments_for(student_id)
            seen_for_student: set[str] = set()
            for course in await self.api.courses_for(student_id):
                course_id = course["id"]
                course_key = str(course_id)
                # Canvas can list a shared course more than once for one student
                # (for example one observer enrollment per observed child).
                if course_key in seen_for_student:
                    continue
                seen_for_student.add(course_key)
                courses.append(course)
                if course_key not in assignments_by_course:
                    assignments_by_course[course_key] = await self.api.assignments_for(course_id)
                for assignment in assignments_by_course[course_key]:
                    item = dict(assignment)
                    item["course_id"] = item.get("course_id") or course_id
                    item["student_id"] = student_id
                    item["course_name"] = item.get("course_name") or course.get("name")
                    item["html_url"] = _safe_assignment_url(
                        item.get("html_url"), self.api.school_url, item.get("course_id"), item.get("id")
                    )
                    assignments.append(item)
                for submission in await self.api.submissions_for(course_id, student_id):
                    item = dict(submission)
                    owner = item.get("user_id")
                    # Keep each row with the student it belongs to, even if Canvas
                    # returns a sibling's submission for a shared course.
                    item["student_id"] = str(owner) if owner not in (None, "") and str(owner) in tracked else student_id
                    item["course_id"] = item.get("course_id") or course_id
                    embedded = item.get("assignment")
                    if isinstance(embedded, dict):
                        # Keep only the metadata the parent card needs; assignment
                        # descriptions would bloat the stored submissions.
                        emb_course_id = embedded.get("course_id") or course_id
                        emb_id = embedded.get("id") or item.get("assignment_id")
                        item["assignment"] = {
                            "id": embedded.get("id"),
                            "name": embedded.get("name"),
                            "points_possible": embedded.get("points_possible"),
                            "due_at": embedded.get("due_at"),
                            "html_url": _safe_assignment_url(
                                embedded.get("html_url"), self.api.school_url, emb_course_id, emb_id
                            ),
                            "course_id": emb_course_id,
                            "grading_type": embedded.get("grading_type"),
                        }
                    submissions.append(item)

        options = dict(self.entry.options)
        colored_courses = visible_courses(courses, options)
        shown_courses, shown_assignments, shown_submissions = merge_shared_courses(
            colored_courses, assignments, submissions, options
        )
        index = index_submissions(shown_submissions)
        colors = {str(course.get("id")): course.get("color") for course in shown_courses if course.get("color")}
        for assignment in shown_assignments:
            color = colors.get(str(assignment.get("course_id")))
            if color:
                assignment["color"] = color
            owners = assignment.get("student_ids") or []
            if len(owners) == 1:
                # Single-student assignment: keep the familiar per-assignment status fields.
                apply_submission_state(assignment, submission_for(index, owners[0], assignment.get("id")))
            else:
                # Shared assignment: status differs per student, so it lives only in
                # the submissions list, keyed by student_id.
                for field in ("submitted_at", "score", "grade", "workflow_state"):
                    assignment.pop(field, None)
            assignment["html_url"] = _safe_assignment_url(
                assignment.get("html_url"),
                self.api.school_url,
                assignment.get("course_id"),
                assignment.get("id"),
            )

        named_students = [slim_student(student) for student in with_display_names(students, saved)]
        now = datetime.now(timezone.utc)
        course_grades = extract_course_grades(
            named_students,
            colored_courses,
            shown_courses,
            enrollments_by_student,
        )
        history_data = await self._load_history(student_ids=tracked)
        self._history_data = record_daily_snapshot(history_data, course_grades, today=now.date())
        try:
            await self._history_store.async_save(self._history_data)
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not persist grade history: %s", err)

        recently_graded = build_recently_graded(
            assignments, shown_submissions, shown_courses, course_grades
        )
        missing_work = build_missing_work(assignments, shown_submissions, shown_courses, now=now)
        upcoming_big = build_upcoming_big(assignments, shown_submissions, shown_courses, now=now)
        student_summaries = build_student_summaries(
            named_students, course_grades, recently_graded, missing_work, upcoming_big, now=now
        )

        # Publish only whitelisted fields to Home Assistant sensor attributes so no
        # raw Canvas objects (calendar.ics feeds, attachment/download URLs, tokens)
        # or oversized blobs ever reach state attributes.
        published_courses = [slim_course(course) for course in shown_courses]
        published_assignments = [slim_assignment(item, self.api.school_url) for item in shown_assignments]
        published_submissions = [slim_submission(item) for item in shown_submissions]
        unfiltered_assignments = _merge_unfiltered_assignments(
            assignments, shown_courses, self.api.school_url
        )

        return {
            "students": named_students,
            "courses": published_courses,
            "assignments": published_assignments,
            "all_assignments": unfiltered_assignments,
            "submissions": published_submissions,
            "course_grades": course_grades,
            "recently_graded": recently_graded,
            "missing_work": missing_work,
            "upcoming_big": upcoming_big,
            "student_summaries": student_summaries,
            "school_url": self.api.school_url,
            "overdue_mode": overdue_mode(options),
            "days_ahead": bounded_int(options, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, MAX_DAYS_AHEAD),
        }

    async def _students(self, saved: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if saved:
            return [
                {
                    "id": row["id"],
                    "name": row.get("name") or row["display_name"],
                    "short_name": row["display_name"],
                }
                for row in saved
            ]
        if self.entry.data.get(CONF_TRACK_SELF):
            return [slim_student(await self.api.current_user())]
        observees = await self.api.observees()
        if observees:
            return [slim_student(item) for item in observees[:3]]
        return [slim_student(await self.api.current_user())]
