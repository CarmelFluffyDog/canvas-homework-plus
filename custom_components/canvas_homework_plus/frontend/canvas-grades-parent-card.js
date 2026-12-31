/**
 * Canvas Grades (Parent) Lovelace card.
 *
 * Registered as: custom:canvas-grades-parent
 * Parent-oriented view: grade radar (with <3 class bar fallback), class grade
 * tiles with sparklines & 3-week (21-day) deltas, recently graded feed with expandable
 * teacher comments & low-score flags, missing work, and upcoming big items.
 *
 * No external libraries or CDN imports. Inline SVG + bundled Lexend font.
 */

const PARENT_CARD_VERSION = "1.1.10";

const FONT_URL = (() => {
  try {
    return new URL("./fonts/lexend-latin-variable.ttf", import.meta.url).href;
  } catch {
    return "/canvas_homework_plus/frontend/fonts/lexend-latin-variable.ttf";
  }
})();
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
  big_lookahead_days: 14,
  big_min_points: 0,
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

function clampNumber(value, fallback, low, high) {
  const num = Number(value);
  if (value == null || value === "" || !Number.isFinite(num)) return fallback;
  return Math.min(high, Math.max(low, Math.round(num)));
}

function bigLookaheadDays(config) {
  return clampNumber(config?.big_lookahead_days, 14, 7, 60);
}

function bigMinPoints(config) {
  const num = Number(config?.big_min_points);
  if (config?.big_min_points == null || config?.big_min_points === "" || !Number.isFinite(num)) return 0;
  return Math.max(0, num);
}

function assignmentTitle(item) {
  const name = String(item?.assignment_name ?? "").trim();
  // Older snapshots could store the "Assignment <id>" placeholder; never show it.
  if (!name || /^Assignment\s+\d+$/.test(name)) return "Untitled assignment";
  return name;
}

function missingPointsLabel(item) {
  const possible = item?.points_possible;
  if (possible == null || possible === "" || !(Number(possible) > 0)) return "No points";
  const score = item?.score == null || item?.score === "" ? 0 : Number(item.score);
  return `${fmtPts(score)} / ${fmtPts(possible)} pts`;
}

function gradedScoreText(item) {
  // Returns { main, sub } for the score column. Never substitutes points possible for a missing score.
  const kind = item?.score_display;
  const possible = item?.points_possible;
  const hasPossible = possible != null && possible !== "" && Number(possible) > 0;
  const hasScore = item?.score != null && item?.score !== "" && Number.isFinite(Number(item.score));
  if (kind === "excused" || item?.excused) return { main: "Excused", sub: "" };
  if (kind === "pass_fail") {
    const g = String(item.grade || "").toLowerCase();
    const main = g === "complete" || g === "pass" ? "Complete" : g === "incomplete" || g === "fail" ? "Incomplete" : (item.grade || "Graded");
    return { main, sub: hasScore && hasPossible ? `${fmtPts(item.score)} / ${fmtPts(possible)} pts` : "" };
  }
  if (kind === "letter" && item.grade) {
    return {
      main: String(item.grade),
      sub: hasScore && hasPossible ? `${fmtPts(item.score)} / ${fmtPts(possible)} pts` : hasScore ? `${fmtPts(item.score)} pts` : "",
    };
  }
  if (!hasScore) return { main: item?.grade ? String(item.grade) : "Graded", sub: "" };
  const main = item.percent != null ? `${fmtScore(item.percent)}%` : (item.grade ? String(item.grade) : `${fmtPts(item.score)}`);
  const sub = hasPossible ? `${fmtPts(item.score)} / ${fmtPts(possible)} pts` : `${fmtPts(item.score)} pts`;
  return { main, sub };
}

function dayDiff(iso, nowDate) {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const dueDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  return Math.round((dueDay - today) / 86400000);
}

