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
      if (current.chartH < 380) throw new Error("portrait 3: charts should be tall on a kiosk, got " + current.chartH);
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
        if (empty.chartH < 380) throw new Error("empty week: charts should stay tall, got " + empty.chartH);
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
