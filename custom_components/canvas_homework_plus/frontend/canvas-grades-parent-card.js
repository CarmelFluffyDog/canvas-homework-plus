/**
 * Canvas Grades (Parent) Lovelace card.
 *
 * Registered as: custom:canvas-grades-parent
 * Parent-oriented view: grade radar (with <3 class bar fallback), class grade
 * tiles with sparklines & 7d deltas, recently graded feed with expandable
 * teacher comments & low-score flags, missing work, and upcoming big items.
 *
 * No external libraries or CDN imports. Inline SVG + bundled Lexend font.
 */

const PARENT_CARD_VERSION = "1.1.0";

const FONT_URL = (() => {
  try {
    return new URL("./fonts/lexend-latin-variable.ttf", import.meta.url).href;
  } catch {
    return "/canvas_homework_plus/frontend/fonts/lexend-latin-variable.ttf";
  }
})();
const FONT_STACK = '"Lexend", "Nunito", "Segoe UI", Roboto, system-ui, sans-serif';

const COURSE_PALETTE = [
  "#0072B2",
  "#E69F00",
  "#009E73",
  "#CC79A7",
  "#D55E00",
  "#56B4E9",
  "#7B68EE",
  "#44AA99",
  "#117733",
  "#AA4499",
];

const STUDENT_ACCENTS = ["#0072B2", "#009E73", "#7B4BB7"];

