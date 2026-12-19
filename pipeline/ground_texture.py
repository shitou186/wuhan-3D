"""High-resolution Composite Ground Texture Baker (1024x1024 per 1km chunk).

Fuses Sentinel-2 L2A satellite albedo + ESA WorldCover 10m + DEM hillshade &
forest undergrowth + crisp 1m rasterized OSM vectors:
  - Terraced Wuhan riverfront embankments (stone revetment -> Jiangtan green/reeds -> levee -> boulevard)
  - East Lake causeways with stone curb edges
  - Campus terracotta-orange running tracks & lush green sports fields
  - Stone plazas around landmarks & historic districts
  - Multi-class road network with clean asphalt shading & dashed lane markings
"""

from __future__ import annotations

import base64
import io
import json
import math
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon, box, shape

from .geo_utils import LocalENU, chunk_bounds
from .terrain_hydro import TerrainGrid


def _load_sentinel2_enu(
    s2_tif: Optional[Path], enu: LocalENU, terrain: TerrainGrid
) -> Optional[np.ndarray]:
    """Reproject Sentinel-2 visual RGB onto the terrain grid (10m) as uint8 (H, W, 3)."""
    if not s2_tif or not s2_tif.exists():
        return None
    import rasterio
    from rasterio.transform import Affine
    from rasterio.warp import Resampling, reproject

    dst_crs = (
        f"+proj=tmerc +lat_0={enu.origin_lat} +lon_0={enu.origin_lon} "
        f"+k=1.0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
    )
    dst_transform = Affine(terrain.res_m, 0.0, terrain.min_x, 0.0, -terrain.res_m, -terrain.min_z)

    try:
        with rasterio.open(s2_tif) as src:
            bands = min(3, src.count)
            out = np.zeros((3, terrain.height, terrain.width), dtype=np.uint8)
            for b in range(bands):
                reproject(
                    source=rasterio.band(src, b + 1),
                    destination=out[b],
                    src_transform=src.transform,
                    src_crs=src.crs,
                    dst_transform=dst_transform,
                    dst_crs=dst_crs,
                    resampling=Resampling.bilinear,
                )
            rgb = np.transpose(out, (1, 2, 0))
            if np.mean(rgb) < 5.0:
                return None
            print(f"[GroundTex] Loaded real Sentinel-2 L2A albedo ({terrain.width}x{terrain.height})")
            return rgb
    except Exception as exc:
        print(f"[GroundTex] Sentinel-2 load skipped: {exc}")
        return None


