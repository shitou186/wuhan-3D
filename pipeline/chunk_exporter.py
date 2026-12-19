"""Spatial 1000m x 1000m Chunk Exporter, Global DEM Exporter, and 2D Tour Map Vector Exporter."""

from __future__ import annotations

import base64
import io
import json
import math
import shutil
from pathlib import Path
from typing import Any

import numpy as np
from scipy.ndimage import distance_transform_edt
from shapely.geometry import LineString, Polygon, shape

from .fetch_data import ExternalSources
from .hill_forest import fill_ridges
from .geo_utils import LocalENU, chunk_bounds, chunk_index
from .terrain_hydro import TerrainGrid


def plant_snake_hill(chunk: dict, data_dir: Path, tower_x: float, tower_z: float) -> None:
    """Fill the garden outside the terrace using the baked paths and building footprints."""
    from PIL import Image, ImageDraw, ImageFilter

    x0, z0, x1, z1 = chunk["bounds"]
    if not chunk.get("texture") or not (x0 <= tower_x < x1 and z0 <= tower_z < z1):
        return
    tx, tz = tower_x - x0, tower_z - z0
    with Image.open(data_dir / chunk["texture"]) as texture:
        rgb = np.array(texture.convert("RGB"), dtype=np.int16)
    # Keep a clear margin on both sides of the narrow paths lost at DEM resolution.
    grass = rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2]) > 12
    mask = Image.fromarray(grass.astype(np.uint8) * 255)
    scale = mask.width / (x1 - x0)
    draw = ImageDraw.Draw(mask)
    for building in chunk["buildings"]:
        draw.polygon([v * scale for v in building[-1]], fill=0)
    usable = np.asarray(mask.filter(ImageFilter.MinFilter(1 + 2 * max(1, round(2.2 * scale)))))
    # The outer park also contains bright synthetic playing surfaces.
    lawn = Image.fromarray((rgb[:, :, 1] < 140).astype(np.uint8) * 255)
    road_file = data_dir / "road_masks.json"
    if road_file.exists():
        key = f"{chunk['cx']}_{chunk['cz']}"
        roads = json.loads(road_file.read_text(encoding="utf-8")).get(key)
        if roads:
            with Image.open(io.BytesIO(base64.b64decode(roads))) as road:
                lawn.paste(0, (0, 0, *lawn.size), road.resize(lawn.size, Image.Resampling.NEAREST))
    lawns = np.asarray(lawn.filter(ImageFilter.MinFilter(7)))
    trees = chunk["trees"]
    sites = list(zip(trees[::7], trees[2::7]))
    rng = np.random.default_rng(31083)
    n = chunk["grid_n"]

    def candidates():
        for _ in range(2350):
            dx, dz = rng.uniform([-255, -131], [226, 125])
            if (dx / 260) ** 2 + (dz / 129) ** 2 <= 1:
                yield dx, dz
        # Irregular satellite groves on the park margins. Preserve the original
        # planting sequence and leave open lawns between the groups.
        for _ in range(65):
            center = rng.uniform([-365, -287], [158, 166])
            for dx, dz in rng.normal(center, [18, 12], (18, 2)):
                if (dx / 260) ** 2 + (dz / 129) ** 2 > 1 and -360 < dx < 170 and -296 < dz < 170:
                    yield dx, dz

    for dx, dz in candidates():
        if max(abs(dx), abs(dz)) < 29:
            continue
        # Open stair approaches, the east-west promenade, bell and pagoda.
        if (min(abs(dx), abs(dz)) < 7 and max(abs(dx), abs(dz)) < 53
                or abs(dz - (0.38 if dx > 0 else 0.33) * dx) < 6 and -168 < dx < 95
                or math.hypot(dx - 89, dz - 35) < 13 or math.hypot(dx + 153, dz + 51) < 10):
            continue
        x, z = round(tx + dx, 1), round(tz + dz, 1)
        if not (0 <= x < x1 - x0 and 0 <= z < z1 - z0 and usable[int(z * scale), int(x * scale)]):
            continue
        if (dx / 260) ** 2 + (dz / 129) ** 2 > 1 and not lawns[int(z * scale), int(x * scale)]:
            continue
        if any((x - sx) ** 2 + (z - sz) ** 2 < 6.1 ** 2 for sx, sz in sites):
            continue
        sites.append((x, z))
        idx = round(z / (z1 - z0) * (n - 1)) * n + round(x / (x1 - x0) * (n - 1))
        h = rng.uniform(10, 18.5) if rng.random() < 0.83 else rng.uniform(4.2, 8.0)
        # Low planting by the stairs preserves the entrance sightlines.
        if min(abs(dx), abs(dz)) < 12 and max(abs(dx), abs(dz)) < 55:
            h = min(h, 5.8)
        radius = h * rng.uniform(0.41, 0.56)
        trees.extend([x, chunk["elev"][idx], z, round(h, 1), round(radius, 1),
                      0 if rng.random() < 0.84 else 3, int(rng.integers(0, 255))])