const DEFAULT_CONFIG = {
  title: "Canvas Grades (Parent)",
  show_radar: true,
  show_tiles: true,
  show_recent: true,
  show_missing: true,
  show_upcoming: true,
  low_score_threshold: 70,
  default_student: "",
  grades_entity: "sensor.canvas_grades",
  students_entity: "sensor.canvas_students",
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncate(text, max) {
  const str = String(text || "");
  if (str.length <= max) return str;
  return str.slice(0, Math.max(1, max - 1)).trimEnd() + "…";
}

function courseColor(courseId, explicit, index) {
  if (explicit && /^#[0-9a-fA-F]{6}$/.test(explicit)) return explicit;
  let hash = 0;
  const str = String(courseId ?? index ?? 0);
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return COURSE_PALETTE[(Number.isFinite(index) ? index : hash) % COURSE_PALETTE.length];
}

function fmtScore(num) {
  if (num == null || Number.isNaN(Number(num))) return "—";
  const val = Number(num);
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function fmtPts(num) {
  if (num == null || Number.isNaN(Number(num))) return "";
  const val = Number(num);
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function relativeTime(iso, nowDate) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffMs = nowDate.getTime() - dt.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return mins <= 1 ? "Just now" : `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 14) return `${days}d ago`;
  return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatDueShort(iso, nowDate) {
  if (!iso) return "No due date";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const dueDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const diffDays = Math.round((dueDay - today) / 86400000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function isLowScore(item, threshold) {
  if (item.percent == null) return false;
  if (item.percent < threshold) return true;
  if (item.course_average != null && item.course_average - item.percent >= 15) return true;
  return false;
}

function renderSparkline(history, color) {
  if (!Array.isArray(history) || history.length < 2) {
    return '<div class="cgp-spark-empty">Building trend…</div>';
  }
  const scores = history.map((pt) => Number(pt.score)).filter((v) => Number.isFinite(v));
  if (scores.length < 2) return '<div class="cgp-spark-empty">Building trend…</div>';
  const w = 120;
  const h = 30;
  const padX = 3;
  const padY = 4;
  const minVal = Math.min(...scores);
  const maxVal = Math.max(...scores);
  const span = Math.max(6, maxVal - minVal);
  const low = Math.max(0, minVal - span * 0.15);
  const high = Math.min(105, maxVal + span * 0.15);
  const range = Math.max(1, high - low);

  const coords = scores.map((s, idx) => {
    const x = padX + (idx / (scores.length - 1)) * (w - padX * 2);
    const y = padY + (1 - (s - low) / range) * (h - padY * 2);
    return [x, y];
  });
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lx, ly] = coords[coords.length - 1];
  const area = `${coords[0][0].toFixed(1)},${h} ${poly} ${lx.toFixed(1)},${h}`;

  return `
    <svg class="cgp-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="${area}" fill="${color}" fill-opacity="0.14"></polygon>
      <polyline points="${poly}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></polyline>
      <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.8" fill="${color}"></circle>
    </svg>`;
}

function renderRadar(gradedCourses, accent) {
  // Fallback for <3 graded classes: horizontal bar chart
  if (gradedCourses.length < 3) {
    if (!gradedCourses.length) {
      return '<div class="cgp-empty-box">No graded classes yet for this student.</div>';
    }
    const bars = gradedCourses
      .map((c) => {
        const pct = Math.max(0, Math.min(100, Number(c.current_score) || 0));
        const letter = c.current_grade ? `${esc(c.current_grade)} · ` : "";
        return `
          <div class="cgp-fallback-row">
            <div class="cgp-fallback-top">
              <span class="cgp-fallback-name"><span class="cgp-dot" style="background:${c._color}"></span>${esc(c.course_name)}</span>
              <span class="cgp-fallback-val">${letter}${fmtScore(c.current_score)}%</span>
            </div>
            <div class="cgp-fallback-track">
              <div class="cgp-fallback-fill" style="width:${pct.toFixed(1)}%; background:${c._color};"></div>
              <span class="cgp-fallback-mark" style="left:60%"></span>
              <span class="cgp-fallback-mark" style="left:70%"></span>
              <span class="cgp-fallback-mark" style="left:80%"></span>
              <span class="cgp-fallback-mark" style="left:90%"></span>
            </div>
          </div>`;
      })
      .join("");
    return `
      <div class="cgp-fallback-bars" data-radar-fallback="bars">
        ${bars}
        <div class="cgp-fallback-scale"><span>0%</span><span>60%</span><span>70%</span><span>80%</span><span>90%</span><span>100%</span></div>
        <p class="cgp-fallback-note">Radar chart appears when 3 or more classes have grades.</p>
      </div>`;
  }

  const items = gradedCourses.slice(0, 9);
  const n = items.length;
  const W = 460;
  const H = 366;
  const cx = 230;
  const cy = 188;
  const R = 110;
  const rings = [60, 70, 80, 90, 100];

  // Map 50..100 onto 0.08..1.0 radius so typical grades (60-100) have clear visual separation.
  const radiusFor = (score) => {
    const clamped = Math.max(50, Math.min(100, Number(score) || 50));
    const ratio = 0.1 + ((clamped - 50) / 50) * 0.9;
    return ratio * R;
  };

  const angleFor = (idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / n;

  const ringPolys = rings
    .map((val) => {
      const rr = radiusFor(val);
      const pts = items
        .map((_, idx) => {
          const a = angleFor(idx);
          return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
        })
        .join(" ");
      return `<polygon points="${pts}" class="cgp-radar-ring${val === 100 ? " is-outer" : ""}"></polygon>`;
    })
    .join("");

  const spokes = items
    .map((_, idx) => {
      const a = angleFor(idx);
      const x2 = cx + R * Math.cos(a);
      const y2 = cy + R * Math.sin(a);
      return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="cgp-radar-spoke"></line>`;
    })
    .join("");

  const ringLabels = rings
    .map((val) => {
      const rr = radiusFor(val);
      const y = cy - rr + 3;
      return `<text x="${cx + 5}" y="${y.toFixed(1)}" class="cgp-radar-tick">${val}</text>`;
    })
    .join("");

  const dataCoords = items.map((c, idx) => {
    const a = angleFor(idx);
    const rr = radiusFor(c.current_score);
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a), a];
  });
  const dataPoly = dataCoords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

  const dots = dataCoords
    .map(
      ([x, y], idx) =>
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${items[idx]._color}" stroke="var(--cgp-surface)" stroke-width="2"></circle>`
    )
    .join("");

  const labels = items
    .map((c, idx) => {
      const a = angleFor(idx);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const labelR = R + 22;
      const lx = cx + labelR * cos;
      const ly = cy + labelR * sin;
      let anchor = "middle";
      if (cos > 0.22) anchor = "start";
      else if (cos < -0.22) anchor = "end";
      const dyName = sin < -0.6 ? -14 : sin > 0.6 ? 12 : -2;
      const dyVal = dyName + 15;
      const shortName = truncate(c.course_name, n >= 7 ? 13 : 16);
      return `
        <g class="cgp-radar-label">
          <text x="${lx.toFixed(1)}" y="${(ly + dyName).toFixed(1)}" text-anchor="${anchor}" class="cgp-radar-course" fill="${c._color}">${esc(shortName)}</text>
          <text x="${lx.toFixed(1)}" y="${(ly + dyVal).toFixed(1)}" text-anchor="${anchor}" class="cgp-radar-pct">${fmtScore(c.current_score)}%${c.current_grade ? " · " + esc(c.current_grade) : ""}</text>
        </g>`;
    })
    .join("");

  return `
    <svg class="cgp-radar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Course grade radar chart">
      ${ringPolys}
      ${spokes}
      <polygon points="${dataPoly}" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="2.8" stroke-linejoin="round"></polygon>
      ${ringLabels}
      ${dots}
      ${labels}
    </svg>`;
}