def _build_base_albedo_grid(
    terrain: TerrainGrid,
    wc_grid: Optional[np.ndarray],
    s2_rgb: Optional[np.ndarray],
) -> np.ndarray:
    """Create unified color-graded base albedo RGB at terrain resolution (10m) with lush青绿 palette."""
    h, w = terrain.height, terrain.width
    base = np.zeros((h, w, 3), dtype=np.float32)

    # Default lived-in urban ground with multi-scale organic block & greenery mottling (never flat grey!)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mottle_macro = (
        np.sin(xx * 0.045) * np.cos(yy * 0.042)
        + 0.6 * np.sin((xx + yy) * 0.09)
        + 0.4 * np.cos((xx - yy * 1.2) * 0.16)
    )
    mottle_norm = np.clip(mottle_macro * 0.25 + 0.5, 0.0, 1.0)
    # Blend warm urban concrete with subtle mossy courtyard/street-greenery undertone
    base[:, :, 0] = 88.0 + mottle_norm * 24.0
    base[:, :, 1] = 100.0 + mottle_norm * 22.0
    base[:, :, 2] = 88.0 + mottle_norm * 18.0

    if wc_grid is not None:
        # ESA WorldCover 10m palette tuned to reference frames/ aesthetic
        palette = {
            10: (48.0, 96.0, 52.0),   # Tree cover -> rich emerald forest
            20: (66.0, 112.0, 62.0),  # Shrubland
            30: (82.0, 126.0, 68.0),  # Grassland -> fresh park lawn
            40: (96.0, 122.0, 74.0),  # Cropland
            50: (112.0, 115.0, 112.0),# Built-up -> clean neutral urban concrete
            60: (132.0, 128.0, 116.0),# Bare / sparse
            80: (24.0, 66.0, 88.0),   # Water bed -> deep teal-blue under water shader
            90: (64.0, 106.0, 72.0),  # Herbaceous wetland -> reed green
        }
        for code, col in palette.items():
            m = wc_grid == code
            if np.any(m):
                base[m, 0] = col[0]
                base[m, 1] = col[1]
                base[m, 2] = col[2]

    # Blend real Sentinel-2 imagery (keeps genuine urban block variation & greenery while staying cohesive!)
    if s2_rgb is not None:
        s2_f = s2_rgb.astype(np.float32)
        # Gentle contrast & lush green harmonization so Sentinel-2 isn't hazy or washed out
        valid = np.sum(s2_f, axis=2) > 15.0
        s2_graded = np.clip((s2_f - 18.0) * 1.12, 20.0, 235.0)
        # Boost foliage vibrancy slightly
        green_excess = np.clip(s2_graded[:, :, 1] - 0.5 * (s2_graded[:, :, 0] + s2_graded[:, :, 2]), 0.0, 40.0)
        s2_graded[:, :, 1] = np.clip(s2_graded[:, :, 1] + green_excess * 0.25, 0, 255)
        w_s2 = np.where(valid, 0.58, 0.0)[:, :, None]
        base = base * (1.0 - w_s2) + s2_graded * w_s2

    # Enhance hills (Sheshan, Guishan, Luojiashan, Moshan, Hongshan) with lush deep mottled emerald forest!
    hill_w = np.clip((terrain.elevation - 29.0) / 20.0, 0.0, 1.0)
    slope_w = np.clip((terrain.slope_deg - 3.5) / 10.0, 0.0, 1.0)
    forest_w = np.maximum(hill_w * 0.92, slope_w * 0.78)[:, :, None]
    f_r = 36.0 + mottle_norm * 22.0
    f_g = 76.0 + mottle_norm * 32.0
    f_b = 38.0 + mottle_norm * 16.0
    forest_col = np.stack([f_r, f_g, f_b], axis=-1).astype(np.float32)
    base = base * (1.0 - forest_w) + forest_col * forest_w

    # Wuhan Riverfront Embankment Profile color grading (stone revetment -> Jiangtan green/reed -> levee)
    in_revet = (terrain.water_mask == 0) & (terrain.river_dist_m <= 16.0)
    in_jiangtan = (terrain.water_mask == 0) & (terrain.river_dist_m > 16.0) & (terrain.river_dist_m <= 54.0) & (terrain.elevation < 27.0)
    in_levee = (terrain.water_mask == 0) & (terrain.river_dist_m > 54.0) & (terrain.river_dist_m <= 68.0) & (terrain.elevation < 28.0)

    # Terraced stone masonry revetment
    base[in_revet] = base[in_revet] * 0.25 + np.array([148.0, 144.0, 132.0]) * 0.75
    # Riverfront park & reed meadow
    base[in_jiangtan] = base[in_jiangtan] * 0.35 + np.array([72.0, 118.0, 68.0]) * 0.65
    # Flood-control levee promenade
    base[in_levee] = base[in_levee] * 0.35 + np.array([154.0, 152.0, 145.0]) * 0.65

    # Clean lake shoreline transition (stone/bank rim)
    in_lake_rim = (terrain.water_mask == 0) & (terrain.lake_dist_m <= 11.0) & (terrain.causeway_mask == 0)
    base[in_lake_rim] = base[in_lake_rim] * 0.45 + np.array([124.0, 130.0, 112.0]) * 0.55

    # Submerged riverbed/lakebed deep cerulean-teal (matches water shader shallow-to-deep gradient)
    in_water = terrain.water_mask > 0
    base[in_water] = np.array([18.0, 56.0, 76.0], dtype=np.float32)

    # Subtle directional hillshade baked softly into ground texture for crisp mountain relief
    gy, gx = np.gradient(terrain.elevation, terrain.res_m)
    nx = -gx
    ny = np.ones_like(gx) * 2.2
    nz = -gy
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    lx, ly, lz = 0.55, 0.72, -0.42  # Sun from SE-ish high angle
    shade = np.clip((nx * lx + ny * ly + nz * lz) / nlen, 0.58, 1.18)
    base = np.clip(base * (0.72 + 0.28 * shade[:, :, None]), 0.0, 255.0)

    return base.astype(np.uint8)


