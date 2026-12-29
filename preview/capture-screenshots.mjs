#!/usr/bin/env node
/**
 * Render the preview harness in headless Chrome and save review screenshots.
 * Uses the Chrome DevTools Protocol so module scripts can finish before capture.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACTS = process.env.CANVAS_ARTIFACTS || "/opt/cursor/artifacts";
const PAGE_PORT = Number(process.env.CANVAS_PAGE_PORT || 8765);
const DEBUG_PORT = Number(process.env.CANVAS_DEBUG_PORT || 9223);

const SHOTS = [
  { name: "portrait_kiosk_1080x1920_expand_buttons_r3c.png", query: "card=portrait&students=3&theme=light&select=1&shot=1", width: 1080, height: 1920 },
  { name: "portrait_overlay_1080x1920_r3c.png", query: "card=portrait&students=3&theme=light&select=1&overlay=1&shot=1", width: 1080, height: 1920 },
  { name: "landscape_overlay_1920x1080_day_r3c.png", query: "card=landscape&students=3&theme=light&overlay=1&day=today&shot=1", width: 1920, height: 1080 },
  { name: "overlay_dark_1080x1920_r3c.png", query: "card=portrait&students=3&theme=dark&select=1&overlay=1&day=today&shot=1", width: 1080, height: 1920 },
  { name: "overlay_phone_400_r3c.png", query: "card=landscape&students=3&theme=light&overlay=1&day=today&shot=1", width: 400, height: 900 },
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
  if (!page?.webSocketDebuggerUrl) throw new Error("No Chrome page target");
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
    const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Evaluation failed";
    throw new Error(detail);
  }
  return result.result?.value;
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
      "--user-data-dir=/tmp/chrome-canvas-preview",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    await waitForHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    const cdp = await connectPage();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const saved = [];
    for (const shot of SHOTS) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: shot.width,
        height: shot.height,
        deviceScaleFactor: 1,
        mobile: shot.width <= 500,
      });
      const url = `http://127.0.0.1:${PAGE_PORT}/preview/index.html?${shot.query}`;
      await cdp.send("Page.navigate", { url });
      const ready = await evaluate(
        cdp,
        `new Promise((resolve) => {
          const start = Date.now();
          const tick = () => {
            if (window.__PREVIEW_READY) {
              resolve({
                ready: true,
                cards: window.__PREVIEW_CARD_COUNT,
                picker: window.__PREVIEW_PICKER,
                charts: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll("svg.chw-chart").length || 0,
                rows: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll(".chw-row").length || 0,
                expanded: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll(".chw-row.is-open").length || 0,
                selected: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-chart-card.is-selected h3")?.textContent || "",
                expandButtons: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll(".chw-expand-btn").length || 0,
                overlayOpen: Boolean(document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-overlay.is-open")),
                overlayDay: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-day-hit.is-selected")?.getAttribute("data-day-key") || "",
                overlayChartHeight: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-overlay-chart")?.getBoundingClientRect().height || 0,
                overlayPanelHeight: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-dialog-chart")?.getBoundingClientRect().height || 0,
                dialogRole: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelector(".chw-dialog")?.getAttribute("role") || "",
                totals: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll(".chw-bar-total").length || 0,
                dividers: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.querySelectorAll(".chw-seg-divider").length || 0,
                cardBottom: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.getBoundingClientRect().bottom || 0,
                text: document.querySelector("canvas-homework-landscape, canvas-homework-portrait")?.shadowRoot?.textContent?.slice(0, 180) || "",
              });
              return;
            }
            if (Date.now() - start > 8000) {
              resolve({ ready: false, error: window.__PREVIEW_ERROR || "preview did not become ready" });
              return;
            }
            setTimeout(tick, 100);
          };
          tick();
        })`
      );
      if (!ready?.ready) throw new Error(`${shot.name}: ${ready?.error || "not ready"}`);
      if (ready.cards !== 1) throw new Error(`${shot.name}: expected 1 card, found ${ready.cards}`);
      if (!ready.picker || ready.picker.length !== 2) {
        throw new Error(`${shot.name}: picker should list 2 cards, got ${JSON.stringify(ready.picker)}`);
      }
      if (ready.charts < 1 || ready.rows < 1) {
        throw new Error(`${shot.name}: card rendered without chart or rows: ${JSON.stringify(ready)}`);
      }
      if (shot.query.includes("expand=1") && ready.expanded < 1) {
        throw new Error(`${shot.name}: expected an expanded assignment row`);
      }
      if (ready.totals < 1 || ready.dividers < 1) {
        throw new Error(`${shot.name}: expected day totals and segment dividers: ${JSON.stringify(ready)}`);
      }
      if (shot.query.includes("card=portrait") && ready.cardBottom > shot.height + 1) {
        throw new Error(`${shot.name}: portrait card extends past the viewport (${ready.cardBottom})`);
      }
      if (shot.query.includes("select=3") && !String(ready.selected).includes("Samira")) {
        throw new Error(`${shot.name}: expected Samira selected, got ${ready.selected}`);
      }
      if (shot.query.includes("select=1") && !String(ready.selected).includes("Maya")) {
        throw new Error(`${shot.name}: expected Maya selected, got ${ready.selected}`);
      }
      if (ready.expandButtons < 1) {
        throw new Error(`${shot.name}: expected enlarge buttons on the charts`);
      }
      if (shot.query.includes("overlay=1") && (!ready.overlayOpen || ready.dialogRole !== "dialog")) {
        throw new Error(`${shot.name}: overlay dialog did not open`);
      }
      if (shot.query.includes("day=today") && !ready.overlayDay) {
        throw new Error(`${shot.name}: expected a selected day in the overlay`);
      }
      if (shot.query.includes("overlay=1") && ready.overlayChartHeight < ready.overlayPanelHeight * 0.55) {
        throw new Error(`${shot.name}: enlarged chart is too small (${ready.overlayChartHeight} of ${ready.overlayPanelHeight})`);
      }
      const image = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
      const dest = path.join(ARTIFACTS, shot.name);
      await writeFile(dest, Buffer.from(image.data, "base64"));
      saved.push({ file: dest, ...ready, width: shot.width, height: shot.height });
      console.log(`saved ${dest} charts=${ready.charts} rows=${ready.rows} expanded=${ready.expanded}`);
    }
    console.log(JSON.stringify(saved, null, 2));
  } finally {
    chrome.kill("SIGTERM");
    if (server) server.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
