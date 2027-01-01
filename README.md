<p align="center"><img src="docs/images/brand/icon-1024.png" alt="Canvas Homework Plus icon" width="128"></p>

# Canvas Homework Plus for Home Assistant

**Your family's homework, at a glance — on your Home Assistant dashboard.**

[![HACS Default](https://img.shields.io/badge/HACS-Default-41BDF5.svg)](https://github.com/hacs/integration)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/CarmelFluffyDog/canvas-homework-plus)](https://github.com/CarmelFluffyDog/canvas-homework-plus/releases/latest)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20this%20project-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/carmelfluffydog)
[![Home Assistant 2024.1+](https://img.shields.io/badge/Home%20Assistant-2024.1%2B-41BDF5.svg)](https://www.home-assistant.io/)

> [!TIP]
> Hey there! 👋 You've stumbled on a brand new integration for Home Assistant. I'd love to hear what you think, so share your feedback through [Issues](https://github.com/CarmelFluffyDog/canvas-homework-plus/issues) or the [Feature requests](https://github.com/CarmelFluffyDog/canvas-homework-plus/discussions/categories/ideas) page!

![Canvas Homework Plus: the homework card for kids and the grades card for parents](docs/images/hero.png)

Canvas Homework Plus brings your kids' [Canvas](https://www.instructure.com/canvas) homework to a wall tablet, kitchen display, or phone in Home Assistant. Kids see what's due today and tomorrow, how heavy each day of the week looks, and what's coming next week. Parents get a separate grades view with a radar chart, trends, and missing work. Everything runs inside your own Home Assistant.

*All screenshots use made-up sample students: Maya Chen, Jordan Hale, and Samira Okonkwo.*

## Why families love it

- 👀 **Today and tomorrow, instantly.** Assignments due today are red and tomorrow's are yellow, so kids know what to start first without opening Canvas.
- 📊 **See the busy days.** A weekly bar chart stacks each day's homework by points and colors it by class, so a heavy Thursday stands out before it arrives.
- 👨‍👩‍👧 **Up to 3 kids, side by side.** Each child gets their own chart and list, even when two of them share a class.
- 🗓️ **Look ahead week by week.** Arrow through the coming weeks to plan around breaks, projects, and tests.
- 🎯 **A grades view just for parents.** A radar chart, class grades with 3-week trends, recently graded work, missing work, and big assignments coming up.
- 🔒 **Private by design.** It runs in your Home Assistant and talks directly to your school's Canvas. No extra cloud service in between.
- 💙 **Free, private (local only), and open source.** I really hope this helps your student excel! If so, I'd kindly ask you to consider [chipping in on Ko-fi](https://ko-fi.com/carmelfluffydog) so that this project stays well-maintained and new features get delivered.  Even a small amount helps!

[![Support me on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/carmelfluffydog)

## Gallery

### For kids: homework cards

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/landscape-3-students.png" alt="Landscape homework card with three students"></td>
    <td width="50%" valign="top"><img src="docs/images/day-grouped-list.png" alt="Landscape card with the assignment list grouped by day"></td>
  </tr>
  <tr>
    <td valign="top"><b>Landscape card.</b> Wide dashboards and tablets: every kid's week and homework list side by side, grouped by class.</td>
    <td valign="top"><b>Group by day.</b> Switch <b>Group list by</b> to Day and each day's work sits together under a clear header, with class colors on every row.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/portrait-kiosk.png" alt="Portrait homework card on a wall-tablet kiosk"></td>
    <td width="50%" valign="top"><img src="docs/images/portrait-day-view.png" alt="Portrait kiosk with the list grouped by day"></td>
  </tr>
  <tr>
    <td valign="top"><b>Portrait kiosk.</b> Vertical wall tablets: tall charts, and tap a kid to see just their list.</td>
    <td valign="top"><b>Day view on the kiosk.</b> Missing, today, tomorrow, then the rest of the week, in order.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/week-navigation.gif" alt="Paging forward through upcoming weeks with the arrows"></td>
    <td width="50%" valign="top"><img src="docs/images/enlarge-overlay.png" alt="Enlarged week chart with one day's assignments listed"></td>
  </tr>
  <tr>
    <td valign="top"><b>Week arrows.</b> Page ahead to next week and beyond. The card returns to this week on its own.</td>
    <td valign="top"><b>Enlarge a chart.</b> Tap the enlarge button for a big chart with labels, then tap a day to list its assignments.</td>
  </tr>
</table>

### For parents: grades card

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/parent-grades-light.png" alt="Parent grades card in light theme"></td>
    <td width="50%" valign="top"><img src="docs/images/parent-grades-dark.png" alt="Parent grades card in dark theme"></td>
  </tr>
  <tr>
    <td><b>Canvas Grades (Parent), light.</b> Grade radar, class tiles with 3-week trends, recently graded work, missing work, and big assignments coming up.</td>
    <td><b>Dark theme.</b> Follows your Home Assistant theme automatically.</td>
  </tr>
</table>

<p align="center"><img src="docs/images/parent-teacher-comment.png" alt="Recently graded feed with a teacher comment expanded" width="760"><br><b>Teacher comments.</b> Expand a graded assignment to read the teacher's note. Low scores are flagged.</p>

Put the parent card on its own dashboard that only parents can see. See [Keeping it parent-only](#keeping-it-parent-only).

<!-- ha-marketplace:exclude-start -->
## Quick install

| Your Home Assistant has… | Install button |
|---|---|
| **Marketplace** in the sidebar (newer versions) | [![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=CarmelFluffyDog&repository=canvas-homework-plus&category=integration) |
| **HACS** in the sidebar | [![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=CarmelFluffyDog&repository=canvas-homework-plus&category=integration) |

Pick the button that matches what you see in your Home Assistant sidebar. It opens **Canvas Homework Plus** there; then install it and restart Home Assistant.

Or find it by hand:

1. Open the Marketplace (or HACS) in Home Assistant.
2. Search for **Canvas Homework Plus** and click **Install**.
3. Restart Home Assistant.

HACS installs `custom_components/canvas_homework_plus` from this repository.
<!-- ha-marketplace:exclude-end -->

## Set up in 2 minutes

<img src="docs/images/setup-form.png" alt="Setup: connect to Canvas, then choose students" width="900">

**Get a Canvas access token**

1. Log into Canvas as a parent at `https://yourschool.instructure.com`.
2. Go to **Account → Settings**.
3. Under **Approved Integrations**, click **+ New Access Token**.
4. Enter a purpose (for example, "Home Assistant") and click **Generate Token**.
5. Copy the token immediately. Canvas will not show it again.

**Connect Home Assistant**

1. Go to **Settings → Devices & services → Integrations**.
2. Click **Add Integration** and search for **Canvas Homework Plus**.
3. Enter your school's Canvas address (`yourschool.instructure.com` or a full Canvas link both work) and paste the token.
4. Choose up to 3 students and edit the names shown on the dashboard. If the login is a student account with no linked students, confirm that you want to track that account.
5. Choose refresh timing, how many days ahead to load (30 by default), and how overdue work should appear.

Overdue choices:

- **Show every item past its due date as overdue**
- **Only show items Canvas has marked as missing** (default). Canvas sets the submission `missing` flag when a teacher or late policy marks the work missing. This avoids treating late grading as overdue.
- **Hide overdue work**

Open **Configure** later to change those options, hide a class, or set a class color.

If Canvas later rejects the token, Home Assistant asks for a new one. The saved token is redacted from diagnostics and is not written to the log.

## Add the cards

The integration registers its cards automatically when it loads. After setup, hard-refresh the browser (Ctrl+Shift+R / Cmd+Shift+R), then:

1. Open a dashboard and click the pencil to edit it.
2. Click **Add Card**.
3. Search for **Canvas Homework** (or **Canvas Grades** for the parent card).
4. Choose **Canvas Homework Landscape**, **Canvas Homework Portrait**, or **Canvas Grades (Parent)**.
5. Adjust the visual editor if you like, then save. The defaults work well for most families.

## Customize it

Most options are in the card's visual editor: title, **Group list by** (Class or Day), class order, which students to show, and more. Everything can also be set in YAML, and the integration adds sensors, events, and a weekly summary service for automations. Open a section below for details.

<img src="docs/images/card-editor.png" alt="Visual editor for the Canvas Homework Landscape card" width="520">

<details>
<summary><b>Homework card options</b></summary>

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
| `bottom_space` | `64` | Space, in pixels, left free below a card that fills the screen, measured from the bottom of the screen. `64` is one Home Assistant Sections grid row (56 px) plus the gap (8 px), enough for a small button such as a home button placed directly below the card. The card also accounts for the Home Assistant toolbar and the dashboard padding above it, so it no longer runs past the bottom of the screen. Set `0` to fill down to the bottom edge. Also in the visual editor as **Space to leave below the card**. |
| `overlay_idle_seconds` | `60` | Close the enlarged chart overlay after this many idle seconds. |

**Group list by day.** With `group_by: day`, each student's list is split into one section per due day, in date order within the week you are viewing. Headers read **Today · Tue, Dec 29**, **Tomorrow · Wed, Dec 30**, or **Thu, Dec 31**, and every day header uses the same neutral gray. Thick dividers separate the days. On the current week, overdue or missing work appears first under **Past due** or **Missing**, following the integration's overdue setting. Items without a due date, if any are shown, go last under **No due date**. Within a day, assignments are sorted by due time, then class. Each row has a stripe and a small class tag in the class color from the chart, plus the assignment name and points. Regular day rows show points instead of the due time, because the day header already says when it is due; missing, overdue, and past-due rows still show their status. Tapping a row still opens its details in place. The enlarged chart's day list shows the same class tags when this option is on.

**Charts.** Each chart shows one Monday–Sunday week (7 bars). Each day shows a point total above the stacked bar. Thin dividers separate assignments, including two assignments from the same class. Each assignment is a segment sized by `points_possible`. Assignments with no points use a small minimum segment. Class colors stay distinct within each student.

**Rows.** Click a row to expand the description snippet, points, due time, submission status, and Canvas link. Row colors:

- Red: due today
- Yellow: due tomorrow
- Neutral: due later
- Darker red: overdue, when that mode is on
- Purple accent: missing

**Portrait selection.** The portrait card selects one student at a time. The selected chart is highlighted, the other charts are dimmed, and the chip row above the list shows each student's open and today counts. The selection is remembered in `sessionStorage` across Home Assistant re-renders. With one student, the selection controls are hidden.

**Enlarged chart.** Each chart has an enlarge button in the top-right corner. It opens an in-card overlay with a larger week chart, segment labels, the legend, and daily totals. Tap a bar to list that day's assignments. Close the overlay with the X button, a backdrop tap, Escape, or the idle timeout. On a multi-student card, use the arrows or a swipe to move between students. The enlarge button does not change the selected student by itself.

</details>

<details>
<summary><b>Week navigation and days ahead</b></summary>

The integration loads **30 days ahead** by default. You can change that in **Settings → Devices & services → Canvas Homework Plus → Configure** ("Days ahead to load"), up to 60 days. The cards follow that setting, so you only choose it once.

Each card shows one week at a time, Monday through Sunday:

- Use the **‹** and **›** arrows above the charts to move to the previous or next week. The right arrow stops at the last week that was loaded.
- The label between the arrows says **This week**, **Next week**, or the dates for later weeks.
- The assignment list follows the week you are viewing. Overdue and missing work only appears on the current week.
- Tap the week label to jump back to the current week. If nobody touches the card for 2 minutes, it also returns to the current week, so a kiosk never stays parked on a future week.
- If a week has nothing due, the list says "Nothing due …" and, when later work exists, "Next: <date> →". Tap that to jump to the week where the next assignment is due.
- The enlarged chart overlay has the same week arrows.

</details>

<details>
<summary><b>Overdue modes</b></summary>

The cards read the overdue setting from the assignment sensor. When overdue work is hidden, past-due rows and overdue styling stay off the list and the charts. When the setting is missing-only, a past-due item appears only if Canvas marked the submission missing. A card can override the integration setting with `overdue_mode`: `due_date`, `missing`, or `hidden`. `overdue_cutoff_days` (default 5) limits how far back overdue work is shown when every past-due item is shown.

</details>

<details>
<summary><b>Advanced YAML options</b></summary>

These are optional and only set in YAML. They are not shown in the visual editor.

| Option | Default | Description |
|--------|---------|-------------|
| `look_ahead_days` | from the integration (30) | Overrides how many days ahead this one card can show. Normally leave it unset so the card follows the integration's "Days ahead to load" option. |
| `viewport_height` | automatic | Overrides the height of a card that fits the screen, for example `90vh` or `1200px`. When set, it replaces the automatic height and `bottom_space` is not applied. Normally leave it unset so the card fits the space below the toolbar on its own. |

</details>

<details>
<summary><b>Look and type</b></summary>

The cards use the **Lexend** typeface, bundled with the integration (SIL Open Font License 1.1), with larger, heavier text that scales with the card width. On a portrait kiosk the charts grow to fill the screen height, and they grow further when the list is short. Charts are sized in real pixels, so day labels stay readable from across the room. Cards follow your Home Assistant light or dark theme.

</details>

<details>
<summary><b>Parent grades card</b></summary>

The **Canvas Grades (Parent)** card (`custom:canvas-grades-parent`) is designed for parents who want insight into grades, trends, and missing work without putting grade pressure on the kids' homework kiosk.

It includes:

- **Student switcher chips** (automatically hidden when tracking one student)
- **Grade radar chart** showing current percentages across classes (falls back to a horizontal bar chart when fewer than 3 classes have grades)
- **Class grade tiles** with letter grade, percentage, 3-week (21-day) trend delta, and a sparkline of the last 21 days built from daily snapshots (up to 120 days stored locally in Home Assistant)
- **Recently graded feed** (newest first) with expandable teacher comments and automatic low-score flags (below your threshold, default 70%, or 15+ points below that class's current average)
- **Missing work** sorted by points at stake, showing how many days late each item is
- **Big ones coming up** highlighting the highest-point assignments, tests, quizzes, exams, and projects due in the next two weeks

Example:

```yaml
type: custom:canvas-grades-parent
title: Canvas Grades (Parent)
```

Some school districts limit what parent or observer accounts can see through the Canvas API. If grades or teacher comments are hidden for your account, those parts show "No grade yet" instead of failing.

### Keeping it parent-only

Put `custom:canvas-grades-parent` on a dedicated Home Assistant dashboard rather than the kids' kiosk dashboard:

1. Go to **Settings → Dashboards → Add Dashboard** (for example, *Grades — Parents*).
2. Under the dashboard settings, turn on **Admin only** (or turn off **Show in sidebar** and edit each view's **Visibility** tab so only parent user accounts can see it).
3. Keep the kids' tablet/kiosk signed in with a non-admin kiosk user so it only shows the homework cards.

> **Heads-up:** this hides the grades *card*, not the grades *data*. Home Assistant has no per-user permissions for entities, so any signed-in user, including a non-admin kiosk user, can still read the grade sensors (scores and teacher comments), for example in the entity list, history, or through the API. If that matters for your family, only add grade tracking for students whose grades everyone in your Home Assistant may see, or skip the parent features.

</details>

<details>
<summary><b>Sensors</b></summary>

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

Entity ids follow the sensor names, so yours may differ if you renamed them.

</details>

<details>
<summary><b>Events, automations, and the weekly summary</b></summary>

The integration fires these events:

- **`canvas_homework_plus_new`** — new assignment detected
- **`canvas_homework_plus_done`** — assignment submitted
- **`canvas_homework_plus_graded`** — new graded submission posted (fires once per student/assignment)
- **`canvas_homework_plus_grade_changed`** — a student's course grade moved by 0.1% or more
- **`canvas_homework_plus_weekly_summary`** — fired when `canvas_homework_plus.weekly_summary` runs (optional)

#### Example: Notify on new homework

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

#### Example: Sunday 7 PM weekly parent summary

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

#### Example: Alert when a course grade drops below 80%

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

#### Event data

**`canvas_homework_plus_new`:** `student_name`, `student_id`, `student_short_name`, `assignment_name`, `assignment_id`, `course_name`, `due_at`, `points_possible`, `html_url`, `timestamp`

**`canvas_homework_plus_done`:** all of the above plus `submitted_at`, `score`, `grade`

</details>

<details>
<summary><b>Migrating from the earlier <code>canvas</code> integration</b></summary>

This release uses a new domain, `canvas_homework_plus`. Home Assistant will not upgrade an existing `canvas` entry in place.

1. Remove the old Canvas integration if it is still installed.
2. Add **Canvas Homework Plus** and paste the school URL and token again.
3. Remove any old Lovelace resources manually under **Settings → Dashboards → ⋮ (top right) → Resources** (for example `/canvas/frontend/...` or `/canvas/custom-canvas-homework...`). Canvas Homework Plus only manages its own `/canvas_homework_plus/frontend/canvas-homework-cards.js` resource and will not delete resources from other integrations.
4. Keep the landscape and portrait card types. The cards still look for `sensor.canvas_students`, `sensor.canvas_courses`, `sensor.canvas_assignments`, and `sensor.canvas_submissions` when Home Assistant assigns those entity ids from the sensor names.
5. Update automations to the new events `canvas_homework_plus_new` and `canvas_homework_plus_done`.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **Cards are missing from the card picker.** Finish setting up the integration first, then hard-refresh the browser (Ctrl+Shift+R / Cmd+Shift+R) or fully close and reopen the Home Assistant app.
- **The card can't page far ahead.** Check **Days ahead to load** in the integration's options. An install upgraded from an earlier version keeps its saved value, so raise it to 30 to look several weeks ahead.
- **Canvas rejected the token.** Home Assistant starts a reauthentication flow. Create a new token in Canvas under **Account → Settings → New Access Token** and paste it in.
- **Grades say "No grade yet".** Some districts hide grades or teacher comments from parent or observer accounts through the Canvas API.
- **Shared classes.** If two students share a class, each student sees each assignment once, with their own submission status.

</details>

<details>
<summary><b>Preview the cards (development)</b></summary>

The `preview/` folder is a standalone harness with invented sample data for three students. It is not installed into Home Assistant.

```bash
python3 -m http.server 8765
```

Then open:

- Landscape: `http://127.0.0.1:8765/preview/index.html?card=landscape&students=3`
- Portrait: `http://127.0.0.1:8765/preview/index.html?card=portrait&students=3`
- Parent grades: `http://127.0.0.1:8765/preview/index.html?card=parent&students=3`
- Day view: add `&group_by=day`
- Later weeks: add `&week=1`
- Dark theme: add `&theme=dark`
- Card editor: add `&editor=1`
- Overdue hidden: add `&overdue=hidden`
- Show every past-due item: add `&overdue=due_date`
- Options form: `http://127.0.0.1:8765/preview/config-flow.html?step=options`

</details>

## Ideas and roadmap

Have an idea for Canvas Homework Plus? Share it in **[Ideas](https://github.com/CarmelFluffyDog/canvas-homework-plus/discussions/categories/ideas)**, and upvote the ones you'd like to see. The [most-voted ideas](https://github.com/CarmelFluffyDog/canvas-homework-plus/discussions/categories/ideas?discussions_q=category%3AIdeas+sort%3Atop) help decide what gets built next. Found a bug? [Open an issue](https://github.com/CarmelFluffyDog/canvas-homework-plus/issues/new/choose).

## Support this project

You can help make this the best Canvas integration for Home Assistant. I'm a busy dad with 3 kiddos and a fluffy dog, so there's little room in our budget for a much needed AI subscription that would multiply my efforts and keep this project maintained. If this integration helps your family, please consider a donation, even a small one. It would be a great encouragement, and I'll give you a shout out on the next release!

Donations help new features get delivered faster. See what people are asking for in [Ideas](https://github.com/CarmelFluffyDog/canvas-homework-plus/discussions/categories/ideas).

[![Support me on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/carmelfluffydog)

## Credits and inspiration

This integration was written against the public [Canvas REST API](https://canvas.instructure.com/doc/api/). It was inspired by earlier community Canvas dashboards that are no longer maintained, including [schwartzpub/canvas_hassio](https://github.com/schwartzpub/canvas_hassio) and [thomergil/canvas_hassio](https://github.com/thomergil/canvas_hassio). Those projects did not ship a license, so this repository does not include their code.

The bundled Lexend typeface is used under the SIL Open Font License 1.1.

## License

Copyright (C) 2026 CarmelFluffyDog

Canvas Homework Plus is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License v3.0](LICENSE) as published by the Free Software Foundation.

If you share a modified version, or run one as a network service, you must release your changes under the same license. The Canvas Homework Plus name and logo are not covered by this license; forks must use a different name.

---

*Not affiliated with Instructure. Canvas is a trademark of Instructure, Inc.*