def _index_features_by_chunk(
    osm_layers: dict[str, list[dict[str, Any]]],
    enu: LocalENU,
    chunk_size: float,
) -> tuple[dict[tuple[int, int], list[dict]], dict[tuple[int, int], list[dict]]]:
    """Spatially bin OSM landuse polygons & road polylines into chunks for fast 1024px baking."""
    landuse_by_chunk: dict[tuple[int, int], list[dict]] = {}
    roads_by_chunk: dict[tuple[int, int], list[dict]] = {}

    def _add_to_chunks(target, geom, item):
        minx, minz, maxx, maxz = geom.bounds
        cx0 = int(math.floor((minx - 20.0) / chunk_size))
        cx1 = int(math.floor((maxx + 20.0) / chunk_size))
        cz0 = int(math.floor((minz - 20.0) / chunk_size))
        cz1 = int(math.floor((maxz + 20.0) / chunk_size))
        for cz in range(cz0, cz1 + 1):
            for cx in range(cx0, cx1 + 1):
                target.setdefault((cx, cz), []).append(item)

    for feat in osm_layers.get("landuse", []):
        try:
            g_xz = enu.geom_to_xz(shape(feat["geometry"]))
            if g_xz.is_empty:
                continue
            _add_to_chunks(landuse_by_chunk, g_xz, {"geom": g_xz, "tags": feat.get("tags", {})})
        except Exception:
            continue

    for feat in osm_layers.get("roads", []):
        tags = feat.get("tags", {})
        if tags.get("tunnel") in {"yes", "building_passage"}:
            continue
        try:
            g_xz = enu.geom_to_xz(shape(feat["geometry"]))
            if g_xz.is_empty:
                continue
            _add_to_chunks(roads_by_chunk, g_xz, {"geom": g_xz, "tags": tags})
        except Exception:
            continue

    return landuse_by_chunk, roads_by_chunk


def _poly_to_px(poly: Polygon, x0: float, z0: float, scale: float) -> list[tuple[float, float]]:
    return [((px - x0) * scale, (pz - z0) * scale) for px, pz in poly.exterior.coords]


def _draw_geom_polygon(draw: ImageDraw.ImageDraw, geom, x0: float, z0: float, scale: float, fill, outline=None):
    if geom.geom_type == "Polygon":
        pts = _poly_to_px(geom, x0, z0, scale)
        if len(pts) >= 3:
            draw.polygon(pts, fill=fill, outline=outline)
    elif geom.geom_type in {"MultiPolygon", "GeometryCollection"}:
        for g in geom.geoms:
            _draw_geom_polygon(draw, g, x0, z0, scale, fill, outline)


def _draw_geom_line(draw: ImageDraw.ImageDraw, geom, x0: float, z0: float, scale: float, fill, width: int, dashed: bool = False):
    if geom.geom_type == "LineString":
        coords = list(geom.coords)
        if len(coords) < 2:
            return
        if not dashed:
            pts = [((px - x0) * scale, (pz - z0) * scale) for px, pz in coords]
            draw.line(pts, fill=fill, width=max(1, width), joint="curve")
        else:
            # Draw crisp lane divider dashes every ~16m
            total = geom.length
            d = 4.0
            while d < total - 4.0:
                p1 = geom.interpolate(d)
                p2 = geom.interpolate(min(total, d + 7.0))
                draw.line(
                    [((p1.x - x0) * scale, (p1.y - z0) * scale), ((p2.x - x0) * scale, (p2.y - z0) * scale)],
                    fill=fill,
                    width=max(1, width),
                )
                d += 18.0
    elif geom.geom_type in {"MultiLineString", "GeometryCollection"}:
        for g in geom.geoms:
            _draw_geom_line(draw, g, x0, z0, scale, fill, width, dashed)


# Road rendering priority order (back to front)
ROAD_STYLES = {
    "footway": (3, (170, 168, 158), None),
    "path": (3, (166, 164, 154), None),
    "cycleway": (4, (148, 126, 118), None),
    "service": (5, (124, 126, 128), None),
    "pedestrian": (7, (176, 172, 162), None),
    "living_street": (6, (118, 122, 126), None),
    "unclassified": (7, (112, 116, 120), None),
    "residential": (8, (108, 113, 118), None),
    "tertiary_link": (9, (98, 104, 110), None),
    "tertiary": (11, (94, 100, 107), (146, 150, 154)),
    "secondary_link": (11, (90, 96, 103), None),
    "secondary": (15, (86, 92, 100), (168, 170, 166)),
    "primary_link": (13, (82, 88, 96), None),
    "primary": (19, (78, 84, 92), (188, 186, 172)),
    "trunk_link": (14, (76, 82, 90), None),
    "trunk": (22, (74, 80, 89), (204, 198, 174)),
    "motorway_link": (15, (72, 78, 87), None),
    "motorway": (25, (70, 76, 86), (212, 206, 178)),
}