function isLowScore(item, threshold) {
  if (item.percent == null) return false;
  if (item.percent < threshold) return true;
  if (item.course_average != null && item.course_average - item.percent >= 15) return true;
  return false;
}

// Keep only snapshots from the last `days` days (relative to the newest snapshot).
function recentHistory(history, days = 21) {
  if (!Array.isArray(history) || !history.length) return [];
  const dated = history.filter((pt) => pt && pt.date);
  if (dated.length !== history.length) return history.slice(-days);
  const last = new Date(`${String(history[history.length - 1].date).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(last.getTime())) return history;
  const cutoff = last.getTime() - days * 86400000;
  return history.filter((pt) => {
    const d = new Date(`${String(pt.date).slice(0, 10)}T00:00:00`);
    return !Number.isNaN(d.getTime()) && d.getTime() >= cutoff;
  });
}

function formatSinceDate(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function renderSparkline(history, color) {
  history = recentHistory(history, 21);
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
        const letter = c.current_grade ? ` <span class="cgp-letter-pill" style="--pill-color:${c._color}">${esc(c.current_grade)}</span>` : "";
        const hasScore = c.current_score != null && Number.isFinite(Number(c.current_score));
        return `
          <div class="cgp-fallback-row">
            <div class="cgp-fallback-top">
              <span class="cgp-fallback-name"><span class="cgp-dot" style="background:${c._color}"></span>${esc(c.course_name)}</span>
              <span class="cgp-fallback-val">${hasScore ? `${fmtScore(c.current_score)}%${letter}` : (c.current_grade ? esc(c.current_grade) : "")}</span>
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
  const H = 400;
  const cx = 230;
  const cy = 200;
  const R = 182;
  const rings = [60, 70, 80, 90, 100];

  // Map 50..100 onto 0.1..1.0 radius so typical grades (60-100) have clear visual separation.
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
      const y = cy - rr + 4;
      return `<text x="${cx + 6}" y="${y.toFixed(1)}" class="cgp-radar-tick">${val}</text>`;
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
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="${items[idx]._color}" stroke="var(--cgp-surface)" stroke-width="2.5"></circle>`
    )
    .join("");

  // HTML labels (not SVG text) so type stays legible in CSS px and scales with the card.
  const labels = items
    .map((c, idx) => {
      const a = angleFor(idx);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const labelR = R + 16;
      const lx = ((cx + labelR * cos) / W) * 100;
      const ly = ((cy + labelR * sin) / H) * 100;
      let tx = "-50%";
      let ty = "-50%";
      let align = "center";
      if (cos > 0.25) {
        tx = "0%";
        align = "left";
      } else if (cos < -0.25) {
        tx = "-100%";
        align = "right";
      }
      if (Math.abs(cos) <= 0.25) ty = sin < 0 ? "-100%" : "0%";
      const lines = radarLabelLines(c.course_name);
      return `
        <div class="cgp-radar-label" style="left:${lx.toFixed(2)}%;top:${ly.toFixed(2)}%;transform:translate(${tx},${ty});text-align:${align}">
          <span class="cgp-radar-course" style="color:${c._color}">${lines.map((l) => esc(l)).join("<br>")}</span>
          <span class="cgp-radar-pct">${c.current_score != null && Number.isFinite(Number(c.current_score)) ? `${fmtScore(c.current_score)}%` : (c.current_grade ? esc(c.current_grade) : "")}${c.current_score != null && Number.isFinite(Number(c.current_score)) && c.current_grade ? ` <span class="cgp-letter-pill" style="--pill-color:${c._color}">${esc(c.current_grade)}</span>` : ""}</span>
        </div>`;
    })
    .join("");

  return `
    <div class="cgp-radar-stage">
      <svg class="cgp-radar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Course grade radar chart">
        ${ringPolys}
        ${spokes}
        <polygon points="${dataPoly}" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="3.2" stroke-linejoin="round"></polygon>
        ${ringLabels}
        ${dots}
      </svg>
      ${labels}
    </div>`;
}

const RADAR_ABBREV = {
  physical: "Phys.",
  education: "Ed.",
  science: "Sci.",
  sciences: "Sci.",
  history: "Hist.",
  mathematics: "Math",
  literature: "Lit.",
  language: "Lang.",
  studies: "Stud.",
  technology: "Tech.",
  computer: "Comp.",
  advanced: "Adv.",
  introduction: "Intro",
  economics: "Econ.",
  government: "Gov.",
  environmental: "Env.",
  american: "Amer.",
  chemistry: "Chem.",
  biology: "Bio.",
  engineering: "Eng.",
};

// Wrap a course name onto at most two lines instead of truncating with an ellipsis.
function radarLabelLines(name, maxChars = 13) {
  const raw = String(name || "").trim();
  if (!raw) return [""];
  if (raw.length <= maxChars) return [raw];
  const wrap = (words) => {
    const lines = [];
    let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (cand.length <= maxChars || !cur) {
        cur = cand;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  };
  let words = raw.split(/\s+/);
  let lines = wrap(words);
  if (lines.length > 2 || lines.some((l) => l.length > maxChars)) {
    words = words.map((w) => RADAR_ABBREV[w.toLowerCase()] || w);
    lines = wrap(words);
  }
  if (lines.length > 2) {
    lines = [lines[0], lines.slice(1).join(" ")];
  }
  return lines;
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
    /* Card picker / editor preview: keep it short with a fade instead of a very tall scrolling preview. */
    :host([data-picker-preview]) {
      display: block;
      max-height: 460px;
      overflow: hidden;
      position: relative;
      border-radius: var(--ha-card-border-radius, 12px);
    }
    :host([data-picker-preview])::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 90px;
      pointer-events: none;
      background: linear-gradient(to bottom, transparent, var(--ha-card-background, var(--card-background-color, #ffffff)));
    }
    ha-card {
      display: block;
      background: var(--cgp-bg);
      color: var(--cgp-text);
      padding: clamp(14px, 1.4cqw, 28px);
      border-radius: var(--ha-card-border-radius, 16px);
      box-sizing: border-box;
      container-type: inline-size;
      /* Type scale shared with the homework cards: scales with card width. */
      --cgp-fs-title: clamp(1.55rem, 1.05rem + 1.35cqw, 2.7rem);
      --cgp-fs-section: clamp(1.15rem, 0.9rem + 0.7cqw, 1.8rem);
      --cgp-fs-name: clamp(1.02rem, 0.86rem + 0.48cqw, 1.5rem);
      --cgp-fs-meta: clamp(0.88rem, 0.76rem + 0.3cqw, 1.15rem);
      --cgp-fs-letter: clamp(1.9rem, 1.3rem + 1.15cqw, 2.5rem);
      --cgp-fs-score: clamp(1.15rem, 0.9rem + 0.65cqw, 1.8rem);
      --cgp-fs-radar: clamp(0.95rem, 0.7rem + 0.5cqw, 1.35rem);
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
      font-size: var(--cgp-fs-title);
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
      padding: 4px 13px;
      border-radius: 999px;
      font-size: var(--cgp-fs-meta);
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
      padding: 9px 18px;
      border-radius: 999px;
      border: 1.5px solid var(--cgp-line);
      background: var(--cgp-surface);
      color: var(--cgp-text);
      font-family: inherit;
      font-size: var(--cgp-fs-name);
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
      font-size: var(--cgp-fs-meta);
      font-weight: 700;
      opacity: 0.85;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 14%, transparent);
    }

    .cgp-top-grid {
      display: grid;
      grid-template-columns: minmax(420px, 0.82fr) minmax(0, 1.18fr);
      gap: clamp(14px, 1cqw, 22px);
      margin-bottom: 16px;
      align-items: stretch;
    }
    .cgp-top-grid.is-single {
      grid-template-columns: minmax(0, 1fr);
    }
    .cgp-bottom-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: clamp(14px, 1cqw, 22px);
      align-items: start;
    }
    .cgp-bottom-grid.is-single {
      grid-template-columns: minmax(0, 1fr);
    }
    .cgp-side-stack {
      display: flex;
      flex-direction: column;
      gap: clamp(14px, 1cqw, 22px);
      min-width: 0;
    }

    .cgp-panel {
      background: var(--cgp-surface);
      border: 1px solid var(--cgp-line);
      border-radius: 14px;
      padding: clamp(12px, 1cqw, 22px) clamp(14px, 1.1cqw, 24px);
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
      white-space: nowrap;
      font-size: var(--cgp-fs-section);
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .cgp-panel-sub {
      font-size: var(--cgp-fs-meta);
      text-align: right;
      font-weight: 600;
      color: var(--cgp-muted);
    }

    /* Radar */
    .cgp-panel[data-section="radar"] {
      display: flex;
      flex-direction: column;
    }
    .cgp-radar-wrap {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 290px;
      container-type: inline-size;
    }
    /* Stage leaves side gutters for the HTML labels. */
    .cgp-radar-stage {
      position: relative;
      width: 74%;
      max-width: 820px;
    }
    .cgp-radar-svg {
      width: 100%;
      height: auto;
      display: block;
      overflow: visible;
    }
    .cgp-radar-label {
      position: absolute;
      display: flex;
      flex-direction: column;
      gap: 1px;
      line-height: 1.12;
      white-space: nowrap;
      pointer-events: none;
    }
    .cgp-radar-label .cgp-radar-course {
      display: block;
      font-size: var(--cgp-fs-radar);
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .cgp-radar-label .cgp-radar-pct {
      display: block;
      font-size: calc(var(--cgp-fs-radar) * 0.9);
      font-weight: 700;
      color: var(--cgp-text);
      opacity: 0.82;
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
      font-size: 11px;
      font-weight: 600;
      fill: var(--cgp-muted);
      opacity: 0.6;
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
      font-size: var(--cgp-fs-name);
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
      height: clamp(16px, 1.4cqw, 26px);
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
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr));
      gap: clamp(10px, 0.8cqw, 16px);
      flex: 1;
      align-content: stretch;
      grid-auto-rows: 1fr;
    }
    .cgp-panel[data-section="tiles"] {
      display: flex;
      flex-direction: column;
    }
    .cgp-tile {
      justify-content: center;
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 6px solid var(--tile-color, #0072B2);
      border-radius: 14px;
      padding: clamp(10px, 0.9cqw, 18px) clamp(12px, 1cqw, 20px);
      display: flex;
      flex-direction: column;
      gap: clamp(6px, 0.5cqw, 10px);
      min-width: 0;
    }
    .cgp-tile-course {
      font-size: var(--cgp-fs-name);
      font-weight: 750;
      line-height: 1.15;
      overflow-wrap: anywhere;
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
      font-size: var(--cgp-fs-letter);
      font-weight: 850;
      line-height: 1;
      letter-spacing: -0.02em;
    }
    .cgp-letter-pill {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 750;
      line-height: 1.35;
      letter-spacing: 0.01em;
      vertical-align: middle;
      color: var(--pill-color, var(--cgp-muted));
      background: color-mix(in srgb, var(--pill-color, var(--cgp-muted)) 14%, var(--cgp-bg));
      border: 1px solid color-mix(in srgb, var(--pill-color, var(--cgp-muted)) 28%, transparent);
    }
    .cgp-tile-pct {
      font-size: var(--cgp-fs-score);
      font-weight: 700;
      color: var(--cgp-muted);
    }
    .cgp-tile-nograde {
      font-size: var(--cgp-fs-name);
      font-weight: 650;
      color: var(--cgp-muted);
      padding: 4px 0;
    }
    .cgp-delta {
      font-size: var(--cgp-fs-meta);
      font-weight: 800;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .cgp-delta.is-up { background: var(--cgp-good-bg); color: var(--cgp-good); }
    .cgp-delta.is-down { background: var(--cgp-bad-bg); color: var(--cgp-bad); }
    .cgp-delta.is-flat { background: var(--cgp-surface-strong); color: var(--cgp-muted); }
    .cgp-delta-wrap {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      min-width: 0;
    }
    .cgp-since {
      font-size: calc(var(--cgp-fs-meta) * 0.82);
      font-weight: 600;
      color: var(--cgp-muted);
      opacity: 0.8;
      white-space: nowrap;
    }
    .cgp-spark {
      width: 100%;
      height: clamp(28px, 2.6cqw, 52px);
      display: block;
    }
    .cgp-spark-empty {
      font-size: var(--cgp-fs-meta);
      color: var(--cgp-muted);
      height: clamp(28px, 2.6cqw, 52px);
      display: flex;
      align-items: center;
    }

    /* Recently graded feed */
    .cgp-list {
      display: flex;
      flex-direction: column;
      gap: clamp(8px, 0.6cqw, 12px);
    }
    .cgp-graded-row {
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 6px solid var(--row-color, #0072B2);
      border-radius: 13px;
      padding: clamp(10px, 0.8cqw, 16px) clamp(12px, 1cqw, 20px);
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
      font-size: var(--cgp-fs-meta);
      font-weight: 650;
      color: var(--cgp-muted);
      margin-bottom: 3px;
    }
    .cgp-graded-name {
      font-size: var(--cgp-fs-name);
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
      font-size: var(--cgp-fs-score);
      font-weight: 850;
      line-height: 1.1;
    }
    .cgp-score-pct.is-low { color: var(--cgp-bad); }
    .cgp-score-frac {
      font-size: var(--cgp-fs-meta);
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
      font-size: calc(var(--cgp-fs-meta) * 0.92);
      font-weight: 800;
    }
    .cgp-comment-toggle {
      align-self: center;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid var(--cgp-line);
      background: var(--cgp-surface);
      color: var(--cgp-text);
      font-family: inherit;
      font-size: var(--cgp-fs-meta);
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
      font-size: var(--cgp-fs-meta);
      line-height: 1.45;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .cgp-comment-body[hidden] { display: none; }
    .cgp-comment-author {
      font-weight: 800;
      font-size: var(--cgp-fs-meta);
      color: var(--cgp-muted);
    }

    /* Missing & Upcoming compact rows */
    .cgp-item-row {
      background: var(--cgp-bg);
      border: 1px solid var(--cgp-line);
      border-left: 6px solid var(--row-color, #0072B2);
      border-radius: 13px;
      padding: clamp(10px, 0.8cqw, 16px) clamp(12px, 1cqw, 20px);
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
      font-size: var(--cgp-fs-meta);
      font-weight: 650;
      color: var(--cgp-muted);
      margin-bottom: 2px;
    }
    .cgp-item-name {
      font-size: var(--cgp-fs-name);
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
      font-size: var(--cgp-fs-score);
      font-weight: 850;
    }
    .cgp-late-badge {
      font-size: calc(var(--cgp-fs-meta) * 0.92);
      font-weight: 800;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--cgp-bad-bg);
      color: var(--cgp-bad);
    }
    .cgp-major-badge {
      font-size: calc(var(--cgp-fs-meta) * 0.9);
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--cgp-warn-bg);
      color: var(--cgp-warn);
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .cgp-due-pill {
      font-size: var(--cgp-fs-meta);
      font-weight: 700;
      color: var(--cgp-muted);
    }
    .cgp-dot {
      display: inline-block;
      width: 11px;
      height: 11px;
      border-radius: 999px;
      flex: none;
    }
    .cgp-empty-box {
      padding: 14px;
      border-radius: 10px;
      background: var(--cgp-bg);
      border: 1px dashed var(--cgp-line);
      font-size: var(--cgp-fs-name);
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
      .cgp-tiles-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); }
      .cgp-header { gap: 10px; }
      .cgp-chip { padding: 7px 12px; }
      .cgp-radar-stage { width: 52%; }
      .cgp-panel-head { flex-wrap: wrap; }
      .cgp-radar-label .cgp-radar-course { font-size: 0.86rem; }
      .cgp-radar-label .cgp-radar-pct { font-size: 0.78rem; }
    }

    /* Portrait kiosks: one stacked column so the tall screen is filled. */
    @media (orientation: portrait) {
      ha-card {
        min-height: calc(100dvh - 24px);
        display: flex;
        flex-direction: column;
      }
      .cgp-top-grid,
      .cgp-bottom-grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .cgp-top-grid { flex: 1.15 1 auto; }
      .cgp-bottom-grid { flex: 1 1 auto; }
      .cgp-side-stack { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; }
      .cgp-tiles-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .cgp-radar-stage { width: 50%; }
    }
    /* Wide landscape: recent feed | missing | big ones side by side keeps it on one 1080p screen. */
    @media (orientation: landscape) and (min-width: 1400px) {
      .cgp-bottom-grid { grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.9fr) minmax(0, 0.9fr); align-items: stretch; }
      .cgp-side-stack { display: contents; }
    }

    /* Landscape wall displays: keep the whole card inside a 1080p screen. */
    @media (orientation: landscape) and (min-width: 921px) {
      ha-card { padding: 14px 22px 16px; }
      .cgp-header { padding-bottom: 8px; margin-bottom: 10px; }
      .cgp-top-grid { margin-bottom: 10px; }
      .cgp-panel { padding-top: 10px; padding-bottom: 10px; }
      .cgp-panel-head { margin-bottom: 8px; }
      .cgp-tile { padding-top: 7px; padding-bottom: 7px; gap: 3px; }
      .cgp-spark, .cgp-spark-empty { height: 30px; }
      .cgp-list { gap: 6px; }
      .cgp-graded-row, .cgp-item-row { padding-top: 6px; padding-bottom: 6px; }
      .cgp-graded-row { gap: 3px; }
      .cgp-radar-wrap { min-height: 0; }
      .cgp-comment-toggle { padding-top: 1px; padding-bottom: 1px; }
      .cgp-spark, .cgp-spark-empty { height: 24px; }
      .cgp-tile { padding-top: 5px; padding-bottom: 5px; }
      .cgp-graded-row, .cgp-item-row { padding-top: 4px; padding-bottom: 4px; }
      .cgp-tile-letter { font-size: clamp(1.9rem, 1.3rem + 1.15cqw, 2.35rem); }
    }

    /* Portrait tablets: tighten vertical rhythm so the stacked card fills, but stays within, 1920px. */
    @media (orientation: portrait) and (min-width: 561px) {
      ha-card { padding: 12px 18px; }
      .cgp-header { padding-bottom: 10px; margin-bottom: 12px; }
      .cgp-top-grid, .cgp-bottom-grid, .cgp-side-stack { gap: 12px; }
      .cgp-top-grid { margin-bottom: 12px; }
      .cgp-panel { padding-top: 10px; padding-bottom: 12px; }
      .cgp-panel-head { margin-bottom: 8px; }
      .cgp-list { gap: 7px; }
      .cgp-graded-row, .cgp-item-row { padding-top: 7px; padding-bottom: 7px; }
      .cgp-graded-row { gap: 4px; }
      .cgp-tile { padding-top: 8px; padding-bottom: 8px; gap: 4px; }
      .cgp-spark, .cgp-spark-empty { height: 30px; }
      .cgp-comment-toggle { padding-top: 2px; padding-bottom: 2px; }
      .cgp-radar-wrap { min-height: 0; }
    }

    @media (orientation: portrait) and (max-width: 560px) {
      ha-card { min-height: 0; }
      .cgp-radar-stage { width: 62%; }
      .cgp-radar-wrap { padding: 26px 0 10px; }
      .cgp-tiles-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); }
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

  connectedCallback() {
    // HA may flag preview cards after they are attached; re-check once connected.
    this.toggleAttribute("data-picker-preview", isPickerPreview(this));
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

  getGridOptions() {
    // "auto" lets a Sections view size the cell to the card's real height, so a
    // card placed below always starts underneath this one.
    return { columns: "full", rows: "auto", min_columns: 6 };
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
    this.toggleAttribute("data-picker-preview", isPickerPreview(this));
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
    const missingPts = Math.round(sMissing.reduce((acc, m) => acc + Number(m.points_possible || 0), 0) * 10) / 10;
    const bigDays = bigLookaheadDays(this._config);
    const bigMin = bigMinPoints(this._config);
    const bigPool = sUpcoming.filter((u) => {
      const diff = dayDiff(u.due_at, now);
      return diff != null && diff >= 0 && diff <= bigDays;
    });
    const sBig = (bigMin > 0
      ? bigPool.filter((u) => Number(u.points_possible || 0) >= bigMin || u.is_major)
      : bigPool
    ).sort((a, b) => Number(b.points_possible || 0) - Number(a.points_possible || 0));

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
            <span class="cgp-panel-sub">3-week change &amp; history</span>
          </div>
          <div class="cgp-tiles-grid">${sCourses
            .map((c) => {
              let deltaHtml = "";
              const trendVal = c.trend_21d != null ? c.trend_21d : c.trend_21d === undefined ? c.trend_7d : null;
              if (c.has_grade && trendVal != null) {
                const d = Number(trendVal);
                const since = c.trend_21d_since
                  ? `<span class="cgp-since">since ${esc(formatSinceDate(c.trend_21d_since))}</span>`
                  : '<span class="cgp-since">3-wk</span>';
                if (d >= 0.1) deltaHtml = `<span class="cgp-delta is-up" title="3-week change">▲ +${d.toFixed(1)}%</span>${since}`;
                else if (d <= -0.1) deltaHtml = `<span class="cgp-delta is-down" title="3-week change">▼ ${d.toFixed(1)}%</span>${since}`;
                else deltaHtml = `<span class="cgp-delta is-flat" title="3-week change">Steady</span>${since}`;
              }
              const hasScore = c.current_score != null && c.current_score !== "" && Number.isFinite(Number(c.current_score));
              const letter = c.current_grade != null && String(c.current_grade).trim() !== "" ? String(c.current_grade).trim() : "";
              const gradeBody = hasScore
                ? `<div class="cgp-tile-main">
                    <div class="cgp-tile-grade">
                      <span class="cgp-tile-letter">${fmtScore(c.current_score)}%</span>
                      ${letter ? `<span class="cgp-tile-pct cgp-letter-pill" style="--pill-color:${c._color}">${esc(letter)}</span>` : ""}
                    </div>
                    <div class="cgp-delta-wrap">${deltaHtml}</div>
                  </div>
                  ${renderSparkline(c.history, c._color)}`
                : letter
                  ? `<div class="cgp-tile-main"><div class="cgp-tile-grade"><span class="cgp-tile-letter">${esc(letter)}</span></div></div>`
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
                  const commentToggle = comments.length
                    ? `<button type="button" class="cgp-comment-toggle" data-comment-toggle="${esc(cKey)}" aria-expanded="${isOpen}">
                        <span>${comments.length === 1 ? "Teacher note" : `${comments.length} teacher notes`}</span>
                        <span class="cgp-arrow">${isOpen ? "▴" : "▾"}</span>
                      </button>`
                    : "";
                  const commentHtml = comments.length
                    ? `<div class="cgp-comment-body" data-comment-body="${esc(cKey)}" ${isOpen ? "" : "hidden"}>
                        ${comments
                          .map(
                            (cm) => `<div><div class="cgp-comment-author">${esc(cm.author || "Teacher")}</div><div>${esc(cm.comment)}</div></div>`
                          )
                          .join("")}
                      </div>`
                    : "";
                  const shown = gradedScoreText(item);
                  return `
                    <div class="cgp-graded-row${low ? " is-low" : ""}" style="--row-color:${item._color}">
                      <div class="cgp-graded-top">
                        <div class="cgp-graded-info">
                          <div class="cgp-graded-meta">
                            <span>${esc(item.course_name)}</span>
                            <span>·</span>
                            <span>${esc(relativeTime(item.graded_at, now))}</span>
                            ${low ? '<span class="cgp-low-badge">Low score</span>' : ""}
                            ${commentToggle}
                          </div>
                          <div class="cgp-graded-name">${esc(assignmentTitle(item))}</div>
                        </div>
                        <div class="cgp-score-col">
                          <span class="cgp-score-pct${low ? " is-low" : ""}">${esc(shown.main)}</span>
                          <span class="cgp-score-frac">${esc(shown.sub)}</span>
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
            <span class="cgp-panel-sub">${sMissing.length ? `${sMissing.length} item${sMissing.length === 1 ? "" : "s"} · ${missingPts > 0 ? `${fmtPts(missingPts)} pts at stake` : "no points at stake"}` : "All caught up"}</span>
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
                      <div class="cgp-item-name">${esc(assignmentTitle(m))}</div>
                    </div>
                    <div class="cgp-item-right">
                      <span class="cgp-pts-badge">${esc(missingPointsLabel(m))}</span>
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
            <span class="cgp-panel-sub">Next ${bigDays} days · ${bigMin > 0 ? `${fmtPts(bigMin)}+ pts or tests &amp; projects` : "highest points"}</span>
          </div>
          ${sBig.length
            ? `<div class="cgp-list">${sBig
                .slice(0, 6)
                .map((u) => `
                  <div class="cgp-item-row" style="--row-color:${u._color}">
                    <div class="cgp-item-main">
                      <div class="cgp-item-sub">
                        <span class="cgp-dot" style="background:${u._color}"></span>
                        <span>${esc(u.course_name)}</span>
                        ${u.is_major && u.major_tag ? `<span class="cgp-major-badge">${esc(u.major_tag)}</span>` : ""}
                      </div>
                      <div class="cgp-item-name">${esc(assignmentTitle(u))}</div>
                    </div>
                    <div class="cgp-item-right">
                      <span class="cgp-pts-badge">${Number(u.points_possible) > 0 ? `${fmtPts(u.points_possible)} pts` : "No points"}</span>
                      <span class="cgp-due-pill">${esc(formatDueShort(u.due_at, now))}</span>
                    </div>
                  </div>`)
                .join("")}</div>`
            : `<div class="cgp-empty-box">${
                bigPool.length
                  ? `Nothing worth ${fmtPts(bigMin)}+ pts in the next ${bigDays} days.`
                  : `Nothing big in the next ${bigDays} days.`
              }</div>`}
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
        <label class="field">Look ahead for big assignments
          <input data-key="big_lookahead_days" type="number" min="7" max="60" step="1" value="${esc(bigLookaheadDays(c))}">
          <span class="hint">Days ahead to check for big assignments (7 to 60). Default 14.</span>
        </label>
        <label class="field">Count as big when worth at least
          <input data-key="big_min_points" type="number" min="0" step="1" value="${esc(bigMinPoints(c))}">
          <span class="hint">Points. Leave 0 to show the highest-point assignments. Tests, quizzes, exams, and projects always count.</span>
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
      if (key === "big_lookahead_days") value = clampNumber(value, 14, 7, 60);
      if (key === "big_min_points") value = Math.max(0, value);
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
