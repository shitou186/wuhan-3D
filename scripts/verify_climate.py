"""Render the four seasons and combinations of precipitation and time of day."""
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright


OUT = Path(__file__).resolve().parents[1] / "verify_shots" / "climate"


def verify(url: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        binaries = sorted((Path.home() / ".cache/ms-playwright").glob("chromium-*/chrome-linux*/chrome"))
        browser = pw.chromium.launch(
            executable_path=str(binaries[-1]) if binaries else None,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1200, "height": 720})
        page.set_default_timeout(160000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on("response", lambda res: errors.append(f"{res.status} {res.url}") if res.status >= 400 else None)
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_function("!!window.__WUHAN3D__")
        page.evaluate("window.__WUHAN3D__.flyTo('whu_cherry_castle', true)")

        def capture(name):
            page.wait_for_function("window.__WUHAN3D__.getStats().ready")
            page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")
            page.screenshot(path=str(OUT / f"{name}.png"), animations="disabled")
            print(name, page.evaluate("window.__WUHAN3D__.getStats()"), flush=True)
            assert not errors, errors
            assert page.evaluate("""() => {
                const e = window.__WUHAN3D__.engine;
                const chunks = e.chunks.loaded;
                const planted = [...chunks.values()].filter(c =>
                    c.group.visible && c.data.trees.length && ['lod0', 'lod1'].includes(c.activeLod));
                const activeTrees = e.vegLib.prototypes.reduce((acc, p) => acc + p.leafInst.count, 0);
                return planted.length > 0 && activeTrees > 0;
            }"""), f"Expected active EZ-Tree vegetation instances for planted tiles in {name}"

        def check_selection():
            assert page.evaluate("""() => {
                const e = window.__WUHAN3D__.engine;
                return Object.entries({season:e.climate.season, weather:e.climate.weather, mood:e.getMood()})
                    .every(([key, value]) => {
                        const selected = document.querySelectorAll('[data-' + key + '][aria-pressed=true]');
                        return selected.length === 1 && selected[0].dataset[key] === value;
                    });
            }""")

        check_selection()
        assert page.evaluate("""() => {
            const lib = window.__WUHAN3D__.engine.vegLib;
            return lib.prototypes.length === 15 && lib.prototypes.every(p => {
                p.leafGeo.computeBoundingBox();
                return Boolean(p.leafMat.map) && p.leafGeo.index.count > 0 && p.branchGeo.index.count > 0;
            });
        }"""), "Expected 15 EZ-Tree prototypes with valid branch/leaf geometry and leaf maps"
        for season in ("spring", "summer", "autumn", "winter"):
            page.evaluate("s => window.__WUHAN3D__.setSeason(s, true)", season)
            check_selection()
            capture(season)

        page.locator('[data-weather="snow"]').click()
        page.wait_for_function("window.__WUHAN3D__.engine.climate.uniforms.uSnow.value > 0.95")
        check_selection()
        page.evaluate("window.__WUHAN3D__.flyTo('yellow_crane_tower', true)")
        capture("snow")
        page.wait_for_function("""() => Array.from(window.__WUHAN3D__.engine.chunks.loaded.values())
            .some(c => c.group.visible && c.roadMask.value?.image?.complete)""")
        page.locator('[data-season="autumn"]').click()
        page.locator('[data-weather="rain"]').click()
        page.wait_for_function("""() => {
            const u = window.__WUHAN3D__.engine.climate.uniforms;
            return u.uRain.value > 0.95 && u.uSnow.value < 0.05 && u.uSeason.value.z > 0.95;
        }""")
        check_selection()
        capture("rain")
        page.evaluate("""() => {
            window.__WUHAN3D__.flyTo('east_lake_greenway', true);
            window.__WUHAN3D__.setMood('night', true);
        }""")
        check_selection()
        capture("night_rain")
        page.evaluate("""() => {
            window.__WUHAN3D__.setWeather('snow', true);
            window.__WUHAN3D__.setSeason('winter', true);
            window.__WUHAN3D__.setMood('sunny', true);
        }""")
        capture("lake_snow")
        page.evaluate("window.__WUHAN3D__.setWeather('clear', true)")
        check_selection()
        assert page.evaluate("""() => {
            const u = window.__WUHAN3D__.engine.climate.uniforms;
            return !u.uRain.value && !u.uSnow.value;
        }""")

        page.evaluate("window.__WUHAN3D__.engine.setPaused(true)")
        for width in (320, 390, 540, 768, 841, 975, 1200):
            page.set_viewport_size({"width": width, "height": 740})
            assert page.evaluate("""() => {
                const boxes = Array.from(document.querySelectorAll('.brand-badge, .top-right-bar button'),
                    b => b.getBoundingClientRect());
                return boxes.every((a,i) => a.left >= 0 && a.right <= innerWidth &&
                    boxes.slice(i+1).every(b => a.right <= b.left || b.right <= a.left ||
                        a.bottom <= b.top || b.bottom <= a.top));
            }"""), f"Controls overlap at {width}px"
        browser.close()
        assert not errors, errors
        print("Weather, seasons, time of day, tile loading and responsive controls passed.")


if __name__ == "__main__":
    verify(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/")