def bake_road_masks(roads_idx, causeway_lines, chunks, chunk_size, tex_size, out_dir: Path) -> None:
    """One lazy-loaded bundle of 1-bit road masks, registered to the terrain UVs."""
    size = 512
    scale = size / chunk_size
    masks = {}
    for cx, cz in chunks:
        x0, z0, x1, z1 = chunk_bounds(cx, cz, chunk_size)
        bounds = box(x0 - 15, z0 - 15, x1 + 15, z1 + 15)
        mask = Image.new("1", (size, size))
        draw = ImageDraw.Draw(mask)
        for line, width in causeway_lines:
            if line.intersects(bounds):
                _draw_geom_line(draw, line, x0, z0, scale, 1, round(width * scale))
        for road in roads_idx.get((cx, cz), []):
            style = ROAD_STYLES.get(road["tags"].get("highway", "residential"))
            if style and road["geom"].intersects(bounds):
                # Elevated decks and water occlude the terrain below them.
                width = round(style[0] * size / tex_size)
                _draw_geom_line(draw, road["geom"], x0, z0, scale, 1, width)
        if mask.getbbox():
            png = io.BytesIO()
            mask.save(png, format="PNG")
            masks[f"{cx}_{cz}"] = base64.b64encode(png.getvalue()).decode("ascii")
    (out_dir / "road_masks.json").write_text(json.dumps(masks, separators=(",", ":")), encoding="utf-8")


