"""Setup, options, reauth, and reconfigure for Canvas Homework Plus."""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    BooleanSelector,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import CanvasApi, CanvasRequestError, account_key, normalize_school_url
from .const import (
    CONF_ACCESS_TOKEN,
    CONF_ACCOUNT_ID,
    CONF_CANVAS_URL,
    CONF_COURSE_COLORS,
    CONF_DAYS_AHEAD,
    CONF_HIDDEN_COURSES,
    CONF_OVERDUE_MODE,
    CONF_REFRESH_MINUTES,
    CONF_SHOW_COMPLETED,
    CONF_STUDENTS,
    CONF_TRACK_SELF,
    DEFAULT_DAYS_AHEAD,
    MAX_DAYS_AHEAD,
    DEFAULT_OVERDUE_MODE,
    DEFAULT_REFRESH_MINUTES,
    DEFAULT_SHOW_COMPLETED,
    DOMAIN,
    INTEGRATION_NAME,
    MAX_STUDENTS,
    OBSERVER_TOKEN_HELP_URL,
    OVERDUE_DUE_DATE,
    OVERDUE_HIDDEN,
    OVERDUE_MISSING,
)
from .filters import bounded_int, overdue_mode

_LOGGER = logging.getLogger(__name__)
TOKEN_FIELD = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))
OVERDUE_CHOICES = [
    {"value": OVERDUE_DUE_DATE, "label": "Show every item past its due date as overdue"},
    {"value": OVERDUE_MISSING, "label": "Only show items Canvas has marked as missing"},
    {"value": OVERDUE_HIDDEN, "label": "Hide overdue work"},
]


def _login_schema(defaults: dict[str, Any] | None = None) -> vol.Schema:
    defaults = defaults or {}
    return vol.Schema(
        {
            vol.Required(CONF_CANVAS_URL, default=defaults.get(CONF_CANVAS_URL, "")): str,
            vol.Required(CONF_ACCESS_TOKEN): TOKEN_FIELD,
        }
    )


def _overdue_selector(current: str) -> SelectSelector:
    return SelectSelector(
        SelectSelectorConfig(
            options=OVERDUE_CHOICES,
            mode=SelectSelectorMode.LIST,
        )
    )


class HomeworkPlusConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Connect a parent Canvas login and choose whose homework to show."""

    VERSION = 1

    def __init__(self) -> None:
        self._school_url = ""
        self._token = ""
        self._account: dict[str, Any] = {}
        self._observees: list[dict[str, Any]] = []
        self._students: list[dict[str, Any]] = []
        self._track_self = False

    def _client(self, school_url: str | None = None, token: str | None = None) -> CanvasApi:
        return CanvasApi(
            school_url or self._school_url,
            token or self._token,
            session=async_get_clientsession(self.hass),
        )

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                self._school_url = normalize_school_url(user_input.get(CONF_CANVAS_URL))
                self._token = str(user_input.get(CONF_ACCESS_TOKEN) or "").strip()
                client = self._client()
                self._account = await client.current_user()
                self._observees = await client.observees()
            except CanvasRequestError as err:
                errors["base"] = err.code
            except Exception:  # pylint: disable=broad-except
                _LOGGER.exception("Canvas login check failed")
                errors["base"] = "unexpected"
            else:
                await self.async_set_unique_id(account_key(self._school_url, self._account["id"]))
                self._abort_if_unique_id_configured()
                if self._observees:
                    return await self.async_step_students()
                return await self.async_step_self()

        return self.async_show_form(
            step_id="user",
            data_schema=_login_schema(user_input),
            errors=errors,
            description_placeholders={"token_help_url": OBSERVER_TOKEN_HELP_URL},
        )

    async def async_step_students(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        labels = {
            str(student["id"]): str(student.get("name") or student.get("short_name") or student["id"])
            for student in self._observees
        }
        if user_input is not None:
            chosen = [str(value) for value in user_input.get(CONF_STUDENTS) or []]
            if not chosen:
                errors["base"] = "no_students"
            elif len(chosen) > MAX_STUDENTS:
                errors["base"] = "too_many_students"
            else:
                self._students = []
                for student in self._observees:
                    student_id = str(student["id"])
                    if student_id not in chosen:
                        continue
                    typed = str(user_input.get(f"name_{student_id}") or labels[student_id]).strip()
                    self._students.append(
                        {
                            "id": student_id,
                            "name": labels[student_id],
                            "display_name": typed or labels[student_id],
                        }
                    )
                self._track_self = False
                return await self.async_step_preferences()

        schema: dict[Any, Any] = {
            vol.Required(CONF_STUDENTS, default=list(labels)[:MAX_STUDENTS]): SelectSelector(
                SelectSelectorConfig(
                    options=[{"value": key, "label": label} for key, label in labels.items()],
                    multiple=True,
                    mode=SelectSelectorMode.LIST,
                )
            )
        }
        for student_id, label in labels.items():
            schema[vol.Optional(f"name_{student_id}", default=label)] = str
        return self.async_show_form(step_id="students", data_schema=vol.Schema(schema), errors=errors)

    async def async_step_self(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        default_name = str(self._account.get("name") or self._account.get("short_name") or "Student")
        if user_input is not None:
            if not user_input.get(CONF_TRACK_SELF):
                errors["base"] = "no_students"
            else:
                display = str(user_input.get("display_name") or default_name).strip() or default_name
                self._students = [
                    {"id": str(self._account["id"]), "name": default_name, "display_name": display}
                ]
                self._track_self = True
                return await self.async_step_preferences()

        return self.async_show_form(
            step_id="self",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_TRACK_SELF, default=True): BooleanSelector(),
                    vol.Required("display_name", default=default_name): str,
                }
            ),
            errors=errors,
        )

    async def async_step_preferences(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            title = ", ".join(student["display_name"] for student in self._students) or INTEGRATION_NAME
            return self.async_create_entry(
                title=title,
                data={
                    CONF_CANVAS_URL: self._school_url,
                    CONF_ACCESS_TOKEN: self._token,
                    CONF_ACCOUNT_ID: str(self._account.get("id")),
                    CONF_STUDENTS: self._students,
                    CONF_TRACK_SELF: self._track_self,
                },
                options={
                    CONF_REFRESH_MINUTES: bounded_int(
                        user_input, CONF_REFRESH_MINUTES, DEFAULT_REFRESH_MINUTES, 5, 180
                    ),
                    CONF_DAYS_AHEAD: bounded_int(user_input, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, 60),
                    CONF_SHOW_COMPLETED: bool(user_input.get(CONF_SHOW_COMPLETED, DEFAULT_SHOW_COMPLETED)),
                    CONF_OVERDUE_MODE: overdue_mode(user_input),
                    CONF_HIDDEN_COURSES: [],
                    CONF_COURSE_COLORS: {},
                },
            )

        return self.async_show_form(
            step_id="preferences",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_REFRESH_MINUTES, default=DEFAULT_REFRESH_MINUTES): vol.All(
                        vol.Coerce(int), vol.Range(min=5, max=180)
                    ),
                    vol.Required(CONF_DAYS_AHEAD, default=DEFAULT_DAYS_AHEAD): vol.All(
                        vol.Coerce(int), vol.Range(min=1, max=60)
                    ),
                    vol.Required(CONF_SHOW_COMPLETED, default=DEFAULT_SHOW_COMPLETED): BooleanSelector(),
                    vol.Required(CONF_OVERDUE_MODE, default=DEFAULT_OVERDUE_MODE): _overdue_selector(
                        DEFAULT_OVERDUE_MODE
                    ),
                }
            ),
        )

    async def async_step_reauth(self, entry_data: dict[str, Any]) -> FlowResult:
        self._school_url = str(entry_data.get(CONF_CANVAS_URL) or "")
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        entry = self._get_reauth_entry()
        if user_input is not None:
            token = str(user_input.get(CONF_ACCESS_TOKEN) or "").strip()
            try:
                account = await self._client(entry.data[CONF_CANVAS_URL], token).current_user()
            except CanvasRequestError as err:
                errors["base"] = err.code
            except Exception:  # pylint: disable=broad-except
                _LOGGER.exception("Canvas token replacement failed")
                errors["base"] = "unexpected"
            else:
                if str(account.get("id")) != str(entry.data.get(CONF_ACCOUNT_ID) or account.get("id")):
                    errors["base"] = "wrong_account"
                else:
                    return self.async_update_reload_and_abort(
                        entry,
                        data_updates={CONF_ACCESS_TOKEN: token, CONF_ACCOUNT_ID: str(account["id"])},
                    )

        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_ACCESS_TOKEN): TOKEN_FIELD}),
            errors=errors,
        )

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        entry = self._get_reconfigure_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                school_url = normalize_school_url(user_input.get(CONF_CANVAS_URL))
                token = str(user_input.get(CONF_ACCESS_TOKEN) or "").strip()
                account = await self._client(school_url, token).current_user()
            except CanvasRequestError as err:
                errors["base"] = err.code
            except Exception:  # pylint: disable=broad-except
                _LOGGER.exception("Canvas connection update failed")
                errors["base"] = "unexpected"
            else:
                await self.async_set_unique_id(account_key(school_url, account["id"]))
                self._abort_if_unique_id_mismatch()
                return self.async_update_reload_and_abort(
                    entry,
                    data_updates={
                        CONF_CANVAS_URL: school_url,
                        CONF_ACCESS_TOKEN: token,
                        CONF_ACCOUNT_ID: str(account["id"]),
                    },
                )

        return self.async_show_form(
            step_id="reconfigure",
            data_schema=_login_schema({CONF_CANVAS_URL: entry.data.get(CONF_CANVAS_URL, "")}),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return HomeworkPlusOptionsFlow()


class HomeworkPlusOptionsFlow(config_entries.OptionsFlow):
    """Refresh timing, overdue handling, and class visibility."""

    def __init__(self) -> None:
        self._pending: dict[str, Any] = {}

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        options = self.config_entry.options
        if user_input is not None:
            self._pending = {
                CONF_REFRESH_MINUTES: bounded_int(
                    user_input, CONF_REFRESH_MINUTES, DEFAULT_REFRESH_MINUTES, 5, 180
                ),
                CONF_DAYS_AHEAD: bounded_int(user_input, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, 60),
                CONF_SHOW_COMPLETED: bool(user_input.get(CONF_SHOW_COMPLETED, DEFAULT_SHOW_COMPLETED)),
                CONF_OVERDUE_MODE: overdue_mode(user_input),
            }
            return await self.async_step_courses()

        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(
                {
                    vol.Required(
                        CONF_REFRESH_MINUTES,
                        default=bounded_int(options, CONF_REFRESH_MINUTES, DEFAULT_REFRESH_MINUTES, 5, 180),
                    ): vol.All(vol.Coerce(int), vol.Range(min=5, max=180)),
                    vol.Required(
                        CONF_DAYS_AHEAD,
                        default=bounded_int(options, CONF_DAYS_AHEAD, DEFAULT_DAYS_AHEAD, 1, 60),
                    ): vol.All(vol.Coerce(int), vol.Range(min=1, max=60)),
                    vol.Required(
                        CONF_SHOW_COMPLETED,
                        default=bool(options.get(CONF_SHOW_COMPLETED, DEFAULT_SHOW_COMPLETED)),
                    ): BooleanSelector(),
                    vol.Required(CONF_OVERDUE_MODE, default=overdue_mode(options)): _overdue_selector(
                        overdue_mode(options)
                    ),
                }
            ),
        )

    async def async_step_courses(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        courses = _courses_from_coordinator(self.hass, self.config_entry)
        if user_input is not None or not courses:
            hidden = []
            colors = {}
            for course in courses:
                course_id = str(course["id"])
                if user_input is not None and not user_input.get(f"show_{course_id}", True):
                    hidden.append(course_id)
                color = str((user_input or {}).get(f"color_{course_id}") or "").strip()
                if color:
                    colors[course_id] = color
            if user_input is None:
                hidden = list(self.config_entry.options.get(CONF_HIDDEN_COURSES) or [])
                colors = dict(self.config_entry.options.get(CONF_COURSE_COLORS) or {})
            data = {
                **self.config_entry.options,
                **self._pending,
                CONF_HIDDEN_COURSES: hidden,
                CONF_COURSE_COLORS: colors,
            }
            return self.async_create_entry(title="", data=data)

        hidden = {str(course_id) for course_id in self.config_entry.options.get(CONF_HIDDEN_COURSES) or []}
        colors = self.config_entry.options.get(CONF_COURSE_COLORS) or {}
        schema: dict[Any, Any] = {}
        for course in courses:
            course_id = str(course["id"])
            schema[vol.Required(f"show_{course_id}", default=course_id not in hidden)] = BooleanSelector()
            schema[vol.Optional(f"color_{course_id}", default=str(colors.get(course_id) or ""))] = str
        return self.async_show_form(
            step_id="courses",
            data_schema=vol.Schema(schema),
            description_placeholders={"courses": ", ".join(str(course.get("name") or course["id"]) for course in courses)},
        )


def _courses_from_coordinator(hass, entry: config_entries.ConfigEntry) -> list[dict[str, Any]]:
    coordinator = (hass.data.get(DOMAIN) or {}).get(entry.entry_id)
    snapshot = getattr(coordinator, "data", None) or {}
    students = {str(item.get("id")): item for item in snapshot.get("students") or [] if isinstance(item, dict)}
    known = []
    seen = set()
    for course in snapshot.get("courses") or []:
        if not isinstance(course, dict) or course.get("id") in (None, ""):
            continue
        course_id = str(course["id"])
        if course_id in seen:
            continue
        seen.add(course_id)
        student = students.get(str(course.get("student_id") or ""), {})
        student_name = student.get("short_name") or student.get("name") or course.get("student_id")
        label = str(course.get("name") or course_id)
        if student_name:
            label = f"{student_name} · {label}"
        known.append({"id": course_id, "name": label})
    return known
