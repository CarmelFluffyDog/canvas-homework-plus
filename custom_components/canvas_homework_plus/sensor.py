"""Sensors that publish the Canvas homework and parent grades snapshots."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, EVENT_HOMEWORK_DONE, EVENT_HOMEWORK_NEW
from .filters import assignment_students, index_submissions, submission_done, submission_for
from .grades import detect_grade_events
from .storage import async_load_with_legacy_migration

_LOGGER = logging.getLogger(__name__)

COLLECTIONS = (
    ("students", "Canvas Students", "student"),
    ("courses", "Canvas Courses", "course"),
    ("assignments", "Canvas Assignments", "assignment"),
    ("submissions", "Canvas Submissions", "submission"),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator = hass.data[DOMAIN][entry.entry_id]
    entities: list[SensorEntity] = [
        HomeworkCollectionSensor(coordinator, entry, key, name, singular)
        for key, name, singular in COLLECTIONS
    ]
    entities.append(HomeworkChangeSensor(coordinator, entry, hass))
    entities.append(GradesCollectionSensor(coordinator, entry))
    entities.append(GradeChangeSensor(coordinator, entry, hass))

    snapshot = coordinator.data or {}
    known_course_keys: set[tuple[str, str]] = set()
    known_students: set[str] = set()

    for rec in snapshot.get("course_grades") or []:
        sid = str(rec.get("student_id") or "")
        cid = str(rec.get("course_id") or "")
        if not sid or not cid or (sid, cid) in known_course_keys:
            continue
        known_course_keys.add((sid, cid))
        entities.append(CourseGradeSensor(coordinator, entry, sid, cid, rec.get("student_name"), rec.get("course_name")))

    for student in snapshot.get("students") or []:
        sid = str(student.get("id") or "")
        if not sid or sid in known_students:
            continue
        known_students.add(sid)
        label = student.get("short_name") or student.get("name") or f"Student {sid}"
        entities.append(StudentGradeSummarySensor(coordinator, entry, sid, label))

    async_add_entities(entities)

    def _add_new_grade_entities() -> None:
        data = coordinator.data or {}
        added: list[SensorEntity] = []
        for rec in data.get("course_grades") or []:
            sid = str(rec.get("student_id") or "")
            cid = str(rec.get("course_id") or "")
            if not sid or not cid or (sid, cid) in known_course_keys:
                continue
            known_course_keys.add((sid, cid))
            added.append(
                CourseGradeSensor(coordinator, entry, sid, cid, rec.get("student_name"), rec.get("course_name"))
            )
        for student in data.get("students") or []:
            sid = str(student.get("id") or "")
            if not sid or sid in known_students:
                continue
            known_students.add(sid)
            label = student.get("short_name") or student.get("name") or f"Student {sid}"
            added.append(StudentGradeSummarySensor(coordinator, entry, sid, label))
        if added:
            async_add_entities(added)

    entry.async_on_unload(coordinator.async_add_listener(_add_new_grade_entities))


class HomeworkCollectionSensor(CoordinatorEntity, SensorEntity):
    """Publish one collection from the coordinator snapshot."""

    def __init__(self, coordinator, entry: ConfigEntry, key: str, name: str, singular: str) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._key = key
        self._singular = singular
        self._attr_name = name
        self._attr_unique_id = f"{entry.entry_id}_{key}"

    def _rows(self) -> list[dict[str, Any]]:
        data = self.coordinator.data or {}
        return [row for row in data.get(self._key) or [] if isinstance(row, dict)]

    @property
    def native_value(self) -> int:
        return len(self._rows())

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        rows = self._rows()
        return {
            self._key: rows,
            f"{self._singular}_count": len(rows),
            "overdue_mode": (self.coordinator.data or {}).get("overdue_mode"),
            "school_url": (self.coordinator.data or {}).get("school_url"),
            "days_ahead": (self.coordinator.data or {}).get("days_ahead"),
        }


class GradesCollectionSensor(CoordinatorEntity, SensorEntity):
    """Publish the parent grades bundle (course grades, graded feed, missing, upcoming big)."""

    def __init__(self, coordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._attr_name = "Canvas Grades"
        self._attr_unique_id = f"{entry.entry_id}_grades"

    @property
    def native_value(self) -> int:
        data = self.coordinator.data or {}
        return len(data.get("course_grades") or [])

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data or {}
        return {
            "course_grades": data.get("course_grades") or [],
            "recently_graded": data.get("recently_graded") or [],
            "missing_work": data.get("missing_work") or [],
            "upcoming_big": data.get("upcoming_big") or [],
            "student_summaries": data.get("student_summaries") or [],
            "school_url": data.get("school_url"),
        }


class CourseGradeSensor(CoordinatorEntity, SensorEntity):
    """Per-student, per-course percentage grade sensor for automations and dashboards."""

    _attr_native_unit_of_measurement = "%"

    def __init__(
        self,
        coordinator,
        entry: ConfigEntry,
        student_id: str,
        course_id: str,
        student_name: str | None,
        course_name: str | None,
    ) -> None:
        super().__init__(coordinator)
        self._student_id = student_id
        self._course_id = course_id
        self._attr_unique_id = f"{entry.entry_id}_grade_{student_id}_{course_id}"
        self._attr_name = f"Canvas Grade {student_name or student_id} {course_name or course_id}"

    def _record(self) -> dict[str, Any] | None:
        data = self.coordinator.data or {}
        for rec in data.get("course_grades") or []:
            if str(rec.get("student_id")) == self._student_id and str(rec.get("course_id")) == self._course_id:
                return rec
        return None

    @property
    def native_value(self) -> float | None:
        rec = self._record()
        if not rec:
            return None
        return rec.get("current_score")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        rec = self._record() or {}
        return {
            "letter_grade": rec.get("current_grade"),
            "grade_display": rec.get("grade_display") or "No grade yet",
            "has_grade": bool(rec.get("has_grade")),
            "course_id": self._course_id,
            "course_name": rec.get("course_name"),
            "student_id": self._student_id,
            "student_name": rec.get("student_name"),
            "trend_7d": rec.get("trend_7d"),
            "trend_21d": rec.get("trend_21d"),
            "trend_21d_since": rec.get("trend_21d_since"),
            "trend_30d": rec.get("trend_30d"),
            "color": rec.get("color"),
        }


class StudentGradeSummarySensor(CoordinatorEntity, SensorEntity):
    """Per-student overall average, missing count, and recently graded count."""

    _attr_native_unit_of_measurement = "%"

    def __init__(self, coordinator, entry: ConfigEntry, student_id: str, student_name: str) -> None:
        super().__init__(coordinator)
        self._student_id = student_id
        self._attr_unique_id = f"{entry.entry_id}_grade_summary_{student_id}"
        self._attr_name = f"Canvas Grade Summary {student_name}"

    def _summary(self) -> dict[str, Any] | None:
        data = self.coordinator.data or {}
        for item in data.get("student_summaries") or []:
            if str(item.get("student_id")) == self._student_id:
                return item
        return None

    @property
    def native_value(self) -> float | None:
        summary = self._summary()
        return summary.get("overall_average") if summary else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        summary = self._summary() or {}
        return {
            "student_id": self._student_id,
            "student_name": summary.get("student_name"),
            "missing_count": summary.get("missing_count", 0),
            "missing_points": summary.get("missing_points", 0.0),
            "recently_graded_count": summary.get("recently_graded_count", 0),
            "recently_graded_7d_count": summary.get("recently_graded_7d_count", 0),
            "graded_course_count": summary.get("graded_course_count", 0),
            "total_course_count": summary.get("total_course_count", 0),
            "upcoming_big_count": summary.get("upcoming_big_count", 0),
        }


class HomeworkChangeSensor(HomeworkCollectionSensor):
    """Remember seen homework and fire events when work appears or is turned in."""

    def __init__(self, coordinator, entry: ConfigEntry, hass: HomeAssistant) -> None:
        super().__init__(coordinator, entry, "assignments", "Canvas Homework Events", "assignment")
        self._attr_unique_id = f"{entry.entry_id}_homework_events"
        self._hass = hass
        self._seen: dict[str, set[str]] = {}
        self._done: dict[str, set[str]] = {}
        self._done_seeded = False
        self._legacy_key = f"{DOMAIN}.homework_seen"
        self._store = Store(hass, 1, f"{DOMAIN}.homework_seen.{entry.entry_id}")
        self._ready = False

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"assignment_count": len(self._rows())}

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        await self._restore()
        self._ready = True
        await self._async_note_changes()

    def _handle_coordinator_update(self) -> None:
        self.hass.async_create_task(self._async_note_changes())
        super()._handle_coordinator_update()

    async def _async_note_changes(self) -> None:
        if not self._ready:
            return
        snapshot = self.coordinator.data or {}
        students = {str(item.get("id")): item for item in snapshot.get("students") or [] if isinstance(item, dict)}
        submissions = index_submissions(
            [item for item in snapshot.get("submissions") or [] if isinstance(item, dict)]
        )

        displayed: dict[str, dict[str, dict[str, Any]]] = {}
        for assignment in snapshot.get("assignments") or []:
            if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
                continue
            for student_id in assignment_students(assignment):
                displayed.setdefault(student_id, {})[str(assignment["id"])] = assignment

        # Detect submission transitions on unfiltered assignments so
        # canvas_homework_plus_done still fires when show_completed is off.
        raw_unfiltered = snapshot.get("all_assignments")
        if raw_unfiltered is None:
            raw_unfiltered = snapshot.get("assignments") or []
        unfiltered: dict[str, dict[str, dict[str, Any]]] = {}
        for assignment in raw_unfiltered:
            if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
                continue
            for student_id in assignment_students(assignment):
                unfiltered.setdefault(student_id, {})[str(assignment["id"])] = assignment

        first_pass = not self._seen
        done_seeded = bool(getattr(self, "_done_seeded", False))

        for student_id, assignments in displayed.items():
            seen = self._seen.setdefault(student_id, set())
            for assignment_id, assignment in assignments.items():
                if assignment_id not in seen:
                    seen.add(assignment_id)
                    if not first_pass:
                        submission = submission_for(submissions, student_id, assignment_id)
                        self._emit(EVENT_HOMEWORK_NEW, student_id, assignment, students.get(student_id), submission)

        for student_id, assignments in unfiltered.items():
            seen = self._seen.setdefault(student_id, set())
            done = self._done.setdefault(student_id, set())
            for assignment_id, assignment in assignments.items():
                submission = submission_for(submissions, student_id, assignment_id)
                finished = submission_done(assignment, submission)
                if finished and assignment_id not in done:
                    done.add(assignment_id)
                    if not first_pass and (done_seeded or assignment_id in seen):
                        self._emit(EVENT_HOMEWORK_DONE, student_id, assignment, students.get(student_id), submission)

        self._done_seeded = True
        await self._store.async_save(
            {
                "seen": {student_id: sorted(ids) for student_id, ids in self._seen.items()},
                "done": {student_id: sorted(ids) for student_id, ids in self._done.items()},
                "done_seeded": True,
            }
        )

    def _emit(
        self,
        event_name: str,
        student_id: str,
        assignment: dict[str, Any],
        student: dict[str, Any] | None,
        submission: dict[str, Any] | None,
    ) -> None:
        student = student or {}
        payload = {
            "assignment_id": str(assignment.get("id")),
            "assignment_name": assignment.get("name") or "Assignment",
            "course_name": assignment.get("course_name") or "Course",
            "due_at": assignment.get("due_at"),
            "points_possible": assignment.get("points_possible"),
            "html_url": assignment.get("html_url"),
            "student_id": student_id,
            "student_name": student.get("name") or f"Student {student_id}",
            "student_short_name": student.get("short_name") or student.get("name") or f"Student {student_id}",
            "timestamp": datetime.now().isoformat(),
        }
        if event_name == EVENT_HOMEWORK_DONE and submission:
            payload["submitted_at"] = submission.get("submitted_at")
            payload["score"] = submission.get("score")
            payload["grade"] = submission.get("grade")
        self._hass.bus.async_fire(event_name, payload)

    async def _restore(self) -> None:
        snapshot = self.coordinator.data or {}
        student_ids = {
            str(item.get("id"))
            for item in snapshot.get("students") or []
            if isinstance(item, dict) and item.get("id") not in (None, "")
        }
        try:
            saved = await async_load_with_legacy_migration(
                self._hass,
                self._entry,
                self._store,
                self._legacy_key,
                student_ids=student_ids,
            )
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not restore homework event state: %s", err)
            return
        if not saved:
            return
        self._seen = {student_id: set(ids) for student_id, ids in (saved.get("seen") or {}).items()}
        self._done = {student_id: set(ids) for student_id, ids in (saved.get("done") or {}).items()}
        self._done_seeded = bool(saved.get("done_seeded"))


class GradeChangeSensor(CoordinatorEntity, SensorEntity):
    """Track posted grades and course score changes and fire HA events once each."""

    def __init__(self, coordinator, entry: ConfigEntry, hass: HomeAssistant) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._attr_name = "Canvas Grade Events"
        self._attr_unique_id = f"{entry.entry_id}_grade_events"
        self._hass = hass
        self._legacy_key = f"{DOMAIN}.grades_seen"
        self._store = Store(hass, 1, f"{DOMAIN}.grades_seen.{entry.entry_id}")
        self._state: dict[str, Any] = {}
        self._ready = False

    @property
    def native_value(self) -> int:
        data = self.coordinator.data or {}
        return len(data.get("recently_graded") or [])

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        snapshot = self.coordinator.data or {}
        student_ids = {
            str(item.get("id"))
            for item in snapshot.get("students") or []
            if isinstance(item, dict) and item.get("id") not in (None, "")
        }
        try:
            saved = await async_load_with_legacy_migration(
                self._hass,
                self._entry,
                self._store,
                self._legacy_key,
                student_ids=student_ids,
            )
            if isinstance(saved, dict):
                self._state = saved
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not restore grade event state: %s", err)
        self._ready = True
        await self._async_note_grade_changes()

    def _handle_coordinator_update(self) -> None:
        self.hass.async_create_task(self._async_note_grade_changes())
        super()._handle_coordinator_update()

    async def _async_note_grade_changes(self) -> None:
        if not self._ready:
            return
        snapshot = self.coordinator.data or {}
        events, new_state = detect_grade_events(
            self._state,
            snapshot.get("course_grades") or [],
            snapshot.get("recently_graded") or [],
            snapshot.get("students") or [],
        )
        self._state = new_state
        for event_name, payload in events:
            self._hass.bus.async_fire(event_name, payload)
        await self._store.async_save(self._state)
