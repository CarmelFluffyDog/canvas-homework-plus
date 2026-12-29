#!/usr/bin/env python3
"""Render the preview harness and save review screenshots."""
from __future__ import annotations

import json
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = Path("/opt/cursor/artifacts")
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}/preview/index.html"

SHOTS = [
    {
        "name": "landscape_1920x1080.png",
        "query": "card=landscape&students=3&theme=light&shot=1",
        "size": "1920,1080",
    },
    {
        "name": "landscape_1280x800.png",
        "query": "card=landscape&students=3&theme=light&shot=1",
        "size": "1280,800",
    },
    {
        "name": "portrait_kiosk_1080x1920.png",
        "query": "card=portrait&students=3&theme=light&shot=1",
        "size": "1080,1920",
    },
    {
        "name": "phone_400.png",
        "query": "card=landscape&students=3&theme=light&shot=1",
        "size": "400,1600",
    },
    {
        "name": "landscape_dark_1280x800.png",
        "query": "card=landscape&students=3&theme=dark&shot=1",
        "size": "1280,800",
    },
    {
        "name": "assignment_expanded_1280x800.png",
        "query": "card=landscape&students=3&theme=light&expand=1&shot=1",
        "size": "1280,900",
    },
    {
        "name": "landscape_one_student_1280x800.png",
        "query": "card=landscape&students=1&theme=light&shot=1",
        "size": "1280,800",
    },
]


def wait_for_server(url: str, timeout: float = 10.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError(f"Preview server did not start: {url}")


def chrome_screenshot(url: str, dest: Path, size: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "google-chrome",
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        f"--window-size={size}",
        "--virtual-time-budget=4000",
        f"--screenshot={dest}",
        url,
    ]
    subprocess.run(command, check=True, capture_output=True)


def chrome_eval(url: str) -> dict:
    command = [
        "google-chrome",
        "--headless=new",
        "--disable-gpu",
        "--virtual-time-budget=4000",
        "--dump-dom",
        url,
    ]
    # DOM dump cannot read JS state reliably; use a tiny page probe via chrome remote? 
    # Fall back to checking that the custom element tag is present.
    result = subprocess.run(command, check=True, capture_output=True, text=True)
    return {"dom_has_card": "canvas-homework-landscape" in result.stdout or "canvas-homework-portrait" in result.stdout}


def main() -> None:
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    server = subprocess.Popen(
        ["python3", "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_for_server(f"http://127.0.0.1:{PORT}/preview/index.html")
        probe = chrome_eval(f"{BASE}?card=landscape&students=3&shot=1")
        if not probe["dom_has_card"]:
            raise RuntimeError("Preview page did not render a homework card")
        for shot in SHOTS:
            dest = ARTIFACTS / shot["name"]
            chrome_screenshot(f"{BASE}?{shot['query']}", dest, shot["size"])
            print(f"saved {dest} ({dest.stat().st_size} bytes)")
        print(json.dumps({"artifacts": [str(ARTIFACTS / shot["name"]) for shot in SHOTS]}, indent=2))
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    main()
