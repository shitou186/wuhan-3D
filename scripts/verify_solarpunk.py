"""Automated Playwright Visual & Engineering Verification Suite for WUHAN 3D Solarpunk Style."""

from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "verify_shots" / "solarpunk"


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        pass

    def do_HEAD(self) -> None:
        # Match Vite SPA fallback behavior for optional /models/*.glb HEAD probes
        path = self.translate_path(self.path)
        if not os.path.exists(path) and self.path.startswith("/models/"):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            return
        super().do_HEAD()


def start_dist_server() -> tuple[socketserver.TCPServer, str]:
    dist_dir = ROOT_DIR / "web" / "dist"
    handler = functools.partial(_QuietHandler, directory=str(dist_dir))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{port}/"


def wait_settled(page, timeout_s: float = 20.0) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        st = page.evaluate("() => window.__WUHAN3D__ ? window.__WUHAN3D__.getStats() : null")
        if st and st.get("ready") and st.get("pendingChunks", 1) == 0 and st.get("loadedChunks", 0) >= 3:
            page.evaluate(
                "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))"
            )
            return page.evaluate("() => window.__WUHAN3D__.getStats()")
        page.wait_for_timeout(250)
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    return page.evaluate("() => window.__WUHAN3D__ ? window.__WUHAN3D__.getStats() : {}")


