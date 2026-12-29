"""Refresh Canvas homework on a timer and keep the latest snapshot."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import ERR_BAD_TOKEN, CanvasApi, CanvasRequestError
from .const import (
    CONF_ACCESS_TOKEN,
    CONF_CANVAS_URL,
    CONF_DAYS_AHEAD,
    CONF_REFRESH_MINUTES,
    CONF_TRACK_SELF,
    DEFAULT_DAYS_AHEAD,
    MAX_DAYS_AHEAD,
    DEFAULT_REFRESH_MINUTES,
    DOMAIN,
)
from .filters import (
    bounded_int,
    filter_homework,
    overdue_mode,
    saved_students,
    visible_courses,
    with_display_names,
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

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self._load_snapshot()
        except CanvasRequestError as err:
            if err.code == ERR_BAD_TOKEN:
                raise ConfigEntryAuthFailed("Canvas rejected the saved access token") from err
            raise UpdateFailed(err.code) from err

    async def _load_snapshot(self) -> dict[str, Any]:
        saved = saved_students(self.entry.data)
        students = await self._students(saved)
        courses: list[dict[str, Any]] = []
        assignments: list[dict[str, Any]] = []
        submissions: list[dict[str, Any]] = []

        for student in students:
            student_id = str(student["id"])
            for course in await self.api.courses_for(student_id):
                course_id = course["id"]
                courses.append(course)
                for assignment in await self.api.assignments_for(course_id):
                    item = dict(assignment)
                    item["course_id"] = item.get("course_id") or course_id
                    item["student_id"] = student_id
                    item["course_name"] = item.get("course_name") or course.get("name")
                    assignments.append(item)
                for submission in await self.api.submissions_for(course_id, student_id):
                    item = dict(submission)
                    item["student_id"] = student_id
                    item["course_id"] = item.get("course_id") or course_id
                    submissions.append(item)

        options = dict(self.entry.options)
        shown_courses = visible_courses(courses, options)
        shown_ids = {str(course.get("id")) for course in shown_courses}
        shown_submissions = [item for item in submissions if str(item.get("course_id") or "") in shown_ids]
        shown_assignments = filter_homework(assignments, shown_submissions, options)
        colors = {str(course.get("id")): course.get("color") for course in shown_courses if course.get("color")}
        for assignment in shown_assignments:
            color = colors.get(str(assignment.get("course_id")))
            if color:
                assignment["color"] = color
            submission = next(
                (item for item in shown_submissions if str(item.get("assignment_id")) == str(assignment.get("id"))),
                None,
            )
            if submission:
                assignment["missing"] = bool(assignment.get("missing") or submission.get("missing"))
                assignment["late"] = bool(assignment.get("late") or submission.get("late"))
                assignment["submitted_at"] = assignment.get("submitted_at") or submission.get("submitted_at")
                assignment["score"] = assignment.get("score", submission.get("score"))
                assignment["grade"] = assignment.get("grade", submission.get("grade"))
                assignment["workflow_state"] = submission.get("workflow_state")
            if not assignment.get("html_url"):
                assignment["html_url"] = (
                    f"{self.api.school_url}/courses/{assignment.get('course_id')}/assignments/{assignment.get('id')}"
                )

        return {
            "students": with_display_names(students, saved),
            "courses": shown_courses,
            "assignments": shown_assignments,
            "submissions": shown_submissions,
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
