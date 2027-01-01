/**
 * Canvas Homework Lovelace cards.
 *
 * Two layouts share one renderer:
 *   canvas-homework-landscape  — wide dashboards, tablets, TVs
 *   canvas-homework-portrait   — vertical kiosk displays
 *
 * No CDN imports. Charts are inline SVG so the cards work offline in HA.
 */

const CARD_VERSION = "1.1.11";

/** True when Home Assistant renders this card as a preview in the card picker or editor. */
function isPickerPreview(el) {
  if (el.preview === true) return true;
  let node = el;
  for (let depth = 0; node && depth < 40; depth += 1) {
    const tag = String(node.localName || "").toLowerCase();
    if (tag === "hui-card-picker" || tag === "hui-card-preview" || tag === "hui-dialog-edit-card") return true;
    if (node.classList && node.classList.contains("preview") && tag.startsWith("hui-")) return true;
    node = node.parentNode || node.host || null;
  }
  return false;
}
const OVERDUE_DUE_DATE = "due_date";
const OVERDUE_MISSING = "missing";
const OVERDUE_HIDDEN = "hidden";
const CHART_DAYS = 7; // one Monday–Sunday week
const MIN_SEGMENT = 4;
const DEFAULT_LOOK_AHEAD_DAYS = 30;

// Lexend (SIL Open Font License 1.1) is bundled next to this module and served
// from the integration's own static path, so the cards never need a CDN.
const FONT_URL = (() => {
  try {
    return new URL("./fonts/lexend-latin-variable.ttf", import.meta.url).href;
  } catch {
    return "/canvas_homework_plus/frontend/fonts/lexend-latin-variable.ttf";
  }
})();
const FONT_STACK = `"Lexend", "Nunito", "Segoe UI", Roboto, system-ui, sans-serif`;

function fontFaceCss() {
  return `
    @font-face {
      font-family: "Lexend";
      src: url("${FONT_URL}") format("truetype");
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }`;
}

function ensureFontLoaded() {
  // Also register the face on the document so it is ready before the first paint
  // of SVG text inside the shadow root.
  try {
    if (typeof FontFace === "undefined" || !document.fonts || window.__CANVAS_HOMEWORK_FONT) return;
    window.__CANVAS_HOMEWORK_FONT = true;
    const face = new FontFace("Lexend", `url("${FONT_URL}") format("truetype")`, {
      weight: "100 900",
      style: "normal",
      display: "swap",
    });
    document.fonts.add(face);
    face.load().catch(() => {});
  } catch {
    // Fall back to the system font stack.
  }
}

const COURSE_PALETTE = [
  "#0072B2",
  "#E69F00",
  "#009E73",
  "#CC79A7",
  "#D55E00",
  "#56B4E9",
  "#332288",
  "#88CCEE",
  "#44AA99",
  "#117733",
  "#AA4499",
  "#882255",
  "#661100",
  "#6699CC",
  "#997700",
  "#994455",
];

