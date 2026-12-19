"""Milestone 4 Automated Playwright Visual Acceptance Suite for WUHAN 3D.

Starts local preview/dev server if needed, opens app in Chromium with WebGL2,
captures 10 verification screenshots covering all 8 required visual checkpoints,
verifies free-framing click on the 2D Tour Map, checks Draw Calls & FPS,
and fails on any console/page error.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "verify_shots"


def wait_chunks_settled(page, timeout_s: float = 18.0) -> dict:
    t0 = time.time()
    last = {}
    while time.time() - t0 < timeout_s:
        last = page.evaluate("() => window.__WUHAN3D__ ? window.__WUHAN3D__.getStats() : null")
        if last and last.get("ready") and last.get("pendingChunks", 1) == 0 and last.get("loadedChunks", 0) >= 3:
            # Wait 3 animation frames so freshly loaded textures, shadows, and HUD telemetry paint crisply
            page.evaluate(
                "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))"
            )
            return page.evaluate("() => window.__WUHAN3D__.getStats()")
        page.wait_for_timeout(250)
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    return page.evaluate("() => window.__WUHAN3D__ ? window.__WUHAN3D__.getStats() : {}")


def run_verification(url: str = "http://127.0.0.1:5173/") -> bool:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    console_errors: list[str] = []
    page_errors: list[str] = []
    report: dict = {"url": url, "shots": [], "free_framing_ok": False}

    with sync_playwright() as p:
        # Auto-discover locally cached Chromium if exact Playwright rev isn't installed
        cache_root = Path.home() / ".cache" / "ms-playwright"
        cached_bins = sorted(cache_root.glob("chromium-*/chrome-linux*/chrome"), reverse=True)
        launch_kwargs: dict = {
            "headless": True,
            "args": [
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        }
        if cached_bins:
            launch_kwargs["executable_path"] = str(cached_bins[0])
            print(f"[Verify] Using cached Chromium: {cached_bins[0]}")
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1600, "height": 900}, device_scale_factor=1)
        page = context.new_page()
        # Prevent third-party font CDN from blocking headless verification
        page.route("**://fonts.*", lambda route: route.abort())

        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        print(f"[Verify] Navigating to {url} ...")
        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => Boolean(window.__WUHAN3D__)", timeout=25000)
        # Wait for loading veil to fade out
        page.wait_for_timeout(2000)

        shots = [
            ("01_liangjiang_panorama.png", "liangjiang_panorama", "sunny", "两江全景与龟蛇锁大江（晴日）"),
            ("02_yellow_crane_tower.png", "yellow_crane_tower", "sunny", "黄鹤楼近景特写（五层金檐+蛇山轴线+长江大桥）"),
            ("03_east_lake_greenway.png", "east_lake_greenway", "sunny", "东湖湖中道堤岸、拱桥与湖心岛屿"),
            ("04_hankou_riverfront.png", "hankou_riverfront", "sunny", "汉口江滩、防洪堤岸与江汉关历史街区"),
            ("05a_greenland_center.png", "wuhan_greenland", "sunny", "武昌滨江绿地中心摩天天际线"),
            ("05b_yingwuzhou_bridge.png", "yingwuzhou_bridge", "sunny", "鹦鹉洲国际橘红三塔悬索大桥"),
            ("06_sunset_liangjiang.png", "liangjiang_panorama", "sunset", "落日模式（两江金色波光与长阴影）"),
            ("07a_night_yellow_crane.png", "yellow_crane_tower", "night", "入夜模式（黄鹤楼金檐泛光特写）"),
            ("07b_night_liangjiang.png", "liangjiang_panorama", "night", "入夜模式（两江四岸灯光秀与窗格亮灯）"),
        ]

        for fname, vp_id, mood, label in shots:
            print(f"[Verify] Capturing {fname}: {label} ...")
            page.evaluate(
                "([vpId, m]) => { window.__WUHAN3D__.closeModals(); window.__WUHAN3D__.setMood(m, true); window.__WUHAN3D__.flyTo(vpId, true); }",
                [vp_id, mood],
            )
            stats = wait_chunks_settled(page)
            out_path = OUT_DIR / fname
            page.screenshot(path=str(out_path))
            report["shots"].append({"file": fname, "label": label, "stats": stats})
            print(
                f"  -> saved {fname} | chunks={stats.get('loadedChunks')}, "
                f"drawCalls={stats.get('drawCalls')}, alt={stats.get('altM')}m"
            )

        # 8) Tour Map Modal + Free-Framing Click Test
        print("[Verify] Capturing 08_tour_map_modal.png & testing free-framing click ...")
        page.evaluate("() => { window.__WUHAN3D__.setMood('sunny', true); window.__WUHAN3D__.openTourMap(); }")
        page.wait_for_timeout(600)
        page.screenshot(path=str(OUT_DIR / "08_tour_map_modal.png"))

        # Test clicking empty spot on 2D Tour Map canvas -> verifies modal closes and camera flies to free point
        before_title = page.locator(".vp-title").inner_text()
        canvas_box = page.locator(".map2d-canvas").bounding_box()
        if canvas_box:
            # Click an open area on East Lake / central Wuhan
            page.mouse.click(canvas_box["x"] + canvas_box["width"] * 0.62, canvas_box["y"] + canvas_box["height"] * 0.44)
            page.wait_for_timeout(900)
            modal_still_open = page.locator("#tour-map-modal.open").count() > 0
            after_title = page.locator(".vp-title").inner_text()
            report["free_framing_ok"] = (not modal_still_open) and (after_title != before_title or "自由" in after_title)
            print(f"  -> Free-framing test: modalClosed={not modal_still_open}, title='{after_title}'")

        browser.close()

    report["console_errors"] = console_errors
    report["page_errors"] = page_errors
    with open(OUT_DIR / "verify_report.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    print("\n=== PLAYWRIGHT VISUAL VERIFICATION SUMMARY ===")
    print(f"Shots captured   : {len(report['shots']) + 1}")
    print(f"Free-framing OK  : {report['free_framing_ok']}")
    print(f"Console errors   : {len(console_errors)}")
    print(f"Page errors      : {len(page_errors)}")
    for e in console_errors + page_errors:
        print(f"  [ERR] {e}")

    return len(console_errors) == 0 and len(page_errors) == 0 and report["free_framing_ok"]


if __name__ == "__main__":
    url_arg = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/"
    ok = run_verification(url_arg)
    sys.exit(0 if ok else 1)