function parentStyles() {
  return `
    @font-face {
      font-family: "Lexend";
      src: url("${FONT_URL}") format("truetype");
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }
    :host {
      display: block;
      font-family: ${FONT_STACK};
      --cgp-bg: var(--card-background-color, #ffffff);
      --cgp-surface: color-mix(in srgb, var(--primary-text-color, #1b1f24) 3.5%, var(--cgp-bg));
      --cgp-surface-strong: color-mix(in srgb, var(--primary-text-color, #1b1f24) 6.5%, var(--cgp-bg));
      --cgp-text: var(--primary-text-color, #1b1f24);
      --cgp-muted: var(--secondary-text-color, #5c6570);
      --cgp-line: color-mix(in srgb, var(--cgp-text) 12%, transparent);
      --cgp-good: #0a8754;
      --cgp-good-bg: color-mix(in srgb, #0a8754 14%, var(--cgp-bg));
      --cgp-warn: #c46a00;
      --cgp-warn-bg: color-mix(in srgb, #e69f00 16%, var(--cgp-bg));
      --cgp-bad: #c62828;
      --cgp-bad-bg: color-mix(in srgb, #c62828 13%, var(--cgp-bg));
    }
    ha-card {
      display: block;
      background: var(--cgp-bg);
      color: var(--cgp-text);
      padding: clamp(14px, 2vw, 22px);
      border-radius: var(--ha-card-border-radius, 16px);
      box-sizing: border-box;
      container-type: inline-size;
    }
    * { box-sizing: border-box; }
    .cgp-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 16px;
      padding-bottom: 14px;
      margin-bottom: 16px;
      border-bottom: 1.5px solid var(--cgp-line);
    }
    .cgp-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .cgp-title {
      margin: 0;
      font-size: clamp(1.2rem, 2.2cqw, 1.55rem);
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .cgp-summary-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .cgp-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      background: var(--cgp-surface-strong);
      color: var(--cgp-text);
      white-space: nowrap;
    }
    .cgp-pill.is-bad { background: var(--cgp-bad-bg); color: var(--cgp-bad); }
    .cgp-pill.is-good { background: var(--cgp-good-bg); color: var(--cgp-good); }
    .cgp-pill.is-accent { background: color-mix(in srgb, var(--cgp-accent, #0072B2) 15%, var(--cgp-bg)); color: var(--cgp-accent, #0072B2); }

    .cgp-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .cgp-chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1.5px solid var(--cgp-line);
      background: var(--cgp-surface);
      color: var(--cgp-text);
      font-family: inherit;
      font-size: 0.9rem;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
    }
    .cgp-chip:hover { border-color: var(--chip-accent, var(--cgp-accent)); }
    .cgp-chip.is-active {
      background: var(--chip-accent, #0072B2);
      border-color: var(--chip-accent, #0072B2);
      color: #ffffff;
    }
    .cgp-chip-avg {
      font-size: 0.78rem;
      font-weight: 700;
      opacity: 0.85;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 14%, transparent);
    }

    .cgp-top-grid {
      display: grid;
      grid-template-columns: minmax(320px, 430px) minmax(0, 1fr);
      gap: 16px;
      margin-bottom: 16px;
      align-items: stretch;
    }
    .cgp-top-grid.is-single {
      grid-template-columns: minmax(0, 1fr);
    }
    .cgp-bottom-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    .cgp-bottom-grid.is-single {
      grid-template-columns: minmax(0, 1fr);
    }
    .cgp-side-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
    }

    .cgp-panel {
      background: var(--cgp-surface);
      border: 1px solid var(--cgp-line);
      border-radius: 14px;
      padding: 14px 16px;
      min-width: 0;
    }
    .cgp-panel-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin: 0 0 12px;
    }
    .cgp-panel-title {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .cgp-panel-sub {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--cgp-muted);
    }

    /* Radar */
    .cgp-radar-wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 290px;
    }
    .cgp-radar-svg {
      width: 100%;
      max-width: 440px;
      height: auto;
      display: block;
      overflow: visible;
    }
    .cgp-radar-ring {
      fill: none;
      stroke: var(--cgp-line);
      stroke-width: 1.1;
    }
    .cgp-radar-ring.is-outer {
      stroke: color-mix(in srgb, var(--cgp-text) 24%, transparent);
      stroke-width: 1.4;
    }
    .cgp-radar-spoke {
      stroke: var(--cgp-line);
      stroke-width: 1;
    }
    .cgp-radar-tick {
      font-size: 10px;
      font-weight: 600;
      fill: var(--cgp-muted);
    }
    .cgp-radar-course {
      font-size: 12px;
      font-weight: 750;
    }
    .cgp-radar-pct {
      font-size: 11px;
      font-weight: 650;
      fill: var(--cgp-muted);
    }

    /* Fallback horizontal bars (<3 classes) */
    .cgp-fallback-bars {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 6px 2px;
    }
    .cgp-fallback-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 5px;
      font-size: 0.9rem;
      font-weight: 700;
    }
    .cgp-fallback-name {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .cgp-fallback-val {
      font-weight: 800;
      white-space: nowrap;
    }
    .cgp-fallback-track {
      position: relative;
      height: 16px;
      border-radius: 999px;
      background: var(--cgp-surface-strong);
      overflow: hidden;
    }
    .cgp-fallback-fill {
      height: 100%;
      border-radius: 999px;
    }
    .cgp-fallback-mark {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 1px;
      background: color-mix(in srgb, var(--cgp-bg) 55%, transparent);
    }
    .cgp-fallback-scale {
      display: flex;
      justify-content: space-between;
      font-size: 0.72rem;
      color: var(--cgp-muted);
      font-weight: 600;
    }
    .cgp-fallback-note {
      margin: 4px 0 0;
      font-size: 0.76rem;
      color: var(--cgp-muted);
    }

    /* Class grade tiles */
    .cgp-tiles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 10px;
    }
    .cgp-tile {
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 5px solid var(--tile-color, #0072B2);
      border-radius: 12px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .cgp-tile-course {
      font-size: 0.84rem;
      font-weight: 750;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cgp-tile-main {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
    }
    .cgp-tile-grade {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .cgp-tile-letter {
      font-size: 1.45rem;
      font-weight: 850;
      line-height: 1;
      letter-spacing: -0.02em;
    }
    .cgp-tile-pct {
      font-size: 0.92rem;
      font-weight: 700;
      color: var(--cgp-muted);
    }
    .cgp-tile-nograde {
      font-size: 0.86rem;
      font-weight: 650;
      color: var(--cgp-muted);
      padding: 4px 0;
    }
    .cgp-delta {
      font-size: 0.72rem;
      font-weight: 800;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .cgp-delta.is-up { background: var(--cgp-good-bg); color: var(--cgp-good); }
    .cgp-delta.is-down { background: var(--cgp-bad-bg); color: var(--cgp-bad); }
    .cgp-delta.is-flat { background: var(--cgp-surface-strong); color: var(--cgp-muted); }
    .cgp-spark {
      width: 100%;
      height: 28px;
      display: block;
    }
    .cgp-spark-empty {
      font-size: 0.72rem;
      color: var(--cgp-muted);
      height: 28px;
      display: flex;
      align-items: center;
    }

    /* Recently graded feed */
    .cgp-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cgp-graded-row {
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 5px solid var(--row-color, #0072B2);
      border-radius: 11px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .cgp-graded-row.is-low {
      border-color: color-mix(in srgb, var(--cgp-bad) 36%, var(--cgp-line));
      background: color-mix(in srgb, var(--cgp-bad) 4.5%, var(--cgp-bg));
    }
    .cgp-graded-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .cgp-graded-info { min-width: 0; flex: 1; }
    .cgp-graded-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-size: 0.75rem;
      font-weight: 650;
      color: var(--cgp-muted);
      margin-bottom: 2px;
    }
    .cgp-graded-name {
      font-size: 0.92rem;
      font-weight: 750;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .cgp-score-col {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      white-space: nowrap;
    }
    .cgp-score-pct {
      font-size: 1rem;
      font-weight: 850;
      line-height: 1.1;
    }
    .cgp-score-pct.is-low { color: var(--cgp-bad); }
    .cgp-score-frac {
      font-size: 0.74rem;
      font-weight: 650;
      color: var(--cgp-muted);
    }
    .cgp-low-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--cgp-bad-bg);
      color: var(--cgp-bad);
      font-size: 0.7rem;
      font-weight: 800;
    }
    .cgp-comment-toggle {
      align-self: flex-start;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid var(--cgp-line);
      background: var(--cgp-surface);
      color: var(--cgp-text);
      font-family: inherit;
      font-size: 0.76rem;
      font-weight: 700;
      cursor: pointer;
    }
    .cgp-comment-toggle:hover {
      background: var(--cgp-surface-strong);
    }
    .cgp-comment-body {
      margin-top: 2px;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--cgp-surface);
      border-left: 3px solid var(--row-color, #0072B2);
      font-size: 0.82rem;
      line-height: 1.4;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .cgp-comment-body[hidden] { display: none; }
    .cgp-comment-author {
      font-weight: 800;
      font-size: 0.75rem;
      color: var(--cgp-muted);
    }

    /* Missing & Upcoming compact rows */
    .cgp-item-row {
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 4px solid var(--row-color, #0072B2);
      border-radius: 10px;
      padding: 9px 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .cgp-item-main { min-width: 0; flex: 1; }
    .cgp-item-sub {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-size: 0.74rem;
      font-weight: 650;
      color: var(--cgp-muted);
      margin-bottom: 2px;
    }
    .cgp-item-name {
      font-size: 0.88rem;
      font-weight: 750;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .cgp-item-right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 3px;
      white-space: nowrap;
    }
    .cgp-pts-badge {
      font-size: 0.86rem;
      font-weight: 850;
    }
    .cgp-late-badge {
      font-size: 0.7rem;
      font-weight: 800;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--cgp-bad-bg);
      color: var(--cgp-bad);
    }
    .cgp-major-badge {
      font-size: 0.68rem;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--cgp-warn-bg);
      color: var(--cgp-warn);
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .cgp-due-pill {
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--cgp-muted);
    }
    .cgp-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 999px;
      flex: none;
    }
    .cgp-empty-box {
      padding: 14px;
      border-radius: 10px;
      background: var(--cgp-bg);
      border: 1px dashed var(--cgp-line);
      font-size: 0.84rem;
      font-weight: 650;
      color: var(--cgp-muted);
      text-align: center;
    }
    .cgp-empty-box.is-good {
      color: var(--cgp-good);
      border-color: color-mix(in srgb, var(--cgp-good) 35%, transparent);
      background: var(--cgp-good-bg);
    }

    @container (max-width: 920px) {
      .cgp-top-grid { grid-template-columns: minmax(0, 1fr); }
      .cgp-bottom-grid { grid-template-columns: minmax(0, 1fr); }
    }
    @media (max-width: 920px) {
      .cgp-top-grid { grid-template-columns: minmax(0, 1fr); }
      .cgp-bottom-grid { grid-template-columns: minmax(0, 1fr); }
    }
    @container (max-width: 560px) {
      .cgp-tiles-grid { grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); }
      .cgp-header { gap: 10px; }
      .cgp-chip { padding: 7px 11px; font-size: 0.84rem; }
    }
  `;
}

class CanvasGradesParentCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("canvas-grades-parent-editor");
  }

  static getStubConfig() {
    return {
      title: "Canvas Grades (Parent)",
      show_radar: true,
      show_tiles: true,
      show_recent: true,
      show_missing: true,
      show_upcoming: true,
      low_score_threshold: 70,
    };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = { ...DEFAULT_CONFIG };
    this._hass = null;
    this._selectedStudentId = null;
    this._expandedComments = new Set();
    this._lastSignature = "";
  }

  setConfig(config) {
    this._config = {
      ...DEFAULT_CONFIG,
      ...(config || {}),
      low_score_threshold: Number(config?.low_score_threshold ?? DEFAULT_CONFIG.low_score_threshold) || 70,
    };
    this._lastSignature = "";
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const sig = this._stateSignature();
    if (sig !== this._lastSignature) {
      this._lastSignature = sig;
      this._render();
    }
  }

  getCardSize() {
    return 8;
  }

  selectStudent(studentId) {
    this._selectedStudentId = String(studentId);
    this._render();
  }

  expandComment(commentKey) {
    const key = String(commentKey);
    this._expandedComments.add(key);
    const btn = this.shadowRoot?.querySelector(`[data-comment-toggle="${CSS.escape(key)}"]`);
    const body = this.shadowRoot?.querySelector(`[data-comment-body="${CSS.escape(key)}"]`);
    if (btn && body) {
      body.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      const arrow = btn.querySelector(".cgp-arrow");
      if (arrow) arrow.textContent = "▴";
    } else {
      this._render();
    }
  }

  _stateSignature() {
    if (!this._hass?.states) return "";
    const g = this._hass.states[this._config.grades_entity];
    const s = this._hass.states[this._config.students_entity];
    return `${g?.last_updated || ""}|${g?.state || ""}|${s?.last_updated || ""}|${s?.state || ""}`;
  }

  _now() {
    if (this._hass?.canvasPreviewNow) {
      const d = new Date(this._hass.canvasPreviewNow);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  }

  _data() {
    const states = this._hass?.states || {};
    const gradesState = states[this._config.grades_entity]?.attributes || {};
    const studentsAttr = states[this._config.students_entity]?.attributes || {};
    const students = Array.isArray(studentsAttr.student)
      ? studentsAttr.student
      : Array.isArray(studentsAttr.students)
        ? studentsAttr.students
        : [];
    return {
      students,
      courseGrades: Array.isArray(gradesState.course_grades) ? gradesState.course_grades : [],
      recentlyGraded: Array.isArray(gradesState.recently_graded) ? gradesState.recently_graded : [],
      missingWork: Array.isArray(gradesState.missing_work) ? gradesState.missing_work : [],
      upcomingBig: Array.isArray(gradesState.upcoming_big) ? gradesState.upcoming_big : [],
      studentSummaries: Array.isArray(gradesState.student_summaries) ? gradesState.student_summaries : [],
    };
  }

  _resolveStudent(students) {
    if (!students.length) return null;
    if (this._selectedStudentId && students.some((s) => String(s.id) === this._selectedStudentId)) {
      return students.find((s) => String(s.id) === this._selectedStudentId);
    }
    const preferred = String(this._config.default_student || "").trim().toLowerCase();
    if (preferred) {
      const match = students.find((s) =>
        [s.short_name, s.name, s.id].some((v) => String(v || "").trim().toLowerCase() === preferred)
      );
      if (match) {
        this._selectedStudentId = String(match.id);
        return match;
      }
    }
    this._selectedStudentId = String(students[0].id);
    return students[0];
  }

  _render() {
    if (!this.shadowRoot) return;
    const { students, courseGrades, recentlyGraded, missingWork, upcomingBig, studentSummaries } = this._data();
    const now = this._now();

    if (!students.length) {
      this.shadowRoot.innerHTML = `
        <style>${parentStyles()}</style>
        <ha-card>
          <div class="cgp-header"><h2 class="cgp-title">${esc(this._config.title)}</h2></div>
          <div class="cgp-empty-box">Waiting for Canvas grade data (<code>${esc(this._config.grades_entity)}</code>)…</div>
        </ha-card>`;
      return;
    }

    const active = this._resolveStudent(students);
    const activeIdx = Math.max(0, students.findIndex((s) => String(s.id) === String(active.id)));
    const activeId = String(active.id);
    const accent = STUDENT_ACCENTS[activeIdx % STUDENT_ACCENTS.length];
    const summaryById = new Map(studentSummaries.map((s) => [String(s.student_id), s]));
    const activeSummary = summaryById.get(activeId) || {};

    const sCourses = courseGrades
      .filter((c) => String(c.student_id) === activeId)
      .map((c, idx) => ({ ...c, _color: courseColor(c.course_id, c.color, idx) }));
    const gradedCourses = sCourses.filter((c) => c.current_score != null);
    const sRecent = recentlyGraded
      .filter((r) => String(r.student_id) === activeId)
      .map((r, idx) => ({ ...r, _color: courseColor(r.course_id, r.color, idx) }));
    const sMissing = missingWork
      .filter((m) => String(m.student_id) === activeId)
      .map((m, idx) => ({ ...m, _color: courseColor(m.course_id, m.color, idx) }));
    const sUpcoming = upcomingBig
      .filter((u) => String(u.student_id) === activeId)
      .map((u, idx) => ({ ...u, _color: courseColor(u.course_id, u.color, idx) }));

    const avg = activeSummary.overall_average ?? (
      gradedCourses.length
        ? Math.round((gradedCourses.reduce((acc, c) => acc + Number(c.current_score), 0) / gradedCourses.length) * 10) / 10
        : null
    );
    const missingPts = Math.round(sMissing.reduce((acc, m) => acc + Number(m.points_possible || 0), 0));

    const chipsHtml =
      students.length > 1
        ? `<div class="cgp-chips" role="tablist" aria-label="Select student">${students
            .map((s, idx) => {
              const sid = String(s.id);
              const isActive = sid === activeId;
              const sum = summaryById.get(sid);
              const chipAccent = STUDENT_ACCENTS[idx % STUDENT_ACCENTS.length];
              const avgTag = sum?.overall_average != null ? `<span class="cgp-chip-avg">${fmtScore(sum.overall_average)}%</span>` : "";
              return `<button type="button" class="cgp-chip${isActive ? " is-active" : ""}" style="--chip-accent:${chipAccent}" data-student-id="${esc(sid)}" role="tab" aria-selected="${isActive}">${esc(s.short_name || s.name)}${avgTag}</button>`;
            })
            .join("")}</div>`
        : "";

    const radarPanel = this._config.show_radar
      ? `<section class="cgp-panel" data-section="radar">
          <div class="cgp-panel-head">
            <h3 class="cgp-panel-title">Grade Radar</h3>
            <span class="cgp-panel-sub">${gradedCourses.length} of ${sCourses.length} classes graded</span>
          </div>
          <div class="cgp-radar-wrap">${renderRadar(gradedCourses, accent)}</div>
        </section>`
      : "";

    const tilesPanel = this._config.show_tiles
      ? `<section class="cgp-panel" data-section="tiles">
          <div class="cgp-panel-head">
            <h3 class="cgp-panel-title">Class Grades &amp; Trends</h3>
            <span class="cgp-panel-sub">7-day change &amp; history</span>
          </div>
          <div class="cgp-tiles-grid">${sCourses
            .map((c) => {
              let deltaHtml = "";
              if (c.has_grade && c.trend_7d != null) {
                const d = Number(c.trend_7d);
                if (d >= 0.1) deltaHtml = `<span class="cgp-delta is-up">▲ +${d.toFixed(1)}%</span>`;
                else if (d <= -0.1) deltaHtml = `<span class="cgp-delta is-down">▼ ${d.toFixed(1)}%</span>`;
                else deltaHtml = '<span class="cgp-delta is-flat">Steady</span>';
              }
              const gradeBody = c.current_score != null
                ? `<div class="cgp-tile-main">
                    <div class="cgp-tile-grade">
                      <span class="cgp-tile-letter">${esc(c.current_grade || fmtScore(c.current_score) + "%")}</span>
                      ${c.current_grade ? `<span class="cgp-tile-pct">${fmtScore(c.current_score)}%</span>` : ""}
                    </div>
                    ${deltaHtml}
                  </div>
                  ${renderSparkline(c.history, c._color)}`
                : '<div class="cgp-tile-nograde">No grade yet</div>';
              return `
                <div class="cgp-tile" style="--tile-color:${c._color}">
                  <div class="cgp-tile-course" title="${esc(c.course_name)}">${esc(c.course_name)}</div>
                  ${gradeBody}
                </div>`;
            })
            .join("")}</div>
        </section>`
      : "";

    const threshold = this._config.low_score_threshold;
    const recentPanel = this._config.show_recent
      ? `<section class="cgp-panel" data-section="recent">
          <div class="cgp-panel-head">
            <h3 class="cgp-panel-title">Recently Graded</h3>
            <span class="cgp-panel-sub">Newest first · flags &lt;${threshold}% or 15+ below avg</span>
          </div>
          ${sRecent.length
            ? `<div class="cgp-list">${sRecent
                .slice(0, 10)
                .map((item) => {
                  const low = isLowScore(item, threshold);
                  const comments = Array.isArray(item.comments) ? item.comments : [];
                  const cKey = `${activeId}:${item.assignment_id}`;
                  const isOpen = this._expandedComments.has(cKey);
                  const commentHtml = comments.length
                    ? `<button type="button" class="cgp-comment-toggle" data-comment-toggle="${esc(cKey)}" aria-expanded="${isOpen}">
                        <span>${comments.length === 1 ? "Teacher note" : `${comments.length} teacher notes`}</span>
                        <span class="cgp-arrow">${isOpen ? "▴" : "▾"}</span>
                      </button>
                      <div class="cgp-comment-body" data-comment-body="${esc(cKey)}" ${isOpen ? "" : "hidden"}>
                        ${comments
                          .map(
                            (cm) => `<div><div class="cgp-comment-author">${esc(cm.author || "Teacher")}</div><div>${esc(cm.comment)}</div></div>`
                          )
                          .join("")}
                      </div>`
                    : "";
                  const frac = item.points_possible != null ? `${fmtPts(item.score)} / ${fmtPts(item.points_possible)} pts` : `${fmtPts(item.score)} pts`;
                  return `
                    <div class="cgp-graded-row${low ? " is-low" : ""}" style="--row-color:${item._color}">
                      <div class="cgp-graded-top">
                        <div class="cgp-graded-info">
                          <div class="cgp-graded-meta">
                            <span>${esc(item.course_name)}</span>
                            <span>·</span>
                            <span>${esc(relativeTime(item.graded_at, now))}</span>
                            ${low ? '<span class="cgp-low-badge">Low score</span>' : ""}
                          </div>
                          <div class="cgp-graded-name">${esc(item.assignment_name)}</div>
                        </div>
                        <div class="cgp-score-col">
                          <span class="cgp-score-pct${low ? " is-low" : ""}">${item.percent != null ? fmtScore(item.percent) + "%" : esc(item.grade || fmtPts(item.score))}</span>
                          <span class="cgp-score-frac">${frac}</span>
                        </div>
                      </div>
                      ${commentHtml}
                    </div>`;
                })
                .join("")}</div>`
            : '<div class="cgp-empty-box">No recently graded assignments yet.</div>'}
        </section>`
      : "";

    const missingPanel = this._config.show_missing
      ? `<section class="cgp-panel" data-section="missing">
          <div class="cgp-panel-head">
            <h3 class="cgp-panel-title">Missing Work</h3>
            <span class="cgp-panel-sub">${sMissing.length ? `${sMissing.length} item${sMissing.length === 1 ? "" : "s"} · ${missingPts} pts at stake` : "All caught up"}</span>
          </div>
          ${sMissing.length
            ? `<div class="cgp-list">${sMissing
                .map((m) => `
                  <div class="cgp-item-row" style="--row-color:${m._color}">
                    <div class="cgp-item-main">
                      <div class="cgp-item-sub">
                        <span class="cgp-dot" style="background:${m._color}"></span>
                        <span>${esc(m.course_name)}</span>
                      </div>
                      <div class="cgp-item-name">${esc(m.assignment_name)}</div>
                    </div>
                    <div class="cgp-item-right">
                      <span class="cgp-pts-badge">${fmtPts(m.points_possible)} pts</span>
                      ${m.days_late > 0 ? `<span class="cgp-late-badge">${m.days_late}d late</span>` : '<span class="cgp-late-badge">Missing</span>'}
                    </div>
                  </div>`)
                .join("")}</div>`
            : '<div class="cgp-empty-box is-good">All caught up — no missing assignments.</div>'}
        </section>`
      : "";

    const upcomingPanel = this._config.show_upcoming
      ? `<section class="cgp-panel" data-section="upcoming">
          <div class="cgp-panel-head">
            <h3 class="cgp-panel-title">Big Ones Coming Up</h3>
            <span class="cgp-panel-sub">Next 2 weeks · highest points</span>
          </div>
          ${sUpcoming.length
            ? `<div class="cgp-list">${sUpcoming
                .slice(0, 6)
                .map((u) => `
                  <div class="cgp-item-row" style="--row-color:${u._color}">
                    <div class="cgp-item-main">
                      <div class="cgp-item-sub">
                        <span class="cgp-dot" style="background:${u._color}"></span>
                        <span>${esc(u.course_name)}</span>
                        ${u.is_major && u.major_tag ? `<span class="cgp-major-badge">${esc(u.major_tag)}</span>` : ""}
                      </div>
                      <div class="cgp-item-name">${esc(u.assignment_name)}</div>
                    </div>
                    <div class="cgp-item-right">
                      <span class="cgp-pts-badge">${fmtPts(u.points_possible)} pts</span>
                      <span class="cgp-due-pill">${esc(formatDueShort(u.due_at, now))}</span>
                    </div>
                  </div>`)
                .join("")}</div>`
            : '<div class="cgp-empty-box">No major assignments due in the next two weeks.</div>'}
        </section>`
      : "";

    const hasTop = radarPanel || tilesPanel;
    const topSingle = !(radarPanel && tilesPanel);
    const hasSide = missingPanel || upcomingPanel;
    const hasBottom = recentPanel || hasSide;
    const bottomSingle = !(recentPanel && hasSide);

    this.shadowRoot.innerHTML = `
      <style>${parentStyles()}</style>
      <ha-card style="--cgp-accent:${accent}">
        <header class="cgp-header">
          <div class="cgp-title-wrap">
            <h2 class="cgp-title">${esc(this._config.title)}</h2>
            <div class="cgp-summary-pills">
              ${avg != null ? `<span class="cgp-pill is-accent">${esc(active.short_name || active.name)} · Avg ${fmtScore(avg)}%</span>` : `<span class="cgp-pill is-accent">${esc(active.short_name || active.name)}</span>`}
              ${sMissing.length ? `<span class="cgp-pill is-bad">${sMissing.length} missing · ${missingPts} pts</span>` : '<span class="cgp-pill is-good">0 missing</span>'}
              <span class="cgp-pill">${sRecent.length} graded</span>
            </div>
          </div>
          ${chipsHtml}
        </header>
        ${hasTop ? `<div class="cgp-top-grid${topSingle ? " is-single" : ""}">${radarPanel}${tilesPanel}</div>` : ""}
        ${hasBottom ? `<div class="cgp-bottom-grid${bottomSingle ? " is-single" : ""}">${recentPanel}${hasSide ? `<div class="cgp-side-stack">${missingPanel}${upcomingPanel}</div>` : ""}</div>` : ""}
      </ha-card>`;

    this.shadowRoot.querySelectorAll("[data-student-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._selectedStudentId = btn.getAttribute("data-student-id");
        this._render();
      });
    });

    this.shadowRoot.querySelectorAll("[data-comment-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-comment-toggle");
        const body = this.shadowRoot.querySelector(`[data-comment-body="${CSS.escape(key)}"]`);
        if (!body) return;
        const willOpen = body.hidden;
        body.hidden = !willOpen;
        btn.setAttribute("aria-expanded", String(willOpen));
        const arrow = btn.querySelector(".cgp-arrow");
        if (arrow) arrow.textContent = willOpen ? "▴" : "▾";
        if (willOpen) this._expandedComments.add(key);
        else this._expandedComments.delete(key);
      });
    });
  }
}

class CanvasGradesParentEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = { ...DEFAULT_CONFIG };
  }

  setConfig(config) {
    this._config = { ...DEFAULT_CONFIG, ...(config || {}) };
    this._render();
  }

  _render() {
    const c = this._config;
    this.shadowRoot.innerHTML = `
      <style>
        .ed { display: grid; gap: 12px; padding: 6px 0; font-family: ${FONT_STACK}; color: var(--primary-text-color, #1b1f24); }
        label.field { display: grid; gap: 4px; font-size: 0.9rem; font-weight: 600; }
        input[type="text"], input[type="number"] {
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
          background: var(--card-background-color, #ffffff);
          color: inherit;
          font: inherit;
        }
        fieldset {
          border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
          border-radius: 10px;
          padding: 10px 12px;
          margin: 0;
          display: grid;
          gap: 8px;
        }
        legend { font-size: 0.86rem; font-weight: 700; padding: 0 4px; }
        label.check { display: flex; align-items: center; gap: 8px; font-size: 0.88rem; font-weight: 500; cursor: pointer; }
        .hint { font-size: 0.78rem; font-weight: 400; color: var(--secondary-text-color, #5c6570); }
      </style>
      <div class="ed">
        <label class="field">Card title
          <input data-key="title" type="text" value="${esc(c.title)}">
        </label>
        <fieldset>
          <legend>Sections to show</legend>
          <label class="check"><input data-key="show_radar" type="checkbox" ${c.show_radar !== false ? "checked" : ""}> Grade radar chart</label>
          <label class="check"><input data-key="show_tiles" type="checkbox" ${c.show_tiles !== false ? "checked" : ""}> Class grade tiles &amp; trend sparklines</label>
          <label class="check"><input data-key="show_recent" type="checkbox" ${c.show_recent !== false ? "checked" : ""}> Recently graded feed &amp; teacher comments</label>
          <label class="check"><input data-key="show_missing" type="checkbox" ${c.show_missing !== false ? "checked" : ""}> Missing work</label>
          <label class="check"><input data-key="show_upcoming" type="checkbox" ${c.show_upcoming !== false ? "checked" : ""}> Big assignments coming up</label>
        </fieldset>
        <label class="field">Flag scores below (%)
          <input data-key="low_score_threshold" type="number" min="40" max="95" value="${esc(c.low_score_threshold ?? 70)}">
          <span class="hint">Also flags scores 15 or more points below that class's current average.</span>
        </label>
        <label class="field">Student shown first
          <input data-key="default_student" type="text" value="${esc(c.default_student ?? "")}" placeholder="First student">
          <span class="hint">Leave blank to start with the first student.</span>
        </label>
      </div>`;

    this.shadowRoot.querySelectorAll("[data-key]").forEach((input) => {
      input.addEventListener("change", () => this._changed(input));
    });
  }

  _changed(input) {
    const key = input.getAttribute("data-key");
    let value;
    if (input.type === "checkbox") value = Boolean(input.checked);
    else if (input.type === "number") {
      value = Number(input.value);
      if (!Number.isFinite(value)) return;
    } else {
      value = input.value;
    }
    this._config = { ...this._config, [key]: value };
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      })
    );
  }
}

if (!customElements.get("canvas-grades-parent-editor")) {
  customElements.define("canvas-grades-parent-editor", CanvasGradesParentEditor);
}
if (!customElements.get("canvas-grades-parent")) {
  customElements.define("canvas-grades-parent", CanvasGradesParentCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "canvas-grades-parent")) {
  window.customCards.push({
    type: "canvas-grades-parent",
    name: "Canvas Grades (Parent)",
    description: "Parent-only grade radar, class trends, recently graded feed, missing work, and upcoming big assignments.",
    preview: true,
    documentationURL: "",
  });
}

export { PARENT_CARD_VERSION };