const DEFAULT_ENTITIES = {
  students: "sensor.canvas_students",
  courses: "sensor.canvas_courses",
  assignments: "sensor.canvas_assignments",
  submissions: "sensor.canvas_submissions",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripHtml(value) {
  return String(value ?? "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function snippet(value, limit = 220) {
  const text = stripHtml(value);
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trim()}…`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function dayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDue(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function hashString(value) {
  let hash = 0;
  const text = String(value ?? "");
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function courseColor(courseId, courseName, override) {
  const custom = String(override || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(custom)) return custom;
  const key = courseId != null && courseId !== "" ? String(courseId) : String(courseName || "course");
  return COURSE_PALETTE[hashString(key) % COURSE_PALETTE.length];
}

function pointsValue(assignment) {
  const points = Number(assignment.points_possible);
  if (!Number.isFinite(points) || points <= 0) return MIN_SEGMENT;
  return points;
}

function formatPoints(assignment) {
  const points = Number(assignment.points_possible);
  if (!Number.isFinite(points) || points <= 0) return "No points";
  return `${points} pt${points === 1 ? "" : "s"}`;
}

function assignmentPoints(assignment) {
  const points = Number(assignment.points_possible);
  return Number.isFinite(points) && points > 0 ? points : 0;
}

// Daily totals get a small "pts" suffix so the number reads as points.
// Beside the number when the day slot is wide enough, stacked underneath in
// tiny type on narrow slots, and dropped only when even that would not fit.
function dayTotalMode(slot, fontPx, text) {
  const digits = String(text).length;
  const inlineWidth = fontPx * (digits * 0.64 + 0.2 + 3 * 0.34);
  const stackedWidth = fontPx * Math.max(digits * 0.64, 3 * 0.36);
  if (slot >= inlineWidth + 2) return 'inline';
  if (slot >= stackedWidth + 1) return 'stacked';
  return 'none';
}

function renderDayTotal(day, cx, labelY, mode, barTop = Infinity, fontPx = 15) {
  const total = escapeHtml(formatDayTotal(day.pointsTotal));
  const x = cx.toFixed(2);
  const y = labelY.toFixed(2);
  const open = '<text x="' + x + '" y="' + y + '" text-anchor="middle" class="chw-bar-total">';
  if (mode === 'inline') return open + total + '<tspan class="chw-bar-pts" dx="0.2em">pts</tspan>' + '</text>';
  if (mode === 'stacked' && labelY + 1 + fontPx * 0.55 * 1.05 > barTop - 1) mode = 'none';
  if (mode === 'stacked') {
    return open + total + '</text>' + '<text x="' + x + '" y="' + (labelY + 1).toFixed(2) + '" dy="0.95em" text-anchor="middle" class="chw-bar-pts is-stacked">pts</text>';
  }
  return open + total + '</text>';
}

function formatDayTotal(value) {
  if (!Number.isFinite(value) || value <= 0) return "0";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatTime(date) {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatDueLong(date) {
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function weekdayLabel(date) {
  // Always the weekday; today is marked with colour instead so labels never collide.
  return date.toLocaleDateString(undefined, { weekday: "short" });
}

function entityIdFromConfig(config, role) {
  const fallback = DEFAULT_ENTITIES[role];
  if (!config) return fallback;
  if (typeof config[role] === "string") return config[role];
  if (Array.isArray(config.entities)) {
    const match = config.entities.find((entry) => {
      const id = typeof entry === "string" ? entry : entry?.entity;
      return typeof id === "string" && id.includes(role === "students" ? "student" : role.slice(0, -1));
    });
    if (typeof match === "string") return match;
    if (match?.entity) return match.entity;
  }
  return fallback;
}

function readList(hass, entityId, keys) {
  const state = hass?.states?.[entityId];
  if (!state?.attributes) return [];
  for (const key of keys) {
    const value = state.attributes[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function studentIdFromCourse(course) {
  if (course?.student_id != null && course.student_id !== "") return String(course.student_id);
  const enrollment = course?.enrollments?.[0];
  if (!enrollment) return null;
  const userId = enrollment.user_id ?? enrollment.userId;
  return userId == null || userId === "" ? null : String(userId);
}

function courseStudents(course) {
  const ids = [];
  if (Array.isArray(course?.student_ids)) {
    course.student_ids.forEach((value) => {
      if (value != null && value !== "") ids.push(String(value));
    });
  }
  const single = studentIdFromCourse(course);
  if (single) ids.push(single);
  return [...new Set(ids)];
}

function assignmentStudents(assignment, course) {
  if (Array.isArray(assignment?.student_ids) && assignment.student_ids.length) {
    return [...new Set(assignment.student_ids.filter((value) => value != null && value !== "").map(String))];
  }
  if (assignment?.student_id != null && assignment.student_id !== "") return [String(assignment.student_id)];
  if (Array.isArray(course?.student_ids_all) && course.student_ids_all.length) return course.student_ids_all;
  return courseStudents(course);
}

function submissionOwner(submission) {
  const value = submission?.student_id ?? submission?.user_id;
  return value == null || value === "" ? null : String(value);
}

function isExpanded(assignment, expandedId) {
  if (expandedId == null) return false;
  const wanted = String(expandedId);
  return wanted === String(assignment.row_key) || wanted === String(assignment.id);
}

function lookAheadDaysFrom(hass, config) {
  // Advanced YAML override wins; otherwise follow the integration's "Days ahead" option.
  const override = Number(config?.look_ahead_days);
  if (config?.look_ahead_days != null && config.look_ahead_days !== "" && Number.isFinite(override) && override > 0) {
    return override;
  }
  for (const kind of ["assignments", "students", "courses", "submissions"]) {
    const value = Number(hass?.states?.[entityIdFromConfig(config, kind)]?.attributes?.days_ahead);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return DEFAULT_LOOK_AHEAD_DAYS;
}

function overdueModeFrom(hass, config) {
  const allowed = new Set([OVERDUE_DUE_DATE, OVERDUE_MISSING, OVERDUE_HIDDEN]);
  if (allowed.has(config?.overdue_mode)) return config.overdue_mode;
  const assignments = hass?.states?.[entityIdFromConfig(config, "assignments")];
  const students = hass?.states?.[entityIdFromConfig(config, "students")];
  const fromSensor = assignments?.attributes?.overdue_mode || students?.attributes?.overdue_mode;
  if (allowed.has(fromSensor)) return fromSensor;
  return OVERDUE_MISSING;
}

function dueTone(assignment, today) {
  const due = parseDue(assignment.due_at);
  const mode = assignment.overdue_mode || OVERDUE_MISSING;
  const dueDay = due ? startOfDay(due) : null;
  const pastDue = Boolean(dueDay && dueDay < today);
  if (assignment.missing && !(mode === OVERDUE_HIDDEN && pastDue)) return "missing";
  if (!due) return "later";
  if (pastDue && mode === OVERDUE_DUE_DATE) return "overdue";
  if (dayKey(dueDay) === dayKey(today)) return "today";
  if (dayKey(dueDay) === dayKey(addDays(today, 1))) return "tomorrow";
  return "later";
}

function dueLabel(assignment, today) {
  const due = parseDue(assignment.due_at);
  const tone = dueTone(assignment, today);
  if (tone === "missing") return "Missing";
  if (!due) return "No due date";
  if (tone === "overdue") {
    return `Overdue · ${due.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`;
  }
  if (tone === "today") return `Today · ${formatTime(due)}`;
  if (tone === "tomorrow") return `Tomorrow · ${formatTime(due)}`;
  return due.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function startOfWeek(date) {
  const day = startOfDay(date);
  const shift = (day.getDay() + 6) % 7; // Monday = 0
  return addDays(day, -shift);
}

function weeksBetween(fromMonday, toMonday) {
  return Math.round((startOfDay(toMonday) - startOfDay(fromMonday)) / 86400000 / 7);
}

function formatWeekRange(start, end) {
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const left = start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const right = sameMonth
    ? String(end.getDate())
    : end.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${left}–${right}`;
}

function shortDueDate(date) {
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function normalizeModel(hass, config, now, requestedWeek = 0) {
  const today = startOfDay(now);
  const lookAheadDays = lookAheadDaysFrom(hass, config);
  const overdueCutoffDays = Number(config.overdue_cutoff_days ?? 5);
  const lookAheadEnd = addDays(today, lookAheadDays);
  const currentWeekStart = startOfWeek(today);
  const maxWeek = Math.max(0, weeksBetween(currentWeekStart, startOfWeek(lookAheadEnd)));
  const weekOffset = Math.max(0, Math.min(maxWeek, Number(requestedWeek) || 0));
  const weekStart = addDays(currentWeekStart, weekOffset * 7);
  const weekEnd = addDays(weekStart, 6);
  const week =
    weekOffset === 0
      ? { offset: 0, title: "This week", range: formatWeekRange(weekStart, weekEnd) }
      : weekOffset === 1
        ? { offset: 1, title: "Next week", range: formatWeekRange(weekStart, weekEnd) }
        : { offset: weekOffset, title: formatWeekRange(weekStart, weekEnd), range: `In ${weekOffset} weeks` };
  const overdueStart = addDays(today, -(Number.isFinite(overdueCutoffDays) ? overdueCutoffDays : 5));
  const overdueMode = overdueModeFrom(hass, config);

  const students = readList(hass, entityIdFromConfig(config, "students"), ["student", "students"]);
  const courses = readList(hass, entityIdFromConfig(config, "courses"), ["course", "courses"]);
  const assignments = readList(hass, entityIdFromConfig(config, "assignments"), [
    "assignment",
    "assignments",
  ]);
  const submissions = readList(hass, entityIdFromConfig(config, "submissions"), [
    "submission",
    "submissions",
  ]);

  // Courses are keyed by id. A shared class can appear once per student in older
  // sensor data, so collect every student listed on any copy.
  const coursesById = new Map();
  courses.forEach((course) => {
    if (course?.id == null) return;
    const id = String(course.id);
    const previous = coursesById.get(id);
    const owners = new Set(previous?.student_ids_all || []);
    courseStudents(course).forEach((studentId) => owners.add(studentId));
    coursesById.set(id, { ...(previous || {}), ...course, student_ids_all: [...owners] });
  });

  // Submissions are per student: key them by student + assignment so siblings in
  // the same class keep their own missing/submitted/graded state.
  const submissionsByStudent = new Map();
  const submissionsWithoutStudent = new Map();
  submissions.forEach((submission) => {
    if (submission?.assignment_id == null) return;
    const assignmentId = String(submission.assignment_id);
    const owner = submissionOwner(submission);
    if (owner == null) {
      if (!submissionsWithoutStudent.has(assignmentId)) submissionsWithoutStudent.set(assignmentId, submission);
    } else if (!submissionsByStudent.has(`${owner}:${assignmentId}`)) {
      submissionsByStudent.set(`${owner}:${assignmentId}`, submission);
    }
  });
  function submissionFor(studentId, assignmentId) {
    const keyed = submissionsByStudent.get(`${studentId}:${assignmentId}`);
    if (keyed) return keyed;
    return submissionsWithoutStudent.get(String(assignmentId)) || null;
  }

  const selected = Array.isArray(config.students)
    ? config.students.map((value) => String(value).toLowerCase())
    : null;

  const studentModels = students
    .map((student) => ({
      id: String(student.id),
      name: student.short_name || student.name || `Student ${student.id}`,
      fullName: student.name || student.short_name || `Student ${student.id}`,
    }))
    .filter((student) => {
      if (!selected || selected.length === 0) return true;
      return selected.includes(student.id.toLowerCase()) || selected.includes(student.fullName.toLowerCase()) || selected.includes(student.name.toLowerCase());
    })
    .slice(0, 3);

  const chartEnd = weekEnd;

  // One entry per (student, course, assignment). Older sensor data can repeat a
  // shared class's assignments, so later copies of the same key are dropped.
  const enriched = [];
  const seenAssignments = new Set();
  assignments.forEach((assignment) => {
    if (!assignment) return;
    const course = coursesById.get(String(assignment.course_id)) || {};
    const due = parseDue(assignment.due_at);
    if (!due) return;
    assignmentStudents(assignment, course).forEach((studentId) => {
      const key = `${studentId}|${assignment.course_id ?? assignment.course_name}|${assignment.id}`;
      if (seenAssignments.has(key)) return;
      seenAssignments.add(key);
      const submission = submissionFor(studentId, assignment.id);
      const shared = Array.isArray(assignment.student_ids) && assignment.student_ids.length > 1;
      // For a shared assignment the assignment-level status can't say whose it is,
      // so rely on this student's own submission.
      const own = submission || {};
      const pick = (fromAssignment, fromSubmission) =>
        shared ? fromSubmission : fromAssignment ?? fromSubmission;
      enriched.push({
        ...assignment,
        course_name: assignment.course_name || course.name || "Course",
        student_id: studentId,
        row_key: `${studentId}:${assignment.id}`,
        missing: submission
          ? Boolean(own.missing || (!shared && assignment.missing))
          : Boolean(!shared && assignment.missing),
        overdue_mode: overdueMode,
        late: submission ? Boolean(own.late || (!shared && assignment.late)) : Boolean(!shared && assignment.late),
        submission_status:
          pick(assignment.submission_status, own.workflow_state) ||
          (!shared && assignment.has_submitted_submissions ? "submitted" : "unsubmitted"),
        submitted_at: pick(assignment.submitted_at, own.submitted_at) || null,
        score: pick(assignment.score, own.score) ?? null,
        grade: pick(assignment.grade, own.grade) ?? null,
        due,
      });
    });
  });

  function keepPastDue(assignment) {
    const dueDay = startOfDay(assignment.due);
    if (dueDay >= today) return true;
    if (overdueMode === OVERDUE_HIDDEN) return false;
    if (overdueMode === OVERDUE_MISSING) return Boolean(assignment.missing);
    return dueDay >= overdueStart;
  }

  function inListWindow(assignment) {
    const dueDay = startOfDay(assignment.due);
    if (!keepPastDue(assignment)) return false;
    if (dueDay < today) {
      // Overdue / missing work only appears on the current week.
      if (weekOffset !== 0) return false;
      if (assignment.missing) return true;
      return dueDay >= overdueStart;
    }
    if (dueDay > lookAheadEnd) return false;
    // Earlier days of the current week (e.g. Monday when today is Tuesday) stay visible.
    const from = weekOffset === 0 ? weekStart : weekStart;
    return dueDay >= from && dueDay <= weekEnd;
  }

  function inChartWeek(assignment) {
    const dueDay = startOfDay(assignment.due);
    if (dueDay < weekStart || dueDay > weekEnd) return false;
    if (dueDay > lookAheadEnd) return false;
    return keepPastDue(assignment);
  }

  const visibleStudents = studentModels.map((student) => {
    const studentAll = enriched.filter((assignment) => assignment.student_id === student.id);
    const studentAssignments = studentAll.filter(inChartWeek);
    const listAssignments = studentAll
      .filter(inListWindow)
      .sort((a, b) => a.due - b.due || String(a.name).localeCompare(String(b.name)));

    const coursesForStudent = [];
    const courseMap = new Map();
    listAssignments.forEach((assignment) => {
      const courseId = String(assignment.course_id ?? assignment.course_name);
      if (!courseMap.has(courseId)) {
        const course = {
          id: courseId,
          name: assignment.course_name,
          color: courseColor(
            assignment.course_id,
            assignment.course_name,
            assignment.color || coursesById.get(String(assignment.course_id))?.color
          ),
          assignments: [],
        };
        courseMap.set(courseId, course);
        coursesForStudent.push(course);
      }
      courseMap.get(courseId).assignments.push(assignment);
    });

    if ((config.course_sort_order || "due_date") === "alphabetical") {
      coursesForStudent.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      coursesForStudent.sort((a, b) => {
        const aDue = a.assignments[0]?.due?.getTime() ?? Infinity;
        const bDue = b.assignments[0]?.due?.getTime() ?? Infinity;
        return aDue - bDue || a.name.localeCompare(b.name);
      });
    }

    const days = [];
    for (let offset = 0; offset < CHART_DAYS; offset += 1) {
      const date = addDays(weekStart, offset);
      const key = dayKey(date);
      const dayAssignments = studentAssignments
        .filter((assignment) => dayKey(startOfDay(assignment.due)) === key)
        .sort((a, b) => String(a.course_name).localeCompare(String(b.course_name)) || String(a.name).localeCompare(String(b.name)));
      const segments = dayAssignments.map((assignment) => ({
        id: assignment.id,
        name: assignment.name,
        course: assignment.course_name,
        color: courseColor(
          assignment.course_id,
          assignment.course_name,
          assignment.color || coursesById.get(String(assignment.course_id))?.color
        ),
        value: pointsValue(assignment),
        points: assignment.points_possible,
      }));
      days.push({
        key,
        date,
        label: weekdayLabel(date),
        isToday: dayKey(date) === dayKey(today),
        isPast: date < today,
        shortDate: date.toLocaleDateString(undefined, { month: "numeric", day: "numeric" }),
        segments,
        assignments: dayAssignments,
        total: segments.reduce((sum, segment) => sum + segment.value, 0),
        pointsTotal: dayAssignments.reduce((sum, assignment) => sum + assignmentPoints(assignment), 0),
      });
    }

    const courseKeys = [
      ...new Set(
        [...studentAssignments, ...listAssignments].map(
          (assignment) => String(assignment.course_id ?? assignment.course_name)
        )
      ),
    ].sort();
    const colorsByCourse = new Map(
      courseKeys.map((key, index) => [key, COURSE_PALETTE[index % COURSE_PALETTE.length]])
    );
    const colorFor = (assignment) =>
      colorsByCourse.get(String(assignment.course_id ?? assignment.course_name)) ||
      courseColor(assignment.course_id, assignment.course_name);

    days.forEach((day) => {
      day.segments.forEach((segment) => {
        const match = studentAssignments.find((assignment) => assignment.id === segment.id);
        if (match) segment.color = colorFor(match);
      });
    });
    coursesForStudent.forEach((course) => {
      course.color = colorsByCourse.get(String(course.id)) || course.color;
      course.assignments.forEach((assignment) => {
        assignment.course_color = course.color;
      });
    });
    studentAll.forEach((assignment) => {
      assignment.course_color = colorFor(assignment);
    });

    const legendMap = new Map();
    days.forEach((day) => {
      day.segments.forEach((segment) => {
        if (!legendMap.has(segment.course)) legendMap.set(segment.course, segment.color);
      });
    });
    listAssignments.forEach((assignment) => {
      if (!legendMap.has(assignment.course_name)) {
        legendMap.set(assignment.course_name, colorFor(assignment));
      }
    });

    const maxTotal = Math.max(MIN_SEGMENT, ...days.map((day) => day.total));
    const upcoming = studentAll
      .filter((assignment) => {
        const dueDay = startOfDay(assignment.due);
        return dueDay > weekEnd && dueDay >= today && dueDay <= lookAheadEnd;
      })
      .sort((a, b) => a.due - b.due);
    const nextDue = upcoming.length
      ? {
          date: startOfDay(upcoming[0].due),
          label: shortDueDate(upcoming[0].due),
          week: weeksBetween(currentWeekStart, startOfWeek(upcoming[0].due)),
          name: upcoming[0].name,
        }
      : null;

    const dueToday = listAssignments.filter((assignment) => dueTone(assignment, today) === "today").length;
    const dueTomorrow = listAssignments.filter((assignment) => dueTone(assignment, today) === "tomorrow").length;
    const overdue = listAssignments.filter((assignment) => {
      const tone = dueTone(assignment, today);
      if (overdueMode === OVERDUE_HIDDEN) return false;
      if (overdueMode === OVERDUE_MISSING) return tone === "missing";
      return tone === "overdue" || tone === "missing";
    }).length;

    return {
      ...student,
      courses: coursesForStudent,
      listAssignments,
      days,
      maxTotal,
      legend: [...legendMap.entries()].map(([name, color]) => ({ name, color })),
      dueToday,
      dueTomorrow,
      overdue,
      overdueMode,
      chartEnd,
      nextDue,
      assignmentCount: listAssignments.length,
    };
  });

  return { today, students: visibleStudents, now, week, weekOffset, maxWeek, lookAheadDays, weekStart, weekEnd };
}

function renderChart(student, layout, options = {}) {
  const compact = Boolean(options.compact);
  const selectable = Boolean(options.selectable);
  const selected = Boolean(options.selected);
  const spacious = Boolean(options.spacious);
  // When the card has measured its charts, draw in real pixels so the chart can be
  // as tall as the screen allows and the day labels keep a readable size.
  const px = options.px && options.px.w > 60 && options.px.h > 32 ? options.px : null;
  const width = px ? Math.round(px.w) : layout === "portrait" ? (compact ? 360 : spacious ? 960 : 720) : spacious ? 720 : 420;
  const height = px ? Math.round(px.h) : layout === "portrait" ? (compact ? 176 : spacious ? 300 : 220) : spacious ? 230 : 200;
  const slot = (width - 16) / Math.max(1, student.days.length);
  const singleWeekday = Boolean(px) && slot < 34;
  const showDateRow = !(Boolean(px) && slot < 26);
  const axisFont = px ? Math.round(Math.max(singleWeekday ? 10 : 15, Math.min(px.font || 22, width / 11.5))) : 0;
  const subFont = px ? (showDateRow ? Math.round(Math.max(10, Math.min(axisFont * 0.84, slot * 0.55))) : 0) : 0;
  const compactDay = px ? slot < 96 : compact;
  const shortWeekday = Boolean(px) && !singleWeekday && layout === "portrait" && slot < 62;
  const axisFontFit = px
    ? singleWeekday
      ? Math.round(Math.max(10, Math.min(axisFont, slot * 0.62)))
      : Math.round(Math.max(14, Math.min(axisFont, slot / (shortWeekday ? 1.5 : layout === "portrait" ? 2.3 : 2.6))))
    : 0;
  const activeDays = student.days.filter((day) => day.segments.length);
  const maxTotalChars = activeDays.reduce((max, day) => Math.max(max, formatDayTotal(day.pointsTotal).length), 0);
  let totalFont = px ? Math.round(axisFont * 1.12) : 0;
  let hideTotals = false;
  if (px && slot < 34 && maxTotalChars > 0) {
    const fitTotalFont = Math.floor((slot - 2) / (maxTotalChars * 0.64));
    if (fitTotalFont < 9) {
      hideTotals = true;
      totalFont = 0;
    } else {
      totalFont = Math.min(totalFont, fitTotalFont);
    }
  }
  const padX = { right: 8, left: 8 };
  const innerW = width - padX.left - padX.right;
  const gap = px && slot < 24 ? 4 : compact ? 6 : 8;
  const barW = Math.max(4, (innerW - gap * (student.days.length - 1)) / student.days.length);
  const maxTotal = student.maxTotal || MIN_SEGMENT;
  const totalFontPx = px ? totalFont : layout === 'portrait' ? 17 : 15;
  const totalModes = hideTotals
    ? []
    : activeDays.map((day) => dayTotalMode(barW + gap, totalFontPx, formatDayTotal(day.pointsTotal)));
  const totalMode = totalModes.includes('none') ? 'none' : totalModes.includes('stacked') ? 'stacked' : 'inline';
  const totalTop = totalFontPx + 2;
  const extraTop = !hideTotals && totalMode === 'stacked' ? (px ? Math.round(totalFont * 0.6) : 10) : 0;
  const pad = px
    ? {
        top: hideTotals ? 8 : totalFont + 12 + extraTop,
        right: 8,
        bottom: showDateRow ? axisFont + subFont + 20 : axisFontFit + 12,
        left: 8,
      }
    : { top: 26 + extraTop, right: 8, bottom: 40, left: 8 };
  const innerH = Math.max(24, height - pad.top - pad.bottom);

  const bars = student.days
    .map((day, index) => {
      const x = pad.left + index * (barW + gap);
      let y = pad.top + innerH;
      const dividers = [];
      const segments = day.segments
        .map((segment, segmentIndex) => {
          const segH = Math.max(3, (segment.value / maxTotal) * innerH);
          y -= segH;
          const title = `${segment.name} · ${segment.course} · ${
            Number(segment.points) > 0 ? `${segment.points} pts` : "no points"
          }`;
          if (segmentIndex < day.segments.length - 1) {
            dividers.push(
              `<rect class="chw-seg-divider" x="${x.toFixed(2)}" y="${(y - 0.75).toFixed(2)}" width="${barW.toFixed(2)}" height="1.5"></rect>`
            );
          }
          return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${segH.toFixed(2)}" rx="1.5" fill="${segment.color}"><title>${escapeHtml(title)}</title></rect>`;
        })
        .join("");
      const baseline = `<rect x="${x.toFixed(2)}" y="${(pad.top + innerH - 2).toFixed(2)}" width="${barW.toFixed(2)}" height="2" rx="1" class="chw-bar-base"></rect>`;
      const totalLabel = !hideTotals && day.segments.length
        ? renderDayTotal(day, x + barW / 2, Math.max(totalTop, y - 4 - (totalMode === "stacked" ? totalFontPx * 0.6 : 0)), totalMode, y, totalFontPx)
        : "";
      const dayText = singleWeekday ? day.label.slice(0, 1) : shortWeekday ? day.label.slice(0, 2) : day.label;
      const labelY = px ? (showDateRow ? height - subFont - 12 : height - 6) : height - 18;
      const dateY = height - 6;
      return `
        <g>
          ${day.total ? "" : baseline}
          ${segments}
          ${dividers.join("")}
          ${totalLabel}
          <text x="${(x + barW / 2).toFixed(2)}" y="${labelY}" text-anchor="middle" class="chw-axis${day.isToday ? " is-today" : ""}${day.isPast ? " is-past" : ""}">${escapeHtml(dayText)}</text>
          ${showDateRow ? `<text x="${(x + barW / 2).toFixed(2)}" y="${dateY}" text-anchor="middle" class="chw-axis-sub${compact ? " is-compact" : ""}${day.isToday ? " is-today" : ""}${day.isPast ? " is-past" : ""}">${escapeHtml(compactDay ? String(day.date.getDate()) : day.shortDate)}</text>` : ""}
        </g>`;
    })
    .join("");

  const legend = student.legend
    .map(
      (item) => `
        <span class="chw-legend-item">
          <span class="chw-swatch" style="background:${item.color}"></span>
          <span>${escapeHtml(item.name)}</span>
        </span>`
    )
    .join("");

  const stateClass = selectable ? (selected ? " is-selected" : " is-dimmed") : "";
  const selectAttrs = selectable
    ? ` data-student-id="${escapeHtml(student.id)}" role="button" tabindex="0" aria-pressed="${selected ? "true" : "false"}"`
    : "";

  return `
    <section class="chw-chart-card${stateClass}"${selectAttrs}>
      <button class="chw-expand-btn" type="button" data-expand-student="${escapeHtml(student.id)}" aria-label="Enlarge ${escapeHtml(student.fullName)}'s week chart">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
        </svg>
      </button>
      <header class="chw-student-head">
        <div>
          <h3>${escapeHtml(student.fullName)}${selected ? ` <span class="chw-name-chip">Selected</span>` : ""}</h3>
          <p>${student.assignmentCount} ${options.futureWeek ? "due" : "open"}${options.futureWeek ? "" : ` · ${student.dueToday} today · ${student.dueTomorrow} tomorrow`}${
            student.overdue
              ? ` · ${student.overdue} ${student.overdueMode === "missing" ? "missing" : "overdue"}`
              : ""
          }</p>
        </div>
      </header>
      <svg class="chw-chart${px ? " is-sized" : ""}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet"${
        px ? ` style="height:${height}px;--chw-axis-font:${axisFontFit}px;--chw-sub-font:${subFont}px;--chw-total-font:${totalFont}px"` : ""
      } role="img" aria-label="Homework points for ${escapeHtml(student.fullName)} this week">
        ${bars}
      </svg>
      <div class="chw-legend">${legend || `<span class="chw-empty-inline">No classes with upcoming work</span>`}</div>
    </section>`;
}

function renderStudentTabs(students, selectedId, futureWeek = false) {
  return `
    <div class="chw-student-tabs" role="tablist" aria-label="Students">
      ${students
        .map((student) => {
          const selected = String(student.id) === String(selectedId);
          return `<button class="chw-student-tab${selected ? " is-selected" : ""}" type="button" role="tab" aria-selected="${selected ? "true" : "false"}" data-student-id="${escapeHtml(student.id)}">
            <span>${escapeHtml(student.name)}</span>
            <span class="chw-tab-counts">${student.assignmentCount} ${futureWeek ? "due" : `open · ${student.dueToday} today`}</span>
          </button>`;
        })
        .join("")}
    </div>`;
}

function renderAssignment(assignment, today, expandedId) {
  const tone = dueTone(assignment, today);
  const expanded = isExpanded(assignment, expandedId);
  const status = assignment.missing
    ? "Missing"
    : assignment.submission_status === "submitted" || assignment.submission_status === "graded"
      ? "Submitted"
      : assignment.late
        ? "Late"
        : "Not submitted";
  const link = assignment.html_url
    ? `<a class="chw-link" href="${escapeHtml(assignment.html_url)}" target="_blank" rel="noopener noreferrer">Open in Canvas</a>`
    : "";
  return `
    <article class="chw-row tone-${tone}${expanded ? " is-open" : ""}">
      <button class="chw-row-btn" type="button" data-assignment-id="${escapeHtml(assignment.row_key ?? assignment.id)}" aria-expanded="${expanded ? "true" : "false"}">
        <span class="chw-due">${escapeHtml(dueLabel(assignment, today))}</span>
        <span class="chw-name">${escapeHtml(assignment.name || "Assignment")}</span>
        <span class="chw-points">${escapeHtml(formatPoints(assignment))}</span>
      </button>
      ${expanded ? renderAssignmentDetail(assignment) : ""}
    </article>`;
}

function renderAssignmentDetail(assignment) {
  const status = assignment.missing
    ? "Missing"
    : assignment.submission_status === "submitted" || assignment.submission_status === "graded"
      ? "Submitted"
      : assignment.late
        ? "Late"
        : "Not submitted";
  const link = assignment.html_url
    ? `<a class="chw-link" href="${escapeHtml(assignment.html_url)}" target="_blank" rel="noopener noreferrer">Open in Canvas</a>`
    : "";
  const description = snippet(assignment.description) || "No description provided.";
  return `<div class="chw-detail">
              <p>${escapeHtml(description)}</p>
              <dl>
                <div><dt>Points</dt><dd>${escapeHtml(formatPoints(assignment))}</dd></div>
                <div><dt>Due</dt><dd>${escapeHtml(assignment.due ? formatDueLong(assignment.due) : "None")}</dd></div>
                <div><dt>Status</dt><dd>${escapeHtml(status)}</dd></div>
              </dl>
              ${link}
            </div>`;
}

function renderWeekNav(model, placement = "card") {
  const { week, weekOffset, maxWeek } = model;
  const prevDisabled = weekOffset <= 0;
  const nextDisabled = weekOffset >= maxWeek;
  const overlay = placement === "overlay";
  return `
    <div class="chw-week-nav${overlay ? " is-overlay" : ""}" role="group" aria-label="Week">
      <button class="chw-week-btn" type="button" data-week-step="-1" aria-label="Previous week" ${prevDisabled ? "disabled" : ""}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
      </button>
      <button class="chw-week-label" type="button" data-week-reset aria-label="${escapeHtml(`${week.title}, ${week.range}. Tap to return to this week`)}" ${weekOffset === 0 ? 'aria-current="date"' : ""}>
        <span class="chw-week-title">${escapeHtml(week.title)}</span>
        <span class="chw-week-range">${escapeHtml(week.range)}${weekOffset !== 0 ? " · tap for this week" : ""}</span>
      </button>
      <button class="chw-week-btn" type="button" data-week-step="1" aria-label="Next week" ${nextDisabled ? "disabled" : ""}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
      </button>
    </div>`;
}

function renderEmptyWeek(student, model) {
  const when = model.weekOffset === 0 ? "this week" : model.weekOffset === 1 ? "next week" : `the week of ${model.week.title}`;
  if (student.nextDue) {
    return `
      <button class="chw-empty-week" type="button" data-week-jump="${student.nextDue.week}">
        <span class="chw-empty-emoji" aria-hidden="true">✓</span>
        <span class="chw-empty-text">Nothing due ${escapeHtml(when)}</span>
        <span class="chw-empty-next">Next: ${escapeHtml(student.nextDue.label)} <span aria-hidden="true">→</span></span>
      </button>`;
  }
  return `
    <div class="chw-empty-week is-static">
      <span class="chw-empty-emoji" aria-hidden="true">✓</span>
      <span class="chw-empty-text">Nothing due ${escapeHtml(when)}</span>
      <span class="chw-empty-next">Nothing else due in the next ${model.lookAheadDays} days</span>
    </div>`;
}

function groupByFrom(config) {
  return config?.group_by === "day" ? "day" : "class";
}

function dayHeaderLabel(date, today) {
  const stamp = date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  if (dayKey(date) === dayKey(today)) return `Today · ${stamp}`;
  if (dayKey(date) === dayKey(addDays(today, 1))) return `Tomorrow · ${stamp}`;
  return stamp;
}

function byTimeThenClass(a, b) {
  const at = a.due ? a.due.getTime() : Infinity;
  const bt = b.due ? b.due.getTime() : Infinity;
  return (
    at - bt ||
    String(a.course_name).localeCompare(String(b.course_name)) ||
    String(a.name).localeCompare(String(b.name))
  );
}

// Day mode sections: past due / missing first (current week only, already
// filtered by the overdue setting), then each due day in order, undated last.
function daySections(student, today) {
  const items = student.listAssignments || student.courses.flatMap((course) => course.assignments);
  const past = [];
  const undated = [];
  const byDay = new Map();
  items.forEach((assignment) => {
    if (!assignment.due) {
      undated.push(assignment);
      return;
    }
    const date = startOfDay(assignment.due);
    if (date < today) {
      past.push(assignment);
      return;
    }
    const key = dayKey(date);
    if (!byDay.has(key)) byDay.set(key, { key, date, items: [] });
    byDay.get(key).items.push(assignment);
  });
  const sections = [];
  if (past.length) {
    const allMissing = past.every((assignment) => assignment.missing);
    sections.push({
      key: "past",
      kind: "past",
      title: allMissing || student.overdueMode === OVERDUE_MISSING ? "Missing" : "Past due",
      items: past.sort(byTimeThenClass),
    });
  }
  [...byDay.values()]
    .sort((a, b) => a.date - b.date)
    .forEach((day) => {
      const kind =
        dayKey(day.date) === dayKey(today) ? "today" : dayKey(day.date) === dayKey(addDays(today, 1)) ? "tomorrow" : "later";
      sections.push({ key: day.key, kind, title: dayHeaderLabel(day.date, today), items: day.items.sort(byTimeThenClass) });
    });
  if (undated.length) {
    sections.push({ key: "undated", kind: "undated", title: "No due date", items: undated.sort(byTimeThenClass) });
  }
  return sections;
}

function renderDayAssignment(assignment, today, expandedId, sectionKind) {
  const tone = dueTone(assignment, today);
  const expanded = isExpanded(assignment, expandedId);
  const color = assignment.course_color || "var(--chw-muted)";
  let when = "";
  if (tone === "missing") when = "Missing";
  else if (tone === "overdue") when = assignment.due ? `Overdue · ${shortDueDate(assignment.due)}` : "Overdue";
  else if (!assignment.due) when = "No due date";
  else if (sectionKind === "past") when = shortDueDate(assignment.due);
  // Regular day rows: the day header already says when it's due, so only points show.
  return `
    <article class="chw-row is-day tone-${tone}${expanded ? " is-open" : ""}" style="--chw-class:${escapeHtml(color)}">
      <button class="chw-row-btn" type="button" data-assignment-id="${escapeHtml(assignment.row_key ?? assignment.id)}" aria-expanded="${expanded ? "true" : "false"}">
        <span class="chw-class-tag"><span class="chw-class-dot" style="background:${escapeHtml(color)}"></span><span class="chw-class-name">${escapeHtml(assignment.course_name || "Class")}</span></span>
        ${when ? `<span class="chw-due">${escapeHtml(when)}</span>` : ""}
        <span class="chw-name">${escapeHtml(assignment.name || "Assignment")}</span>
        <span class="chw-points">${escapeHtml(formatPoints(assignment))}</span>
      </button>
      ${expanded ? renderAssignmentDetail(assignment) : ""}
    </article>`;
}

function renderStudentList(student, today, expandedId, model = null, groupBy = "class") {
  if (!student.courses.length) {
    return `
      <section class="chw-list-card">
        <h3>${escapeHtml(student.fullName)}</h3>
        ${model ? renderEmptyWeek(student, model) : `<p class="chw-empty">No upcoming homework.</p>`}
      </section>`;
  }

  if (groupBy === "day") {
    const sections = daySections(student, today)
      .map((section) => {
        const points = section.items.reduce((sum, assignment) => sum + assignmentPoints(assignment), 0);
        const rows = section.items
          .map((assignment) => renderDayAssignment(assignment, today, expandedId, section.kind))
          .join("");
        return `
        <div class="chw-day-group is-${section.kind}" data-day-section="${escapeHtml(section.key)}">
          <h4 class="chw-day-head"><span class="chw-day-title">${escapeHtml(section.title)}</span><span class="chw-day-meta">${section.items.length} · ${escapeHtml(formatDayTotal(points))} pts</span></h4>
          ${rows}
        </div>`;
      })
      .join("");
    return `
    <section class="chw-list-card is-by-day">
      <h3>${escapeHtml(student.fullName)}</h3>
      ${sections}
    </section>`;
  }

  const courses = student.courses
    .map((course) => {
      const rows = course.assignments.map((assignment) => renderAssignment(assignment, today, expandedId)).join("");
      return `
        <div class="chw-course">
          <h4><span class="chw-swatch" style="background:${course.color}"></span>${escapeHtml(course.name)}</h4>
          ${rows}
        </div>`;
    })
    .join("");

  return `
    <section class="chw-list-card">
      <h3>${escapeHtml(student.fullName)}</h3>
      ${courses}
    </section>`;
}

function cardStyles(layout) {
  const portrait = layout === "portrait";
  return `
    ${fontFaceCss()}
    :host {
      display: block;
      container-type: inline-size;
      container-name: chwcard;
      --chw-bg: var(--ha-card-background, var(--card-background-color, #ffffff));
      --chw-text: var(--primary-text-color, #1c1c1c);
      --chw-muted: var(--secondary-text-color, #5f6b76);
      --chw-line: var(--divider-color, rgba(127, 127, 127, 0.28));
      --chw-today: #c62828;
      --chw-today-bg: color-mix(in srgb, #c62828 16%, var(--chw-bg));
      --chw-tomorrow: #9a6b00;
      --chw-tomorrow-bg: color-mix(in srgb, #f0c000 28%, var(--chw-bg));
      --chw-overdue: #8e1b1b;
      --chw-overdue-bg: color-mix(in srgb, #8e1b1b 18%, var(--chw-bg));
      --chw-missing: #6a1b9a;
      --chw-missing-bg: color-mix(in srgb, #6a1b9a 16%, var(--chw-bg));
      color: var(--chw-text);
      font-family: ${FONT_STACK};
      font-weight: 450;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    :host { min-height: var(--chw-host-height, auto); height: auto; box-sizing: border-box; }
    /* Card picker / editor preview: cap the tall kiosk layouts and fade out at the bottom. */
    :host([data-picker-preview]) {
      display: block;
      max-height: 460px;
      overflow: hidden;
      position: relative;
      border-radius: var(--ha-card-border-radius, 12px);
    }
    :host([data-picker-preview]) ha-card {
      height: auto;
      max-height: 460px;
      overflow: hidden;
    }
    :host([data-picker-preview])::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 90px;
      pointer-events: none;
      background: linear-gradient(to bottom, transparent, var(--chw-bg, #ffffff));
    }
    ha-card { display: block; min-height: var(--chw-host-height, auto); height: auto; box-sizing: border-box; }
    ha-card:has(.fit-viewport) { display: flex; flex-direction: column; }
    ha-card, .chw-shell {
      background: var(--chw-bg);
      color: var(--chw-text);
      border-radius: var(--ha-card-border-radius, 12px);
      box-shadow: var(--ha-card-box-shadow, none);
      border: 1px solid var(--ha-card-border-color, var(--chw-line));
      overflow: hidden;
    }
    .chw-shell { padding: ${portrait ? "18px 16px 20px" : "16px"}; }
    .chw-title {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      margin: 0 0 14px;
    }
    .chw-title h2 {
      margin: 0;
      font-size: ${portrait ? "1.7rem" : "1.25rem"};
      font-weight: 650;
      letter-spacing: -0.02em;
    }
    .chw-title span { color: var(--chw-muted); font-size: ${portrait ? "1rem" : "0.85rem"}; }
    .chw-charts, .chw-lists {
      display: grid;
      gap: 12px;
      grid-template-columns: 1fr;
    }
    .layout-landscape .chw-charts,
    .layout-landscape .chw-lists {
      grid-template-columns: repeat(var(--chw-students, 1), minmax(0, 1fr));
    }
    .chw-chart-card, .chw-list-card {
      background: color-mix(in srgb, var(--chw-text) 3.5%, var(--chw-bg));
      border: 1px solid var(--chw-line);
      border-radius: 12px;
      padding: ${portrait ? "14px" : "12px"};
      min-width: 0;
    }
    .chw-chart-card { position: relative; }
    .chw-student-head { padding-right: 48px; }
    .chw-expand-btn {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 44px;
      height: 44px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--chw-line);
      border-radius: 10px;
      background: var(--chw-bg);
      color: var(--chw-text);
      cursor: pointer;
      z-index: 2;
    }
    .chw-expand-btn svg { width: 22px; height: 22px; }
    .chw-expand-btn:focus-visible { outline: 2px solid var(--primary-color, #0b6bcb); outline-offset: 2px; }
    .chw-student-head h3, .chw-list-card h3 {
      margin: 0;
      font-size: ${portrait ? "1.35rem" : "1.05rem"};
    }
    .chw-student-head p, .chw-empty, .chw-empty-inline {
      margin: 4px 0 0;
      color: var(--chw-muted);
      font-size: ${portrait ? "0.95rem" : "0.8rem"};
    }
    .chw-chart {
      width: min(100%, ${portrait ? "920px" : "640px"});
      height: auto;
      display: block;
      margin: 8px auto 0;
    }
    .layout-portrait.students-1 .chw-chart,
    .layout-landscape.students-1 .chw-chart,
    .layout-landscape.students-2 .chw-chart {
      width: 100%;
      max-width: none;
    }
    .layout-portrait.students-1 .chw-chart-card,
    .layout-landscape.students-1 .chw-chart-card {
      padding: ${portrait ? "16px" : "14px"};
    }
    .chw-axis { fill: var(--chw-text); font-size: 11px; font-weight: 650; }
    .chw-axis-sub { fill: var(--chw-muted); font-size: 10px; }
    .chw-bar-total { fill: var(--chw-text); font-size: 11px; font-weight: 700; }
    .chw-bar-pts { fill: var(--chw-muted); font-size: 55%; font-weight: 550; }
    text.chw-bar-pts.is-stacked { font-size: 8px; }
    .chw-bar-base { fill: var(--chw-line); }
    .chw-seg-divider { fill: var(--chw-bg); }
    .chw-chart-card.is-selected {
      border: 2px solid var(--primary-color, #0b6bcb);
      background: color-mix(in srgb, var(--primary-color, #0b6bcb) 12%, var(--chw-bg));
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--primary-color, #0b6bcb) 35%, transparent);
    }
    .chw-chart-card.is-dimmed { opacity: 0.58; }
    .chw-chart-card[data-student-id] { cursor: pointer; }
    .chw-name-chip {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--primary-color, #0b6bcb);
      color: #fff;
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.02em;
      vertical-align: middle;
    }
    .chw-student-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .chw-student-tab {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      padding: 8px 12px;
      border-radius: 10px;
      border: 1px solid var(--chw-line);
      background: color-mix(in srgb, var(--chw-text) 4%, var(--chw-bg));
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .chw-student-tab.is-selected {
      border-color: var(--primary-color, #0b6bcb);
      background: color-mix(in srgb, var(--primary-color, #0b6bcb) 14%, var(--chw-bg));
    }
    .chw-tab-counts { color: var(--chw-muted); font-size: 0.75rem; }
    .chw-list-scroll { min-width: 0; }
    .layout-portrait.fit-viewport,
    .layout-landscape.fit-viewport {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-sizing: border-box;
    }
    .fit-viewport .chw-charts,
    .fit-viewport .chw-student-tabs,
    .fit-viewport .chw-title { flex: 0 0 auto; }
    .fit-viewport .chw-list-scroll {
      flex: 1 1 0px;
      min-height: 120px;
      overflow: auto;
      margin-top: 12px;
      padding-right: 2px;
    }
    .layout-portrait.students-3 .chw-charts {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .layout-portrait.students-3 .chw-student-head { padding-right: 40px; }
    .layout-portrait.students-3 .chw-expand-btn { width: 36px; height: 36px; top: 6px; right: 6px; }
    .layout-portrait.students-3 .chw-chart-card,
    .layout-portrait.students-2 .chw-chart-card { padding: 10px; }
    .layout-portrait.students-3 .chw-student-head h3 { font-size: 1.05rem; }
    .layout-portrait.students-3 .chw-legend { gap: 4px 8px; }
    .layout-portrait.students-2 .chw-charts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .chw-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 10px;
      margin-top: 8px;
    }
    .chw-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--chw-muted);
      font-size: ${portrait ? "0.85rem" : "0.75rem"};
      max-width: 100%;
    }
    .chw-legend-item span:last-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chw-swatch {
      width: 10px;
      height: 10px;
      border-radius: 3px;
      flex: 0 0 auto;
      display: inline-block;
    }
    .chw-lists { margin-top: 14px; }
    .chw-course { margin-top: 12px; }
    .chw-course h4 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 6px;
      font-size: ${portrait ? "1.05rem" : "0.92rem"};
      font-weight: 650;
    }
    .chw-row {
      border-radius: 8px;
      margin-bottom: 6px;
      background: color-mix(in srgb, var(--chw-text) 4%, var(--chw-bg));
      border-left: 4px solid transparent;
    }
    .chw-row.tone-today { background: var(--chw-today-bg); border-left-color: var(--chw-today); }
    .chw-row.tone-tomorrow { background: var(--chw-tomorrow-bg); border-left-color: #d4a017; }
    .chw-row.tone-overdue { background: var(--chw-overdue-bg); border-left-color: var(--chw-overdue); }
    .chw-row.tone-missing { background: var(--chw-missing-bg); border-left-color: var(--chw-missing); }
    .chw-row-btn {
      width: 100%;
      display: grid;
      grid-template-columns: minmax(92px, 34%) 1fr auto;
      gap: 8px;
      align-items: center;
      padding: ${portrait ? "12px 10px" : "8px 10px"};
      border: 0;
      background: transparent;
      color: inherit;
      text-align: left;
      cursor: pointer;
      font: inherit;
    }
    .chw-due { font-size: ${portrait ? "0.92rem" : "0.78rem"}; font-weight: 700; }
    .tone-today .chw-due { color: var(--chw-today); }
    .tone-tomorrow .chw-due { color: var(--chw-tomorrow); }
    .tone-overdue .chw-due, .tone-missing .chw-due { color: var(--chw-overdue); }
    .chw-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: ${portrait ? "1.02rem" : "0.9rem"};
    }
    .chw-points { color: var(--chw-muted); font-size: ${portrait ? "0.88rem" : "0.75rem"}; white-space: nowrap; }
    .chw-day-group {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 3px solid color-mix(in srgb, var(--chw-text) 16%, var(--chw-bg));
    }
    .chw-day-group:first-of-type { margin-top: 10px; padding-top: 0; border-top: 0; }
    .chw-day-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin: 0 0 8px;
      padding: ${portrait ? "7px 12px" : "5px 10px"};
      border-radius: 9px;
      background: color-mix(in srgb, var(--chw-text) 7%, var(--chw-bg));
      font-size: ${portrait ? "1.18rem" : "1rem"};
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .chw-day-meta { color: var(--chw-muted); font-size: ${portrait ? "0.86rem" : "0.74rem"}; font-weight: 550; white-space: nowrap; }
    .chw-day-group.is-today .chw-day-title { font-weight: 800; }
    .chw-day-group.is-past .chw-day-head { background: var(--chw-overdue-bg); color: var(--chw-overdue); box-shadow: inset 5px 0 0 var(--chw-overdue); }
    .chw-row.is-day { border-left: 6px solid var(--chw-class, var(--chw-muted)); }
    .chw-row.is-day.tone-today, .chw-row.is-day.tone-tomorrow { background: color-mix(in srgb, var(--chw-text) 4%, var(--chw-bg)); }
    .chw-row.is-day .chw-row-btn {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "class due" "name points";
      row-gap: 2px;
      column-gap: 10px;
    }
    .chw-row.is-day .chw-class-tag {
      grid-area: class;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      color: var(--chw-muted);
      font-size: ${portrait ? "0.84rem" : "0.74rem"};
      font-weight: 600;
    }
    .chw-class-dot { width: 10px; height: 10px; border-radius: 50%; flex: 0 0 auto; }
    .chw-class-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chw-row.is-day .chw-due { grid-area: due; text-align: right; white-space: nowrap; }
    .chw-row.is-day .chw-name { grid-area: name; font-weight: 550; }
    .chw-row.is-day .chw-points { grid-area: points; text-align: right; }
    .chw-dialog-day .chw-row.is-day .chw-class-tag { font-size: 0.9rem; }
    .chw-detail {
      padding: 0 12px 12px 14px;
      color: var(--chw-text);
      font-size: ${portrait ? "0.98rem" : "0.86rem"};
    }
    .chw-detail p { margin: 0 0 8px; color: var(--chw-muted); line-height: 1.4; }
    .chw-detail dl {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 0 0 8px;
    }
    .chw-detail dt { color: var(--chw-muted); font-size: 0.75rem; }
    .chw-detail dd { margin: 2px 0 0; font-weight: 650; }
    .chw-link { color: var(--primary-color, #03a9f4); font-weight: 650; text-decoration: none; }
    .chw-error { padding: 16px; color: var(--error-color, #c62828); }
    .chw-overlay {
      position: fixed;
      inset: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: center;
      padding:
        max(16px, env(safe-area-inset-top, 0px))
        max(16px, env(safe-area-inset-right, 0px))
        max(16px, env(safe-area-inset-bottom, 0px))
        max(16px, env(safe-area-inset-left, 0px));
      overscroll-behavior: contain;
      opacity: 0;
      transition: opacity 180ms ease;
    }
    .chw-overlay.is-open { opacity: 1; }
    .chw-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(8, 12, 16, 0.58);
    }
    .chw-dialog {
      position: relative;
      z-index: 1;
      width: calc(100vw - 32px);
      height: calc(100dvh - 32px);
      display: flex;
      flex-direction: column;
      background: var(--chw-bg, #ffffff);
      color: var(--chw-text);
      border-radius: 16px;
      border: 1px solid var(--chw-line);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.28);
      overflow: hidden;
      overscroll-behavior: contain;
      transform: translateY(14px) scale(0.985);
      transition: transform 180ms ease;
    }
    .chw-overlay.is-open .chw-dialog { transform: none; }
    .chw-dialog-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--chw-line);
    }
    .chw-dialog-bar h2 { margin: 0; flex: 1; font-size: 1.2rem; }
    .chw-icon-btn {
      width: 44px;
      height: 44px;
      border: 1px solid var(--chw-line);
      border-radius: 10px;
      background: color-mix(in srgb, var(--chw-text) 4%, var(--chw-bg));
      color: inherit;
      font-size: 1.3rem;
      cursor: pointer;
    }
    .chw-dialog-body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(280px, 0.8fr);
      gap: 12px;
      padding: 12px;
    }
    .chw-dialog-chart, .chw-dialog-day {
      min-width: 0;
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      border: 1px solid var(--chw-line);
      border-radius: 12px;
      padding: 12px;
      background: color-mix(in srgb, var(--chw-text) 3.5%, var(--chw-bg));
    }
    .chw-dialog-chart {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .chw-overlay-chart {
      width: 100%;
      flex: 1 1 auto;
      min-height: 0;
      height: 100%;
      display: block;
    }
    .chw-dialog-chart .chw-legend { flex: 0 0 auto; margin-top: 10px; }
    .chw-dialog .chw-legend-item { font-size: 0.92rem; }
    .chw-day-hit { cursor: pointer; }
    .chw-day-hit:focus { outline: none; }
    .chw-day-hit:focus-visible rect.chw-day-outline,
    .chw-day-hit.is-selected rect.chw-day-outline {
      fill: color-mix(in srgb, var(--primary-color, #0b6bcb) 12%, transparent);
      stroke: var(--primary-color, #0b6bcb);
      stroke-width: 1.5;
    }
    .chw-overlay-chart .chw-seg-label { font-size: var(--chw-overlay-font, 13px); }
    .chw-overlay-chart .chw-axis { font-size: var(--chw-overlay-axis-font, var(--chw-overlay-font, 13px)); }
    .chw-overlay-chart .chw-axis-sub { font-size: var(--chw-overlay-sub-font, var(--chw-overlay-font, 13px)); }
    .chw-overlay-chart .chw-bar-total { font-size: var(--chw-overlay-total-font, var(--chw-overlay-font, 13px)); }
    .chw-overlay-chart text.chw-bar-pts.is-stacked { font-size: calc(var(--chw-overlay-total-font, var(--chw-overlay-font, 13px)) * 0.55); }
    .chw-seg-label { font-weight: 650; pointer-events: none; }
    .chw-dialog-day h3 { margin: 0 0 8px; font-size: 1.05rem; }
    @media (max-width: 1100px) {
      .chw-dialog-body { grid-template-columns: 1fr; grid-template-rows: minmax(280px, 58%) minmax(0, 1fr); }
    }
    @media (max-width: 820px) {
      .chw-overlay {
        padding:
          max(8px, env(safe-area-inset-top, 0px))
          max(8px, env(safe-area-inset-right, 0px))
          max(8px, env(safe-area-inset-bottom, 0px))
          max(8px, env(safe-area-inset-left, 0px));
      }
      .chw-dialog {
        width: 100%;
        height: 100%;
        max-width: 100%;
        max-height: 100dvh;
        border-radius: 14px;
      }
      .chw-dialog-bar { padding: 6px 10px; gap: 6px; }
      .chw-dialog-bar h2 { font-size: 1.05rem; }
      .chw-icon-btn { width: 38px; height: 38px; font-size: 1.15rem; }
      .chw-week-nav.is-overlay { padding: 5px 10px; gap: 6px; }
      .chw-week-nav.is-overlay .chw-week-btn { width: 38px; min-height: 38px; }
      .chw-week-nav.is-overlay .chw-week-title { font-size: 1.02rem; }
      .chw-week-nav.is-overlay .chw-week-sub { font-size: 0.76rem; }
      .chw-dialog-body {
        grid-template-columns: 1fr;
        grid-template-rows: minmax(0, 70%) minmax(0, 1fr);
        gap: 8px;
        padding: 6px 10px 8px;
      }
      .chw-dialog-chart { overflow: hidden; padding: 8px 8px 6px; }
      .chw-overlay-chart { min-width: 0; width: 100%; height: 100%; }
      .chw-dialog-chart .chw-legend {
        margin-top: 4px;
        gap: 2px 8px;
        max-height: 64px;
        overflow-y: auto;
      }
      .chw-dialog .chw-legend-item { font-size: 0.72rem; line-height: 1.25; }
      .chw-dialog .chw-swatch { width: 9px; height: 9px; }
      .chw-dialog-day { padding: 10px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .chw-overlay, .chw-dialog { transition: none; }
      .chw-dialog { transform: none; }
    }
    @media (max-width: 820px) {
      .layout-landscape .chw-charts,
      .layout-landscape .chw-lists,
      .layout-portrait .chw-lists {
        grid-template-columns: 1fr;
      }
      .chw-row-btn { grid-template-columns: 1fr auto; }
      .chw-due { grid-column: 1 / -1; white-space: nowrap; }
      .chw-name { white-space: normal; }
      .chw-detail dl { grid-template-columns: 1fr; }
      .chw-chart { width: 100%; }
      .chw-title { flex-wrap: wrap; }
    }

    /* ---- 1.0.3 typography: Lexend, larger, heavier, scales with card width ---- */
    .chw-shell {
      --chw-title: clamp(1.55rem, 1.05rem + 1.35cqw, 2.7rem);
      --chw-name: clamp(1.2rem, 0.95rem + 0.75cqw, 1.9rem);
      --chw-meta: clamp(0.9rem, 0.78rem + 0.32cqw, 1.2rem);
      --chw-course: clamp(1.02rem, 0.88rem + 0.42cqw, 1.45rem);
      --chw-row: clamp(1.02rem, 0.86rem + 0.48cqw, 1.5rem);
      --chw-due: clamp(0.92rem, 0.8rem + 0.36cqw, 1.3rem);
      --chw-legend: clamp(0.82rem, 0.72rem + 0.28cqw, 1.1rem);
      font-size: var(--chw-row);
      line-height: 1.3;
    }
    .chw-title { align-items: center; margin-bottom: clamp(10px, 1cqw, 18px); }
    .chw-title h2 {
      font-size: var(--chw-title);
      font-weight: 800;
      letter-spacing: -0.025em;
      line-height: 1.1;
    }
    .chw-title span {
      font-size: var(--chw-meta);
      font-weight: 600;
      padding: 0.3em 0.8em;
      border-radius: 999px;
      background: color-mix(in srgb, var(--primary-color, #0b6bcb) 10%, var(--chw-bg));
      color: var(--chw-text);
      white-space: nowrap;
    }
    .chw-chart-card, .chw-list-card { border-radius: 16px; }
    .chw-student-head h3, .chw-list-card h3 {
      font-size: var(--chw-name);
      font-weight: 800;
      letter-spacing: -0.015em;
      line-height: 1.15;
    }
    .layout-portrait.students-3 .chw-student-head h3 {
      font-size: clamp(1rem, 0.7rem + 0.9cqw, 1.6rem);
    }
    .chw-student-head p, .chw-empty, .chw-empty-inline {
      font-size: var(--chw-meta);
      font-weight: 550;
      margin-top: 6px;
    }
    .chw-axis { font-size: 15px; font-weight: 750; font-family: ${FONT_STACK}; }
    .chw-axis-sub { font-size: 13px; font-weight: 550; font-family: ${FONT_STACK}; }
    .chw-bar-total { font-size: 15px; font-weight: 800; font-family: ${FONT_STACK}; }
    .layout-portrait.students-3 .chw-axis { font-size: 17px; }
    .layout-portrait.students-3 .chw-axis-sub { font-size: 14px; }
    .layout-portrait.students-3 .chw-bar-total { font-size: 17px; }
    .chw-legend-item { font-size: var(--chw-legend); font-weight: 550; }
    .chw-swatch { width: 0.8em; height: 0.8em; border-radius: 4px; }
    .chw-name-chip { font-size: 0.62em; font-weight: 750; padding: 2px 9px; }
    .chw-student-tab { border-radius: 14px; padding: 10px 16px; }
    .chw-student-tab > span:first-child { font-size: var(--chw-course); font-weight: 750; }
    .chw-tab-counts { font-size: var(--chw-legend); font-weight: 550; }
    .chw-course h4 {
      font-size: var(--chw-course);
      font-weight: 750;
      letter-spacing: -0.005em;
      margin-bottom: 8px;
    }
    .chw-course h4 .chw-swatch { width: 0.85em; height: 0.85em; }
    .chw-row { border-radius: 12px; margin-bottom: 8px; border-left-width: 6px; }
    .chw-row-btn {
      grid-template-columns: minmax(7.5em, 26%) 1fr auto;
      gap: 12px;
      padding: clamp(10px, 0.9cqw, 16px) clamp(10px, 1cqw, 18px);
      min-height: 48px;
    }
    .chw-due { font-size: var(--chw-due); font-weight: 750; line-height: 1.2; }
    .chw-axis.is-today { fill: var(--primary-color, #0b6bcb); font-weight: 850; }
    .chw-axis.is-past, .chw-axis-sub.is-past { opacity: 0.55; }
    .chw-axis-sub.is-today { fill: var(--primary-color, #0b6bcb); font-weight: 750; }
    .chw-axis-sub.is-compact { font-size: 15px; }
    .layout-landscape.students-3 .chw-row-btn,
    .layout-landscape.students-2 .chw-row-btn { grid-template-columns: minmax(0, 1fr) auto; }
    .layout-landscape.students-3 .chw-due,
    .layout-landscape.students-2 .chw-due { grid-column: 1 / -1; }
    .layout-landscape.students-3 .chw-row.is-day .chw-due,
    .layout-landscape.students-2 .chw-row.is-day .chw-due { grid-column: auto; grid-area: due; }
    .layout-landscape.students-3 .chw-row-btn,
    .layout-landscape.students-2 .chw-row-btn { row-gap: 2px; }
    .chw-name {
      font-size: var(--chw-row);
      font-weight: 550;
      white-space: normal;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      line-height: 1.25;
    }
    .chw-points {
      font-size: var(--chw-due);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .chw-detail { font-size: var(--chw-meta); }
    .chw-detail dd { font-weight: 700; }
    .chw-dialog-bar h2 { font-size: clamp(1.4rem, 1rem + 1.2vw, 2.3rem); font-weight: 800; letter-spacing: -0.02em; }
    .chw-dialog-day h3 { font-size: clamp(1.1rem, 0.9rem + 0.6vw, 1.6rem); font-weight: 750; }
    .chw-dialog .chw-legend-item { font-size: clamp(0.95rem, 0.8rem + 0.4vw, 1.25rem); font-weight: 600; }
    .chw-overlay-chart .chw-axis, .chw-overlay-chart .chw-bar-total { font-weight: 800; }
    .chw-seg-label { font-weight: 650; font-family: ${FONT_STACK}; }
    .chw-overlay-chart text { font-family: ${FONT_STACK}; }
    .chw-chart text { font-family: ${FONT_STACK}; }

    /* ---- Week navigation ---- */
    .chw-week-nav {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: stretch;
      gap: clamp(8px, 0.8cqw, 14px);
      margin: 0 0 clamp(10px, 1cqw, 16px);
    }
    .chw-week-btn {
      width: clamp(52px, 4.6cqw, 76px);
      min-height: clamp(52px, 4.6cqw, 76px);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 16px;
      border: 1px solid color-mix(in srgb, var(--primary-color, #0b6bcb) 35%, var(--chw-line));
      background: color-mix(in srgb, var(--primary-color, #0b6bcb) 12%, var(--chw-bg));
      color: var(--primary-color, #0b6bcb);
      cursor: pointer;
      padding: 0;
    }
    .chw-week-btn svg { width: 55%; height: 55%; }
    .chw-week-btn:disabled {
      opacity: 0.35;
      cursor: default;
      border-color: var(--chw-line);
      background: color-mix(in srgb, var(--chw-text) 4%, var(--chw-bg));
      color: var(--chw-muted);
    }
    .chw-week-btn:focus-visible, .chw-week-label:focus-visible, .chw-empty-week:focus-visible {
      outline: 3px solid var(--primary-color, #0b6bcb);
      outline-offset: 2px;
    }
    .chw-week-label {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-width: 0;
      padding: 6px 12px;
      border-radius: 16px;
      border: 1px solid var(--chw-line);
      background: color-mix(in srgb, var(--chw-text) 3.5%, var(--chw-bg));
      color: inherit;
      font-family: inherit;
      cursor: pointer;
    }
    .chw-week-title {
      font-size: clamp(1.25rem, 0.95rem + 0.95cqw, 2.1rem);
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.1;
    }
    .chw-week-range {
      font-size: var(--chw-meta);
      font-weight: 600;
      color: var(--chw-muted);
    }
    .chw-week-nav.is-overlay {
      margin: 0;
      padding: 10px 12px;
      border-bottom: 1px solid var(--chw-line);
      grid-template-columns: auto minmax(0, 420px) auto;
      justify-content: center;
    }
    .chw-week-nav.is-overlay .chw-week-btn { width: 52px; min-height: 52px; }
    .chw-week-nav.is-overlay .chw-week-title { font-size: clamp(1.2rem, 1rem + 0.6vw, 1.7rem); }
    .fit-viewport .chw-week-nav { flex: 0 0 auto; }

    /* ---- 1.0.3 measured charts: pixel viewBox, so these font sizes are real pixels ---- */
    svg.chw-chart.is-sized .chw-axis { font-size: var(--chw-axis-font, 20px); }
    svg.chw-chart.is-sized .chw-axis-sub,
    svg.chw-chart.is-sized .chw-axis-sub.is-compact { font-size: var(--chw-sub-font, 17px); }
    svg.chw-chart.is-sized .chw-bar-total { font-size: var(--chw-total-font, 22px); }
    svg.chw-chart.is-sized text.chw-bar-pts.is-stacked { font-size: calc(var(--chw-total-font, 22px) * 0.55); }
    .layout-portrait.fit-viewport .chw-list-scroll:has(.chw-empty-week) {
      flex: 1 0 auto;
      min-height: auto;
    }
    .layout-portrait.fit-viewport .chw-list-scroll:has(.chw-empty-week),
    .layout-portrait.fit-viewport .chw-list-scroll:has(.chw-empty-week) .chw-lists {
      display: flex;
      flex-direction: column;
    }
    .layout-portrait.fit-viewport .chw-list-scroll:has(.chw-empty-week) .chw-lists { flex: 1 1 auto; }
    .layout-portrait.fit-viewport .chw-list-card:has(.chw-empty-week) {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
    }
    .layout-portrait .chw-list-card .chw-empty-week { flex: 1 1 auto; justify-content: center; }
    .layout-portrait .chw-empty-week { padding: clamp(24px, 3cqw, 48px) 16px; gap: 10px; }
    .layout-portrait .chw-empty-text { font-size: var(--chw-name); }
    .layout-portrait .chw-empty-next { font-size: var(--chw-course); }

    /* ---- Empty week ---- */
    .chw-empty-week {
      width: 100%;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      margin-top: 12px;
      padding: clamp(18px, 2cqw, 32px) 16px;
      border-radius: 16px;
      border: 2px dashed color-mix(in srgb, var(--primary-color, #0b6bcb) 35%, var(--chw-line));
      background: color-mix(in srgb, var(--primary-color, #0b6bcb) 6%, var(--chw-bg));
      color: inherit;
      font-family: inherit;
      cursor: pointer;
      text-align: center;
    }
    .chw-empty-week.is-static { cursor: default; }
    .chw-empty-emoji {
      width: 2.2em;
      height: 2.2em;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      background: color-mix(in srgb, #009E73 18%, var(--chw-bg));
      color: #007a5a;
      font-size: var(--chw-name);
      font-weight: 800;
    }
    .chw-empty-text { font-size: var(--chw-course); font-weight: 750; }
    .chw-empty-next {
      font-size: var(--chw-row);
      font-weight: 700;
      color: var(--primary-color, #0b6bcb);
    }
    .chw-empty-week.is-static .chw-empty-next { color: var(--chw-muted); font-weight: 600; }
    @media (max-width: 820px) {
      .chw-row-btn { grid-template-columns: 1fr auto; }
      .chw-week-nav.is-overlay { grid-template-columns: auto minmax(0, 1fr) auto; }
    }
  `;
}

function contrastInk(hex) {
  const value = String(hex || "").replace("#", "");
  if (value.length !== 6) return "#ffffff";
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  return luminance > 0.62 ? "#1b1f24" : "#ffffff";
}

function truncateLabel(text, maxChars) {
  const value = String(text || "");
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1))}…`;
}

function renderOverlayChart(student, selectedDayKey, size = {}) {
  const dims = size && typeof size === "object" ? size : {};
  const width = Math.max(240, Math.round(dims.width || 920));
  const height = Math.max(180, Math.round(dims.height || 520));
  const narrow = width < 560;
  const fontSize = Math.max(12, Math.min(18, Math.round(height / 38)));
  const padX = narrow ? 8 : 14;
  const innerW = width - padX * 2;
  const gap = narrow
    ? Math.max(4, Math.min(8, Math.round(width * 0.016)))
    : Math.max(10, Math.round(width * 0.012));
  const barW = Math.max(8, (innerW - gap * (student.days.length - 1)) / student.days.length);
  const slot = barW + gap;
  const singleWeekday = narrow && slot < 44;
  const compactDayLabel = narrow && slot < 64;
  const shortDateOnly = narrow && slot < 38;
  const axisFont = narrow
    ? Math.max(11, Math.min(fontSize, Math.floor(slot / (singleWeekday ? 2.2 : 3.2))))
    : fontSize;
  const subFont = narrow
    ? Math.max(10, Math.min(axisFont, Math.floor(slot / (shortDateOnly ? 2.4 : 3.9))))
    : fontSize;
  const maxTotal = student.maxTotal || MIN_SEGMENT;
  const activeDays = student.days.filter((day) => day.segments.length);
  const maxTotalChars = activeDays.reduce((max, day) => Math.max(max, formatDayTotal(day.pointsTotal).length), 0);
  const overlayTotalFont = narrow
    ? Math.max(11, Math.min(Math.round(fontSize * 1.15), maxTotalChars > 0 ? Math.floor((slot - 2) / (maxTotalChars * 0.66)) : fontSize))
    : Math.max(15, Math.round(fontSize * 1.25));
  const overlayModes = activeDays.map((day) => dayTotalMode(slot, overlayTotalFont, formatDayTotal(day.pointsTotal)));
  const overlayTotalMode = overlayModes.includes("none") ? "none" : overlayModes.includes("stacked") ? "stacked" : "inline";
  const pad = {
    top: narrow
      ? Math.max(24, overlayTotalFont + 10 + (overlayTotalMode === "stacked" ? Math.round(overlayTotalFont * 0.65) : 0))
      : 34,
    right: padX,
    bottom: narrow ? Math.max(34, axisFont + subFont + 14) : 48,
    left: padX,
  };
  const innerH = Math.max(40, height - pad.top - pad.bottom);
  const minLabelHeight = Math.max(22, fontSize + 8);
  const minPointsHeight = Math.max(36, fontSize * 2 + 10);
  const minLabelBarW = 58;
  const hitPad = narrow ? Math.min(3, gap / 2) : 4;
  const axisY = narrow ? height - subFont - 8 : height - 26;
  const dateY = narrow ? height - 4 : height - 8;

  const bars = student.days
    .map((day, index) => {
      const x = pad.left + index * (barW + gap);
      let y = pad.top + innerH;
      const dividers = [];
      const labels = [];
      const segments = day.segments
        .map((segment, segmentIndex) => {
          const segH = Math.max(4, (segment.value / maxTotal) * innerH);
          y -= segH;
          if (segmentIndex < day.segments.length - 1) {
            dividers.push(
              `<rect class="chw-seg-divider" x="${x.toFixed(2)}" y="${(y - 0.75).toFixed(2)}" width="${barW.toFixed(2)}" height="1.5"></rect>`
            );
          }
          if (segH >= minLabelHeight && barW >= minLabelBarW) {
            const ink = contrastInk(segment.color);
            const maxChars = Math.max(4, Math.floor((barW - 10) / (fontSize * 0.56)));
            const name = truncateLabel(segment.name, maxChars);
            const points = Number(segment.points) > 0 ? `${segment.points} pts` : "";
            const nameY = points && segH >= minPointsHeight ? y + segH / 2 - fontSize * 0.25 : y + segH / 2 + fontSize * 0.35;
            labels.push(
              `<text class="chw-seg-label" x="${(x + barW / 2).toFixed(2)}" y="${nameY.toFixed(2)}" text-anchor="middle" fill="${ink}">${escapeHtml(name)}</text>`
            );
            if (points && segH >= minPointsHeight) {
              labels.push(
                `<text class="chw-seg-label" x="${(x + barW / 2).toFixed(2)}" y="${(y + segH / 2 + fontSize).toFixed(2)}" text-anchor="middle" fill="${ink}">${escapeHtml(points)}</text>`
              );
            }
          }
          return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${segH.toFixed(2)}" rx="2" fill="${segment.color}"></rect>`;
        })
        .join("");
      const baseline = day.segments.length
        ? ""
        : `<rect x="${x.toFixed(2)}" y="${(pad.top + innerH - 2).toFixed(2)}" width="${barW.toFixed(2)}" height="2" rx="1" class="chw-bar-base"></rect>`;
      const totalLabel = day.segments.length
        ? renderDayTotal(day, x + barW / 2, Math.max(overlayTotalFont + 2, y - 6 - (overlayTotalMode === "stacked" ? overlayTotalFont * 0.6 : 0)), overlayTotalMode, y, overlayTotalFont)
        : "";
      const selected = day.key === selectedDayKey;
      const dayName = `${day.label} ${day.shortDate}, ${formatDayTotal(day.pointsTotal)} points`;
      const axisText = singleWeekday ? day.label.slice(0, 1) : compactDayLabel ? day.label : day.isToday ? "Today" : day.label;
      const dateText = shortDateOnly ? String(day.date.getDate()) : day.shortDate;
      return `
        <g class="chw-day-hit${selected ? " is-selected" : ""}" data-day-key="${escapeHtml(day.key)}" role="button" tabindex="0" aria-pressed="${selected ? "true" : "false"}" aria-label="${escapeHtml(dayName)}">
          <rect class="chw-day-outline" x="${(x - hitPad).toFixed(2)}" y="${pad.top - 8}" width="${(barW + hitPad * 2).toFixed(2)}" height="${innerH + 16}" rx="6" fill="transparent"></rect>
          ${baseline}
          ${segments}
          ${dividers.join("")}
          ${labels.join("")}
          ${totalLabel}
          <text x="${(x + barW / 2).toFixed(2)}" y="${axisY.toFixed(2)}" text-anchor="middle" class="chw-axis${day.isToday ? " is-today" : ""}">${escapeHtml(axisText)}</text>
          <text x="${(x + barW / 2).toFixed(2)}" y="${dateY.toFixed(2)}" text-anchor="middle" class="chw-axis-sub">${escapeHtml(dateText)}</text>
        </g>`;
    })
    .join("");

  const legend = student.legend
    .map(
      (item) => `
        <span class="chw-legend-item">
          <span class="chw-swatch" style="background:${item.color}"></span>
          <span>${escapeHtml(item.name)}</span>
        </span>`
    )
    .join("");

  const svgStyle = `--chw-overlay-font:${fontSize}px;--chw-overlay-axis-font:${axisFont}px;--chw-overlay-sub-font:${subFont}px;--chw-overlay-total-font:${overlayTotalFont}px`;
  return `
    <svg class="chw-overlay-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" style="${svgStyle}" role="img" aria-label="Enlarged homework chart for ${escapeHtml(student.fullName)}">
      ${bars}
    </svg>
    <div class="chw-legend">${legend}</div>`;
}

