"""Pure grade parsing, history tracking, event detection, and weekly summary helpers."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

try:
    from .const import GRADE_HISTORY_RETENTION_DAYS, UPCOMING_BIG_DAYS
    from .filters import parse_due, submission_done, submission_owner
except ImportError:  # Direct test loads do not use the package path.
    from const import GRADE_HISTORY_RETENTION_DAYS, UPCOMING_BIG_DAYS
    from filters import parse_due, submission_done, submission_owner

MAJOR_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Exam", re.compile(r"\b(exam|midterm|final)\b", re.IGNORECASE)),
    ("Test", re.compile(r"\btest\b", re.IGNORECASE)),
    ("Quiz", re.compile(r"\bquiz\b", re.IGNORECASE)),
    ("Project", re.compile(r"\bproject\b", re.IGNORECASE)),
)


def _to_float(value: Any) -> float | None:
    if value is None or value == "" or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if num != num:  # NaN
        return None
    return round(num, 1)


def _score_from_enrollment(enrollment: dict[str, Any]) -> tuple[float | None, str | None]:
    """Read (current_score, current_grade) from a Canvas enrollment dict."""
    if not isinstance(enrollment, dict):
        return None, None
    grades = enrollment.get("grades") if isinstance(enrollment.get("grades"), dict) else {}
    score = _to_float(
        enrollment.get("computed_current_score")
        if enrollment.get("computed_current_score") is not None
        else grades.get("current_score")
    )
    letter = enrollment.get("computed_current_grade") or grades.get("current_grade")
    letter_str = str(letter).strip() if letter not in (None, "") else None
    return score, letter_str


def _enrollment_matches_student(enrollment: dict[str, Any], student_id: str) -> bool:
    """True when a Canvas enrollment belongs to or observes this student."""
    if not isinstance(enrollment, dict):
        return False
    etype = str(enrollment.get("type") or "").lower()
    user_id = enrollment.get("user_id")
    assoc_id = enrollment.get("associated_user_id")
    if user_id not in (None, "") and str(user_id) == student_id:
        return True
    if assoc_id not in (None, "") and str(assoc_id) == student_id:
        return True
    # Courses fetched from /users/:student_id/courses sometimes omit user_id on embedded enrollments.
    if user_id in (None, "") and assoc_id in (None, "") and etype in ("", "student", "studentenrollment", "observer", "observerenrollment"):
        return True
    return False


def _pick_grade_for_student(
    student_id: str,
    course_id: str,
    raw_course: dict[str, Any],
    enrollments: list[dict[str, Any]],
) -> tuple[float | None, str | None]:
    """Find the best (current_score, current_grade) for one student in one course."""
    # Prefer direct StudentEnrollment records from /users/:id/enrollments when available.
    for enrollment in enrollments:
        if str(enrollment.get("course_id") or "") != course_id:
            continue
        if not _enrollment_matches_student(enrollment, student_id):
            continue
        score, letter = _score_from_enrollment(enrollment)
        if score is not None or letter is not None:
            return score, letter

    # Fall back to embedded enrollments from /users/:id/courses?include[]=total_scores.
    embedded = raw_course.get("enrollments")
    if isinstance(embedded, list):
        for enrollment in embedded:
            if not _enrollment_matches_student(enrollment, student_id):
                continue
            score, letter = _score_from_enrollment(enrollment)
            if score is not None or letter is not None:
                return score, letter

    # Finally check top-level score fields if present.
    score = _to_float(raw_course.get("computed_current_score"))
    letter = raw_course.get("computed_current_grade")
    return score, (str(letter).strip() if letter not in (None, "") else None)


def extract_course_grades(
    students: list[dict[str, Any]],
    raw_courses: list[dict[str, Any]],
    shown_courses: list[dict[str, Any]],
    enrollments_by_student: dict[str, list[dict[str, Any]]] | None = None,
) -> list[dict[str, Any]]:
    """Build one grade record per (student, visible course), preserving shared-course isolation."""
    enrollments_map = enrollments_by_student or {}
    student_names = {
        str(s.get("id")): (s.get("short_name") or s.get("name") or f"Student {s.get('id')}")
        for s in students
        if isinstance(s, dict) and s.get("id") not in (None, "")
    }
    visible_by_id = {
        str(c.get("id")): c
        for c in shown_courses
        if isinstance(c, dict) and c.get("id") not in (None, "")
    }

    # Map (student_id, course_id) -> raw course row for that student.
    raw_by_pair: dict[tuple[str, str], dict[str, Any]] = {}
    for course in raw_courses:
        if not isinstance(course, dict) or course.get("id") in (None, ""):
            continue
        cid = str(course["id"])
        if cid not in visible_by_id:
            continue
        sid = str(course.get("student_id") or "")
        if sid:
            raw_by_pair.setdefault((sid, cid), course)

    records: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str]] = set()
    for course in shown_courses:
        if not isinstance(course, dict) or course.get("id") in (None, ""):
            continue
        cid = str(course["id"])
        owners = course.get("student_ids") if isinstance(course.get("student_ids"), list) else []
        if not owners and course.get("student_id") not in (None, ""):
            owners = [str(course["student_id"])]
        for owner in owners:
            sid = str(owner)
            if (sid, cid) in seen_pairs:
                continue
            seen_pairs.add((sid, cid))
            raw_course = raw_by_pair.get((sid, cid), course)
            score, letter = _pick_grade_for_student(sid, cid, raw_course, enrollments_map.get(sid) or [])
            records.append(
                {
                    "student_id": sid,
                    "student_name": student_names.get(sid, f"Student {sid}"),
                    "course_id": cid,
                    "course_name": course.get("name") or f"Course {cid}",
                    "color": course.get("color"),
                    "current_score": score,
                    "current_grade": letter,
                    "has_grade": score is not None,
                    "grade_display": (
                        f"{letter} ({score:.1f}%)"
                        if letter and score is not None
                        else (f"{score:.1f}%" if score is not None else "No grade yet")
                    ),
                    "trend_7d": None,
                    "trend_21d": None,
                    "trend_21d_since": None,
                    "trend_30d": None,
                    "history": [],
                }
            )
    return records


def history_key(student_id: str | int, course_id: str | int) -> str:
    return f"{student_id}:{course_id}"


def _parse_iso_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value[:10])
    except (TypeError, ValueError):
        return None


def record_daily_snapshot(
    history_data: dict[str, Any] | None,
    grade_records: list[dict[str, Any]],
    today: date | None = None,
    retention_days: int = GRADE_HISTORY_RETENTION_DAYS,
) -> dict[str, Any]:
    """Upsert today's score per (student, course), prune old entries, and attach history & trends."""
    current_day = today or datetime.now(timezone.utc).date()
    today_str = current_day.isoformat()
    cutoff = current_day - timedelta(days=retention_days)

    raw_snaps = (history_data or {}).get("snapshots")
    snapshots: dict[str, list[dict[str, Any]]] = {}
    if isinstance(raw_snaps, dict):
        for key, points in raw_snaps.items():
            if not isinstance(points, list):
                continue
            cleaned: dict[str, float] = {}
            for pt in points:
                if not isinstance(pt, dict):
                    continue
                d = _parse_iso_date(str(pt.get("date") or ""))
                s = _to_float(pt.get("score"))
                if d is None or s is None or d < cutoff:
                    continue
                cleaned[d.isoformat()] = s
            if cleaned:
                snapshots[str(key)] = [{"date": k, "score": cleaned[k]} for k in sorted(cleaned)]

    for rec in grade_records:
        key = history_key(rec["student_id"], rec["course_id"])
        pts = {pt["date"]: pt["score"] for pt in snapshots.get(key, [])}
        if rec.get("current_score") is not None:
            pts[today_str] = round(float(rec["current_score"]), 1)
        ordered = [{"date": k, "score": pts[k]} for k in sorted(pts) if (_parse_iso_date(k) or current_day) >= cutoff]
        if ordered:
            snapshots[key] = ordered
        rec["history"] = ordered
        rec["trend_7d"] = compute_trend_delta(ordered, 7, current_day)
        rec["trend_30d"] = compute_trend_delta(ordered, 30, current_day)
        delta_21d, since_21d = compute_rolling_trend(ordered, 21, current_day)
        rec["trend_21d"] = delta_21d
        rec["trend_21d_since"] = since_21d

    return {"snapshots": snapshots}


