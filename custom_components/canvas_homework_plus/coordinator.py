"""Refresh Canvas homework and grades on a timer and keep the latest snapshot."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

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

_LOGGER = logging.getLogger(__name__)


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
        self._history_store = Store(hass, 1, f"{DOMAIN}.grade_history")
        self._history_data: dict[str, Any] | None = None

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self._load_snapshot()
        except CanvasRequestError as err:
            if err.code == ERR_BAD_TOKEN:
                raise ConfigEntryAuthFailed("Canvas rejected the saved access token") from err
            raise UpdateFailed(err.code) from err

    async def _load_history(self) -> dict[str, Any]:
        if self._history_data is not None:
            return self._history_data
        try:
            saved = await self._history_store.async_load()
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
                    if not item.get("html_url"):
                        item["html_url"] = (
                            f"{self.api.school_url}/courses/{item.get('course_id')}/assignments/{item.get('id')}"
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
                        item["assignment"] = {
                            key: embedded.get(key)
                            for key in ("id", "name", "points_possible", "due_at", "html_url", "course_id", "grading_type")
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
            if not assignment.get("html_url"):
                assignment["html_url"] = (
                    f"{self.api.school_url}/courses/{assignment.get('course_id')}/assignments/{assignment.get('id')}"
                )

        named_students = with_display_names(students, saved)
        now = datetime.now(timezone.utc)
        course_grades = extract_course_grades(
            named_students,
            colored_courses,
            shown_courses,
            enrollments_by_student,
        )
        history_data = await self._load_history()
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

        return {
            "students": named_students,
            "courses": shown_courses,
            "assignments": shown_assignments,
            "submissions": shown_submissions,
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
                    "sortable_name": row.get("name") or row["display_name"],
                }
                for row in saved
            ]
        if self.entry.data.get(CONF_TRACK_SELF):
            return [await self.api.current_user()]
        observees = await self.api.observees()
        if observees:
            return observees[:3]
        return [await self.api.current_user()]