function renderOverlay(model, student, options) {
  const day = student.days.find((item) => item.key === options.dayKey) || null;
  const dayRows = day
    ? day.assignments
        .map((assignment) =>
          options.groupBy === "day"
            ? renderDayAssignment(assignment, model.today, options.expandedId, "overlay")
            : renderAssignment(assignment, model.today, options.expandedId)
        )
        .join("")
    : `<p class="chw-empty">Tap a bar to see that day's assignments.</p>`;
  const dayTitle = day
    ? `${day.label} · ${day.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${formatDayTotal(day.pointsTotal)} pts`
    : "Day details";
  const many = model.students.length > 1;
  const weekModel = options.model || model;
  return `
    <div class="chw-overlay${options.openClass ? " is-open" : ""}">
      <div class="chw-backdrop" data-overlay-close="backdrop"></div>
      <div class="chw-dialog" role="dialog" aria-modal="true" aria-labelledby="chw-overlay-title" tabindex="-1">
        <div class="chw-dialog-bar">
          ${many ? `<button class="chw-icon-btn" type="button" data-overlay-step="-1" aria-label="Previous student">‹</button>` : ""}
          <h2 id="chw-overlay-title">${escapeHtml(student.fullName)}</h2>
          ${many ? `<button class="chw-icon-btn" type="button" data-overlay-step="1" aria-label="Next student">›</button>` : ""}
          <button class="chw-icon-btn" type="button" data-overlay-close="button" aria-label="Close enlarged chart">×</button>
        </div>
        ${renderWeekNav(weekModel, "overlay")}
        <div class="chw-dialog-body">
          <div class="chw-dialog-chart">${renderOverlayChart(student, options.dayKey, options.chartSize)}</div>
          <div class="chw-dialog-day">
            <h3>${escapeHtml(dayTitle)}</h3>
            ${day && !day.assignments.length ? `<p class="chw-empty">No assignments due this day.</p>` : dayRows}
          </div>
        </div>
      </div>
    </div>`;
}

class CanvasHomeworkCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    ensureFontLoaded();
    this._config = null;
    this._hass = null;
    this._expandedId = null;
    this._selectedStudentId = null;
    this._overlayStudentId = null;
    this._overlayDayKey = null;
    this._overlayExpandedId = null;
    this._overlayShown = false;
    this._overlayAnimateIn = false;
    this._idleTimer = null;
    this._closeTimer = null;
    this._swipeStartX = null;
    this._signature = "";
    this._layout = "landscape";
    this._weekOffset = 0;
    this._weekIdleTimer = null;
    this._onWindowKey = (event) => this._onOverlayKey(event);
    this._onResize = () => {
      if (this._overlayStudentId) this._refreshOverlayChart();
      this._scheduleViewportFit();
      if (this._lastFitViewport === undefined || this._fitViewport() === this._lastFitViewport) {
        this._fitCharts();
      }
    };
    this._onOrientationChange = () => {
      if (this._overlayStudentId) {
        requestAnimationFrame(() => requestAnimationFrame(() => this._refreshOverlayChart()));
      }
    };
    this.shadowRoot.addEventListener("click", (event) => this._onClick(event));
    this.shadowRoot.addEventListener("keydown", (event) => this._onKeydown(event));
    this.shadowRoot.addEventListener("pointerdown", (event) => this._onOverlayPointer(event));
  }

  connectedCallback() {
    // HA may flag preview cards after they are attached; re-check once connected.
    this.toggleAttribute("data-picker-preview", isPickerPreview(this));
    window.addEventListener("keydown", this._onWindowKey);
    window.addEventListener("resize", this._onResize);
    window.addEventListener("orientationchange", this._onOrientationChange);
    // The card may have been configured before it was placed in the dashboard.
    this._applyViewportHeight();
    this._scheduleViewportFit();
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this._onWindowKey);
    window.removeEventListener("resize", this._onResize);
    window.removeEventListener("orientationchange", this._onOrientationChange);
    this._unlockBodyScroll();
    if (this._viewportFitTimer) {
      window.clearTimeout(this._viewportFitTimer);
      this._viewportFitTimer = null;
    }
    this._clearWeekIdle();
    this._clearIdle();
    this._clearCloseTimer();
  }

  _clearCloseTimer() {
    if (this._closeTimer) {
      window.clearTimeout(this._closeTimer);
      this._closeTimer = null;
    }
  }

  _idleMs() {
    const seconds = Number(this._config?.overlay_idle_seconds ?? 60);
    return (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
  }

  _clearIdle() {
    if (this._idleTimer) {
      window.clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
  }

  _bumpIdle() {
    this._clearIdle();
    if (!this._overlayStudentId) return;
    this._idleTimer = window.setTimeout(() => this.closeOverlay(), this._idleMs());
  }

  _clearWeekIdle() {
    if (this._weekIdleTimer) {
      window.clearTimeout(this._weekIdleTimer);
      this._weekIdleTimer = null;
    }
  }

  _bumpWeekIdle() {
    // Kiosk friendly: after 2 minutes without interaction, go back to the current week.
    this._clearWeekIdle();
    if (!this._weekOffset) return;
    this._weekIdleTimer = window.setTimeout(() => this.setWeek(0), 120000);
  }

  setWeek(offset) {
    const next = Math.max(0, Number(offset) || 0);
    this._weekOffset = next;
    this._expandedId = null;
    this._overlayDayKey = null;
    this._overlayExpandedId = null;
    this._signature = "";
    this._render();
    this._bumpWeekIdle();
    if (this._overlayStudentId) this._bumpIdle();
  }

  _overlayStudent(model) {
    return model.students.find((student) => String(student.id) === String(this._overlayStudentId)) || null;
  }

  _lockBodyScroll() {
    if (this._bodyScrollLocked) return;
    this._bodyScrollLocked = true;
    this._prevBodyOverflow = document.body?.style?.overflow ?? "";
    this._prevHtmlOverflow = document.documentElement?.style?.overflow ?? "";
    if (document.body?.style) document.body.style.overflow = "hidden";
    if (document.documentElement?.style) document.documentElement.style.overflow = "hidden";
  }

  _unlockBodyScroll() {
    if (!this._bodyScrollLocked) return;
    this._bodyScrollLocked = false;
    if (document.body?.style) document.body.style.overflow = this._prevBodyOverflow || "";
    if (document.documentElement?.style) document.documentElement.style.overflow = this._prevHtmlOverflow || "";
  }

  openOverlay(studentId, dayKey = null) {
    this._clearCloseTimer();
    this._overlayStudentId = studentId == null ? null : String(studentId);
    this._overlayDayKey = dayKey;
    this._overlayExpandedId = null;
    this._overlayShown = false;
    this._overlayAnimateIn = true;
    this._overlayChartSizeHint = undefined;
    if (this._overlayStudentId) this._lockBodyScroll();
    this._signature = "";
    this._render();
    this._bumpIdle();
  }

  selectOverlayDay(requestedDayKey) {
    let key = requestedDayKey;
    if (key === "today" && this._hass && this._config) {
      const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
      const todayKey = dayKey(model.today);
      key = model.students[0]?.days?.some((day) => day.key === todayKey) ? todayKey : model.students[0]?.days?.[0]?.key || key;
    }
    this._overlayDayKey = key;
    this._overlayExpandedId = null;
    this._signature = "";
    this._render();
    const dayPanel = this.shadowRoot.querySelector(".chw-dialog-day");
    if (dayPanel) {
      if (typeof dayPanel.scrollTo === "function") dayPanel.scrollTo({ top: 0, behavior: "smooth" });
      else dayPanel.scrollTop = 0;
    }
    this._bumpIdle();
  }

  closeOverlay() {
    if (!this._overlayStudentId) return;
    this._clearIdle();
    const overlay = this.shadowRoot.querySelector(".chw-overlay");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!overlay || reduce) {
      this._finishCloseOverlay();
      return;
    }
    overlay.classList.remove("is-open");
    this._clearCloseTimer();
    this._closeTimer = window.setTimeout(() => this._finishCloseOverlay(), 180);
  }

  _finishCloseOverlay() {
    this._overlayStudentId = null;
    this._overlayDayKey = null;
    this._overlayExpandedId = null;
    this._overlayShown = false;
    this._overlayAnimateIn = false;
    this._overlayChartSizeHint = undefined;
    this._closeTimer = null;
    this._unlockBodyScroll();
    this._signature = "";
    this._render();
  }

  _stepOverlayStudent(step) {
    if (!this._hass || !this._config || !this._overlayStudentId) return;
    const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
    if (model.students.length < 2) return;
    const index = model.students.findIndex((student) => String(student.id) === String(this._overlayStudentId));
    const next = model.students[(index + step + model.students.length) % model.students.length];
    this._overlayStudentId = String(next.id);
    this._overlayDayKey = null;
    this._overlayExpandedId = null;
    this._selectedStudentId = this._overlayStudentId;
    this._storeStudent(this._overlayStudentId);
    this._signature = "";
    this._render();
    this._bumpIdle();
  }

  _focusables() {
    const dialog = this.shadowRoot.querySelector(".chw-dialog");
    if (!dialog) return [];
    return [...dialog.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(
      (node) => !node.hasAttribute("disabled")
    );
  }

  _trapFocus(event) {
    if (event.key !== "Tab" || !this._overlayStudentId) return;
    const items = this._focusables();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = this.shadowRoot.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  _onOverlayKey(event) {
    if (!this._overlayStudentId) return;
    if (event.key === "Escape") {
      event.preventDefault();
      this.closeOverlay();
      return;
    }
    this._trapFocus(event);
    if (event.key === "Enter" || event.key === " ") {
      const dayTarget = event.target.closest?.("[data-day-key]");
      if (dayTarget) {
        event.preventDefault();
        this.selectOverlayDay(dayTarget.getAttribute("data-day-key"));
        return;
      }
    }
    this._bumpIdle();
  }

  _onOverlayPointer(event) {
    if (!this._overlayStudentId) return;
    this._bumpIdle();
    if (event.target.closest(".chw-dialog")) this._swipeStartX = event.clientX;
  }

  _selectionEnabled(studentCount) {
    if (studentCount <= 1) return false;
    if (this._config?.student_select === true) return true;
    if (this._config?.student_select === false) return false;
    return this._layout === "portrait";
  }

  _storageKey() {
    return `canvas-homework-student:${this._layout}`;
  }

  _readStoredStudent() {
    try {
      return sessionStorage.getItem(this._storageKey());
    } catch {
      return null;
    }
  }

  _storeStudent(studentId) {
    try {
      sessionStorage.setItem(this._storageKey(), String(studentId));
    } catch {
      // Preview or privacy mode may block storage.
    }
  }

  _resolveSelectedStudent(students) {
    if (!students.length) return null;
    const stored = this._selectedStudentId || this._readStoredStudent();
    const configured = this._config?.default_student;
    const match = (value) =>
      students.find(
        (student) =>
          String(student.id) === String(value) ||
          student.fullName.toLowerCase() === String(value).toLowerCase() ||
          student.name.toLowerCase() === String(value).toLowerCase()
      );
    const chosen = (stored && match(stored)) || (configured && match(configured)) || students[0];
    this._selectedStudentId = chosen.id;
    return chosen;
  }

  selectStudent(studentId) {
    this._selectedStudentId = studentId == null ? null : String(studentId);
    if (this._selectedStudentId) this._storeStudent(this._selectedStudentId);
    this._expandedId = null;
    this._signature = "";
    this._render();
  }

  /**
   * Size the week charts to the space the card actually has.
   *  - Portrait kiosk: charts get a generous share of the tall screen, and grow into
   *    whatever the (short) assignment list leaves unused.
   *  - Landscape kiosk with one student: the chart is capped so several list rows stay visible.
   * Measures once, stores the pixel size, and re-renders only when it changed.
   */
  _fitCharts() {
    if (this._fittingCharts) return;
    this._fittingCharts = true;
    try {
      this._fitChartsNow();
    } finally {
      this._fittingCharts = false;
    }
  }

  _fitChartsNow() {
    const svgs = [...this.shadowRoot.querySelectorAll("svg.chw-chart")];
    if (!svgs.length) return;
    const shell = this.shadowRoot.querySelector(".chw-shell");
    if (!shell) return;
    const count = svgs.length;
    const fit = shell.classList.contains("fit-viewport");
    const portrait = this._layout === "portrait";
    const rects = svgs.map((svg) => svg.getBoundingClientRect());
    const w = Math.round(Math.min(...rects.map((r) => r.width)));
    if (!(w > 60)) return;
    const curH = rects[0].height;
    const shellH = shell.clientHeight;
    let h;
    let font;
    if (portrait) {
      font = count >= 3 ? 22 : count === 2 ? 27 : 30;
      // Base: noticeably taller than the old fixed charts, scaled to the column width.
      const ratio = count >= 3 ? 1.05 : count === 2 ? 0.72 : 0.42;
      h = w * ratio;
      const charts = shell.querySelector(".chw-charts");
      if (this._isNarrowViewport() && !fit) {
        // On phone-width screens the card scrolls naturally; don't squash charts
        // under the kiosk 40% cap (which can leave negative plot height once card
        // header + wrapped legend are subtracted). Keep a readable 145-185px chart.
        const minH = count >= 3 ? 148 : 164;
        const maxH = count >= 3 ? 180 : 200;
        h = Math.max(minH, Math.min(maxH, h));
        font = Math.max(12, Math.min(font, Math.round(w / 11)));
      } else if (charts) {
        const cards = [...charts.children];
        const cardRects = cards.map((card) => card.getBoundingClientRect());
        const stacked =
          cardRects.length > 1 && cardRects[1].top >= cardRects[0].bottom - 2;
        const sectionH = charts.getBoundingClientRect().height;
        const svgPart = stacked
          ? rects.reduce((sum, rect) => sum + rect.height, 0)
          : Math.max(...rects.map((rect) => rect.height));
        const chrome = Math.max(0, sectionH - svgPart);
        const shellRect = shell.getBoundingClientRect();
        let sectionCap;
        if (fit && shellH > 200) {
          // Kiosk: the card fills the screen, so 40% of the card is 40% of the viewport.
          sectionCap = shellH * 0.4;
        } else {
          // Normal flow: the card grows with its content. Solve for a chart
          // section that is 40% of the card once the charts have that height:
          // section = 0.4 * (other + section)  =>  section = (2/3) * other.
          const other = Math.max(0, shellRect.height - sectionH);
          sectionCap = (2 / 3) * other;
          const viewport = window.innerHeight || shellRect.height;
          if (viewport > 200) sectionCap = Math.min(sectionCap, viewport * 0.4);
        }
        const svgBudget = sectionCap - chrome;
        const perChart = stacked ? svgBudget / count : svgBudget;
        // Keep a readable floor, but never let the floor break the 40% cap
        // unless even the floor would still fit.
        const floor = stacked ? 72 : 120;
        h = Math.min(h, perChart);
        if (perChart >= floor) h = Math.max(h, Math.min(floor, perChart));
        h = Math.min(h, Math.max(48, perChart));
        if (h < 150) font = Math.max(14, Math.round(font * Math.max(0.7, h / 150)));
      }
    } else {
      font = count === 1 ? 28 : count === 2 ? 24 : 21;
      h = curH;
      if (fit && count === 1 && shellH > 300) {
        const rows = [...this.shadowRoot.querySelectorAll(".chw-row")];
        const rowH = rows.length ? rows[0].getBoundingClientRect().height : 48;
        const reserve = rowH * 4.5 + 150;
        const card = svgs[0].closest(".chw-chart-card");
        const chrome = card ? card.getBoundingClientRect().height - curH : 120;
        const chartsTop = svgs[0].closest(".chw-charts").getBoundingClientRect().top - shell.getBoundingClientRect().top;
        const cap = shellH - chartsTop - chrome - reserve;
        h = Math.max(Math.min(curH, 240), Math.min(curH, cap));
      }
    }
    const next = { w, h: Math.round(h), font: Math.round(font) };
    const prev = this._chartPx;
    if (prev && Math.abs(prev.w - next.w) < 3 && Math.abs(prev.h - next.h) < 3 && prev.font === next.font) return;
    this._chartPx = next;
    this._signature = "";
    this._render();
  }

  _isNarrowViewport() {
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!(vw > 0)) return false;
    if (vw < 600) return true;
    // Short landscape screens (such as a phone held sideways) also lack the
    // vertical room to pin the card to one screen.
    if (vh > 0 && vh < 600 && vw > vh && vw < 1000) return true;
    return false;
  }

  _fitViewport() {
    if (this._config?.fit_viewport === false) return false;
    if (this._isNarrowViewport() && !this._hasViewportHeightOverride()) return false;
    if (this._config?.fit_viewport === true) return true;
    return this._layout === "portrait";
  }

  /**
   * Pixels kept free under a card that fills the screen, so a small button
   * (one Sections row of 56px plus the 8px gap) placed below it stays on screen.
   */
  _bottomSpace() {
    const raw = this._config?.bottom_space;
    if (raw === undefined || raw === null || raw === "") return 64;
    const value = typeof raw === "string" ? Number(raw.replace(/px$/i, "").trim()) : Number(raw);
    if (!Number.isFinite(value) || value < 0) return 64;
    return value;
  }

  _hasViewportHeightOverride() {
    const value = this._config?.viewport_height;
    return (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && !!value.trim());
  }

  /**
   * Distance from the top of the page (or the dashboard's scroll area) to the
   * card, independent of the current scroll position. Includes the Home
   * Assistant toolbar and any padding above the card.
   */
  _documentTop() {
    let top = this.getBoundingClientRect().top;
    let node = this;
    for (let guard = 0; node && guard < 200; guard += 1) {
      const root = node.getRootNode();
      const parent = node.parentNode;
      if (parent && parent !== root) {
        if (parent instanceof Element && parent !== document.documentElement && parent !== document.body) {
          top += parent.scrollTop || 0;
        }
        node = parent;
      } else if (root instanceof ShadowRoot) {
        node = root.host;
      } else {
        break;
      }
    }
    top += window.scrollY || document.documentElement.scrollTop || 0;
    return top;
  }

  /**
   * Space the dashboard keeps under the card itself: bottom padding and borders
   * of the wrappers around it (for example the Sections view padding), plus the
   * card's own bottom margin. Without this the page would scroll by that much.
   */
  _trailingSpace() {
    let extra = 0;
    const add = (value) => {
      const n = parseFloat(value);
      if (Number.isFinite(n) && n > 0) extra += n;
    };
    add(getComputedStyle(this).marginBottom);
    let node = this;
    for (let guard = 0; node && guard < 200; guard += 1) {
      const root = node.getRootNode();
      const parent = node.parentNode;
      let next = null;
      if (parent && parent !== root) next = parent;
      else if (root instanceof ShadowRoot) next = root.host;
      if (!next || next === document.body || next === document.documentElement) break;
      if (next instanceof Element) {
        const style = getComputedStyle(next);
        add(style.paddingBottom);
        add(style.borderBottomWidth);
        add(style.marginBottom);
      }
      node = next;
    }
    return Math.min(extra, 200);
  }

  /**
   * Height for a card that fills the screen: from the card's own top down to
   * the bottom of the viewport, minus the bottom reserve and the dashboard's
   * space under the card. 100dvh alone ignored the toolbar and the card's
   * offset, so the card ran past the bottom edge.
   */
  _fittedViewportHeight() {
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!(viewport > 0) || !this.isConnected) return null;
    const top = Math.max(0, this._documentTop());
    const available = viewport - top - this._bottomSpace() - this._trailingSpace();
    const minimum = Math.min(360, viewport);
    return Math.round(Math.max(minimum, Math.min(available, viewport)));
  }

  _scheduleViewportFit() {
    if (this._viewportFitTimer) window.clearTimeout(this._viewportFitTimer);
    this._viewportFitTimer = window.setTimeout(() => {
      this._viewportFitTimer = null;
      if (!this.isConnected) return;
      const nextFit = this._fitViewport();
      if (this._lastFitViewport !== undefined && nextFit !== this._lastFitViewport) {
        this._chartPx = null;
        this._signature = "";
        this._render();
        return;
      }
      if (this._applyViewportHeight()) this._fitCharts();
    }, 120);
  }

  /**
   * Set the host min-height for fill-the-screen mode. Uses min-height rather
   * than a hard height/max-height so content can never clip or spill past the
   * card's outer box. Writes styles only (never re-renders) and only when the
   * value changed, so it cannot loop. Returns true when the height changed.
   */
  _applyViewportHeight() {
    if (!this._config || !this.shadowRoot) return false;
    let height = "";
    if (this._fitViewport() && !this.hasAttribute("data-picker-preview")) {
      if (this._hasViewportHeightOverride()) {
        height = this._viewportHeight();
      } else {
        const px = this._fittedViewportHeight();
        height = px == null ? `calc(100dvh - ${this._bottomSpace()}px)` : `${px}px`;
      }
    }
    const current = this.style.getPropertyValue("--chw-host-height");
    if (height) {
      if (current === height && this.style.minHeight === height && !this.style.height && !this.style.maxHeight) return false;
      this.style.setProperty("--chw-host-height", height);
      this.style.minHeight = height;
      this.style.height = "";
      this.style.maxHeight = "";
      return current !== height;
    }
    if (!current && !this.style.minHeight && !this.style.height && !this.style.maxHeight) return false;
    this.style.removeProperty("--chw-host-height");
    this.style.minHeight = "";
    this.style.height = "";
    this.style.maxHeight = "";
    return !!current;
  }

  _viewportHeight() {
    const value = this._config?.viewport_height;
    if (typeof value === "number" && Number.isFinite(value)) return `${value}px`;
    if (typeof value === "string" && value.trim()) return value.trim();
    return "100dvh";
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid card configuration");
    }
    this._config = {
      title: "Canvas Homework",
      overdue_cutoff_days: 5,
      course_sort_order: "due_date",
      ...config,
    };
    this._signature = "";
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return this._layout === "portrait" ? 12 : 8;
  }

  getGridOptions() {
    // "auto" lets a Sections view size the cell to the card. A fixed row count
    // pins the cell (portrait: 12 rows, about 760px) while the card itself is a
    // full screen tall, so the next card was drawn on top of this one.
    if (this._layout === "portrait") {
      return { columns: 12, rows: "auto", min_columns: 6, min_rows: 8 };
    }
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 6 };
  }

  static getStubConfig() {
    return {
      title: "Canvas Homework",
      overdue_cutoff_days: 5,
      course_sort_order: "due_date",
      entities: [
        { entity: DEFAULT_ENTITIES.students },
        { entity: DEFAULT_ENTITIES.courses },
        { entity: DEFAULT_ENTITIES.assignments },
        { entity: DEFAULT_ENTITIES.submissions },
      ],
    };
  }

  static getConfigElement() {
    return document.createElement("canvas-homework-card-editor");
  }

  _now() {
    if (this._hass?.canvasPreviewNow) return new Date(this._hass.canvasPreviewNow);
    if (window.__CANVAS_HOMEWORK_NOW) return new Date(window.__CANVAS_HOMEWORK_NOW);
    return new Date();
  }

  _onClick(event) {
    const weekStep = event.target.closest("[data-week-step]");
    if (weekStep) {
      event.preventDefault();
      event.stopPropagation();
      if (!weekStep.disabled) this.setWeek(this._weekOffset + Number(weekStep.getAttribute("data-week-step")));
      return;
    }
    if (event.target.closest("[data-week-reset]")) {
      event.preventDefault();
      event.stopPropagation();
      this.setWeek(0);
      return;
    }
    const weekJump = event.target.closest("[data-week-jump]");
    if (weekJump) {
      event.preventDefault();
      event.stopPropagation();
      this.setWeek(Number(weekJump.getAttribute("data-week-jump")));
      return;
    }
    if (this._weekOffset) this._bumpWeekIdle();
    const expandButton = event.target.closest("[data-expand-student]");
    if (expandButton) {
      event.preventDefault();
      event.stopPropagation();
      this.openOverlay(expandButton.getAttribute("data-expand-student"));
      return;
    }
    if (this._overlayStudentId) {
      if (event.target.closest("[data-overlay-close]")) {
        this.closeOverlay();
        return;
      }
      const stepButton = event.target.closest("[data-overlay-step]");
      if (stepButton) {
        this._stepOverlayStudent(Number(stepButton.getAttribute("data-overlay-step")));
        return;
      }
      const dayTarget = event.target.closest("[data-day-key]");
      if (dayTarget) {
        this.selectOverlayDay(dayTarget.getAttribute("data-day-key"));
        return;
      }
      const overlayAssignment = event.target.closest("[data-assignment-id]");
      if (overlayAssignment) {
        const id = overlayAssignment.getAttribute("data-assignment-id");
        this._overlayExpandedId = String(this._overlayExpandedId) === String(id) ? null : id;
        this._toggleAssignmentInPlace(overlayAssignment, true);
        this._bumpIdle();
      }
      return;
    }
    const studentTarget = event.target.closest("[data-student-id]");
    if (studentTarget && !event.target.closest("[data-assignment-id]")) {
      this.selectStudent(studentTarget.getAttribute("data-student-id"));
      return;
    }
    const button = event.target.closest("[data-assignment-id]");
    if (!button) return;
    const id = button.getAttribute("data-assignment-id");
    this._expandedId = String(this._expandedId) === String(id) ? null : id;
    this._toggleAssignmentInPlace(button, false);
  }

  _onKeydown(event) {
    if (this._overlayStudentId) {
      this._onOverlayKey(event);
      return;
    }
    if (event.target.closest("[data-expand-student]")) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const studentTarget = event.target.closest("[data-student-id]");
    if (!studentTarget) return;
    event.preventDefault();
    this.selectStudent(studentTarget.getAttribute("data-student-id"));
  }

  expandAssignment(assignmentId) {
    this._expandedId = assignmentId == null ? null : String(assignmentId);
    const button = assignmentId == null
      ? null
      : [...this.shadowRoot.querySelectorAll(".chw-lists [data-assignment-id], .chw-list-scroll [data-assignment-id]")].find(
          (node) => String(node.getAttribute("data-assignment-id")) === String(assignmentId)
        );
    if (button || assignmentId == null) {
      this._toggleAssignmentInPlace(button, false);
      return;
    }
    this._signature = "";
    this._render();
  }

  /**
   * Open or close one assignment's details without rebuilding the card.
   * Replacing the shadow root destroys the tapped button; when that focused
   * element disappears, browsers (and Home Assistant's scroll container) can
   * jump the dashboard back to the top. Toggling the row in place keeps the
   * button, the focus, and the scroll position.
   */
  _toggleAssignmentInPlace(button, overlay) {
    const expandedId = overlay ? this._overlayExpandedId : this._expandedId;
    const scope = overlay
      ? this.shadowRoot.querySelector(".chw-overlay")
      : this.shadowRoot.querySelector(".chw-lists, .chw-list-scroll") || this.shadowRoot;
    if (!scope || !this._hass || !this._config) {
      this._signature = "";
      this._render();
      return;
    }
    const saved = this._captureScroll();
    const rows = [...scope.querySelectorAll(".chw-row")].filter((row) =>
      overlay ? true : !row.closest(".chw-overlay")
    );
    for (const row of rows) {
      if (!row.classList.contains("is-open")) continue;
      row.classList.remove("is-open");
      row.querySelector(":scope > .chw-detail")?.remove();
      row.querySelector(".chw-row-btn")?.setAttribute("aria-expanded", "false");
    }
    if (expandedId != null) {
      const target = rows
        .map((row) => row.querySelector(".chw-row-btn"))
        .find((node) => {
          if (!node) return false;
          const bid = String(node.getAttribute("data-assignment-id"));
          const wanted = String(expandedId);
          return bid === wanted || bid.endsWith(":" + wanted);
        });
      const found = target ? this._findAssignment(target.getAttribute("data-assignment-id")) : null;
      if (!target || !found) {
        this._signature = "";
        this._render();
        this._restoreScroll(saved);
        return;
      }
      const row = target.closest(".chw-row");
      row.classList.add("is-open");
      target.setAttribute("aria-expanded", "true");
      row.insertAdjacentHTML("beforeend", renderAssignmentDetail(found));
    }
    this._rememberSignature();
    const focusTarget = button && button.isConnected ? button : null;
    if (focusTarget && this.shadowRoot.activeElement !== focusTarget) {
      focusTarget.focus({ preventScroll: true });
    }
    this._restoreScroll(saved);
    requestAnimationFrame(() => this._restoreScroll(saved));
  }

  _findAssignment(id) {
    const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
    const wanted = String(id);
    const pools = [];
    for (const student of model.students) {
      for (const course of student.courses || []) pools.push(...(course.assignments || []));
      for (const day of student.days || []) pools.push(...(day.assignments || []));
    }
    return pools.find((assignment) => isExpanded(assignment, wanted)) || null;
  }

  _rememberSignature() {
    if (!this._hass || !this._config) return;
    const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
    const selectionEnabled = this._selectionEnabled(model.students.length);
    const selectedStudent = selectionEnabled ? this._resolveSelectedStudent(model.students) : null;
    this._signature = this._viewSignature(model, selectedStudent, selectionEnabled, this._fitViewport());
  }

  _viewSignature(model, selectedStudent, selectionEnabled, fitViewport) {
    return JSON.stringify({
      title: this._config.title,
      expanded: this._expandedId,
      selected: selectedStudent?.id || null,
      selectionEnabled,
      fitViewport,
      bottomSpace: fitViewport ? this._bottomSpace() : null,
      overlay: this._overlayStudentId,
      overlayDay: this._overlayDayKey,
      overlayExpanded: this._overlayExpandedId,
      viewport: this._config.viewport_height || null,
      week: model.weekOffset,
      chartPx: this._chartPx || null,
      students: model.students.map((student) => ({
        id: student.id,
        days: student.days.map((day) => day.segments.map((segment) => segment.id)),
        courses: student.courses.map((course) => course.assignments.map((assignment) => assignment.id)),
      })),
      stamp: model.students.map((student) => student.assignmentCount),
    });
  }

  _scrollParents() {
    const nodes = [];
    const seen = new Set();
    const add = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      nodes.push(node);
    };
    add(window);
    add(document.scrollingElement);
    add(document.documentElement);
    add(document.body);
    let node = this;
    while (node) {
      if (node instanceof Element || node === window) add(node);
      if (node.parentNode) {
        node = node.parentNode;
        continue;
      }
      const root = node.getRootNode?.();
      if (root && root.host) {
        node = root.host;
        continue;
      }
      break;
    }
    for (const sel of [".chw-list-scroll", ".chw-dialog-day", ".chw-dialog-chart", ".chw-lists"]) {
      for (const el of this.shadowRoot.querySelectorAll(sel)) add(el);
    }
    return nodes;
  }

  _captureScroll() {
    return this._scrollParents().map((node) => {
      if (node === window) return { node, top: window.scrollY, left: window.scrollX, window: true };
      return { node, top: node.scrollTop || 0, left: node.scrollLeft || 0, window: false };
    });
  }

  _restoreScroll(saved) {
    if (!saved) return;
    for (const item of saved) {
      if (item.window) {
        if (window.scrollY !== item.top || window.scrollX !== item.left) {
          window.scrollTo({ top: item.top, left: item.left, behavior: "instant" });
        }
        continue;
      }
      if (!item.node || !item.node.isConnected) continue;
      if (item.node.scrollTop !== item.top) item.node.scrollTop = item.top;
      if (item.node.scrollLeft !== item.left) item.node.scrollLeft = item.left;
    }
  }

  _render() {
    if (!this._config || !this.shadowRoot) return;
    this.toggleAttribute("data-picker-preview", isPickerPreview(this));
    if (!this._hass) {
      this.shadowRoot.innerHTML = `<style>${cardStyles(this._layout)}</style><div class="chw-shell"><p class="chw-empty">Waiting for Home Assistant…</p></div>`;
      return;
    }

    const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
    if (model.weekOffset !== this._weekOffset) this._weekOffset = model.weekOffset;
    const selectionEnabled = this._selectionEnabled(model.students.length);
    const selectedStudent = selectionEnabled ? this._resolveSelectedStudent(model.students) : null;
    const fitViewport = this._fitViewport();
    const signature = this._viewSignature(model, selectedStudent, selectionEnabled, fitViewport);
    if (signature === this._signature && this.shadowRoot.childElementCount) return;
    const previousScroll = this.shadowRoot.querySelector(".chw-list-scroll")?.scrollTop || 0;
    const pageScroll = this._captureScroll();
    this._signature = signature;
    this._lastFitViewport = fitViewport;

    this._applyViewportHeight();

    const title = this._config.title;
    const dateLabel = model.today.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const count = Math.max(1, model.students.length);
    const compactCharts = this._layout === "portrait" && model.students.length >= 3;
    const spaciousCharts = model.students.length <= 2;
    const listStudents = selectionEnabled && selectedStudent ? [selectedStudent] : model.students;
    const body = model.students.length
      ? `
        ${renderWeekNav(model)}
        <div class="chw-charts">${model.students
          .map((student) =>
            renderChart(student, this._layout, {
              compact: compactCharts,
              spacious: spaciousCharts,
              selectable: selectionEnabled,
              futureWeek: model.weekOffset > 0,
              px: this._chartPx || null,
              selected: selectionEnabled && selectedStudent && String(student.id) === String(selectedStudent.id),
            })
          )
          .join("")}</div>
        ${selectionEnabled ? renderStudentTabs(model.students, selectedStudent.id, model.weekOffset > 0) : ""}
        <div class="${fitViewport ? "chw-list-scroll" : "chw-lists"}">${
          fitViewport
            ? `<div class="chw-lists">${listStudents
                .map((student) => renderStudentList(student, model.today, this._expandedId, model, groupByFrom(this._config)))
                .join("")}</div>`
            : listStudents.map((student) => renderStudentList(student, model.today, this._expandedId, model, groupByFrom(this._config))).join("")
        }</div>`
      : `<p class="chw-empty">No Canvas students found. Check the integration sensors.</p>`;

    const overlayStudent = this._overlayStudent(model);
    const overlayHtml = overlayStudent
      ? renderOverlay(model, overlayStudent, {
          dayKey: this._overlayDayKey,
          expandedId: this._overlayExpandedId,
          openClass: this._overlayShown && !this._overlayAnimateIn,
          chartSize: this._overlayChartSizeHint || undefined,
          model,
          groupBy: groupByFrom(this._config),
        })
      : "";

    this.shadowRoot.innerHTML = `
      <style>${cardStyles(this._layout)}</style>
      <ha-card>
        <div class="chw-shell layout-${this._layout}${fitViewport ? " fit-viewport" : ""} students-${count}" style="--chw-students:${count}">
          ${
            title
              ? `<div class="chw-title"><h2>${escapeHtml(title)}</h2><span>${escapeHtml(dateLabel)}</span></div>`
              : ""
          }
          ${body}
        </div>
      </ha-card>
      ${overlayHtml}`;
    const scroll = this.shadowRoot.querySelector(".chw-list-scroll");
    if (scroll) scroll.scrollTop = previousScroll;
    this._restoreScroll(pageScroll);
    requestAnimationFrame(() => this._restoreScroll(pageScroll));
    this._fitCharts();
    // Placement can settle after the first render (toolbar, fonts, neighbouring cards).
    if (fitViewport) this._scheduleViewportFit();
    if (!this._fitRetryQueued) {
      this._fitRetryQueued = true;
      const retry = () => {
        this._fitRetryQueued = false;
        if (this.isConnected) this._fitCharts();
      };
      requestAnimationFrame(() => requestAnimationFrame(retry));
      try {
        document.fonts?.ready?.then(() => requestAnimationFrame(retry));
      } catch {
        // Font loading events are optional.
      }
    }
    this._afterOverlayRender();
  }

  _afterOverlayRender() {
    const overlay = this.shadowRoot.querySelector(".chw-overlay");
    if (!overlay) return;
    const dialog = overlay.querySelector(".chw-dialog");
    const reveal = () => {
      overlay.classList.add("is-open");
      this._overlayShown = true;
      this._overlayAnimateIn = false;
      const closeButton = overlay.querySelector("[data-overlay-close='button']");
      (closeButton || dialog)?.focus({ preventScroll: true });
    };
    if (this._overlayAnimateIn && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      requestAnimationFrame(() => requestAnimationFrame(reveal));
    } else {
      reveal();
    }
    dialog?.addEventListener("pointerup", (event) => {
      if (this._swipeStartX == null) return;
      const delta = event.clientX - this._swipeStartX;
      this._swipeStartX = null;
      if (Math.abs(delta) < 50) return;
      this._stepOverlayStudent(delta < 0 ? 1 : -1);
    });
    requestAnimationFrame(() => this._refreshOverlayChart());
  }

  _overlayChartSize() {
    const panel = this.shadowRoot.querySelector(".chw-dialog-chart");
    if (!panel) return this._overlayChartSizeHint || { width: 920, height: 520 };
    const legend = panel.querySelector(".chw-legend");
    const styles = getComputedStyle(panel);
    const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
    const padY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const availableW = Math.floor(panel.clientWidth - padX);
    const width = Math.max(240, availableW);
    const legendGap = legend ? parseFloat(getComputedStyle(legend).marginTop) || 0 : 0;
    const legendH = legend ? legend.offsetHeight + legendGap : 0;
    const height = Math.max(180, Math.floor(panel.clientHeight - padY - legendH));
    return { width, height };
  }

  _refreshOverlayChart(attempt = 0) {
    if (this._refreshingOverlay || !this._overlayStudentId || !this._hass || !this._config) return;
    const panel = this.shadowRoot.querySelector(".chw-dialog-chart");
    if (!panel) return;
    if (panel.clientHeight < 120 || panel.clientWidth < 120) {
      if (attempt < 10) requestAnimationFrame(() => this._refreshOverlayChart(attempt + 1));
      return;
    }
    this._refreshingOverlay = true;
    try {
      const size = this._overlayChartSize();
      const previous = this._overlayChartSizeHint;
      this._overlayChartSizeHint = size;
      if (previous && Math.abs(previous.width - size.width) < 2 && Math.abs(previous.height - size.height) < 2) {
        const svg = panel.querySelector(".chw-overlay-chart");
        if (svg && Number(svg.getAttribute("width")) === size.width && Number(svg.getAttribute("height")) === size.height) return;
      }
      const model = normalizeModel(this._hass, this._config, this._now(), this._weekOffset);
      const student = this._overlayStudent(model);
      if (!student) return;
      const activeDay = this.shadowRoot.activeElement?.getAttribute?.("data-day-key");
      panel.innerHTML = renderOverlayChart(student, this._overlayDayKey, size);
      if (activeDay) panel.querySelector(`[data-day-key="${CSS.escape(activeDay)}"]`)?.focus({ preventScroll: true });
    } finally {
      this._refreshingOverlay = false;
    }
  }
}