def compute_trend_delta(
    points: list[dict[str, Any]],
    days: int,
    today: date | None = None,
) -> float | None:
    """Compute score delta over ~days from sorted daily snapshots."""
    if not points or len(points) < 2:
        return None
    current_day = today or datetime.now(timezone.utc).date()
    latest = points[-1]
    latest_score = _to_float(latest.get("score"))
    latest_date = _parse_iso_date(str(latest.get("date") or ""))
    if latest_score is None or latest_date is None:
        return None

    target = current_day - timedelta(days=days)
    # Prefer the most recent point on or before target.
    before_or_on = [
        pt for pt in points[:-1]
        if (_parse_iso_date(str(pt.get("date") or "")) or current_day) <= target
    ]
    baseline = before_or_on[-1] if before_or_on else None
    if baseline is None:
        # If history is shorter than the window, use the oldest point only if it is old enough.
        oldest = points[0]
        oldest_date = _parse_iso_date(str(oldest.get("date") or ""))
        min_span = max(2, days // 2)
        if oldest_date is not None and (latest_date - oldest_date).days >= min_span:
            baseline = oldest
    if baseline is None:
        return None
    base_score = _to_float(baseline.get("score"))
    if base_score is None:
        return None
    return round(latest_score - base_score, 1)


def compute_rolling_trend(
    points: list[dict[str, Any]],
    days: int,
    today: date | None = None,
) -> tuple[float | None, str | None]:
    """Rolling delta over ~days.

    Returns (delta, since_date). When fewer than `days` of history exist, the
    oldest available snapshot is the baseline and since_date is its ISO date so
    the UI can show a "since <date>" hint. since_date is None for a full window.
    """
    if not points or len(points) < 2:
        return None, None
    current_day = today or datetime.now(timezone.utc).date()
    latest = points[-1]
    latest_score = _to_float(latest.get("score"))
    latest_date = _parse_iso_date(str(latest.get("date") or ""))
    if latest_score is None or latest_date is None:
        return None, None
    target = current_day - timedelta(days=days)
    before_or_on = [
        pt for pt in points[:-1]
        if (_parse_iso_date(str(pt.get("date") or "")) or current_day) <= target
    ]
    since = None
    if before_or_on:
        baseline = before_or_on[-1]
    else:
        baseline = points[0]
        base_date = _parse_iso_date(str(baseline.get("date") or ""))
        if base_date is None or base_date >= latest_date:
            return None, None
        since = base_date.isoformat()
    base_score = _to_float(baseline.get("score"))
    if base_score is None:
        return None, None
    return round(latest_score - base_score, 1), since


def _clean_comments(submission: dict[str, Any]) -> list[dict[str, Any]]:
    raw = submission.get("submission_comments")
    if not isinstance(raw, list):
        return []
    comments: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        text = str(item.get("comment") or "").strip()
        if not text:
            continue
        comments.append(
            {
                "id": str(item.get("id") or ""),
                "author": str(item.get("author_name") or item.get("author", {}).get("display_name") or "Teacher").strip(),
                "comment": text,
                "created_at": item.get("created_at"),
            }
        )
    return comments


UNTITLED_ASSIGNMENT = "Untitled assignment"
PARENT_BIG_MAX_DAYS = 60


def _assignment_name(assignment: dict[str, Any], *fallbacks: Any) -> str:
    """Best available assignment title; never the "Assignment <id>" placeholder."""
    for value in (assignment.get("name"), assignment.get("title"), *fallbacks):
        text = str(value).strip() if value not in (None, "") else ""
        if text:
            return text
    return UNTITLED_ASSIGNMENT


class AssignmentLookup:
    """Assignment metadata by (course, assignment), with embedded submission data first.

    Canvas submissions fetched with include[]=assignment carry the assignment
    itself, which covers graded or missing work whose assignment is not in the
    course assignment list the coordinator loaded.
    """

    def __init__(self, raw_assignments: list[dict[str, Any]], course_ids: set[str] | None = None) -> None:
        self.by_key: dict[tuple[str, str], dict[str, Any]] = {}
        self.by_id: dict[str, dict[str, Any]] = {}
        for assignment in raw_assignments or []:
            if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
                continue
            cid = str(assignment.get("course_id") or "")
            aid = str(assignment["id"])
            if course_ids is None or cid in course_ids:
                self.by_key.setdefault((cid, aid), assignment)
            self.by_id.setdefault(aid, assignment)

    def listed(self, course_id: str, assignment_id: str) -> dict[str, Any]:
        found = self.by_key.get((course_id, assignment_id))
        if found is None:
            found = self.by_id.get(assignment_id)
        return found or {}

    def for_submission(self, submission: dict[str, Any], course_id: str, assignment_id: str) -> dict[str, Any]:
        listed = self.listed(course_id, assignment_id)
        embedded = submission.get("assignment") if isinstance(submission, dict) else None
        if not isinstance(embedded, dict) or not embedded:
            return listed
        merged = dict(listed)
        for key in ("name", "title", "points_possible", "due_at", "html_url", "course_id", "grading_type"):
            value = embedded.get(key)
            if value not in (None, "") or key not in merged:
                if value not in (None, "") or merged.get(key) in (None, ""):
                    merged[key] = value if value not in (None, "") else merged.get(key)
        if embedded.get("points_possible") is not None:
            merged["points_possible"] = embedded.get("points_possible")
        return merged


def assignments_with_embedded(
    raw_assignments: list[dict[str, Any]],
    raw_submissions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Course assignments plus any assignment embedded in a submission but missing from that list."""
    rows = [a for a in raw_assignments or [] if isinstance(a, dict)]
    known = {
        (str(a.get("course_id") or ""), str(a.get("id")))
        for a in rows
        if a.get("id") not in (None, "")
    }
    known_ids = {aid for _cid, aid in known}
    extra: dict[tuple[str, str], dict[str, Any]] = {}
    for submission in raw_submissions or []:
        if not isinstance(submission, dict):
            continue
        embedded = submission.get("assignment")
        if not isinstance(embedded, dict):
            continue
        aid = str(embedded.get("id") or submission.get("assignment_id") or "")
        cid = str(submission.get("course_id") or embedded.get("course_id") or "")
        if not aid or not cid:
            continue
        if (cid, aid) in known or aid in known_ids:
            continue
        item = extra.get((cid, aid))
        if item is None:
            item = dict(embedded)
            item["id"] = embedded.get("id") or submission.get("assignment_id")
            item["course_id"] = cid
            item.pop("student_id", None)
            item["student_ids"] = []
            extra[(cid, aid)] = item
        owner = submission_owner(submission)
        if owner and owner not in item["student_ids"]:
            item["student_ids"].append(owner)
    return [*rows, *extra.values()]


def _submission_score(submission: dict[str, Any]) -> float | None:
    """Points awarded on a submission.

    Uses submission.score only (already net of any late penalty in points_deducted).
    Never falls back to points_possible. If score is missing but the posted grade is a
    plain number (points grading), that number is the awarded score.
    """
    score = _to_float(submission.get("score"))
    if score is not None:
        return score
    grade = submission.get("grade")
    if isinstance(grade, str):
        text = grade.strip()
        if text and all(ch.isdigit() or ch == "." for ch in text) and text.count(".") <= 1:
            return _to_float(text)
    elif isinstance(grade, (int, float)) and not isinstance(grade, bool):
        return _to_float(grade)
    return None


def build_recently_graded(
    raw_assignments: list[dict[str, Any]],
    raw_submissions: list[dict[str, Any]],
    shown_courses: list[dict[str, Any]],
    course_grades: list[dict[str, Any]],
    limit_per_student: int = 30,
) -> list[dict[str, Any]]:
    """Build newest-first recently graded feed per student from unfiltered submissions."""
    course_by_id = {
        str(c.get("id")): c
        for c in shown_courses
        if isinstance(c, dict) and c.get("id") not in (None, "")
    }
    lookup = AssignmentLookup(raw_assignments, set(course_by_id))

    course_avg = {
        (str(g["student_id"]), str(g["course_id"])): g.get("current_score")
        for g in course_grades
    }

    seen: set[tuple[str, str, str]] = set()
    items: list[dict[str, Any]] = []
    for submission in raw_submissions:
        if not isinstance(submission, dict):
            continue
        cid = str(submission.get("course_id") or "")
        aid = str(submission.get("assignment_id") or "")
        if not cid or not aid or cid not in course_by_id:
            continue
        sid = submission_owner(submission)
        if not sid:
            continue
        graded_at = submission.get("graded_at")
        state = str(submission.get("workflow_state") or "")
        excused = bool(submission.get("excused"))
        graded = bool(graded_at) or state == "graded" or excused
        if not graded:
            continue
        score = _submission_score(submission)
        dedupe_key = (sid, cid, aid)
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        assignment = lookup.for_submission(submission, cid, aid)
        course = course_by_id[cid]
        points_possible = _to_float(assignment.get("points_possible"))
        grading_type = str(assignment.get("grading_type") or submission.get("grading_type") or "").lower() or None
        if grading_type == "not_graded":
            continue
        # Percent is always points awarded / points possible, never derived from points possible alone.
        percent = (
            round((score / points_possible) * 100.0, 1)
            if score is not None and points_possible and points_possible > 0 and not excused
            else None
        )
        grade_text = str(submission.get("grade")).strip() if submission.get("grade") not in (None, "") else None
        if excused:
            score_display = "excused"
        elif grading_type == "pass_fail":
            score_display = "pass_fail"
        elif grading_type in ("letter_grade", "gpa_scale"):
            score_display = "letter"
        elif score is None:
            score_display = "unscored"
        else:
            score_display = "points"
        items.append(
            {
                "student_id": sid,
                "course_id": cid,
                "course_name": course.get("name") or f"Course {cid}",
                "color": course.get("color"),
                "assignment_id": aid,
                "assignment_name": _assignment_name(assignment),
                "score": score,
                "points_possible": points_possible,
                "percent": percent,
                "grade": grade_text,
                "grading_type": grading_type,
                "excused": excused,
                "score_display": score_display,
                "points_deducted": _to_float(submission.get("points_deducted")),
                "graded_at": graded_at or submission.get("submitted_at"),
                "comments": _clean_comments(submission),
                "course_average": course_avg.get((sid, cid)),
                "html_url": assignment.get("html_url"),
            }
        )

    items.sort(key=lambda row: str(row.get("graded_at") or ""), reverse=True)
    per_student: dict[str, int] = {}
    capped: list[dict[str, Any]] = []
    for item in items:
        sid = item["student_id"]
        count = per_student.get(sid, 0)
        if count >= limit_per_student:
            continue
        per_student[sid] = count + 1
        capped.append(item)
    return capped


def build_missing_work(
    raw_assignments: list[dict[str, Any]],
    raw_submissions: list[dict[str, Any]],
    shown_courses: list[dict[str, Any]],
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Build missing-work list with days late and points at stake, sorted by points desc."""
    current = now or datetime.now(timezone.utc)
    course_by_id = {
        str(c.get("id")): c
        for c in shown_courses
        if isinstance(c, dict) and c.get("id") not in (None, "")
    }
    lookup = AssignmentLookup(raw_assignments, set(course_by_id))

    seen: set[tuple[str, str, str]] = set()
    missing_items: list[dict[str, Any]] = []
    for submission in raw_submissions:
        if not isinstance(submission, dict):
            continue
        if not submission.get("missing") or submission.get("excused"):
            continue
        cid = str(submission.get("course_id") or "")
        aid = str(submission.get("assignment_id") or "")
        sid = submission_owner(submission)
        if not sid or not cid or not aid or cid not in course_by_id:
            continue
        if (sid, cid, aid) in seen:
            continue
        seen.add((sid, cid, aid))

        assignment = lookup.for_submission(submission, cid, aid)
        course = course_by_id[cid]
        due = parse_due(assignment.get("due_at"))
        seconds_late = submission.get("seconds_late")
        days_late = 0
        if isinstance(seconds_late, (int, float)) and seconds_late > 0:
            days_late = max(1, int(round(seconds_late / 86400.0)))
        elif due is not None and due < current:
            days_late = max(1, int((current - due).total_seconds() // 86400))

        missing_items.append(
            {
                "student_id": sid,
                "course_id": cid,
                "course_name": course.get("name") or f"Course {cid}",
                "color": course.get("color"),
                "assignment_id": aid,
                "assignment_name": _assignment_name(assignment),
                "due_at": assignment.get("due_at"),
                "days_late": days_late,
                "score": _to_float(submission.get("score")) or 0.0,
                "points_possible": _to_float(assignment.get("points_possible")),
                "html_url": assignment.get("html_url"),
            }
        )

    missing_items.sort(key=lambda row: (-float(row.get("points_possible") or 0), -int(row.get("days_late") or 0)))
    return missing_items


def major_assignment_tag(name: str | None) -> str | None:
    text = str(name or "")
    for label, pattern in MAJOR_PATTERNS:
        if pattern.search(text):
            return label
    return None


def build_upcoming_big(
    raw_assignments: list[dict[str, Any]],
    raw_submissions: list[dict[str, Any]],
    shown_courses: list[dict[str, Any]],
    now: datetime | None = None,
    days_ahead: int = PARENT_BIG_MAX_DAYS,
    limit_per_student: int = 40,
) -> list[dict[str, Any]]:
    """Find highest-point upcoming assignments (and tests/quizzes/exams/projects).

    Returns everything due within days_ahead (60 by default) so the parent card
    can apply its own "look ahead" and "worth at least" options.
    """
    current = now or datetime.now(timezone.utc)
    today = current.astimezone(timezone.utc).date()
    horizon = today + timedelta(days=days_ahead)

    course_by_id = {
        str(c.get("id")): c
        for c in shown_courses
        if isinstance(c, dict) and c.get("id") not in (None, "")
    }
    sub_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    for sub in raw_submissions:
        if not isinstance(sub, dict) or sub.get("assignment_id") in (None, ""):
            continue
        owner = submission_owner(sub)
        if owner:
            sub_by_key.setdefault((owner, str(sub["assignment_id"])), sub)

    seen: set[tuple[str, str, str]] = set()
    candidates: list[dict[str, Any]] = []
    for assignment in assignments_with_embedded(raw_assignments, raw_submissions):
        if not isinstance(assignment, dict) or assignment.get("id") in (None, ""):
            continue
        cid = str(assignment.get("course_id") or "")
        if cid not in course_by_id:
            continue
        due = parse_due(assignment.get("due_at"))
        if due is None:
            continue
        due_day = due.astimezone(timezone.utc).date()
        if due_day < today or due_day > horizon:
            continue

        aid = str(assignment["id"])
        owners = assignment.get("student_ids") if isinstance(assignment.get("student_ids"), list) else []
        if not owners and assignment.get("student_id") not in (None, ""):
            owners = [str(assignment["student_id"])]
        if not owners:
            owners = list(course_by_id[cid].get("student_ids") or [])

        points = _to_float(assignment.get("points_possible")) or 0.0
        tag = major_assignment_tag(assignment.get("name"))
        if points <= 0 and not tag:
            continue

        course = course_by_id[cid]
        for owner in owners:
            sid = str(owner)
            if (sid, cid, aid) in seen:
                continue
            seen.add((sid, cid, aid))
            sub = sub_by_key.get((sid, aid))
            if submission_done(assignment, sub):
                continue
            candidates.append(
                {
                    "student_id": sid,
                    "course_id": cid,
                    "course_name": course.get("name") or f"Course {cid}",
                    "color": course.get("color"),
                    "assignment_id": aid,
                    "assignment_name": _assignment_name(assignment),
                    "due_at": assignment.get("due_at"),
                    "points_possible": points,
                    "is_major": tag is not None,
                    "major_tag": tag,
                    "html_url": assignment.get("html_url"),
                }
            )

    # Sort by points descending, major flag as secondary boost, then earliest due date.
    candidates.sort(
        key=lambda row: (
            -float(row.get("points_possible") or 0),
            0 if row.get("is_major") else 1,
            str(row.get("due_at") or ""),
        )
    )
    per_student: dict[str, int] = {}
    capped: list[dict[str, Any]] = []
    for item in candidates:
        sid = item["student_id"]
        count = per_student.get(sid, 0)
        if count >= limit_per_student:
            continue
        per_student[sid] = count + 1
        capped.append(item)
    return capped


def build_student_summaries(
    students: list[dict[str, Any]],
    course_grades: list[dict[str, Any]],
    recently_graded: list[dict[str, Any]],
    missing_work: list[dict[str, Any]],
    upcoming_big: list[dict[str, Any]],
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Aggregate per-student grade overview for summary sensors and cards."""
    current = now or datetime.now(timezone.utc)
    week_ago = current - timedelta(days=7)
    summaries: list[dict[str, Any]] = []
    for student in students:
        if not isinstance(student, dict) or student.get("id") in (None, ""):
            continue
        sid = str(student["id"])
        name = student.get("short_name") or student.get("name") or f"Student {sid}"
        s_grades = [g for g in course_grades if g["student_id"] == sid]
        scored = [float(g["current_score"]) for g in s_grades if g.get("current_score") is not None]
        avg = round(sum(scored) / len(scored), 1) if scored else None
        s_missing = [m for m in missing_work if m["student_id"] == sid]
        s_graded = [r for r in recently_graded if r["student_id"] == sid]
        s_graded_7d = [
            r for r in s_graded
            if (parse_due(r.get("graded_at")) or current) >= week_ago
        ]
        s_upcoming = [u for u in upcoming_big if u["student_id"] == sid]
        summaries.append(
            {
                "student_id": sid,
                "student_name": name,
                "overall_average": avg,
                "graded_course_count": len(scored),
                "total_course_count": len(s_grades),
                "missing_count": len(s_missing),
                "missing_points": round(sum(float(m.get("points_possible") or 0) for m in s_missing), 1),
                "recently_graded_count": len(s_graded),
                "recently_graded_7d_count": len(s_graded_7d),
                "upcoming_big_count": len(s_upcoming),
            }
        )
    return summaries


def detect_grade_events(
    previous_state: dict[str, Any] | None,
    course_grades: list[dict[str, Any]],
    recently_graded: list[dict[str, Any]],
    students: list[dict[str, Any]],
    now: datetime | None = None,
) -> tuple[list[tuple[str, dict[str, Any]]], dict[str, Any]]:
    """Compute (event_name, payload) pairs to fire and the updated persisted state.

    First pass (empty previous_state) records the baseline without firing events.
    """
    current = (now or datetime.now(timezone.utc)).isoformat()
    student_names = {
        str(s.get("id")): (s.get("short_name") or s.get("name") or f"Student {s.get('id')}")
        for s in students
        if isinstance(s, dict) and s.get("id") not in (None, "")
    }
    prev = previous_state or {}
    seen_graded: dict[str, set[str]] = {
        sid: set(ids) for sid, ids in (prev.get("seen_graded") or {}).items() if isinstance(ids, list)
    }
    last_scores: dict[str, dict[str, Any]] = dict(prev.get("last_scores") or {})
    first_pass = not prev.get("initialized")

    events: list[tuple[str, dict[str, Any]]] = []

    for item in recently_graded:
        sid = str(item["student_id"])
        aid = str(item["assignment_id"])
        seen = seen_graded.setdefault(sid, set())
        if aid not in seen:
            seen.add(aid)
            if not first_pass:
                events.append(
                    (
                        "canvas_homework_plus_graded",
                        {
                            "student_id": sid,
                            "student_name": student_names.get(sid, f"Student {sid}"),
                            "course_id": item["course_id"],
                            "course_name": item["course_name"],
                            "assignment_id": aid,
                            "assignment_name": item["assignment_name"],
                            "score": item.get("score"),
                            "points_possible": item.get("points_possible"),
                            "percent": item.get("percent"),
                            "grade": item.get("grade"),
                            "graded_at": item.get("graded_at"),
                            "html_url": item.get("html_url"),
                            "timestamp": current,
                        },
                    )
                )

    for rec in course_grades:
        score = rec.get("current_score")
        if score is None:
            continue
        key = history_key(rec["student_id"], rec["course_id"])
        prior = last_scores.get(key)
        new_entry = {"score": score, "grade": rec.get("current_grade")}
        last_scores[key] = new_entry
        if first_pass or not isinstance(prior, dict) or prior.get("score") is None:
            continue
        old_score = float(prior["score"])
        delta = round(float(score) - old_score, 1)
        if abs(delta) >= 0.1:
            events.append(
                (
                    "canvas_homework_plus_grade_changed",
                    {
                        "student_id": rec["student_id"],
                        "student_name": rec["student_name"],
                        "course_id": rec["course_id"],
                        "course_name": rec["course_name"],
                        "old_score": old_score,
                        "new_score": float(score),
                        "delta": delta,
                        "old_grade": prior.get("grade"),
                        "new_grade": rec.get("current_grade"),
                        "timestamp": current,
                    },
                )
            )

    new_state = {
        "initialized": True,
        "seen_graded": {sid: sorted(ids) for sid, ids in seen_graded.items()},
        "last_scores": last_scores,
    }
    return events, new_state


def build_weekly_summary(
    snapshot: dict[str, Any],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Create a plain-text + structured weekly parent summary per student."""
    current = now or datetime.now(timezone.utc)
    week_horizon = current.astimezone(timezone.utc).date() + timedelta(days=7)

    students = snapshot.get("students") or []
    course_grades = snapshot.get("course_grades") or []
    missing_work = snapshot.get("missing_work") or []
    upcoming_big = snapshot.get("upcoming_big") or []
    summaries_by_id = {
        str(s["student_id"]): s for s in (snapshot.get("student_summaries") or []) if isinstance(s, dict)
    }

    per_student: list[dict[str, Any]] = []
    text_blocks: list[str] = []

    for student in students:
        if not isinstance(student, dict) or student.get("id") in (None, ""):
            continue
        sid = str(student["id"])
        name = student.get("short_name") or student.get("name") or f"Student {sid}"
        summary = summaries_by_id.get(sid, {})
        avg = summary.get("overall_average")

        s_grades = [g for g in course_grades if str(g.get("student_id")) == sid]
        def _trend_value(g):
            val = g.get("trend_21d")
            if val is None:
                val = g.get("trend_7d")
            return None if val is None else float(val)

        changes = [
            {
                "course_name": g["course_name"],
                "current_score": g["current_score"],
                "current_grade": g.get("current_grade"),
                "trend_21d": _trend_value(g),
                "trend_21d_since": g.get("trend_21d_since"),
            }
            for g in s_grades
            if _trend_value(g) is not None and abs(_trend_value(g)) >= 0.1
        ]
        changes.sort(key=lambda row: abs(float(row["trend_21d"])), reverse=True)

        s_missing = [m for m in missing_work if str(m.get("student_id")) == sid]
        next_week_big = [
            u
            for u in upcoming_big
            if str(u.get("student_id")) == sid
            and (
                (parse_due(u.get("due_at")) is not None)
                and parse_due(u.get("due_at")).astimezone(timezone.utc).date() <= week_horizon
            )
        ]

        lines = [f"{name}" + (f" (Avg {avg:.1f}%)" if avg is not None else "")]
        if changes:
            moved = ", ".join(
                f"{c['course_name']} {'+' if c['trend_21d'] > 0 else ''}{c['trend_21d']:.1f}% (now {c['current_score']:.1f}%)"
                for c in changes[:4]
            )
            lines.append(f"  Grade changes (3-week trend): {moved}")
        else:
            lines.append("  Grade changes: Steady over the last 3 weeks")

        if s_missing:
            pts = int(round(sum(float(m.get("points_possible") or 0) for m in s_missing)))
            top = ", ".join(
                f"{m['assignment_name']} ({int(round(float(m['points_possible'])))} pts)"
                if m.get("points_possible")
                else f"{m['assignment_name']} (no points)"
                for m in s_missing[:3]
            )
            lines.append(f"  Missing work: {len(s_missing)} item(s), {pts} pts at stake — {top}")
        else:
            lines.append("  Missing work: None")

        if next_week_big:
            big_str = ", ".join(
                f"{u['assignment_name']} ({u['course_name']}, {int(round(u['points_possible']))} pts)"
                for u in next_week_big[:3]
            )
            lines.append(f"  Big next week: {big_str}")
        else:
            lines.append("  Big next week: No major items due")

        block = "\n".join(lines)
        text_blocks.append(block)
        per_student.append(
            {
                "student_id": sid,
                "student_name": name,
                "overall_average": avg,
                "grade_changes": changes,
                "missing": s_missing[:5],
                "upcoming_big": next_week_big[:5],
                "summary_text": block,
            }
        )

    return {
        "generated_at": current.isoformat(),
        "summary_text": "\n\n".join(text_blocks) if text_blocks else "No students tracked.",
        "students": per_student,
    }