def _sample_chunk_grid(
    terrain: TerrainGrid, x0: float, z0: float, chunk_size: float, grid_n: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Sample exact grid_n x grid_n terrain elevations, water_mask, and inward shore distance."""
    xs = np.linspace(x0, x0 + chunk_size, grid_n, dtype=np.float64)
    zs = np.linspace(z0, z0 + chunk_size, grid_n, dtype=np.float64)
    xx, zz = np.meshgrid(xs, zs)

    elev = terrain.sample_elevation(xx, zz).astype(np.float32)
    wmask = terrain.sample_water_mask(xx, zz).astype(np.uint8)
    return elev, wmask, xx


def _export_2d_map_vectors(
    osm_layers: dict[str, list[dict[str, Any]]],
    enu: LocalENU,
    bbox_xz: tuple[float, float, float, float],
    out_path: Path,
) -> None:
    """Export simplified real Wuhan waterways & arterial roads for the 2D interactive Tour Map."""
    water_polys: list[dict[str, Any]] = []
    for feat in osm_layers.get("water", []):
        try:
            g = enu.geom_to_xz(shape(feat["geometry"])).simplify(22.0, preserve_topology=True)
        except Exception:
            continue
        polys = [g] if g.geom_type == "Polygon" else (list(g.geoms) if g.geom_type == "MultiPolygon" else [])
        for p in polys:
            if p.geom_type != "Polygon" or p.area < 4000.0:
                continue
            ext = [[round(c[0], 0), round(c[1], 0)] for c in p.exterior.coords]
            holes = [
                [[round(c[0], 0), round(c[1], 0)] for c in ring.coords]
                for ring in p.interiors
                if Polygon(ring).area > 3500.0
            ]
            water_polys.append({"ext": ext, "holes": holes})

    roads_major: list[list[list[float]]] = []
    roads_minor: list[list[list[float]]] = []
    for feat in osm_layers.get("roads", []):
        hw = feat.get("tags", {}).get("highway", "")
        if hw not in {"motorway", "trunk", "primary", "secondary"}:
            continue
        try:
            g = enu.geom_to_xz(shape(feat["geometry"])).simplify(28.0, preserve_topology=True)
        except Exception:
            continue
        lines = [g] if g.geom_type == "LineString" else (list(g.geoms) if g.geom_type == "MultiLineString" else [])
        for ln in lines:
            if ln.geom_type != "LineString" or ln.length < 120.0:
                continue
            pts = [[round(c[0], 0), round(c[1], 0)] for c in ln.coords]
            if hw in {"motorway", "trunk", "primary"}:
                roads_major.append(pts)
            else:
                roads_minor.append(pts)

    payload = {
        "bounds": [round(v, 1) for v in bbox_xz],
        "water": water_polys,
        "roads_major": roads_major,
        "roads_minor": roads_minor,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(
        f"[Map2D] Exported 2D map vectors: water_polys={len(water_polys)}, "
        f"major_roads={len(roads_major)}, minor_roads={len(roads_minor)}"
    )


def _export_global_dem(terrain: TerrainGrid, out_path: Path, target_w: int = 220) -> None:
    """Export lightweight global DEM grid for instant O(1) camera anti-clipping queries."""
    scale = max(1, terrain.width // target_w)
    sub_e = terrain.elevation[::scale, ::scale]
    sub_w = terrain.water_mask[::scale, ::scale]
    # Use max of terrain or water surface level so camera never dips below water either!
    w_levels = np.array([0.0] + [float(wb["level_m"]) for wb in terrain.water_body_meta], dtype=np.float32)
    surface = np.where(sub_w > 0, w_levels[sub_w], sub_e)

    payload = {
        "min_x": round(terrain.min_x, 1),
        "min_z": round(terrain.min_z, 1),
        "step_m": round(terrain.res_m * scale, 2),
        "width": int(surface.shape[1]),
        "height": int(surface.shape[0]),
        "elev": [round(float(v), 1) for v in surface.ravel()],
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))


def export_chunks_and_manifest(
    cfg: dict[str, Any],
    profile_name: str,
    enu: LocalENU,
    terrain: TerrainGrid,
    osm_layers: dict[str, list[dict[str, Any]]],
    buildings: list[dict[str, Any]],
    trees: list[dict[str, Any]],
    tex_paths: dict[tuple[int, int], str],
    chunks: list[tuple[int, int]],
    urban_summary: dict[str, Any],
    external: ExternalSources,
    out_public_data_dir: Path,
    grid_n: int = 65,
) -> Path:
    """Export all 1000m x 1000m streaming chunks, global DEM, 2D map vectors, and manifest.json."""
    chunks_dir = out_public_data_dir / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)
    chunk_size = float(cfg["city"]["chunk_size_m"])

    # Precompute global inward-water distance on the 10m grid so shore-to-deep color is seamless across chunks!
    in_water_dist_m = (distance_transform_edt(terrain.water_mask > 0) * terrain.res_m).astype(np.float32)

    # Spatial bin buildings & trees by chunk
    bldgs_by_chunk: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for b in buildings:
        k = chunk_index(b["cx"], b["cz"], chunk_size)
        bldgs_by_chunk.setdefault(k, []).append(b)

    trees_by_chunk: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for t in trees:
        k = chunk_index(t["x"], t["z"], chunk_size)
        trees_by_chunk.setdefault(k, []).append(t)

    wb_levels = {str(i + 1): float(wb["level_m"]) for i, wb in enumerate(terrain.water_body_meta)}
    wb_colors = {
        str(i + 1): {"color": wb["color"], "deep": wb["deep_color"]}
        for i, wb in enumerate(terrain.water_body_meta)
    }

    # Project Hero Landmarks with exact sampled ground_y & min_ground_y (anti-floating!)
    hero_out = []
    for hl in cfg.get("hero_landmarks", []):
        hx, hz = enu.lonlat_to_xz(hl["lon"], hl["lat"])
        # Sample ring around landmark to find upslope/min terrain elevation
        rad_s = min(35.0, float(hl.get("exclude_radius_m", 40.0)) * 0.45)
        angles = np.linspace(0, 2 * math.pi, 16, endpoint=False)
        sx = np.append(hx + np.cos(angles) * rad_s, hx)
        sz = np.append(hz + np.sin(angles) * rad_s, hz)
        ge = terrain.sample_elevation(sx, sz)
        item = dict(hl)
        item["x"] = round(float(hx), 2)
        item["z"] = round(float(hz), 2)
        item["ground_y"] = round(float(terrain.sample_elevation(hx, hz)), 2)
        item["min_ground_y"] = round(float(np.min(ge)), 2)
        item["max_ground_y"] = round(float(np.max(ge)), 2)

        if "start_lon" in hl and "end_lon" in hl:
            s_x, s_z = enu.lonlat_to_xz(hl["start_lon"], hl["start_lat"])
            e_x, e_z = enu.lonlat_to_xz(hl["end_lon"], hl["end_lat"])
            item["start_xz"] = [round(float(s_x), 2), round(float(s_z), 2)]
            item["end_xz"] = [round(float(e_x), 2), round(float(e_z), 2)]
            item["start_ground_y"] = round(float(terrain.sample_elevation(s_x, s_z)), 2)
            item["end_ground_y"] = round(float(terrain.sample_elevation(e_x, e_z)), 2)
        if "approach_start_lon" in hl and "approach_end_lon" in hl:
            asx, asz = enu.lonlat_to_xz(hl["approach_start_lon"], hl["approach_start_lat"])
            aex, aez = enu.lonlat_to_xz(hl["approach_end_lon"], hl["approach_end_lat"])
            item["approach_start_xz"] = [round(float(asx), 2), round(float(asz), 2)]
            item["approach_end_xz"] = [round(float(aex), 2), round(float(aez), 2)]
            item["approach_start_y"] = round(float(terrain.sample_elevation(asx, asz)), 2)
            item["approach_end_y"] = round(float(terrain.sample_elevation(aex, aez)), 2)
        if "archway_lon" in hl and "archway_lat" in hl:
            ax, az = enu.lonlat_to_xz(hl["archway_lon"], hl["archway_lat"])
            item["archway_xyz"] = [
                round(float(ax), 2),
                round(float(terrain.sample_elevation(ax, az)), 2),
                round(float(az), 2),
            ]
        if "sub_elements" in hl:
            sub_out = {}
            for sk, sv in hl["sub_elements"].items():
                sub_x, sub_z = enu.lonlat_to_xz(sv["lon"], sv["lat"])
                sub_ge = terrain.sample_elevation(
                    np.array([sub_x, sub_x + 12, sub_x - 12, sub_x, sub_x]),
                    np.array([sub_z, sub_z, sub_z, sub_z + 12, sub_z - 12]),
                )
                sub_out[sk] = {
                    "x": round(float(sub_x), 2),
                    "z": round(float(sub_z), 2),
                    "ground_y": round(float(sub_ge[0]), 2),
                    "min_ground_y": round(float(np.min(sub_ge)), 2),
                }
            item["sub_elements_enu"] = sub_out
        hero_out.append(item)

    tower = next((h for h in cfg.get("hero_landmarks", []) if h["id"] == "yellow_crane_tower"), None)
    tower_xz = enu.lonlat_to_xz(tower["lon"], tower["lat"]) if tower else None
    chunk_index_meta: list[dict[str, Any]] = []
    for cx, cz in chunks:
        x0, z0, x1, z1 = chunk_bounds(cx, cz, chunk_size)
        elev, wmask, _ = _sample_chunk_grid(terrain, x0, z0, chunk_size, grid_n)

        # Enforce strict hydro-flattening invariant on boundary vertices too:
        # every water-masked vertex sits strictly below its water body's flat surface level.
        for wb_id_str, wl_val in wb_levels.items():
            wb_int = int(wb_id_str)
            m_wb = wmask == wb_int
            if np.any(m_wb):
                elev[m_wb] = np.minimum(elev[m_wb], wl_val - 0.85)

        # Sample seamless inward shore distance at the exact grid_n x grid_n points
        xs = np.linspace(x0, x1, grid_n, dtype=np.float64)
        zs = np.linspace(z0, z1, grid_n, dtype=np.float64)
        xx, zz = np.meshgrid(xs, zs)
        rr, cc = terrain.xz_to_rc(xx, zz)
        ri = np.clip(np.round(rr).astype(np.int32), 0, terrain.height - 1)
        ci = np.clip(np.round(cc).astype(np.int32), 0, terrain.width - 1)
        shore_d = np.clip(np.round(in_water_dist_m[ri, ci]), 0, 255).astype(np.uint8)

        # Pack buildings compactly (local chunk coordinates to save JSON bytes)
        c_bldgs = bldgs_by_chunk.get((cx, cz), [])
        packed_bldgs = []
        for b in c_bldgs:
            flat_ring = []
            for px, pz in b["ring"]:
                flat_ring.append(round(px - x0, 1))
                flat_ring.append(round(pz - z0, 1))
            packed_bldgs.append(
                [
                    round(b["cx"] - x0, 1),
                    round(b["cz"] - z0, 1),
                    round(b["base_y"], 1),
                    round(b["plinth_y"], 1),
                    round(b["height"], 1),
                    b["tier"],
                    b["mat"],
                    b["roof"],
                    b["color_seed"],
                    b["lit_seed"],
                    flat_ring,
                ]
            )

        # Pack trees compactly: flat array [x_rel, y, z_rel, h, r, eco, seed, ...]
        c_trees = trees_by_chunk.get((cx, cz), [])
        packed_trees: list[Any] = []
        for t in c_trees:
            packed_trees.extend(
                [
                    round(t["x"] - x0, 1),
                    round(t["y"], 1),
                    round(t["z"] - z0, 1),
                    round(t["h"], 1),
                    round(t["r"], 1),
                    int(t["eco"]),
                    int(t["seed"]),
                ]
            )

        present_wb = sorted({int(v) for v in np.unique(wmask) if v > 0})
        chunk_data = {
            "cx": cx,
            "cz": cz,
            "bounds": [x0, z0, x1, z1],
            "grid_n": grid_n,
            "texture": tex_paths.get((cx, cz), ""),
            "elev": [round(float(v), 1) for v in elev.ravel()],
            "wmask": [int(v) for v in wmask.ravel()],
            "shore_d": [int(v) for v in shore_d.ravel()],
            "water_bodies": present_wb,
            "buildings": packed_bldgs,
            "trees": packed_trees,
        }
        if tower_xz:
            plant_snake_hill(chunk_data, out_public_data_dir, *tower_xz)
        fill_ridges(chunk_data, out_public_data_dir, hero_out, bldgs_by_chunk)
        cfile = f"c_{cx}_{cz}.json"
        with open(chunks_dir / cfile, "w", encoding="utf-8") as f:
            json.dump(chunk_data, f, separators=(",", ":"))

        chunk_index_meta.append(
            {
                "cx": cx,
                "cz": cz,
                "file": f"chunks/{cfile}",
                "texture": tex_paths.get((cx, cz), ""),
                "has_water": len(present_wb) > 0,
                "bldg_count": len(packed_bldgs),
                "tree_count": len(packed_trees) // 7,
                "min_elev": round(float(np.min(elev)), 1),
                "max_elev": round(float(np.max(elev)), 1),
            }
        )

    # Project Tier-1 Bridges & Causeway Arch Bridges
    bridges_out = []
    for br in cfg.get("tier1_bridges", []):
        sx, sz = enu.lonlat_to_xz(br["start_lon"], br["start_lat"])
        ex, ez = enu.lonlat_to_xz(br["end_lon"], br["end_lat"])
        b_item = dict(br)
        b_item["start_xz"] = [round(float(sx), 2), round(float(sz), 2)]
        b_item["end_xz"] = [round(float(ex), 2), round(float(ez), 2)]
        b_item["start_y"] = round(float(terrain.sample_elevation(sx, sz)), 2)
        b_item["end_y"] = round(float(terrain.sample_elevation(ex, ez)), 2)
        bridges_out.append(b_item)

    arch_bridges_out = []
    for cw in cfg["hydrology"].get("causeways", []):
        pts_xz = [enu.lonlat_to_xz(lon, lat) for lon, lat in cw["points"]]
        line = LineString(pts_xz)
        wl = 19.0 if "shahu" in cw["id"] else 19.6
        for ab in cw.get("arch_bridges", []):
            bx, bz = enu.lonlat_to_xz(ab["lon"], ab["lat"])
            d_proj = line.project(Polygon([(bx, bz), (bx + 0.1, bz), (bx, bz + 0.1)]).centroid)
            p1 = line.interpolate(max(0.0, d_proj - 5.0))
            p2 = line.interpolate(min(line.length, d_proj + 5.0))
            yaw = math.atan2(p2.x - p1.x, p2.y - p1.y)
            arch_bridges_out.append(
                {
                    "name": ab["name"],
                    "x": round(float(bx), 2),
                    "y": round(wl + 1.65, 2),
                    "z": round(float(bz), 2),
                    "span_m": float(ab.get("span_m", 30.0)),
                    "width_m": float(cw.get("width_m", 9.0)),
                    "yaw_rad": round(yaw, 4),
                }
            )

    island_pavilions_out = []
    for isl in cfg["hydrology"].get("islands", []):
        if isl.get("has_pavilion"):
            ix, iz = enu.lonlat_to_xz(isl["lon"], isl["lat"])
            iy = float(terrain.sample_elevation(ix, iz))
            island_pavilions_out.append(
                {
                    "id": isl["id"],
                    "name": isl["name"],
                    "x": round(float(ix), 2),
                    "y": round(iy, 2),
                    "z": round(float(iz), 2),
                }
            )

    ferries_out = []
    for fr in cfg.get("ferry_routes", []):
        pts = []
        for lon, lat in fr["points"]:
            fx, fz = enu.lonlat_to_xz(lon, lat)
            pts.append([round(float(fx), 1), round(float(fz), 1)])
        ferries_out.append(
            {
                "id": fr["id"],
                "name": fr["name"],
                "vessel_type": fr["vessel_type"],
                "speed_mps": fr["speed_mps"],
                "water_level_m": fr["water_level_m"],
                "points": pts,
            }
        )

    # Project all 51 curated viewpoints into ENU coordinates (and lift target_y cleanly above local DEM!)
    viewpoints_out = []
    for vp in cfg.get("viewpoints", []):
        tx, tz = enu.lonlat_to_xz(vp["target_lon"], vp["target_lat"])
        cx_v, cz_v = enu.lonlat_to_xz(vp["camera_lon"], vp["camera_lat"])
        t_ground = float(terrain.sample_elevation(tx, tz))
        c_ground = float(terrain.sample_elevation(cx_v, cz_v))
        target_y = max(float(vp["target_alt"]), t_ground + 4.0)
        camera_y = max(float(vp["camera_alt"]), c_ground + 35.0)
        vp_item = dict(vp)
        vp_item["target_xyz"] = [round(float(tx), 1), round(target_y, 1), round(float(tz), 1)]
        vp_item["camera_xyz"] = [round(float(cx_v), 1), round(camera_y, 1), round(float(cz_v), 1)]
        viewpoints_out.append(vp_item)

    # Copy any external photographic facades if mounted
    custom_facades = []
    if external.facade_dir and external.facade_dir.is_dir():
        dst_fac = out_public_data_dir / "facades"
        dst_fac.mkdir(parents=True, exist_ok=True)
        for f in sorted(external.facade_dir.iterdir()):
            if f.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
                shutil.copy2(f, dst_fac / f.name)
                custom_facades.append(f"facades/{f.name}")

    # Export global DEM & 2D tour map vectors
    bbox_xz = enu.bbox_to_xz(cfg["city"]["profiles"][profile_name]["bbox"])
    _export_global_dem(terrain, out_public_data_dir / "dem_global.json")
    _export_2d_map_vectors(osm_layers, enu, bbox_xz, out_public_data_dir / "map2d.json")

    manifest = {
        "profile": profile_name,
        "city": cfg["city"],
        "enu": {
            "origin_lon": enu.origin_lon,
            "origin_lat": enu.origin_lat,
            "meters_per_deg_lon": round(enu.meters_per_deg_lon, 4),
            "meters_per_deg_lat": round(enu.meters_per_deg_lat, 4),
            "bbox_xz": [round(v, 1) for v in bbox_xz],
        },
        "chunk_size_m": chunk_size,
        "water_levels": wb_levels,
        "water_colors": wb_colors,
        "chunks": chunk_index_meta,
        "hero_landmarks": hero_out,
        "tier1_bridges": bridges_out,
        "causeway_arch_bridges": arch_bridges_out,
        "island_pavilions": island_pavilions_out,
        "ferry_routes": ferries_out,
        "dock_shortcuts": cfg["dock_shortcuts"],
        "districts": cfg["districts"],
        "viewpoints": viewpoints_out,
        "data_sources": cfg["data_sources"],
        "custom_facades": custom_facades,
        "urban_summary": urban_summary,
    }

    manifest_path = out_public_data_dir / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(
        f"[Exporter] Exported {len(chunk_index_meta)} chunks + manifest.json + dem_global.json + map2d.json "
        f"-> {out_public_data_dir}"
    )
    return manifest_path