class CanvasHomeworkLandscapeCard extends CanvasHomeworkCard {
  constructor() {
    super();
    this._layout = "landscape";
  }
}

class CanvasHomeworkPortraitCard extends CanvasHomeworkCard {
  constructor() {
    super();
    this._layout = "portrait";
  }
}

class CanvasHomeworkCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this.shadowRoot) return;
    const config = this._config || {};
    this.shadowRoot.innerHTML = `
      <style>
        .editor { display: grid; gap: 12px; padding: 4px 0 8px; color: var(--primary-text-color, inherit); }
        label { display: grid; gap: 4px; font-size: 0.9rem; }
        input, select {
          font: inherit;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--divider-color, #ccc);
          background: var(--card-background-color, #fff);
          color: inherit;
        }
        .hint { color: var(--secondary-text-color, #666); font-size: 0.8rem; margin: 0; }
      </style>
      <div class="editor">
        <label>Card title
          <input data-key="title" type="text" value="${escapeHtml(config.title ?? "Canvas Homework")}">
          <span class="hint">Leave blank to hide the title.</span>
        </label>
        <label>Group list by
          <select data-key="group_by">
            <option value="class" ${config.group_by !== "day" ? "selected" : ""}>Class</option>
            <option value="day" ${config.group_by === "day" ? "selected" : ""}>Day</option>
          </select>
          <span class="hint">Class keeps assignments under each class. Day groups them by due date, with the class shown on each row.</span>
        </label>
        <label>Order classes by
          <select data-key="course_sort_order">
            <option value="due_date" ${config.course_sort_order !== "alphabetical" ? "selected" : ""}>Next due date</option>
            <option value="alphabetical" ${config.course_sort_order === "alphabetical" ? "selected" : ""}>Class name (A to Z)</option>
          </select>
        </label>
        <label>Show one student's list at a time
          <select data-key="student_select">
            <option value="" ${config.student_select == null ? "selected" : ""}>Automatic (portrait: yes, landscape: no)</option>
            <option value="true" ${config.student_select === true ? "selected" : ""}>Yes, tap a chart to switch students</option>
            <option value="false" ${config.student_select === false ? "selected" : ""}>No, show every student</option>
          </select>
        </label>
        <label>Student shown first
          <input data-key="default_student" type="text" value="${escapeHtml(config.default_student ?? "")}" placeholder="First student">
          <span class="hint">Type a student's name as it appears on the card. Leave blank for the first student.</span>
        </label>
        <label>Show overdue work from the past … days
          <input data-key="overdue_cutoff_days" type="number" min="0" max="30" value="${escapeHtml(config.overdue_cutoff_days ?? 5)}">
          <span class="hint">Only used when the integration shows every past-due item as overdue.</span>
        </label>
        <label>Space to leave below the card (pixels)
          <input data-key="bottom_space" type="number" min="0" max="600" step="1" value="${escapeHtml(config.bottom_space ?? 64)}">
          <span class="hint">Only for a card that fills the screen (the portrait card by default). 64 leaves room for one small button row, such as a home button. Use 0 to fill down to the bottom edge.</span>
        </label>
        <label>Close the enlarged chart after … seconds without a tap
          <input data-key="overlay_idle_seconds" type="number" min="5" max="600" value="${escapeHtml(config.overlay_idle_seconds ?? 60)}">
        </label>
        <p class="hint">How many days ahead to load is set once in the integration's options (Settings → Devices &amp; services → Canvas Homework Plus → Configure). Use the arrows on the card to move between weeks. The card sizes itself to the screen automatically.</p>
      </div>`;
    this.shadowRoot.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("change", () => this._changed(input));
    });
  }

  _changed(input) {
    const key = input.getAttribute("data-key");
    let value = input.value;
    if (key === "overdue_cutoff_days" || key === "overlay_idle_seconds" || key === "bottom_space") {
      value = Number(value);
      if (!Number.isFinite(value)) return;
      if (key === "bottom_space" && value < 0) value = 0;
    }
    if (key === "student_select") {
      value = value === "" ? undefined : value === "true";
    }
    if (key === "default_student" && value === "") {
      value = undefined;
    }
    const config = { ...this._config, [key]: value };
    this._config = config;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config },
        bubbles: true,
        composed: true,
      })
    );
  }
}

function registerCard(tag, ctor, meta) {
  if (!customElements.get(tag)) {
    customElements.define(tag, ctor);
  }
  if (!meta) return;
  window.customCards = window.customCards || [];
  if (!window.customCards.some((card) => card.type === tag)) {
    window.customCards.push(meta);
  }
}

registerCard("canvas-homework-card-editor", CanvasHomeworkCardEditor);
registerCard("canvas-homework-landscape", CanvasHomeworkLandscapeCard, {
  type: "canvas-homework-landscape",
  name: "Canvas Homework Landscape",
  description: "Horizontal homework dashboard with a weekly points chart and assignment list.",
  preview: true,
  documentationURL: "",
});
registerCard("canvas-homework-portrait", CanvasHomeworkPortraitCard, {
  type: "canvas-homework-portrait",
  name: "Canvas Homework Portrait",
  description: "Vertical kiosk homework dashboard with a weekly points chart and assignment list.",
  preview: true,
  documentationURL: "",
});

window.__CANVAS_HOMEWORK_CARDS_VERSION = CARD_VERSION;

import "./canvas-grades-parent-card.js?v=1.1.11";

export { CARD_VERSION };