def run_verify(url: str = "local") -> bool:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    httpd = None
    if url == "local":
        httpd, url = start_dist_server()
        print(f"[Server] Serving web/dist at {url}")
    console_errors: list[str] = []
    console_warnings: list[str] = []
    page_errors: list[str] = []
    report: dict = {"url": url, "shots": [], "checks": {}}

    try:
      with sync_playwright() as p:
        cache_root = Path.home() / ".cache" / "ms-playwright"
        cached_bins = sorted(cache_root.glob("chromium-*/chrome-linux*/chrome"), reverse=True)
        launch_kwargs: dict = {
            "headless": True,
            "env": {
                **os.environ,
                "XDG_CONFIG_HOME": "/tmp/pw_xdg_cfg",
                "XDG_CACHE_HOME": "/tmp/pw_xdg_cache",
            },
            "args": [
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
                "--disable-crash-reporter",
            ],
        }
        if cached_bins:
            launch_kwargs["executable_path"] = str(cached_bins[0])
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        page = context.new_page()
        page.set_default_timeout(90000)
        page.route("**://fonts.*", lambda route: route.abort())

        def on_console(msg):
            txt = msg.text
            if msg.type == "error":
                console_errors.append(txt)
            elif msg.type == "warning" and ("shader" in txt.lower() or "webgl" in txt.lower()):
                console_warnings.append(txt)

        page.on("console", on_console)
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => Boolean(window.__WUHAN3D__)", timeout=25000)
        page.wait_for_timeout(1500)

        # 1) Baseline realistic stats & verify Solarpunk layers are hidden (0 extra Draw Calls)
        base_stats = wait_settled(page)
        realistic_hidden = page.evaluate("""() => {
            const e = window.__WUHAN3D__.engine;
            return !e.verticalForest.root.visible && !e.windTurbines.root.visible &&
                   !e.ecoRail.root.visible && !e.lightShafts.root.visible;
        }""")
        report["checks"]["realistic_layers_hidden"] = realistic_hidden
        report["checks"]["realistic_baseline_drawCalls"] = base_stats.get("drawCalls")
        print(f"[Baseline Realistic] drawCalls={base_stats.get('drawCalls')}, spHidden={realistic_hidden}", flush=True)

        # 2) Test UI style button click toggle -> solarpunk
        page.locator('[data-style="solarpunk"]').click(timeout=60000)
        page.wait_for_function("() => window.__WUHAN3D__.engine.getStyle() === 'solarpunk'", timeout=15000)
        ui_active_ok = page.evaluate("""() => {
            const sel = document.querySelectorAll('[data-style][aria-pressed="true"]');
            return sel.length === 1 && sel[0].dataset.style === 'solarpunk';
        }""")
        report["checks"]["ui_toggle_ok"] = ui_active_ok
        print(f"[UI Toggle] activeSolarpunk={ui_active_ok}", flush=True)

        # 3) Capture key Solarpunk checkpoints across landmarks, districts, moods & weather
        shots = [
            ("01_sp_liangjiang_panorama.png", "liangjiang_panorama", "sunny", "clear", "spring"),
            ("02_sp_greenland_center.png", "wuhan_greenland", "sunny", "clear", "spring"),
            ("03_sp_yellow_crane_tower.png", "yellow_crane_tower", "sunny", "clear", "spring"),
            ("04_sp_hankou_riverfront.png", "hankou_riverfront", "sunny", "clear", "spring"),
            ("05_sp_wuhan_tiandi.png", "wuhan_tiandi", "sunny", "clear", "spring"),
            ("06_sp_east_lake_greenway.png", "east_lake_greenway", "sunny", "clear", "spring"),
            ("07_sp_optics_valley.png", "optics_valley_square", "sunny", "clear", "spring"),
            ("08_sp_sunset_greenland.png", "wuhan_greenland", "sunset", "clear", "autumn"),
            ("09_sp_night_liangjiang.png", "liangjiang_panorama", "night", "clear", "spring"),
            ("10_sp_rain_greenland.png", "wuhan_greenland", "sunny", "rain", "summer"),
            ("11_sp_snow_greenland.png", "wuhan_greenland", "sunny", "snow", "winter"),
        ]

        max_dc = 0
        sp_delta = 0
        for fname, vp_id, mood, weather, season in shots:
            page.evaluate(
                """([vpId, mood, weather, season]) => {
                    const w = window.__WUHAN3D__;
                    w.closeModals();
                    w.setStyle('solarpunk', true);
                    w.setMood(mood, true);
                    w.setWeather(weather, true);
                    w.setSeason(season, true);
                    w.flyTo(vpId, true);
                }""",
                [vp_id, mood, weather, season],
            )
            stats = wait_settled(page)
            dc = stats.get("drawCalls", 0)
            max_dc = max(max_dc, dc)
            page.screenshot(path=str(OUT_DIR / fname))
            extra = page.evaluate("""() => {
                const e = window.__WUHAN3D__.engine;
                return {
                    shaftsVisible: e.lightShafts.root.visible,
                    vfVisible: e.verticalForest.root.visible,
                    wtVisible: e.windTurbines.root.visible,
                    railVisible: e.ecoRail.root.visible,
                };
            }""")
            report["shots"].append({"file": fname, "stats": stats, "layers": extra})
            print(f"  -> {fname} | chunks={stats.get('loadedChunks')} dc={dc} layers={extra}", flush=True)

            # Measure pure Solarpunk Draw Call delta on exact same loaded chunks at Greenland Center
            if fname == "02_sp_greenland_center.png":
                page.evaluate("() => window.__WUHAN3D__.setStyle('realistic', true)")
                page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                real_dc = page.evaluate("() => window.__WUHAN3D__.getStats().drawCalls")
                sp_delta = dc - real_dc
                report["checks"]["solarpunk_drawCall_delta"] = sp_delta
                report["checks"]["greenland_realistic_dc"] = real_dc
                report["checks"]["greenland_solarpunk_dc"] = dc
                print(f"  [Delta @ Greenland] realistic={real_dc}, solarpunk={dc}, delta={sp_delta:+d}", flush=True)
                page.evaluate("() => window.__WUHAN3D__.setStyle('solarpunk', true)")

            # Verify shafts fade out during night, rain, snow
            if mood == "night" or weather in ("rain", "snow"):
                if extra["shaftsVisible"]:
                    console_errors.append(f"Light shafts should be hidden in {fname}")

        report["checks"]["max_solarpunk_drawCalls"] = max_dc
        report["checks"]["drawCall_delta_under_15"] = sp_delta <= 15

        # 4) Round-trip toggle realistic <-> solarpunk
        page.evaluate("""() => {
            const w = window.__WUHAN3D__;
            w.setWeather('clear', true);
            w.setSeason('spring', true);
            w.setMood('sunny', true);
            w.setStyle('realistic', true);
        }""")
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        back_stats = page.evaluate("() => window.__WUHAN3D__.getStats()")
        back_hidden = page.evaluate("""() => {
            const e = window.__WUHAN3D__.engine;
            return !e.verticalForest.root.visible && !e.windTurbines.root.visible &&
                   !e.ecoRail.root.visible && !e.lightShafts.root.visible;
        }""")
        report["checks"]["roundtrip_realistic_hidden"] = back_hidden
        report["checks"]["roundtrip_drawCalls"] = back_stats.get("drawCalls")
        print(f"[Round-trip Realistic] drawCalls={back_stats.get('drawCalls')}, spHidden={back_hidden}")

        # 5) Responsive non-overlap layout check across 320px .. 1200px
        page.evaluate("() => window.__WUHAN3D__.engine.setPaused(true)")
        responsive_ok = True
        responsive_details = {}
        for width in (320, 390, 540, 768, 841, 975, 1200):
            page.set_viewport_size({"width": width, "height": 740})
            ok = page.evaluate("""() => {
                const boxes = Array.from(document.querySelectorAll('.brand-badge, .top-right-bar button'),
                    b => {
                        const r = b.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, cls: b.className, txt: b.textContent.trim() };
                    });
                for (let i = 0; i < boxes.length; i++) {
                    const a = boxes[i];
                    if (a.left < -0.5 || a.right > innerWidth + 0.5) return { ok: false, reason: 'overflow', a };
                    for (let j = i + 1; j < boxes.length; j++) {
                        const b = boxes[j];
                        const overlap = !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 ||
                                          a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
                        if (overlap) return { ok: false, reason: 'overlap', a, b };
                    }
                }
                return { ok: true };
            }""")
            responsive_details[str(width)] = ok
            if not ok.get("ok"):
                responsive_ok = False
                print(f"  [RESPONSIVE FAIL @ {width}px]: {ok}")
        report["checks"]["responsive_ok"] = responsive_ok
        report["checks"]["responsive_details"] = responsive_details
        print(f"[Responsive 320..1200px] ok={responsive_ok}")

        browser.close()
    finally:
        if httpd is not None:
            httpd.shutdown()
            httpd.server_close()

    report["console_errors"] = console_errors
    report["console_warnings"] = console_warnings
    report["page_errors"] = page_errors
    with open(OUT_DIR / "solarpunk_report.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    all_ok = (
        len(console_errors) == 0
        and len(page_errors) == 0
        and len(console_warnings) == 0
        and realistic_hidden
        and ui_active_ok
        and back_hidden
        and sp_delta <= 15
        and responsive_ok
    )
    print("\n=== SOLARPUNK VERIFICATION SUMMARY ===")
    print(f"All checks OK    : {all_ok}")
    print(f"Solarpunk delta  : {sp_delta:+d} Draw Calls (budget <= +15)")
    print(f"Max Draw Calls   : {max_dc}")
    print(f"Console errors  : {len(console_errors)}")
    print(f"Shader warnings : {len(console_warnings)}")
    print(f"Page errors     : {len(page_errors)}")
    for e in console_errors + console_warnings + page_errors:
        print(f"  [ERR] {e}")
    return all_ok


if __name__ == "__main__":
    url_arg = sys.argv[1] if len(sys.argv) > 1 else "local"
    sys.exit(0 if run_verify(url_arg) else 1)
