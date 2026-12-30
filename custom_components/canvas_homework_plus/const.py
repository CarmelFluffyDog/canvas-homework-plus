"""Shared names for the Canvas Homework Plus integration."""

from __future__ import annotations

DOMAIN = "canvas_homework_plus"
INTEGRATION_NAME = "Canvas Homework Plus"
OBSERVER_TOKEN_HELP_URL = (
    "https://community.canvaslms.com/t5/Observer-Guide/"
    "How-do-I-manage-API-access-tokens-as-an-observer/ta-p/291"
)
PLATFORMS = ["sensor"]

CARD_VERSION = "1.1.5"
CARD_SCRIPT = "canvas-homework-cards.js"
CARD_STATIC_PATH = f"/{DOMAIN}/frontend"
CARD_SCRIPT_URL = f"{CARD_STATIC_PATH}/{CARD_SCRIPT}"

CONF_CANVAS_URL = "canvas_url"
CONF_ACCESS_TOKEN = "access_token"
CONF_ACCOUNT_ID = "account_id"
CONF_STUDENTS = "students"
CONF_TRACK_SELF = "track_self"
CONF_REFRESH_MINUTES = "refresh_minutes"
CONF_DAYS_AHEAD = "days_ahead"
CONF_SHOW_COMPLETED = "show_completed"
CONF_HIDDEN_COURSES = "hidden_courses"
CONF_COURSE_COLORS = "course_colors"
CONF_OVERDUE_MODE = "overdue_mode"

OVERDUE_DUE_DATE = "due_date"
OVERDUE_MISSING = "missing"
OVERDUE_HIDDEN = "hidden"
DEFAULT_OVERDUE_MODE = OVERDUE_MISSING

DEFAULT_REFRESH_MINUTES = 10
DEFAULT_DAYS_AHEAD = 30
MAX_DAYS_AHEAD = 60
DEFAULT_SHOW_COMPLETED = False
MAX_STUDENTS = 3

GRADE_HISTORY_RETENTION_DAYS = 120
UPCOMING_BIG_DAYS = 14

EVENT_HOMEWORK_NEW = "canvas_homework_plus_new"
EVENT_HOMEWORK_DONE = "canvas_homework_plus_done"
EVENT_GRADE_POSTED = "canvas_homework_plus_graded"
EVENT_GRADE_CHANGED = "canvas_homework_plus_grade_changed"
EVENT_WEEKLY_SUMMARY = "canvas_homework_plus_weekly_summary"

SERVICE_WEEKLY_SUMMARY = "weekly_summary"