def bake_chunk_ground_textures(
    cfg: dict[str, Any],
    enu: LocalENU,
    terrain: TerrainGrid,
    osm_layers: dict[str, list[dict[str, Any]]],
    wc_grid: Optional[np.ndarray],
    s2_tif: Optional[Path],
    chunks: list[tuple[int, int]],
    out_dir: Path,
    tex_size: int = 1024,
) -> dict[tuple[int, int], str]:
    """Bake 1024x1024 composite ground textures (.webp) for all chunks."""
    out_dir.mkdir(parents=True, exist_ok=True)
    chunk_size = float(cfg["city"]["chunk_size_m"])
    scale = tex_size / chunk_size  # ~1.024 px per meter

    s2_rgb = _load_sentinel2_enu(s2_tif, enu, terrain)
    base_rgb = _build_base_albedo_grid(terrain, wc_grid, s2_rgb)
    landuse_idx, roads_idx = _index_features_by_chunk(osm_layers, enu, chunk_size)

    # Pre-convert curated causeways to ENU LineStrings for razor-sharp rendering
    causeway_lines = [
        (LineString([enu.lonlat_to_xz(lon, lat) for lon, lat in cw["points"]]), float(cw.get("width_m", 10.0)))
        for cw in cfg["hydrology"].get("causeways", [])
    ]

    # Pre-create deterministic subtle micro-grain overlay to eliminate upscaling softness
    rng = np.random.default_rng(7711)
    micro_noise = rng.integers(-6, 7, size=(tex_size, tex_size, 1), dtype=np.int16)

    bake_road_masks(roads_idx, causeway_lines, chunks, chunk_size, tex_size, out_dir.parent)
    road_order = list(ROAD_STYLES)

    rel_paths: dict[tuple[int, int], str] = {}

    def _bake_one(coord: tuple[int, int]) -> tuple[tuple[int, int], str]:
        cx, cz = coord
        x0, z0, x1, z1 = chunk_bounds(cx, cz, chunk_size)
        c0 = int(np.clip(math.floor((x0 - terrain.min_x) / terrain.res_m), 0, terrain.width - 2))
        c1 = int(np.clip(math.ceil((x1 - terrain.min_x) / terrain.res_m), c0 + 1, terrain.width))
        r0 = int(np.clip(math.floor((z0 - terrain.min_z) / terrain.res_m), 0, terrain.height - 2))
        r1 = int(np.clip(math.ceil((z1 - terrain.min_z) / terrain.res_m), r0 + 1, terrain.height))

        crop = base_rgb[r0:r1, c0:c1]
        img = Image.fromarray(crop, mode="RGB").resize((tex_size, tex_size), Image.Resampling.BICUBIC)
        arr = np.clip(np.asarray(img, dtype=np.int16) + micro_noise, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr, mode="RGB")
        draw = ImageDraw.Draw(img, "RGBA")

        cbox = box(x0 - 15.0, z0 - 15.0, x1 + 15.0, z1 + 15.0)

        lu_items = landuse_idx.get((cx, cz), [])
        for pass_idx in range(4):
            for item in lu_items:
                tags = item["tags"]
                nat = tags.get("natural", "")
                lu = tags.get("landuse", "")
                leis = tags.get("leisure", "")
                sport = tags.get("sport", "")
                place = tags.get("place", "")
                g = item["geom"]
                if not g.intersects(cbox):
                    continue

                if pass_idx == 0:
                    if nat in {"wood", "scrub"} or lu == "forest":
                        _draw_geom_polygon(draw, g, x0, z0, scale, (44, 92, 48, 175))
                    elif nat == "wetland":
                        _draw_geom_polygon(draw, g, x0, z0, scale, (56, 102, 70, 185))
                elif pass_idx == 1:
                    if leis in {"park", "garden", "nature_reserve"} or lu in {"park", "grass", "meadow", "recreation_ground", "village_green"}:
                        _draw_geom_polygon(draw, g, x0, z0, scale, (68, 118, 62, 170))
                elif pass_idx == 2:
                    if place == "square" or lu == "plaza":
                        _draw_geom_polygon(draw, g, x0, z0, scale, (176, 172, 160, 225), (146, 142, 130, 220))
                elif pass_idx == 3:
                    if leis == "track" or sport == "running" or sport == "athletics":
                        _draw_geom_polygon(draw, g, x0, z0, scale, (192, 92, 62, 240), (218, 214, 206, 220))
                    elif leis in {"pitch", "stadium"}:
                        col = (190, 96, 68, 235) if sport in {"basketball", "tennis"} else (66, 146, 74, 240)
                        _draw_geom_polygon(draw, g, x0, z0, scale, col, (215, 222, 212, 210))

        for cw_line, cw_w in causeway_lines:
            if cw_line.intersects(cbox):
                _draw_geom_line(draw, cw_line, x0, z0, scale, (162, 158, 146, 255), int(cw_w * scale) + 4)
                _draw_geom_line(draw, cw_line, x0, z0, scale, (112, 116, 120, 255), max(4, int(cw_w * scale) - 2))
                _draw_geom_line(draw, cw_line, x0, z0, scale, (186, 150, 118, 220), 2)

        r_items = roads_idx.get((cx, cz), [])
        by_class: dict[str, list[Any]] = {}
        for item in r_items:
            tags = item["tags"]
            if tags.get("bridge") in {"yes", "viaduct", "suspension", "cable_stayed", "arch"}:
                mid = item["geom"].interpolate(0.5, normalized=True)
                if int(terrain.sample_water_mask(mid.x, mid.y)) > 0:
                    continue
            hw = tags.get("highway", "residential")
            if hw in ROAD_STYLES and item["geom"].intersects(cbox):
                by_class.setdefault(hw, []).append(item["geom"])

        for hw in road_order:
            geoms = by_class.get(hw)
            if not geoms:
                continue
            w_px, col, dash_col = ROAD_STYLES[hw]
            if w_px >= 10:
                for g in geoms:
                    _draw_geom_line(draw, g, x0, z0, scale, (148, 150, 148, 225), w_px + 3)
            for g in geoms:
                _draw_geom_line(draw, g, x0, z0, scale, (*col, 248), w_px)
            if dash_col:
                for g in geoms:
                    _draw_geom_line(draw, g, x0, z0, scale, (*dash_col, 200), 1, dashed=True)

        fname = f"tex_{cx}_{cz}.webp"
        img.save(out_dir / fname, format="WEBP", quality=82, method=4)
        return coord, f"chunks/{fname}"

    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=8) as pool:
        for coord, rpath in pool.map(_bake_one, chunks):
            rel_paths[coord] = rpath

    print(f"[GroundTex] Baked {len(rel_paths)} composite {tex_size}x{tex_size} chunk textures (.webp)")
    return rel_paths
