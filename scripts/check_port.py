"""Capture industrial views from a production build and verify style isolation."""
import sys
from pathlib import Path

from verify_industrial import ROOT_DIR, start_dist_server, sync_playwright


def check_port():
    server, url = start_dist_server()
    errors = []
    try:
        with sync_playwright() as pw:
            cache = Path.home() / ".cache/ms-playwright"
            chrome = max(cache.glob("chromium-*/chrome-linux*/chrome"), default=None)
            browser = pw.chromium.launch(
                executable_path=str(chrome) if chrome else None,
                args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            )
            page = browser.new_page(viewport=dict(width=1040, height=585))
            page.set_default_timeout(90000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text)
                    if msg.type == "error" and "404" not in msg.text else None)
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_function("!!window.__WUHAN3D__")
            page.evaluate("window.w = window.__WUHAN3D__; w.setStyle('industrial', true)")
            buttons = page.locator(".vp-ind-btn:visible")
            assert buttons.count() == 2
            hidden = page.add_style_tag(content="#ui-root {visibility:hidden}")
            for name in sys.argv[1:] or ["industrial_port", "industrial_freight", "hankou_riverfront",
                                        "optics_valley_square", "east_lake_greenway", "liangjiang_panorama"]:
                page.evaluate("(name) => w.flyTo(name, true)", name)
                # A zero pending count can occur between two batches of ten
                # fetches. Check the full load radius before capturing.
                page.wait_for_function("""() => {
                    const {chunks, camera, cameraCtrl, manifest} = w.engine;
                    const center=camera.position.clone().lerp(cameraCtrl.target,0.5);
                    return w.getStats().ready && manifest.chunks.every(meta=>{
                        const p=chunks.chunkCenter(meta);
                        return Math.hypot(p.x-center.x,p.z-center.z)>=chunks.loadRadiusM ||
                            chunks.loaded.has(chunks.chunkKey(meta.cx,meta.cz));
                    });
                }""", timeout=240000)
                page.evaluate("() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
                stats = page.evaluate("w.getStats()")
                print(name, stats)
                assert stats.get("ready") and not stats.get("pendingChunks"), (name, stats)
                counts = page.evaluate("""() => {
                    const n=w.engine.network;
                    return [n.spans.length,n.near.count,n.far.count,n.stations.count+n.distantStations.count,
                            w.engine.waterCtrl.material.uniforms.uMirrorLevel.value];
                }""")
                print("network, near, far, stations, water", counts)
                assert counts[1] + counts[2] > 0
                if name in ("industrial_port", "hankou_riverfront", "east_lake_greenway"):
                    assert counts[4] > 0
                assert page.evaluate("() => w.engine.cameraCtrl.activeViewpoint.id") == name
                assert not errors, errors
                page.evaluate("w.engine.setPaused(true)")
                page.screenshot(path=ROOT_DIR / "verify_shots" / (name + ".png"))
                page.evaluate("w.engine.setPaused(false)")
            hidden.evaluate("node => node.remove()")
            for style in ["realistic", "solarpunk", "industrial"]:
                visible = page.evaluate("""style => {
                    w.setStyle(style, true);
                    return w.engine.industrialInfra.root.visible;
                }""", style)
                assert visible == (style == "industrial")
                assert buttons.count() == (2 if visible else 0)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    assert not errors, errors


if __name__ == "__main__":
    check_port()

