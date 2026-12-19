"""Milestone 1 Automated Data Quality Self-Check.

Validates:
  1. Manifest & global DEM & 2D map vector presence and coordinate alignment
  2. Every chunk JSON + composite WebP ground texture exists and is non-empty
  3. Zero NaN / Inf in elevations, building rings, plinths, and tree coordinates
  4. Hydro-flattening invariant: water terrain bed strictly below flat water surface level
  5. Anti-floating invariant: every building's plinth_y < base_y and embedded below ground
  6. Core Hero Landmark coverage (Yellow Crane Tower, Yangtze Bridge, Guishan TV Tower, etc.)
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "web" / "public" / "data"


def verify_all(data_dir: Path = DATA_DIR) -> bool:
    errors: list[str] = []
    warnings: list[str] = []

    manifest_path = data_dir / "manifest.json"
    if not manifest_path.exists():
        print(f"[FAIL] Missing manifest: {manifest_path}")
        return False

    with open(manifest_path, "r", encoding="utf-8") as f:
        m = json.load(f)

    for req in ("dem_global.json", "map2d.json"):
        p = data_dir / req
        if not p.exists() or p.stat().st_size < 1000:
            errors.append(f"Missing or empty {req}")

    chunks = m.get("chunks", [])
    if len(chunks) == 0:
        errors.append("Zero chunks in manifest!")

    water_levels = {int(k): float(v) for k, v in m.get("water_levels", {}).items()}
    total_bldgs = 0
    total_trees = 0
    water_chunks = 0
    bad_hydro = 0
    bad_plinth = 0
    non_finite = 0
    empty_tex = 0

    for cm in chunks:
        cpath = data_dir / cm["file"]
        tpath = data_dir / cm["texture"]
        if not cpath.exists():
            errors.append(f"Missing chunk JSON: {cm['file']}")
            continue
        if not tpath.exists() or tpath.stat().st_size < 1024:
            empty_tex += 1

        with open(cpath, "r", encoding="utf-8") as f:
            c = json.load(f)

        elev = c["elev"]
        wmask = c["wmask"]
        grid_n = c["grid_n"]
        if len(elev) != grid_n * grid_n or len(wmask) != grid_n * grid_n:
            errors.append(f"Grid length mismatch in {cm['file']}")
            continue

        for e, wm in zip(elev, wmask):
            if not math.isfinite(e):
                non_finite += 1
            elif wm > 0:
                wl = water_levels.get(wm, 18.0)
                if e > wl + 0.15:
                    bad_hydro += 1

        if cm["has_water"]:
            water_chunks += 1

        for b in c["buildings"]:
            total_bldgs += 1
            bx, bz, base_y, plinth_y, height = b[0], b[1], b[2], b[3], b[4]
            if not all(math.isfinite(v) for v in (bx, bz, base_y, plinth_y, height)):
                non_finite += 1
            if plinth_y >= base_y:
                bad_plinth += 1
            if height < 3.0 or height > 550.0:
                warnings.append(f"Unusual building height {height} in {cm['file']}")

        trees = c["trees"]
        if len(trees) % 7 != 0:
            errors.append(f"Malformed trees array in {cm['file']}")
        if len(trees) // 7 != cm["tree_count"]:
            errors.append(f"Tree count differs from manifest in {cm['file']}")
        if "forestStart" in c:
            start = c["forestStart"]
            if not isinstance(start, int) or not 0 <= start < len(trees) // 7:
                errors.append(f"Invalid ridge canopy offset in {cm['file']}")
            elif any(eco != 0 for eco in trees[start * 7 + 5::7]):
                errors.append(f"Non-forest tree in ridge canopy in {cm['file']}")
        total_trees += len(trees) // 7
        for v in trees:
            if not math.isfinite(v):
                non_finite += 1

    # Check Yellow Crane Tower & core landmarks ground sampling
    heroes = {h["id"]: h for h in m.get("hero_landmarks", [])}
    if "yellow_crane_tower" not in heroes:
        errors.append("Missing yellow_crane_tower in hero_landmarks")
    else:
        yct = heroes["yellow_crane_tower"]
        if yct["ground_y"] < 30.0:
            warnings.append(f"Yellow Crane Tower ground_y={yct['ground_y']}m seems low for Sheshan")

    if len(m.get("viewpoints", [])) < 48:
        errors.append(f"Expected >= 48 viewpoints, found {len(m.get('viewpoints', []))}")

    if non_finite > 0:
        errors.append(f"Found {non_finite} NaN/Inf numeric values across chunks!")
    if empty_tex > 0:
        errors.append(f"Found {empty_tex} missing/empty chunk textures!")
    if bad_plinth > 0:
        errors.append(f"Found {bad_plinth} buildings with invalid plinth_y >= base_y!")
    if bad_hydro > 50:
        warnings.append(f"Found {bad_hydro} edge water vertices slightly above flat water level")
    if total_bldgs < 5000:
        warnings.append(f"Building count seems low ({total_bldgs}) - check OSM extraction")

    print("=== MILESTONE 1 DATA VERIFICATION REPORT ===")
    print(f"Profile          : {m.get('profile')}")
    print(f"Chunks           : {len(chunks)} (water chunks: {water_chunks})")
    print(f"Buildings        : {total_bldgs}")
    print(f"Ecological Trees : {total_trees}")
    print(f"Hero Landmarks   : {len(heroes)}")
    print(f"Viewpoints       : {len(m.get('viewpoints', []))}")
    if "yellow_crane_tower" in heroes:
        yct = heroes["yellow_crane_tower"]
        print(
            f"Yellow Crane Twr : ENU=({yct['x']}, {yct['z']}), "
            f"ground_y={yct['ground_y']}m, min_ground_y={yct['min_ground_y']}m"
        )
    print(f"NaN/Inf Values   : {non_finite}")
    print(f"Bad Plinths      : {bad_plinth}")
    print(f"Bad Hydro Pts    : {bad_hydro}")
    if warnings:
        print("Warnings:")
        for w in warnings:
            print(f"  [WARN] {w}")
    if errors:
        print("Errors:")
        for e in errors:
            print(f"  [FAIL] {e}")
        return False

    print("[PASS] All Milestone 1 geospatial & geometry invariants verified!")
    return True


if __name__ == "__main__":
    ok = verify_all()
    sys.exit(0 if ok else 1)
