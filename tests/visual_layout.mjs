#!/usr/bin/env node
/**
 * Automated layout checks for 1, 2, and 3 students on both cards.
 * Uses Chrome DevTools Protocol so the preview can render before assertions.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACTS = process.env.CANVAS_ARTIFACTS || "/opt/cursor/artifacts";
const PAGE_PORT = Number(process.env.CANVAS_PAGE_PORT || 8765);
const DEBUG_PORT = Number(process.env.CANVAS_DEBUG_PORT || 9233);

const CASES = [
  { card: "portrait", students: 1, width: 1080, height: 1920, shot: "portrait_1_student_1080x1920_r4.png" },
  { card: "portrait", students: 2, width: 1080, height: 1920, shot: "portrait_2_students_1080x1920_r4.png" },
  { card: "portrait", students: 3, width: 1080, height: 1920 },
  { card: "landscape", students: 1, width: 1920, height: 1080, shot: "landscape_1_student_1920x1080_r4b.png" },
  { card: "landscape", students: 2, width: 1920, height: 1080, shot: "landscape_2_students_1920x1080_r4b.png" },
  { card: "landscape", students: 3, width: 1920, height: 1080 },
  { card: "landscape", students: 2, width: 400, height: 900, shot: "phone_2_students_400_r4.png" },
];

const CONFIG_SHOTS = [
  { step: "user", file: "config_flow_step_url_r4.png" },
  { step: "error", file: "config_flow_error_invalid_token_r4.png" },
  { step: "students", file: "config_flow_step_students_r4.png" },
  { step: "self", file: "config_flow_step_self_r4.png" },
  { step: "options", file: "config_flow_options_r4.png" },
  { step: "courses", file: "config_flow_options_courses_r4.png" },
  { step: "reauth", file: "config_flow_reauth_r4.png" },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function portFree(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }
}

async function connectPage() {
  const targets = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((r) => r.json());
  const page = targets.find((target) => target.type === "page") || targets[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  return new Cdp(ws);
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

async function open(cdp, url, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width <= 500,
  });
  await cdp.send("Page.navigate", { url });
  const ready = await evaluate(
    cdp,
    `new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        if (window.__PREVIEW_READY) return resolve(true);
        if (Date.now() - start > 8000) return resolve(false);
        setTimeout(tick, 50);
      };
      tick();
    })`
  );
  if (!ready) throw new Error(`Preview did not become ready: ${url}`);
}

async function main() {
  await mkdir(ARTIFACTS, { recursive: true });
  let server = null;
  if (await portFree(PAGE_PORT)) {
    server = spawn("python3", ["-m", "http.server", String(PAGE_PORT), "--bind", "127.0.0.1"], {
      cwd: ROOT,
      stdio: "ignore",
    });
  }
  await waitForHttp(`http://127.0.0.1:${PAGE_PORT}/preview/index.html`);

  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      `--remote-debugging-port=${DEBUG_PORT}`,
      "--user-data-dir=/tmp/chrome-canvas-visual",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    await waitForHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    const cdp = await connectPage();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    for (const testCase of CASES) {
      const url = `http://127.0.0.1:${PAGE_PORT}/preview/index.html?card=${testCase.card}&students=${testCase.students}&theme=light&shot=1`;
      await open(cdp, url, testCase.width, testCase.height);
      const metrics = await evaluate(
        cdp,
        `(() => {
          const card = document.querySelector("canvas-homework-landscape, canvas-homework-portrait");
          const root = card.shadowRoot;
          const charts = [...root.querySelectorAll("svg.chw-chart")];
          const tabs = root.querySelectorAll(".chw-student-tab").length;
          const chartWidth = charts[0]?.getBoundingClientRect().width || 0;
          const cardWidth = card.getBoundingClientRect().width;
          return {
            charts: charts.length,
            tabs,
            chartWidth,
            cardWidth,
            cardBottom: card.getBoundingClientRect().bottom,
            expandButtons: root.querySelectorAll(".chw-expand-btn").length,
          };
        })()`
      );
      if (metrics.charts !== testCase.students) {
        throw new Error(`${testCase.card} ${testCase.students}: expected ${testCase.students} charts, got ${metrics.charts}`);
      }
      if (metrics.expandButtons !== testCase.students) {
        throw new Error(`${testCase.card} ${testCase.students}: expected enlarge buttons for each student`);
      }
      if (testCase.students === 1 && metrics.tabs !== 0) {
        throw new Error(`${testCase.card}: selector should be hidden for 1 student`);
      }
      if (testCase.card === "portrait" && testCase.students > 1 && testCase.width > 820 && metrics.tabs !== testCase.students) {
        throw new Error(`portrait ${testCase.students}: expected student selector chips`);
      }
      if (testCase.students === 1 && metrics.chartWidth < metrics.cardWidth * 0.7) {
        throw new Error(`${testCase.card} 1 student chart is too narrow (${metrics.chartWidth} of ${metrics.cardWidth})`);
      }
      if (testCase.card === "portrait" && metrics.cardBottom > testCase.height + 1) {
        throw new Error(`${testCase.card} ${testCase.students}: card extends past the viewport`);
      }
      if (testCase.shot) {
        const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
        const dest = path.join(ARTIFACTS, testCase.shot);
        await writeFile(dest, Buffer.from(image.data, "base64"));
        console.log(`saved ${dest}`);
      } else {
        console.log(`checked ${testCase.card} ${testCase.students} students at ${testCase.width}x${testCase.height}`);
      }
    }

    // Week navigation and days-ahead checks (portrait, 3 students, 1080x1920).
    {
      const base = "http://127.0.0.1:" + PAGE_PORT + "/preview/index.html?card=portrait&students=3&theme=light&select=1&shot=1";
      const probe = "(() => { const c = document.querySelector('canvas-homework-portrait'); const r = c.shadowRoot; const nav = r.querySelector('.chw-week-nav'); const charts = [...r.querySelectorAll('svg.chw-chart')]; return { title: nav?.querySelector('.chw-week-title')?.innerText || '', offset: c._weekOffset, prevDisabled: Boolean(nav?.querySelector('[data-week-step=\"-1\"]')?.disabled), nextDisabled: Boolean(nav?.querySelector('[data-week-step=\"1\"]')?.disabled), list: r.querySelector('.chw-lists')?.innerText || '', empty: Boolean(r.querySelector('.chw-empty-week')), chartH: charts[0]?.getBoundingClientRect().height || 0, chartBottom: Math.max(...charts.map((s) => s.getBoundingClientRect().bottom)), axis: parseFloat(getComputedStyle(charts[0]?.querySelector('.chw-axis')).fontSize) }; })()";
      const click = (sel) => "document.querySelector('canvas-homework-portrait').shadowRoot.querySelector('" + sel + "')?.click()";
      await open(cdp, base, 1080, 1920);
      const current = await evaluate(cdp, probe);
      if (!current.title.startsWith("This week")) throw new Error("week nav: expected 'This week', got " + current.title);
      if (!current.prevDisabled) throw new Error("week nav: previous arrow should be disabled on the current week");
      if (current.chartH < 240) throw new Error("portrait 3: charts should stay readable on a kiosk, got " + current.chartH);
      await evaluate(cdp, click('.chw-week-nav [data-week-step=\"1\"]'));
      const next = await evaluate(cdp, probe);
      if (next.offset !== 1 || !next.title.startsWith("Next week")) throw new Error("week nav: next arrow did not move to next week: " + JSON.stringify(next.title));
      if (/Missing/.test(next.list)) throw new Error("week nav: missing work should only show on the current week");
      await evaluate(cdp, click('.chw-week-nav [data-week-title], .chw-week-nav .chw-week-label'));
      let empty = null;
      for (let i = 0; i < 6; i += 1) {
        await evaluate(cdp, click('.chw-week-nav [data-week-step=\"1\"]'));
        const state = await evaluate(cdp, probe);
        if (state.empty) { empty = state; break; }
        if (state.nextDisabled) break;
      }
      if (empty) {
        if (!/Nothing due/.test(empty.list)) throw new Error("empty week: expected 'Nothing due' message");
        if (empty.chartH < 240) throw new Error("empty week: charts should stay readable, got " + empty.chartH);
      }
      await open(cdp, base + "&days=14", 1080, 1920);
      let steps = 0;
      for (let i = 0; i < 8; i += 1) {
        const state = await evaluate(cdp, probe);
        if (state.nextDisabled) break;
        await evaluate(cdp, click('.chw-week-nav [data-week-step=\"1\"]'));
        steps += 1;
      }
      const end = await evaluate(cdp, probe);
      if (steps > 3) throw new Error("days_ahead 14 should limit navigation to about 2-3 weeks, got " + steps);
      await evaluate(cdp, click('.chw-week-nav [data-week-step=\"-1\"]'));
      const back = await evaluate(cdp, probe);
      if (back.offset !== end.offset - 1) throw new Error("week nav: previous arrow did not go back");
      console.log("checked week navigation, empty week, and days_ahead limit");
    }

    // Shared class: Maya and Jordan are both in Physical Education.
    for (const legacy of [false, true]) {
      for (const card of ["landscape", "portrait"]) {
        const width = card === "landscape" ? 1920 : 1080;
        const height = card === "landscape" ? 1080 : 1920;
        const url = "http://127.0.0.1:" + PAGE_PORT + "/preview/index.html?card=" + card + "&students=2&theme=light&shot=1" + (legacy ? "&legacy=1" : "");
        await open(cdp, url, width, height);
        const result = await evaluate(
          cdp,
          "(() => { const c = document.querySelector('canvas-homework-landscape, canvas-homework-portrait'); const lists = [...c.shadowRoot.querySelectorAll('.chw-list-card')].map((s) => ({ name: s.querySelector('h3')?.innerText, rows: [...s.querySelectorAll('.chw-course')].filter((d) => /Physical Education/.test(d.querySelector('h4')?.innerText || '')).flatMap((d) => [...d.querySelectorAll('.chw-name')].map((n) => n.innerText)) })); return lists; })()"
        );
        for (const list of result) {
          const dup = list.rows.filter((name, i) => list.rows.indexOf(name) !== i);
          if (dup.length) throw new Error("shared class duplicated for " + list.name + " (" + card + ", legacy=" + legacy + "): " + dup.join(", "));
        }
        const model = await evaluate(
          cdp,
          "(() => { const c = document.querySelector('canvas-homework-landscape, canvas-homework-portrait'); const m = c._lastModel; return null; })()"
        );
        console.log("checked shared class " + card + " legacy=" + legacy + ": " + JSON.stringify(result));
        if (!legacy) {
          const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
          const dest = path.join(ARTIFACTS, "shared_course_" + card + "_2_students_" + width + "x" + height + ".png");
          await writeFile(dest, Buffer.from(image.data, "base64"));
          console.log("saved " + dest);
        }
      }
    }

    // Expanding an assignment on a scrolling dashboard must not jump back to the top.
    {
      const url = `http://127.0.0.1:${PAGE_PORT}/preview/index.html?card=landscape&students=2&theme=light`;
      await open(cdp, url, 1280, 800);
      const setup = await evaluate(
        cdp,
        `(async () => {
          const card = document.querySelector("canvas-homework-landscape");
          const rows = [...card.shadowRoot.querySelectorAll(".chw-row-btn")];
          let target = rows[Math.max(0, rows.length - 3)];
          // Scroll restoration after navigation can snap the page back to the top
          // a moment after the first scroll, so scroll again until it stays put.
          for (let i = 0; i < 20; i += 1) {
            const fresh = [...card.shadowRoot.querySelectorAll(".chw-row-btn")];
            target = fresh.find((row) => row.getAttribute("data-assignment-id") === target.getAttribute("data-assignment-id")) || fresh[Math.max(0, fresh.length - 3)];
            target.scrollIntoView({ block: "center" });
            await new Promise((resolve) => setTimeout(resolve, 100));
            const a = window.scrollY;
            await new Promise((resolve) => setTimeout(resolve, 150));
            const box = target.getBoundingClientRect();
            if (a > 40 && window.scrollY === a && box.width > 0 && box.height > 0) break;
          }
          const rect = target.getBoundingClientRect();
          return {
            rows: rows.length,
            id: target.getAttribute("data-assignment-id"),
            scroll: window.scrollY,
            pageHeight: document.documentElement.scrollHeight,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        })()`
      );
      if (setup.rows < 4) throw new Error("scroll check: not enough assignment rows");
      if (setup.scroll < 40) throw new Error("scroll check: page did not scroll down, offset " + setup.scroll);
      if (setup.y < 0 || setup.y > 800) throw new Error("scroll check: target row is not visible");
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: setup.x, y: setup.y, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: setup.x, y: setup.y, button: "left", clickCount: 1 });
      await sleep(400);
      const read = `(() => {
        const card = document.querySelector("canvas-homework-landscape");
        const btn = card.shadowRoot.querySelector('[data-assignment-id="' + CSS.escape(${JSON.stringify(setup.id)}) + '"]');
        const row = btn && btn.closest(".chw-row");
        return {
          scroll: window.scrollY,
          expanded: btn ? btn.getAttribute("aria-expanded") : null,
          open: !!(row && row.classList.contains("is-open")),
          detail: !!(row && row.querySelector(".chw-detail")),
        };
      })()`;
      const afterClick = await evaluate(cdp, read);
      if (Math.abs(afterClick.scroll - setup.scroll) > 5) {
        throw new Error(`scroll check: expanding moved the page from ${setup.scroll} to ${afterClick.scroll}`);
      }
      if (afterClick.expanded !== "true" || !afterClick.open || !afterClick.detail) {
        throw new Error("scroll check: clicked row did not expand: " + JSON.stringify(afterClick));
      }
      await evaluate(
        cdp,
        `(() => {
          const card = document.querySelector("canvas-homework-landscape");
          card.hass = { ...card.hass, canvasPreviewTick: Date.now() };
          return true;
        })()`
      );
      await sleep(400);
      const afterHass = await evaluate(cdp, read);
      if (Math.abs(afterHass.scroll - setup.scroll) > 5) {
        throw new Error(`scroll check: hass update moved the page from ${setup.scroll} to ${afterHass.scroll}`);
      }
      if (afterHass.expanded !== "true" || !afterHass.open || !afterHass.detail) {
        throw new Error("scroll check: hass update collapsed the expanded row: " + JSON.stringify(afterHass));
      }
      console.log(
        "checked expand keeps scroll: before " + setup.scroll + ", after click " + afterClick.scroll + ", after hass " + afterHass.scroll
      );
    }

    // 1.0.7: group_by=day ordering, headers, editor option, expand in place.
    {
      const base = "http://127.0.0.1:" + PAGE_PORT + "/preview/index.html?theme=light";
      const inspect = `(() => {
        const card = document.querySelector("canvas-homework-landscape, canvas-homework-portrait");
        const lists = [...card.shadowRoot.querySelectorAll(".chw-list-card")].map((list) => ({
          student: list.querySelector("h3")?.textContent.trim(),
          byDay: list.classList.contains("is-by-day"),
          courses: list.querySelectorAll(".chw-course").length,
          sections: [...list.querySelectorAll(".chw-day-group")].map((group) => ({
            key: group.getAttribute("data-day-section"),
            title: group.querySelector(".chw-day-title")?.textContent.trim(),
            rows: [...group.querySelectorAll(".chw-row")].map((row) => ({
              cls: row.querySelector(".chw-class-name")?.textContent.trim(),
              stripe: row.style.getPropertyValue("--chw-class"),
              due: row.querySelector(".chw-due")?.textContent.trim(),
            })),
          })),
        }));
        return lists;
      })()`;
      for (const card of ["landscape", "portrait"]) {
        await open(cdp, `${base}&card=${card}&students=3`,  card === "portrait" ? 1080 : 1920, card === "portrait" ? 1920 : 1080);
        const byClass = await evaluate(cdp, inspect);
        if (byClass.some((list) => list.byDay || list.sections.length || !list.courses)) {
          throw new Error(`group_by default should be class on ${card}: ` + JSON.stringify(byClass));
        }
        await open(cdp, `${base}&card=${card}&students=3&group_by=day`, card === "portrait" ? 1080 : 1920, card === "portrait" ? 1920 : 1080);
        const byDay = await evaluate(cdp, inspect);
        if (!byDay.length) throw new Error("group_by=day: no lists on " + card);
        for (const list of byDay) {
          if (!list.byDay || list.courses) throw new Error(`group_by=day not applied on ${card}: ` + JSON.stringify(list));
          const keys = list.sections.map((s) => s.key);
          const dated = keys.filter((k) => k !== "past" && k !== "undated");
          if (dated.join() !== [...dated].sort().join()) throw new Error("day sections out of order: " + keys.join());
          if (keys.includes("past") && keys[0] !== "past") throw new Error("past due section not first: " + keys.join());
          if (keys.includes("undated") && keys[keys.length - 1] !== "undated") throw new Error("undated section not last");
          for (const section of list.sections) {
            if (!section.rows.length) throw new Error("empty day section " + section.key);
            if (section.rows.some((row) => !row.cls || !row.stripe)) throw new Error("day row missing class tag or color");
          }
        }
        const maya = byDay.find((list) => list.student === "Maya Chen");
        const titles = maya.sections.map((s) => s.title);
        if (titles[0] !== "Missing") throw new Error("Maya first section should be Missing: " + titles.join(" | "));
        if (titles[1] !== "Today · Tue, Dec 29") throw new Error("Maya today header wrong: " + titles.join(" | "));
        if (titles[2] !== "Tomorrow · Wed, Dec 30") throw new Error("Maya tomorrow header wrong: " + titles.join(" | "));
        if (!titles.includes("Thu, Dec 31")) throw new Error("Maya missing Thu header: " + titles.join(" | "));
        const ids = await evaluate(cdp, `[...document.querySelector("canvas-homework-${card}").shadowRoot.querySelectorAll(".chw-lists [data-assignment-id], .chw-list-scroll [data-assignment-id]")].map((b) => b.getAttribute("data-assignment-id"))`);
        if (new Set(ids).size !== ids.length) throw new Error("duplicate rows in day mode on " + card);
        console.log(`checked group_by=day on ${card}: ${byDay.map((l) => l.student + " [" + l.sections.map((s) => s.title).join(", ") + "]").join(" ; ")}`);
      }
      // Next week: no past-due section, headers are plain dates.
      await open(cdp, `${base}&card=landscape&students=3&group_by=day&week=1`, 1920, 1080);
      const next = await evaluate(cdp, inspect);
      for (const list of next) {
        if (list.sections.some((s) => s.key === "past" || /Today|Tomorrow/.test(s.title))) {
          throw new Error("next week day sections wrong: " + JSON.stringify(list.sections.map((s) => s.title)));
        }
      }
      console.log("checked group_by=day next week: " + next.map((l) => l.sections.map((s) => s.title).join(", ")).join(" ; "));
      // Expand in place in day mode keeps scroll.
      await open(cdp, `${base}&card=landscape&students=2&group_by=day`, 1280, 700);
      await sleep(300);
      const target = await evaluate(cdp, `(() => {
        const card = document.querySelector("canvas-homework-landscape");
        const rows = [...card.shadowRoot.querySelectorAll(".chw-day-group .chw-row-btn")];
        const btn = rows[rows.length - 1];
        btn.scrollIntoView({ block: "center" });
        const rect = btn.getBoundingClientRect();
        return { id: btn.getAttribute("data-assignment-id"), scroll: window.scrollY, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
      await sleep(300);
      const before = await evaluate(cdp, "window.scrollY");
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: target.x, y: target.y, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x, y: target.y, button: "left", clickCount: 1 });
      await sleep(400);
      const after = await evaluate(cdp, `(() => {
        const card = document.querySelector("canvas-homework-landscape");
        const btn = card.shadowRoot.querySelector('[data-assignment-id="' + CSS.escape(${JSON.stringify(target.id)}) + '"]');
        const row = btn && btn.closest(".chw-row");
        return { scroll: window.scrollY, expanded: btn && btn.getAttribute("aria-expanded"), detail: !!(row && row.querySelector(".chw-detail")), day: !!(row && row.classList.contains("is-day")) };
      })()`);
      if (after.expanded !== "true" || !after.detail || !after.day) throw new Error("day mode expand failed: " + JSON.stringify(after));
      if (Math.abs(after.scroll - before) > 5) throw new Error(`day mode expand moved scroll from ${before} to ${after.scroll}`);
      console.log(`checked day mode expand keeps scroll: before ${before}, after ${after.scroll}`);
      // Editor option.
      await open(cdp, `${base}&card=landscape&editor=1`, 720, 900);
      const editor = await evaluate(cdp, `(() => {
        const ed = document.querySelector("canvas-homework-card-editor");
        const sel = ed.shadowRoot.querySelector('select[data-key="group_by"]');
        if (!sel) return null;
        const label = sel.closest("label")?.childNodes[0]?.textContent.trim();
        return { label, options: [...sel.options].map((o) => o.value + "=" + o.textContent), value: sel.value };
      })()`);
      if (!editor || editor.label !== "Group list by" || editor.options.join() !== "class=Class,day=Day" || editor.value !== "class") {
        throw new Error("editor group_by option wrong: " + JSON.stringify(editor));
      }
      console.log("checked editor Group list by: " + JSON.stringify(editor));
    }


    // 1.1.1: Parent grades card checks + screenshots.
    {
      const base = "http://127.0.0.1:" + PAGE_PORT + "/preview/index.html";
      const captureFull = async (file, captureBeyond = true) => {
        const metrics = await evaluate(cdp, "({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })");
        const image = await cdp.send("Page.captureScreenshot", {
          format: "png",
          fromSurface: true,
          captureBeyondViewport: captureBeyond,
          ...(captureBeyond ? { clip: { x: 0, y: 0, width: Math.max(metrics.w, 1), height: Math.max(metrics.h, 1), scale: 1 } } : {}),
        });
        const dest = path.join(ARTIFACTS, file);
        await writeFile(dest, Buffer.from(image.data, "base64"));
        console.log("saved " + dest);
      };

      const inspectParent = `(() => {
        const card = document.querySelector("canvas-grades-parent");
        if (!card || !card.shadowRoot) return { missing: true };
        const sr = card.shadowRoot;
        const ha = sr.querySelector("ha-card");
        const sections = [...sr.querySelectorAll("[data-section]")].map((el) => el.getAttribute("data-section"));
        const chips = [...sr.querySelectorAll(".cgp-chip")].map((el) => ({ text: el.textContent.trim(), active: el.classList.contains("is-active") }));
        const radarSvg = sr.querySelector(".cgp-radar-svg");
        const fallbackBars = sr.querySelector('[data-radar-fallback="bars"]');
        const tiles = sr.querySelectorAll(".cgp-tile").length;
        const recent = sr.querySelectorAll(".cgp-graded-row").length;
        const lowCount = sr.querySelectorAll(".cgp-graded-row.is-low").length;
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const haOverflow = ha ? ha.scrollWidth - ha.clientWidth : 0;
        const picker = window.__PREVIEW_PICKER || [];
        return { sections, chips, hasRadar: !!radarSvg, hasFallback: !!fallbackBars, tiles, recent, lowCount, overflow, haOverflow, picker };
      })()`;

      // 1. Landscape 3 students (1920x1080)
      await open(cdp, `${base}?card=parent&students=3&theme=light&shot=1`, 1920, 1080);
      const land = await evaluate(cdp, inspectParent);
      if (land.missing || !land.hasRadar || land.sections.length !== 5 || land.chips.length !== 3 || land.overflow > 2 || land.haOverflow > 2) {
        throw new Error("parent landscape failed: " + JSON.stringify(land));
      }
      if (!land.picker.includes("canvas-grades-parent")) {
        throw new Error("canvas-grades-parent not in window.customCards: " + JSON.stringify(land.picker));
      }
      console.log("checked parent landscape 3 students:", JSON.stringify({ sections: land.sections, tiles: land.tiles, recent: land.recent, lowCount: land.lowCount }));
      await captureFull("parent_landscape_3_students_1920x1080.png", false);

      // 2. Portrait 3 students (1080x1920)
      await open(cdp, `${base}?card=parent&students=3&theme=light&shot=1`, 1080, 1920);
      const port = await evaluate(cdp, inspectParent);
      if (!port.hasRadar || port.overflow > 2 || port.haOverflow > 2) {
        throw new Error("parent portrait failed: " + JSON.stringify(port));
      }
      console.log("checked parent portrait 3 students: overflow=" + port.overflow);
      await captureFull("parent_portrait_3_students_1080x1920.png", true);

      // 3. Phone (400 wide)
      await open(cdp, `${base}?card=parent&students=3&theme=light&shot=1`, 400, 900);
      const phone = await evaluate(cdp, inspectParent);
      if (!phone.hasRadar || phone.overflow > 2 || phone.haOverflow > 2) {
        throw new Error("parent phone failed: " + JSON.stringify(phone));
      }
      console.log("checked parent phone 400px: overflow=" + phone.overflow);
      await captureFull("parent_phone_400.png", true);

      // 4. Dark theme (1920x1080)
      await open(cdp, `${base}?card=parent&students=3&theme=dark&shot=1&select=2`, 1920, 1080);
      const dark = await evaluate(cdp, inspectParent);
      if (!dark.hasRadar || !dark.chips[1]?.active) {
        throw new Error("parent dark/select=2 failed: " + JSON.stringify(dark));
      }
      console.log("checked parent dark theme + student switcher (Jordan active)");
      await captureFull("parent_dark_landscape_1920x1080.png", false);

      // 5. <3 classes fallback (horizontal bar chart, single student hides chips)
      await open(cdp, `${base}?card=parent&students=1&classes=2&theme=light&shot=1`, 1280, 900);
      const few = await evaluate(cdp, inspectParent);
      if (few.hasRadar || !few.hasFallback || few.chips.length !== 0) {
        throw new Error("parent <3 classes fallback failed: " + JSON.stringify(few));
      }
      console.log("checked parent <3 classes fallback + 1-student hidden chips");
      await captureFull("parent_few_classes_fallback.png", true);

      // 6. Card editor
      await open(cdp, `${base}?card=parent&students=3&editor=1&shot=1`, 640, 720);
      const edCheck = await evaluate(cdp, `(() => {
        const ed = document.querySelector("canvas-grades-parent-editor");
        if (!ed || !ed.shadowRoot) return null;
        return {
          title: ed.shadowRoot.querySelector('input[data-key="title"]')?.value,
          checks: ed.shadowRoot.querySelectorAll('input[type="checkbox"]').length,
          threshold: ed.shadowRoot.querySelector('input[data-key="low_score_threshold"]')?.value,
        };
      })()`);
      if (!edCheck || edCheck.checks !== 5 || edCheck.threshold !== "70") {
        throw new Error("parent editor failed: " + JSON.stringify(edCheck));
      }
      console.log("checked parent editor:", JSON.stringify(edCheck));
      await captureFull("parent_editor.png", true);

      // 7. Expanded teacher comment
      await open(cdp, `${base}?card=parent&students=3&expand_comment=1&theme=light&shot=1`, 1440, 1080);
      const expCheck = await evaluate(cdp, `(() => {
        const card = document.querySelector("canvas-grades-parent");
        const body = card.shadowRoot.querySelector(".cgp-comment-body:not([hidden])");
        return { open: !!body, text: body?.textContent.trim().slice(0, 80) };
      })()`);
      if (!expCheck.open) {
        throw new Error("parent expanded comment failed: " + JSON.stringify(expCheck));
      }
      console.log("checked parent expanded teacher comment:", expCheck.text);
      await captureFull("parent_expanded_comment.png", true);
    }

    // 1.1.4 portrait: chart section <= 40% of the card, stable after switching kids,
    // and a card placed below sits right under the portrait card (also in a Sections grid).
    {
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      const measure = `(() => {
        const c = document.querySelector("canvas-homework-portrait");
        const r = c.shadowRoot;
        const charts = r.querySelector(".chw-charts");
        const list = r.querySelector(".chw-list-scroll");
        const card = c.getBoundingClientRect();
        return {
          cardH: card.height,
          chartsH: charts.getBoundingClientRect().height,
          listTop: list ? list.getBoundingClientRect().top : 0,
          listScroll: list ? list.scrollTop : 0,
          winY: window.scrollY,
          sel: r.querySelector(".chw-chart-card.is-selected")?.getAttribute("data-student-id") || "",
          writes: c.__writes || 0,
        };
      })()`;
      const cases = [
        { students: 3, width: 1080, height: 1920 },
        { students: 2, width: 1080, height: 1920 },
        { students: 1, width: 1080, height: 1920 },
        { students: 3, width: 800, height: 1280 },
        { students: 2, width: 800, height: 1280 },
      ];
      for (const cs of cases) {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/index.html?card=portrait&students=${cs.students}&theme=light&shot=1`;
        await open(cdp, url, cs.width, cs.height);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await sleep(600);
        const before = await evaluate(cdp, measure);
        const ref = Math.min(before.cardH, cs.height);
        const share = before.chartsH / ref;
        if (share > 0.4) {
          throw new Error(`portrait ${cs.students} ${cs.width}x${cs.height}: chart section is ${(share * 100).toFixed(1)}% of the card`);
        }
        let writes = 0;
        const heights = new Set();
        const scrolls = new Set();
        if (cs.students > 1) {
          await evaluate(cdp, `(() => {
            const c = document.querySelector("canvas-homework-portrait");
            c.__writes = 0;
            new MutationObserver((recs) => { for (const rec of recs) if (rec.target === c.shadowRoot && rec.type === "childList") c.__writes += 1; }).observe(c.shadowRoot, { childList: true });
            return true;
          })()`);
          const pt = await evaluate(cdp, `(() => {
            const cards = [...document.querySelector("canvas-homework-portrait").shadowRoot.querySelectorAll(".chw-chart-card[data-student-id]")];
            const t = cards.find((x) => !x.classList.contains("is-selected"));
            const b = t.getBoundingClientRect();
            return { x: b.left + b.width / 2, y: b.top + Math.min(b.height * 0.55, b.height - 8), id: t.getAttribute("data-student-id") };
          })()`);
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
          const started = Date.now();
          let switched = "";
          while (Date.now() - started < 3200) {
            const m = await evaluate(cdp, measure);
            switched = m.sel;
            heights.add(Math.round(m.chartsH));
            scrolls.add(`${Math.round(m.winY)}:${Math.round(m.listScroll)}:${Math.round(m.listTop)}`);
            writes = m.writes;
            if (m.chartsH / Math.min(m.cardH, cs.height) > 0.4) {
              throw new Error(`portrait ${cs.students} ${cs.width}x${cs.height}: chart section grew past 40% after switching kids`);
            }
            await sleep(120);
          }
          if (String(switched) !== String(pt.id)) {
            throw new Error(`portrait ${cs.students}: click did not switch kids (${switched} vs ${pt.id})`);
          }
          if (heights.size !== 1 || scrolls.size !== 1) {
            throw new Error(`portrait ${cs.students} ${cs.width}x${cs.height}: layout kept changing after switch: heights ${[...heights]} scrolls ${[...scrolls]}`);
          }
          if (writes > 3) {
            throw new Error(`portrait ${cs.students} ${cs.width}x${cs.height}: card rebuilt ${writes} times after one kid switch`);
          }
          // A second click right away must still switch back.
          const back = await evaluate(cdp, `(() => {
            const cards = [...document.querySelector("canvas-homework-portrait").shadowRoot.querySelectorAll(".chw-chart-card[data-student-id]")];
            const t = cards.find((x) => !x.classList.contains("is-selected"));
            const b = t.getBoundingClientRect();
            return { x: b.left + b.width / 2, y: b.top + Math.min(b.height * 0.55, b.height - 8), id: t.getAttribute("data-student-id") };
          })()`);
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: back.x, y: back.y, button: "left", clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: back.x, y: back.y, button: "left", clickCount: 1 });
          await sleep(500);
          const again = await evaluate(cdp, measure);
          if (String(again.sel) !== String(back.id)) {
            throw new Error(`portrait ${cs.students}: second click did not switch kids`);
          }
        }
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        console.log(`checked portrait chart cap ${cs.students} students ${cs.width}x${cs.height}: ${(share * 100).toFixed(1)}%${cs.students > 1 ? `, rebuilds after switch ${writes}` : ""}`);
      }

      for (const mode of ["col", "masonry", "sections"]) {
        for (const [width, height] of [[1080, 1920], [800, 1280]]) {
          await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/stack-r14.html?mode=${mode}&students=3`, width, height);
          await sleep(500);
          const m = await evaluate(cdp, `(() => {
            const c = document.querySelector("canvas-homework-portrait");
            const below = document.getElementById("below");
            const shell = c.shadowRoot.querySelector(".chw-shell");
            const host = c.getBoundingClientRect();
            const wrapper = (c.parentElement.classList.contains("cell") ? c.parentElement : c).getBoundingClientRect();
            return {
              hostBottom: host.bottom,
              wrapperBottom: wrapper.bottom,
              belowTop: below.getBoundingClientRect().top,
              shellBottom: shell.getBoundingClientRect().bottom,
              rows: c.getGridOptions().rows,
            };
          })()`);
          if (m.belowTop + 1 < m.hostBottom) {
            throw new Error(`stacked ${mode} ${width}x${height}: next card overlaps the portrait card (${m.belowTop} < ${m.hostBottom})`);
          }
          if (m.belowTop + 1 < m.wrapperBottom) {
            throw new Error(`stacked ${mode} ${width}x${height}: next card overlaps the portrait card's layout cell`);
          }
          if (mode === "sections" && m.rows !== "auto") {
            throw new Error("sections: portrait card should use rows auto, got " + m.rows);
          }
          const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: true });
          const dest = path.join(ARTIFACTS, `stacked_${mode}_${width}x${height}.png`);
          await writeFile(dest, Buffer.from(image.data, "base64"));
          console.log(`checked stacked card ${mode} ${width}x${height}: next card top ${Math.round(m.belowTop)}, portrait bottom ${Math.round(m.hostBottom)}`);
        }
      }
    }

    // 1.1.5: portrait card fits below the HA toolbar and leaves room for a one-row
    // home button; a card below never overlaps the portrait, landscape or parent card.
    {
      const tags = { portrait: "canvas-homework-portrait", landscape: "canvas-homework-landscape", parent: "canvas-grades-parent" };
      const measureStack = `(() => {
        const c = document.querySelector("canvas-homework-portrait, canvas-homework-landscape, canvas-grades-parent");
        const below = document.getElementById("below");
        const host = c.getBoundingClientRect();
        const wrapper = (c.parentElement.classList.contains("cell") ? c.parentElement : c).getBoundingClientRect();
        const ha = c.shadowRoot.querySelector("ha-card");
        return {
          tag: c.localName,
          top: host.top,
          hostBottom: host.bottom,
          wrapperBottom: wrapper.bottom,
          haBottom: ha ? ha.getBoundingClientRect().bottom : host.bottom,
          belowTop: below.getBoundingClientRect().top,
          belowBottom: below.getBoundingClientRect().bottom,
          belowHeight: below.getBoundingClientRect().height,
          scrollH: document.documentElement.scrollHeight,
          vh: window.innerHeight,
          rows: typeof c.getGridOptions === "function" ? c.getGridOptions().rows : null,
          style: c.getAttribute("style"),
        };
      })()`;
      for (const [width, height] of [[1080, 1920], [800, 1280]]) {
        for (const mode of ["sections", "masonry", "col", "panel"]) {
          await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/stack-r15.html?card=portrait&mode=${mode}&students=3&toolbar=1&below=button`, width, height);
          await sleep(700);
          const m = await evaluate(cdp, measureStack);
          const label = `portrait ${mode} ${width}x${height} with toolbar`;
          if (m.belowTop + 1 < m.hostBottom || m.belowTop + 1 < m.wrapperBottom || m.belowTop + 3 < m.haBottom) {
            throw new Error(`${label}: the button/next card overlaps the portrait card (${JSON.stringify(m)})`);
          }
          if (Math.abs(m.belowHeight - 56) > 1) throw new Error(`${label}: button row is not 56px`);
          if (m.belowBottom > m.vh + 1) throw new Error(`${label}: button bottom ${m.belowBottom} is below the viewport ${m.vh}`);
          if (m.scrollH > m.vh + 1) throw new Error(`${label}: page scrolls (${m.scrollH} > ${m.vh})`);
          if (m.hostBottom > m.vh + 1) throw new Error(`${label}: portrait card runs past the viewport`);
          if (mode === "sections" && m.rows !== "auto") throw new Error("sections: portrait rows should be auto");
          console.log(`checked ${label}: card top ${Math.round(m.top)}, height ${Math.round(m.hostBottom - m.top)}, bottom ${Math.round(m.hostBottom)}, button ${Math.round(m.belowTop)}-${Math.round(m.belowBottom)}, page ${m.scrollH}/${m.vh}`);
          if (mode === "sections") {
            const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
            await writeFile(path.join(ARTIFACTS, `after_portrait_with_home_button_${width}x${height}.png`), Buffer.from(image.data, "base64"));
          }
        }
      }
      // bottom_space option: 0 fills to the bottom edge (minus dashboard padding), 120 leaves more room.
      for (const [bottom, expect] of [[0, null], [120, null]]) {
        await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/stack-r15.html?card=portrait&mode=sections&students=3&toolbar=1&below=button&bottom=${bottom}`, 1080, 1920);
        await sleep(700);
        const m = await evaluate(cdp, measureStack);
        const h = m.hostBottom - m.top;
        if (bottom === 0 && !(h > 1830 && h < 1860)) throw new Error(`bottom_space 0: unexpected height ${h}`);
        if (bottom === 120 && !(h > 1710 && h < 1740)) throw new Error(`bottom_space 120: unexpected height ${h}`);
        if (m.belowTop + 1 < m.hostBottom) throw new Error(`bottom_space ${bottom}: overlap`);
        console.log(`checked bottom_space=${bottom}: portrait height ${Math.round(h)}`);
      }
      // Resize: height follows the viewport and settles (no loop).
      {
        await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/stack-r15.html?card=portrait&mode=sections&students=3&toolbar=1&below=button`, 1080, 1920);
        await sleep(700);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 800, height: 1280, deviceScaleFactor: 1, mobile: false });
        await sleep(900);
        const m = await evaluate(cdp, measureStack);
        if (m.scrollH > m.vh + 1 || m.belowBottom > m.vh + 1) throw new Error(`resize to 800x1280: does not fit ${JSON.stringify(m)}`);
        console.log(`checked resize 1080x1920 -> 800x1280: portrait height ${Math.round(m.hostBottom - m.top)}, button bottom ${Math.round(m.belowBottom)}, page ${m.scrollH}/${m.vh}`);
      }
      for (const card of ["portrait", "landscape", "landscape_fit", "parent"]) {
        for (const mode of ["sections", "masonry", "col", "panel"]) {
          for (const [width, height] of [[1080, 1920], [800, 1280], [1920, 1080]]) {
            const which = card === "landscape_fit" ? "landscape" : card;
            const fit = card === "landscape_fit" ? "&fit=1" : "";
            await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/stack-r15.html?card=${which}&mode=${mode}&students=3&toolbar=1${fit}`, width, height);
            await sleep(600);
            const m = await evaluate(cdp, measureStack);
            if (m.tag !== tags[which]) throw new Error(`wrong card rendered: ${m.tag}`);
            if (m.belowTop + 1 < m.hostBottom || m.belowTop + 1 < m.wrapperBottom || m.belowTop + 3 < m.haBottom) {
              throw new Error(`${card} ${mode} ${width}x${height}: next card overlaps (${JSON.stringify(m)})`);
            }
            if (mode === "sections" && m.rows !== "auto") {
              throw new Error(`${card} sections: rows should be auto, got ${m.rows}`);
            }
            console.log(`checked stack ${card} ${mode} ${width}x${height}: card bottom ${Math.round(m.hostBottom)}, next top ${Math.round(m.belowTop)}, rows ${m.rows}`);
          }
        }
      }
    }

    // 1.1.6: phone-width portrait card auto-disables fill-screen mode so content
    // never clips or collides with a button card below, and fill-mode uses min-height
    // as a safety net.
    {
      const measurePhone = `(() => {
        const c = document.querySelector("canvas-homework-portrait");
        const below = document.getElementById("below");
        const shell = c.shadowRoot.querySelector(".chw-shell");
        const ha = c.shadowRoot.querySelector("ha-card");
        const host = c.getBoundingClientRect();
        const shellRect = shell.getBoundingClientRect();
        const haRect = ha.getBoundingClientRect();
        const wrapper = (c.parentElement.classList.contains("cell") ? c.parentElement : c).getBoundingClientRect();
        let deepest = shellRect.top;
        const scrollBox = c.shadowRoot.querySelector(".chw-list-scroll");
        const scrollRect = scrollBox ? scrollBox.getBoundingClientRect() : null;
        for (const el of c.shadowRoot.querySelectorAll(".chw-title, .chw-week-nav, .chw-chart-card, .chw-student-tab, .chw-list-scroll, .chw-list-card, .chw-empty-week, .chw-row")) {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const insideScroll = scrollBox && el !== scrollBox && scrollBox.contains(el);
          const visBottom = insideScroll && scrollRect ? Math.min(r.bottom, scrollRect.bottom) : r.bottom;
          if (visBottom > deepest) deepest = visBottom;
        }
        const tabs = [...c.shadowRoot.querySelectorAll(".chw-student-tab")].map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        });
        const charts = [...c.shadowRoot.querySelectorAll(".chw-chart-card")].map((el) => {
          const r = el.getBoundingClientRect();
          const svg = el.querySelector("svg.chw-chart");
          const svgR = svg ? svg.getBoundingClientRect() : { width: 0, height: 0 };
          const checkOverlap = (sel) => {
            const boxes = [...el.querySelectorAll(sel)]
              .map((n) => n.getBoundingClientRect())
              .filter((b) => b.width > 0 && b.height > 0)
              .sort((a, b) => a.left - b.left);
            for (let i = 1; i < boxes.length; i += 1) {
              if (boxes[i].left < boxes[i - 1].right - 0.5) return true;
            }
            return false;
          };
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            svgHeight: svgR.height,
            axisOverlap: checkOverlap("text.chw-axis"),
            totalOverlap: checkOverlap("text.chw-bar-total"),
          };
        });
        return {
          top: host.top,
          hostBottom: host.bottom,
          haBottom: haRect.bottom,
          shellBottom: shellRect.bottom,
          wrapperBottom: wrapper.bottom,
          deepest,
          belowTop: below.getBoundingClientRect().top,
          belowBottom: below.getBoundingClientRect().bottom,
          belowHeight: below.getBoundingClientRect().height,
          fitViewport: shell.classList.contains("fit-viewport"),
          hostHeightStyle: c.style.height,
          hostMaxHeightStyle: c.style.maxHeight,
          hostMinHeightStyle: c.style.minHeight,
          tabs,
          charts,
          scrollH: document.documentElement.scrollHeight,
          vh: window.innerHeight,
        };
      })()`;

      const phoneViewports = [
        [390, 844],
        [412, 760],
        [430, 932],
      ];
      for (const [width, height] of phoneViewports) {
        for (const mode of ["sections", "masonry"]) {
          for (const students of [1, 2, 3]) {
            for (const empty of [1, 0]) {
              const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=${mode}&students=${students}&dark=1&empty=${empty}&toolbar=1&below=button`;
              await open(cdp, url, width, height);
              await sleep(450);
              const m = await evaluate(cdp, measurePhone);
              const label = `phone ${width}x${height} ${mode} ${students}k ${empty ? "empty" : "data"}`;
              if (m.fitViewport) {
                throw new Error(`${label}: fill-viewport should auto-disable on phone width`);
              }
              if (m.belowTop < m.hostBottom) {
                throw new Error(`${label}: button overlaps host (${m.belowTop} < ${m.hostBottom})`);
              }
              if (m.belowTop < m.wrapperBottom) {
                throw new Error(`${label}: button overlaps wrapper (${m.belowTop} < ${m.wrapperBottom})`);
              }
              if (m.belowTop < m.deepest) {
                throw new Error(`${label}: button overlaps deepest content (${m.belowTop} < ${m.deepest})`);
              }
              if (m.deepest > m.hostBottom + 1) {
                throw new Error(`${label}: content spills past host (${m.deepest} > ${m.hostBottom})`);
              }
              if (students >= 2) {
                if (m.tabs.length !== students) {
                  throw new Error(`${label}: expected ${students} tabs, got ${m.tabs.length}`);
                }
                for (const t of m.tabs) {
                  if (t.height < 20 || t.bottom > m.shellBottom + 1 || t.bottom > m.hostBottom + 1) {
                    throw new Error(`${label}: tab clipped (${JSON.stringify(t)}, hostBottom=${m.hostBottom})`);
                  }
                }
              }
              if (students === 2) {
                if (m.charts.length !== 2 || Math.abs(m.charts[0].top - m.charts[1].top) > 2 || m.charts[1].left < m.charts[0].right - 2) {
                  throw new Error(`${label}: 2-kid charts should stay side by side (${JSON.stringify(m.charts)})`);
                }
              }
              for (const ch of m.charts) {
                if (ch.svgHeight < 140) {
                  throw new Error(`${label}: chart SVG squashed (${ch.svgHeight}px < 140px)`);
                }
                if (ch.axisOverlap) {
                  throw new Error(`${label}: chart weekday labels overlap`);
                }
                if (ch.totalOverlap) {
                  throw new Error(`${label}: chart bar point totals overlap`);
                }
              }
              if (width === 390 && height === 844 && mode === "sections" && students === 2 && empty === 1) {
                const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: true });
                const dest = path.join(ARTIFACTS, "after_phone_dark_2kids_empty_390x844.png");
                await writeFile(dest, Buffer.from(image.data, "base64"));
                console.log(`saved ${dest}`);
              }
              if (width === 430 && height === 932 && mode === "sections" && students === 2 && empty === 0) {
                const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: true });
                const dest = path.join(ARTIFACTS, "after_phone_dark_2kids_data_430x932.png");
                await writeFile(dest, Buffer.from(image.data, "base64"));
                console.log(`saved ${dest}`);
              }
              if ((width === 390 && students === 2) || (width === 412 && mode === "sections" && students === 2 && empty === 1) || (width === 430 && mode === "sections" && students === 3 && empty === 0)) {
                console.log(`checked ${label}: hostBottom=${Math.round(m.hostBottom)}, deepest=${Math.round(m.deepest)}, buttonTop=${Math.round(m.belowTop)}, fit=${m.fitViewport}`);
              }
            }
          }
        }
      }

      // Cramped fill-mode safety net: vw >= 600 so fill mode is active, but tall stacked charts
      // exceed the short viewport. min-height lets the card grow instead of clipping.
      {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=sections&students=2&dark=1&empty=1&toolbar=1&below=button&stack=1`;
        await open(cdp, url, 620, 620);
        await sleep(550);
        const m = await evaluate(cdp, measurePhone);
        if (!m.fitViewport) throw new Error("cramped 620x620: expected fill-viewport to be active");
        if (m.hostHeightStyle || m.hostMaxHeightStyle || !m.hostMinHeightStyle) {
          throw new Error(`cramped 620x620: expected min-height only, got height="${m.hostHeightStyle}" maxHeight="${m.hostMaxHeightStyle}" minHeight="${m.hostMinHeightStyle}"`);
        }
        if (m.belowTop < m.hostBottom || m.belowTop < m.deepest || m.deepest > m.hostBottom + 1) {
          throw new Error(`cramped 620x620: safety net failed (${JSON.stringify(m)})`);
        }
        console.log(`checked cramped fill-mode safety net 620x620: hostBottom=${Math.round(m.hostBottom)}, deepest=${Math.round(m.deepest)}, buttonTop=${Math.round(m.belowTop)}, minHeight=${m.hostMinHeightStyle}`);
      }

      // Resize across the 600px breakpoint (1080x1920 -> 390x844 -> 1080x1920) with no render loop.
      {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=sections&students=2&dark=1&empty=1&toolbar=1&below=button`;
        await open(cdp, url, 1080, 1920);
        await sleep(600);
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          window.__r16Renders = 0;
          const orig = c._render.bind(c);
          c._render = function() { window.__r16Renders += 1; return orig(); };
        })()`);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await sleep(500);
        const mPhone = await evaluate(cdp, measurePhone);
        const r1 = await evaluate(cdp, "window.__r16Renders");
        await sleep(500);
        const r2 = await evaluate(cdp, "window.__r16Renders");
        if (mPhone.fitViewport) throw new Error("resize 1080->390: fitViewport should become false");
        if (mPhone.belowTop < mPhone.hostBottom || mPhone.belowTop < mPhone.deepest) {
          throw new Error(`resize 1080->390: overlap (${JSON.stringify(mPhone)})`);
        }
        if (r2 !== r1) throw new Error(`resize 1080->390: render loop (${r1} -> ${r2})`);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
        await sleep(600);
        const mKiosk = await evaluate(cdp, measurePhone);
        const r3 = await evaluate(cdp, "window.__r16Renders");
        await sleep(500);
        const r4 = await evaluate(cdp, "window.__r16Renders");
        if (!mKiosk.fitViewport) throw new Error("resize 390->1080: fitViewport should become true");
        if (mKiosk.scrollH > mKiosk.vh + 1 || mKiosk.belowBottom > mKiosk.vh + 1) {
          throw new Error(`resize 390->1080: kiosk should fit without scroll (${JSON.stringify(mKiosk)})`);
        }
        if (r4 !== r3) throw new Error(`resize 390->1080: render loop (${r3} -> ${r4})`);
        console.log(`checked resize across breakpoint 1080->390->1080: renders settled (${r1}, ${r3}), kiosk ${Math.round(mKiosk.hostBottom - mKiosk.top)}px, page ${mKiosk.scrollH}/${mKiosk.vh}`);
      }
    }

    // 1.1.7: mobile fullscreen chart overlay fits all 7 days with tall bars, no overflow,
    // compact labels, Day details tap, rotation without render loop, and clean close.
    {
      const measureOverlay = `(() => {
        const c = document.querySelector("canvas-homework-portrait");
        const overlay = c.shadowRoot.querySelector(".chw-overlay");
        if (!overlay) return { open: false, bodyOverflow: document.body.style.overflow };
        const dialog = overlay.querySelector(".chw-dialog");
        const chartPanel = overlay.querySelector(".chw-dialog-chart");
        const dayPanel = overlay.querySelector(".chw-dialog-day");
        const svg = overlay.querySelector("svg.chw-overlay-chart");
        const dR = dialog.getBoundingClientRect();
        const cR = chartPanel.getBoundingClientRect();
        const dayR = dayPanel.getBoundingClientRect();
        const sR = svg ? svg.getBoundingClientRect() : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
        const axisNodes = [...overlay.querySelectorAll("svg.chw-overlay-chart text.chw-axis")];
        const visibleDays = axisNodes.filter((n) => {
          const r = n.getBoundingClientRect();
          return r.width > 0 && r.left >= cR.left - 1 && r.right <= cR.right + 1;
        }).map((n) => n.textContent.trim());
        const checkOverlap = (sel) => {
          const boxes = [...overlay.querySelectorAll(sel)]
            .map((n) => n.getBoundingClientRect())
            .filter((b) => b.width > 0 && b.height > 0)
            .sort((a, b) => a.left - b.left);
          for (let i = 1; i < boxes.length; i += 1) {
            if (boxes[i].left < boxes[i - 1].right - 0.5) return true;
          }
          return false;
        };
        const segLabels = overlay.querySelectorAll("svg.chw-overlay-chart text.chw-seg-label").length;
        const rows = dayPanel.querySelectorAll(".chw-row").length;
        return {
          open: true,
          bodyOverflow: document.body.style.overflow,
          scrollY: window.scrollY,
          dialogW: dR.width,
          dialogH: dR.height,
          dialogLeft: dR.left,
          dialogRight: dR.right,
          dialogTop: dR.top,
          dialogBottom: dR.bottom,
          panelRight: cR.right,
          panelScrollW: chartPanel.scrollWidth,
          panelClientW: chartPanel.clientWidth,
          dayPanelH: dayR.height,
          svgW: sR.width,
          svgH: sR.height,
          svgRight: sR.right,
          svgPct: sR.height / dR.height,
          visibleDaysCount: visibleDays.length,
          visibleDays,
          axisOverlap: checkOverlap("svg.chw-overlay-chart text.chw-axis"),
          subAxisOverlap: checkOverlap("svg.chw-overlay-chart text.chw-axis-sub"),
          totalOverlap: checkOverlap("svg.chw-overlay-chart text.chw-bar-total"),
          segLabels,
          dayTitle: dayPanel.querySelector("h3")?.textContent?.trim() || "",
          dayRows: rows,
        };
      })()`;

      const injectSparse = `(() => {
        const c = document.querySelector("canvas-homework-portrait");
        const hass = structuredClone(c._hass);
        const aState = hass.states["sensor.canvas_assignments"];
        const key = Array.isArray(aState?.attributes?.assignment) ? "assignment" : "assignments";
        if (aState?.attributes && Array.isArray(aState.attributes[key])) {
          const base = aState.attributes[key].filter((a) => String(a.student_id) !== "101" && !(Array.isArray(a.student_ids) && a.student_ids.map(String).includes("101")));
          base.push(
            { id: "sp1", student_id: 101, course_id: 201, course_name: "Pre-Algebra 7-Studer", name: "Worksheet 5.1", due_at: "2026-12-29T15:00:00", points_possible: 5 },
            { id: "sp2", student_id: 101, course_id: 201, course_name: "Pre-Algebra 7-Studer", name: "Homework 5.2", due_at: "2026-12-30T15:00:00", points_possible: 10 },
            { id: "sp3", student_id: 101, course_id: 202, course_name: "Gospel of Luke-Churchill", name: "Unit Test", due_at: "2027-01-01T15:00:00", points_possible: 100 }
          );
          aState.attributes[key] = base;
        }
        c.hass = hass;
      })()`;

      const overlayPhoneCases = [
        { width: 360, height: 780, students: 1, sparse: false },
        { width: 360, height: 780, students: 3, sparse: false },
        { width: 390, height: 844, students: 2, sparse: false },
        { width: 390, height: 844, students: 2, sparse: true },
        { width: 430, height: 932, students: 2, sparse: false },
        { width: 430, height: 932, students: 3, sparse: true },
      ];

      for (const tc of overlayPhoneCases) {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=sections&students=${tc.students}&dark=1&empty=0&toolbar=1&below=button`;
        await open(cdp, url, tc.width, tc.height);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: tc.width, height: tc.height, deviceScaleFactor: 2, mobile: true });
        await sleep(350);
        if (tc.sparse) {
          await evaluate(cdp, injectSparse);
          await sleep(200);
        }
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          c.shadowRoot.querySelector(".chw-expand-btn").click();
        })()`);
        await sleep(450);
        const m = await evaluate(cdp, measureOverlay);
        const label = `overlay ${tc.width}x${tc.height} ${tc.students}k ${tc.sparse ? "sparse" : "data"}`;
        if (!m.open) throw new Error(`${label}: overlay did not open`);
        if (m.bodyOverflow !== "hidden") throw new Error(`${label}: expected body scroll lock, got "${m.bodyOverflow}"`);
        if (m.svgRight > m.panelRight + 1 || m.panelScrollW > m.panelClientW + 1) {
          throw new Error(`${label}: chart overflows overlay panel (${JSON.stringify(m)})`);
        }
        if (m.visibleDaysCount !== 7) {
          throw new Error(`${label}: expected 7 visible days, got ${m.visibleDaysCount} (${JSON.stringify(m.visibleDays)})`);
        }
        if (m.svgPct < 0.445) {
          throw new Error(`${label}: SVG height too small (${Math.round(m.svgPct * 100)}% < 45%)`);
        }
        if (m.axisOverlap || m.subAxisOverlap || m.totalOverlap) {
          throw new Error(`${label}: label overlap (${JSON.stringify(m)})`);
        }
        if (m.segLabels !== 0) {
          throw new Error(`${label}: narrow phone bars should hide in-bar labels, got ${m.segLabels}`);
        }
        if (m.dialogRight > tc.width + 1 || m.dialogBottom > tc.height + 1) {
          throw new Error(`${label}: dialog exceeds viewport (${JSON.stringify(m)})`);
        }

        // Tap a bar with assignments and verify Day details populates without jumping page scroll.
        const scrollBeforeTap = m.scrollY;
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          const days = [...c.shadowRoot.querySelectorAll(".chw-overlay .chw-day-hit")];
          const target = days.find((g) => g.querySelectorAll("rect:not(.chw-day-outline):not(.chw-bar-base)").length > 0) || days[1];
          target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        })()`);
        await sleep(300);
        const mTapped = await evaluate(cdp, measureOverlay);
        if (mTapped.dayTitle === "Day details" || mTapped.dayRows < 1) {
          throw new Error(`${label}: tapping a bar did not populate Day details (${JSON.stringify(mTapped)})`);
        }
        if (Math.abs(mTapped.scrollY - scrollBeforeTap) > 2) {
          throw new Error(`${label}: tapping a bar jumped page scroll (${scrollBeforeTap} -> ${mTapped.scrollY})`);
        }

        // Close cleanly and verify body scroll lock is restored.
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          c.shadowRoot.querySelector('[data-overlay-close="button"]').click();
        })()`);
        await sleep(300);
        const mClosed = await evaluate(cdp, measureOverlay);
        if (mClosed.open || mClosed.bodyOverflow === "hidden") {
          throw new Error(`${label}: overlay did not close cleanly (${JSON.stringify(mClosed)})`);
        }
        console.log(`checked ${label}: svg ${Math.round(m.svgW)}x${Math.round(m.svgH)} (${Math.round(m.svgPct * 100)}%), 7 days [${m.visibleDays.join(",")}], tap="${mTapped.dayTitle}"`);
      }

      // Rotation / resize while overlay is open: 390x844 -> 844x390 -> 390x844, no render loop.
      {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=sections&students=2&dark=1&empty=0&toolbar=1&below=button`;
        await open(cdp, url, 390, 844);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await sleep(350);
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          c.shadowRoot.querySelector(".chw-expand-btn").click();
        })()`);
        await sleep(450);
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          window.__r17Renders = 0;
          const orig = c._render.bind(c);
          c._render = function() { window.__r17Renders += 1; return orig(); };
        })()`);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
        await sleep(450);
        const mRot = await evaluate(cdp, measureOverlay);
        const r1 = await evaluate(cdp, "window.__r17Renders");
        await sleep(400);
        const r2 = await evaluate(cdp, "window.__r17Renders");
        if (!mRot.open || mRot.visibleDaysCount !== 7 || mRot.svgRight > mRot.panelRight + 1) {
          throw new Error(`overlay rotate 390->844 failed: ${JSON.stringify(mRot)}`);
        }
        if (r2 !== r1) throw new Error(`overlay rotate 390->844 render loop: ${r1} -> ${r2}`);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await sleep(450);
        const mBack = await evaluate(cdp, measureOverlay);
        const r3 = await evaluate(cdp, "window.__r17Renders");
        await sleep(400);
        const r4 = await evaluate(cdp, "window.__r17Renders");
        if (!mBack.open || mBack.visibleDaysCount !== 7 || mBack.svgRight > mBack.panelRight + 1 || mBack.svgPct < 0.445) {
          throw new Error(`overlay rotate back 844->390 failed: ${JSON.stringify(mBack)}`);
        }
        if (r4 !== r3) throw new Error(`overlay rotate back 844->390 render loop: ${r3} -> ${r4}`);
        console.log(`checked overlay rotation 390x844->844x390->390x844: renders settled (${r1}, ${r3}), svg ${Math.round(mBack.svgW)}x${Math.round(mBack.svgH)}`);
      }

      // Kiosk 1080x1920 overlay unchanged.
      {
        const url = `http://127.0.0.1:${PAGE_PORT}/preview/stack-r16.html?card=portrait&mode=sections&students=2&dark=1&empty=0&toolbar=1&below=button`;
        await open(cdp, url, 1080, 1920);
        await sleep(450);
        await evaluate(cdp, `(() => {
          const c = document.querySelector("canvas-homework-portrait");
          c.shadowRoot.querySelector(".chw-expand-btn").click();
        })()`);
        await sleep(450);
        const mK = await evaluate(cdp, measureOverlay);
        if (!mK.open || mK.visibleDaysCount !== 7 || mK.svgRight > mK.panelRight + 1 || mK.svgPct < 0.45 || mK.segLabels < 10) {
          throw new Error(`overlay kiosk 1080x1920 regression: ${JSON.stringify(mK)}`);
        }
        console.log(`checked overlay kiosk 1080x1920: svg ${Math.round(mK.svgW)}x${Math.round(mK.svgH)} (${Math.round(mK.svgPct * 100)}%), segLabels=${mK.segLabels}`);
      }
    }

    for (const shot of CONFIG_SHOTS) {
      await open(cdp, `http://127.0.0.1:${PAGE_PORT}/preview/config-flow.html?step=${shot.step}`, 720, 980);
      const step = await evaluate(cdp, "window.__PREVIEW_STEP");
      if (step !== shot.step) throw new Error(`config flow step ${shot.step} did not render`);
      const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
      const dest = path.join(ARTIFACTS, shot.file);
      await writeFile(dest, Buffer.from(image.data, "base64"));
      console.log(`saved ${dest}`);
    }
  } finally {
    chrome.kill("SIGTERM");
    if (server) server.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
