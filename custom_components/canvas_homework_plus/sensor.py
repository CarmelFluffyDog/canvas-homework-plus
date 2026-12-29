"""Sensors that publish the Canvas homework snapshot for dashboard cards."""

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
    async_add_entities(entities)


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
        attributes = {
            self._singular: rows,
            self._key: rows,
            f"{self._singular}_count": len(rows),
            "overdue_mode": (self.coordinator.data or {}).get("overdue_mode"),
            "school_url": (self.coordinator.data or {}).get("school_url"),
            "days_ahead": (self.coordinator.data or {}).get("days_ahead"),
        }
        return attributes


class HomeworkChangeSensor(HomeworkCollectionSensor):
    """Remember seen homework and fire events when work appears or is turned in."""

    def __init__(self, coordinator, entry: ConfigEntry, hass: HomeAssistant) -> None:
        super().__init__(coordinator, entry, "assignments", "Canvas Homework Events", "assignment")
        self._attr_unique_id = f"{entry.entry_id}_homework_events"
        self._hass = hass
        self._seen: dict[str, set[str]] = {}
        self._done: dict[str, set[str]] = {}
        self._store = Store(hass, 1, f"{DOMAIN}.homework_seen")
        self._ready = False

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        await self._restore()
        self._ready = True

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
        current: dict[str, dict[str, dict[str, Any]]] = {}
        for assignment in snapshot.get("assignments") or []:
            if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
                continue
            # A shared class lists each student in student_ids; older snapshots
            # carry one student_id per copy. Either way each student gets it once.
            for student_id in assignment_students(assignment):
                current.setdefault(student_id, {})[str(assignment["id"])] = assignment

        first_pass = not self._seen
        for student_id, assignments in current.items():
            seen = self._seen.setdefault(student_id, set())
            done = self._done.setdefault(student_id, set())
            for assignment_id, assignment in assignments.items():
                submission = submission_for(submissions, student_id, assignment_id)
                finished = submission_done(assignment, submission)
                if assignment_id not in seen:
                    seen.add(assignment_id)
                    if not first_pass:
                        self._emit(EVENT_HOMEWORK_NEW, student_id, assignment, students.get(student_id), submission)
                if finished and assignment_id not in done:
                    done.add(assignment_id)
                    if not first_pass:
                        self._emit(EVENT_HOMEWORK_DONE, student_id, assignment, students.get(student_id), submission)
        await self._store.async_save(
            {
                "seen": {student_id: sorted(ids) for student_id, ids in self._seen.items()},
                "done": {student_id: sorted(ids) for student_id, ids in self._done.items()},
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
        try:
            saved = await self._store.async_load()
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Could not restore homework event state: %s", err)
            return
        if not saved:
            return
        self._seen = {student_id: set(ids) for student_id, ids in (saved.get("seen") or {}).items()}
        self._done = {student_id: set(ids) for student_id, ids in (saved.get("done") or {}).items()}
