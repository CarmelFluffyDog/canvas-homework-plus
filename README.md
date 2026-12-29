# Canvas Homework Plus for Home Assistant

Show a child's [Canvas LMS](https://www.instructure.com/canvas) homework on a Home Assistant dashboard, with optional notifications when assignments appear or are turned in.

This integration was written against the public [Canvas REST API](https://canvas.instructure.com/doc/api/). It was inspired by earlier community Canvas dashboards, including [schwartzpub/canvas_hassio](https://github.com/schwartzpub/canvas_hassio), [thomergil/canvas_hassio](https://github.com/thomergil/canvas_hassio), and [Hoodwinks/canvas_homework](https://github.com/Hoodwinks/canvas_homework). Those projects did not ship a license, so this repository does not include their code.

## Features

- Two Lovelace cards: **Canvas Homework Landscape** for wide dashboards and **Canvas Homework Portrait** for vertical kiosks
- Weekly stacked bar chart of homework points, colored by class, with arrows to look ahead week by week
- Assignment list grouped by student, then class, with due-today, due-tomorrow, overdue, and missing styling
- Expand a row for the description, points, due time, submission status, and Canvas link
- Sensors for students, courses, assignments, and submissions
- Events for new and completed homework
- Parent setup with a live token check, student discovery, and overdue handling

## Installation

### Step 1: Get a Canvas API Token

1. Log into Canvas as a parent at `https://yourschool.instructure.com`
2. Go to **Account → Settings**
3. Under **Approved Integrations**, click **+ New Access Token**
4. Enter a purpose (for example, "Home Assistant"), click **Generate Token**
5. Copy the token immediately. Canvas will not show it again.

### Step 2: Install the integration

1. In HACS, open the three-dot menu → **Custom repositories**
2. Add `https://github.com/CarmelFluffyDog/canvas-homework-plus` and set the type to **Integration**
3. Find **Canvas Homework Plus** in HACS and click **Install**
4. Restart Home Assistant (`ha core restart`)

HACS installs `custom_components/canvas_homework_plus` from this repository.

### Step 3: Configure

1. Go to **Settings → Devices & Services → Integrations**
2. Click **Add Integration**, search for **Canvas Homework Plus**
3. Enter the school Canvas address. `yourschool.instructure.com` or a full Canvas link both work.
4. Paste a personal access token. A parent or observer account creates one under **Account → Settings → New Access Token**.
5. Choose up to 3 students and edit the names shown on the dashboard. If the login is a student account with no linked students, confirm that you want to track that account.
6. Choose refresh timing, how many days ahead to keep, and how overdue work should appear.

Overdue choices:

- **Show every item past its due date as overdue**
- **Only show items Canvas has marked as missing** (default). Canvas sets the submission `missing` flag when a teacher or late policy marks the work missing. This avoids treating late grading as overdue.
- **Hide overdue work**

Open **Configure** later to change those options, hide a class, or set a class color.

If Canvas later rejects the token, Home Assistant asks for a new one. The saved token is redacted from diagnostics and is not written to the log.

### Migrating from the earlier `canvas` integration

This release uses a new domain, `canvas_homework_plus`. Home Assistant will not upgrade an existing `canvas` entry in place.

1. Remove the old Canvas integration if it is still installed.
2. Add **Canvas Homework Plus** and paste the school URL and token again.
3. Update dashboard resources to `/canvas_homework_plus/frontend/canvas-homework-cards.js`.
4. Keep the landscape and portrait card types. The cards still look for `sensor.canvas_students`, `sensor.canvas_courses`, `sensor.canvas_assignments`, and `sensor.canvas_submissions` when Home Assistant assigns those entity ids from the sensor names.
5. Update automations to the new events `canvas_homework_plus_new` and `canvas_homework_plus_done`.

### Step 4: Add a dashboard card

The integration registers one frontend module when it loads. After configuring the integration, hard-refresh the browser (Ctrl+Shift+R / Cmd+Shift+R), then:

1. Edit the dashboard
2. Click **Add Card**
3. Search for **Canvas Homework**
4. Choose **Canvas Homework Landscape** or **Canvas Homework Portrait**
5. Adjust the visual editor, or switch to YAML

Landscape example:

```yaml
type: custom:canvas-homework-landscape
title: Canvas Homework
overdue_cutoff_days: 5
course_sort_order: due_date
entities:
  - entity: sensor.canvas_students
  - entity: sensor.canvas_courses
  - entity: sensor.canvas_assignments
  - entity: sensor.canvas_submissions
```

Portrait kiosk example:

```yaml
type: custom:canvas-homework-portrait
title: Homework this week
overdue_cutoff_days: 5
course_sort_order: due_date
```

#### Card options

| Option | Default | Description |
|--------|---------|-------------|
| `title` | `Canvas Homework` | Card header. Set to `""` to hide the title. |
| `overdue_cutoff_days` | `5` | How many days back the list still shows overdue work when the integration is set to show every past-due item. |
| `overdue_mode` | from the integration | Optional card override: `due_date`, `missing`, or `hidden`. |
| `course_sort_order` | `due_date` | `due_date` or `alphabetical`. |
| `group_by` | `class` | How the assignment list under the charts is grouped: `class` (under each class) or `day` (by due day, in date order). Also in the visual editor as **Group list by**. |
| `students` | all, up to 3 | Optional list of student ids or names to show. |
| `entities` | Canvas sensors | Optional. The cards also accept `students`, `courses`, `assignments`, and `submissions` entity ids. |
| `student_select` | portrait on, landscape off | When on, tapping a chart or student chip shows only that student's list. |
| `default_student` | first student | Student id or name selected when nothing is stored for this session. |
| `fit_viewport` | portrait on, landscape off | Keep the card within the viewport and scroll the assignment list internally. |
| `overlay_idle_seconds` | `60` | Close the enlarged chart overlay after this many idle seconds. |

**Group list by day.** With `group_by: day`, each student's list is split into one section per due day, in date order within the week you are viewing. Headers read **Today · Tue, Dec 29**, **Tomorrow · Wed, Dec 30**, or **Thu, Dec 31**, and today's and tomorrow's headers use the same red and yellow as the rest of the card. Thick dividers separate the days. On the current week, overdue or missing work appears first under **Past due** or **Missing**, following the integration's overdue setting. Items without a due date, if any are shown, go last under **No due date**. Within a day, assignments are sorted by due time, then class. Each row has a stripe and a small class tag in the class color from the chart, plus the assignment name, due time, and points. Tapping a row still opens its details in place. The enlarged chart's day list shows the same class tags when this option is on.

Each chart shows one Monday–Sunday week (7 bars). Each day shows a point total above the stacked bar. Each day shows a point total above the stacked bar. Thin dividers separate assignments, including two assignments from the same class. Each assignment is a segment sized by `points_possible`. Assignments with no points use a small minimum segment. Class colors stay distinct within each student.

### Week navigation

The integration loads **30 days ahead** by default. You can change that in **Settings → Devices & services → Canvas Homework Plus → Configure** ("Days ahead to load"), up to 60 days. The cards follow that setting, so you only choose it once.

Each card shows one week at a time, Monday through Sunday:

- Use the **‹** and **›** arrows above the charts to move to the previous or next week. The right arrow stops at the last week that was loaded.
- The label between the arrows says **This week**, **Next week**, or the dates for later weeks.
- The assignment list follows the week you are viewing. Overdue and missing work only appears on the current week.
- Tap the week label to jump back to the current week. If nobody touches the card for 2 minutes, it also returns to the current week, so a kiosk never stays parked on a future week.
- If a week has nothing due, the list says "Nothing due …" and, when later work exists, "Next: <date> →". Tap that to jump to the week where the next assignment is due.
- The enlarged chart overlay has the same week arrows.

### Look and type

The cards use the **Lexend** typeface, bundled with the integration (SIL Open Font License 1.1), with larger, heavier text that scales with the card width. On a portrait kiosk the charts grow to fill the screen height, and they grow further when the list is short. Charts are sized in real pixels, so day labels stay readable from across the room.

### Advanced YAML options

These are optional and only set in YAML. They are not shown in the visual editor.

| Option | Default | Description |
|--------|---------|-------------|
| `look_ahead_days` | from the integration (30) | Overrides how many days ahead this one card can show. Normally leave it unset so the card follows the integration's "Days ahead to load" option. |
| `viewport_height` | full screen height | Overrides the height of a card that fits the screen, for example `90vh` or `1200px`. Normally the card fills the screen on its own. |

The cards read the overdue setting from the assignment sensor. When overdue work is hidden, past-due rows and overdue styling stay off the list and the charts. When the setting is missing-only, a past-due item appears only if Canvas marked the submission missing.

The portrait card selects one student at a time. The selected chart is highlighted, the other charts are dimmed, and the chip row above the list shows each student's open and today counts. The selection is remembered in `sessionStorage` across Home Assistant re-renders. With one student, the selection controls are hidden.

Each chart has an enlarge button in the top-right corner. It opens an in-card overlay with a larger week chart, segment labels, the legend, and daily totals. Tap a bar to list that day's assignments. Close the overlay with the X button, a backdrop tap, Escape, or the idle timeout. On a multi-student card, use the arrows or a swipe to move between students. The enlarge button does not change the selected student by itself.

Row colors:

- Red: due today
- Yellow: due tomorrow
- Neutral: due later
- Darker red: overdue, when that mode is on
- Purple accent: missing

Click a row to expand the description snippet, points, due time, submission status, and Canvas link.

## Parent Grades Card

The **Canvas Grades (Parent)** card (`custom:canvas-grades-parent`) is designed for parents who want insight into grades, trends, and missing work without putting grade pressure on the kids' homework kiosk.

It includes:

- **Student switcher chips** (automatically hidden when tracking one student)
- **Grade radar chart** showing current percentages across classes (falls back to a horizontal bar chart when fewer than 3 classes have grades)
- **Class grade tiles** with letter grade, percentage, 3-week (21-day) trend delta, and a sparkline of the last 21 days built from daily snapshots (up to 120 days stored locally in Home Assistant)
- **Recently graded feed** (newest first) with expandable teacher comments and automatic low-score flags (below your threshold, default 70%, or 15+ points below that class's current average)
- **Missing work** sorted by points at stake, showing how many days late each item is
- **Big ones coming up** highlighting the highest-point assignments, tests, quizzes, exams, and projects due in the next two weeks

### Keeping it parent-only

Put `custom:canvas-grades-parent` on a dedicated Home Assistant dashboard rather than the kids' kiosk dashboard:

1. Go to **Settings → Dashboards → Add Dashboard** (for example, *Grades — Parents*).
2. Under the dashboard settings, turn on **Admin only** (or turn off **Show in sidebar** and edit each view's **Visibility** tab so only parent user accounts can see it).
3. Keep the kids' tablet/kiosk signed in with a non-admin kiosk user so it only shows the homework cards.

## Sensors

| Sensor | Description |
|--------|-------------|
| `sensor.canvas_students` | Tracked students |
| `sensor.canvas_courses` | Their courses. Each course also includes `student_id` when known. |
| `sensor.canvas_assignments` | Homework kept by the current options, including `overdue_mode`. |
| `sensor.canvas_submissions` | Submitted work and grades |
| `sensor.canvas_homework_events` | Per-student assignment tracking |
| `sensor.canvas_grades` | Combined parent grades snapshot (course grades, trends, recently graded, missing work, upcoming big items) |
| `sensor.canvas_grade_<student>_<course>` | Per-student, per-course current percentage (`%`) with letter grade and 7-day / 21-day / 30-day trend attributes |
| `sensor.canvas_grade_summary_<student>` | Per-student overall average (`%`), missing count, missing points, and recently graded count |
| `sensor.canvas_grade_events` | Tracks posted grades and course grade changes |

## Automations

The integration fires two events:

- **`canvas_homework_plus_new`** — new assignment detected
- **`canvas_homework_plus_done`** — assignment submitted
- **`canvas_homework_plus_graded`** — new graded submission posted (fires once per student/assignment)
- **`canvas_homework_plus_grade_changed`** — a student's course grade moved by 0.1% or more
- **`canvas_homework_plus_weekly_summary`** — fired when `canvas_homework_plus.weekly_summary` runs (optional)

### Example: Notify on new homework

```yaml
alias: New Homework Alert
trigger:
  - platform: event
    event_type: canvas_homework_plus_new
action:
  - service: notify.mobile_app_your_phone
    data:
      title: "New Homework for {{ trigger.event.data.student_name }}"
      message: >
        {{ trigger.event.data.assignment_name }}
        in {{ trigger.event.data.course_name }}
        — due {{ trigger.event.data.due_at }}
```


### Example: Sunday 7 PM weekly parent summary

The `canvas_homework_plus.weekly_summary` service returns a plain-text summary per student (grade changes this week, missing work, and big assignments due next week). Nothing is sent automatically until you add an automation like this:

```yaml
alias: Canvas Weekly Parent Summary
trigger:
  - platform: time
    at: "19:00:00"
condition:
  - condition: time
    weekday:
      - sun
action:
  - action: canvas_homework_plus.weekly_summary
    data:
      fire_event: false
    response_variable: weekly
  - action: notify.mobile_app_your_phone
    data:
      title: "Weekly Canvas Grade Summary"
      message: "{{ weekly.summary_text }}"
```

### Example: Alert when a course grade drops below 80%

```yaml
alias: Course Grade Below 80%
trigger:
  - platform: numeric_state
    entity_id: sensor.canvas_grade_maya_algebra_ii
    below: 80
action:
  - action: notify.mobile_app_your_phone
    data:
      title: "Grade Check: {{ state_attr(trigger.entity_id, 'student_name') }}"
      message: >
        {{ state_attr(trigger.entity_id, 'course_name') }} is now
        {{ states(trigger.entity_id) }}% ({{ state_attr(trigger.entity_id, 'letter_grade') }}).
```

### Event data

**`canvas_homework_plus_new`:** `student_name`, `student_id`, `student_short_name`, `assignment_name`, `assignment_id`, `course_name`, `due_at`, `points_possible`, `html_url`, `timestamp`

**`canvas_homework_plus_done`:** all of the above plus `submitted_at`, `score`, `grade`

## Preview the cards

The `preview/` folder is a standalone harness with invented sample data for three students. It is not installed into Home Assistant.

```bash
python3 -m http.server 8765
```

Then open:

- Landscape: `http://127.0.0.1:8765/preview/index.html?card=landscape&students=3`
- Portrait: `http://127.0.0.1:8765/preview/index.html?card=portrait&students=3`
- Parent grades: `http://127.0.0.1:8765/preview/index.html?card=parent&students=3`
- Overdue hidden: add `&overdue=hidden`
- Show every past-due item: add `&overdue=due_date`
- Options form: `http://127.0.0.1:8765/preview/config-flow.html?step=options`

## License

Copyright (C) 2026 CarmelFluffyDog

Canvas Homework Plus is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License v3.0](LICENSE) as published by the Free Software Foundation.

If you share a modified version, or run one as a network service, you must release your changes under the same license. The Canvas Homework Plus name and logo are not covered by this license; forks must use a different name.
