"""Ecological 4-class 3D vegetation generator driven by CHMv2, ESA WorldCover,
UGS-1m (if mounted), OSM woods/parks/greenways, and strict exclusion masking.

4 Ecological Classes (synchronized with frontend VegetationBuilder.ts):
  0 = mountain_forest   : Dense evergreen broad-leaf & pine canopy on Sheshan/Guishan/Luojia/Moshan/etc.
  1 = lakeside_riparian : Weeping willows, pond cypress & metasequoia on East Lake causeways/islands/Jiangtan
  2 = cherry_blossom    : Wuhan signature soft pink cherry blossoms (WHU, Moshan Cherry Garden, Qingchuan)
  3 = urban_park_street : London plane trees (法桐) along avenues & city parks
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Optional

import numpy as np
from shapely.geometry import LineString, Polygon, shape

from .fetch_data import ExternalSources
from .geo_utils import LocalENU
from .terrain_hydro import TerrainGrid

ECO_MOUNTAIN = 0
ECO_RIPARIAN = 1
ECO_CHERRY = 2
ECO_URBAN = 3


def _reproject_raster_to_terrain(
    tif_path: Optional[Path], enu: LocalENU, terrain: TerrainGrid, resampling_mode: str = "nearest"
) -> Optional[np.ndarray]:
    if not tif_path or not tif_path.exists():
        return None
    import rasterio
    from rasterio.transform import Affine
    from rasterio.warp import Resampling, reproject

    dst_crs = (
        f"+proj=tmerc +lat_0={enu.origin_lat} +lon_0={enu.origin_lon} "
        f"+k=1.0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
    )
    dst_transform = Affine(terrain.res_m, 0.0, terrain.min_x, 0.0, -terrain.res_m, -terrain.min_z)
    resamp = Resampling.bilinear if resampling_mode == "bilinear" else Resampling.nearest

    try:
        with rasterio.open(tif_path) as src:
            dtype = np.float32 if resampling_mode == "bilinear" else src.dtypes[0]
            dst = np.zeros((terrain.height, terrain.width), dtype=dtype)
            reproject(
                source=rasterio.band(src, 1),
                destination=dst,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=dst_transform,
                dst_crs=dst_crs,
                resampling=resamp,
            )
            return dst
    except Exception as exc:
        print(f"[Vegetation] Failed to reproject {tif_path.name}: {exc}")
        return None


def _road_half_width(hw: str) -> float:
    return {
        "motorway": 15.0,
        "trunk": 13.0,
        "primary": 11.0,
        "secondary": 9.0,
        "tertiary": 7.0,
        "residential": 5.0,
        "unclassified": 4.5,
        "living_street": 4.0,
        "pedestrian": 5.0,
        "service": 3.5,
        "cycleway": 3.0,
        "footway": 2.2,
        "path": 2.0,
    }.get(hw, 4.0)


def generate_vegetation(
    cfg: dict[str, Any],
    enu: LocalENU,
    terrain: TerrainGrid,
    osm_layers: dict[str, list[dict[str, Any]]],
    buildings: list[dict[str, Any]],
    worldcover_tif: Optional[Path],
    chm_tif: Optional[Path],
    external: ExternalSources,
) -> tuple[list[dict[str, Any]], Optional[np.ndarray]]:
    """Generate 4-class ecological trees strictly masked from buildings/roads/water/pitches.

    Returns (trees_list, worldcover_grid_or_None) so ground_texture can reuse the aligned WorldCover grid.
    """
    import rasterio.features
    from rasterio.transform import Affine

    grid_transform = Affine(terrain.res_m, 0.0, terrain.min_x, 0.0, terrain.res_m, terrain.min_z)
    h, w = terrain.height, terrain.width

    wc_grid = _reproject_raster_to_terrain(worldcover_tif, enu, terrain, "nearest")
    chm_grid = _reproject_raster_to_terrain(chm_tif, enu, terrain, "bilinear")
    ugs_grid = _reproject_raster_to_terrain(external.ugs_path, enu, terrain, "nearest")

    # 1) Build STRICT exclusion mask: water + buildings + roads + sports pitches + hard plazas + hero landmarks
    excl_shapes: list[tuple[Any, int]] = []

    for b in buildings:
        ring = b["ring"]
        if len(ring) >= 3:
            try:
                excl_shapes.append((Polygon(ring).buffer(2.5), 1))
            except Exception:
                pass

    # Exclude hero landmark core footprints (leave parks/gardens around them green!)
    for hl in cfg.get("hero_landmarks", []):
        if hl.get("category") == "hero_bridge":
            continue
        hx, hz = enu.lonlat_to_xz(hl["lon"], hl["lat"])
        r_excl = min(float(hl.get("exclude_radius_m", 40.0)) * 0.62, 55.0)
        from shapely.geometry import Point
        excl_shapes.append((Point(hx, hz).buffer(r_excl), 1))

    # Exclude roads & bridges
    avenue_lines: list[tuple[LineString, float]] = []
    for feat in osm_layers.get("roads", []):
        tags = feat.get("tags", {})
        hw = tags.get("highway", "")
        try:
            g_xz = enu.geom_to_xz(shape(feat["geometry"]))
        except Exception:
            continue
        rw = _road_half_width(hw)
        excl_shapes.append((g_xz.buffer(rw + 1.2), 1))
        if hw in {"primary", "secondary", "tertiary", "pedestrian"} and not tags.get("bridge") and not tags.get("tunnel"):
            if g_xz.geom_type == "LineString" and g_xz.length > 55.0:
                avenue_lines.append((g_xz, rw))

    # Separate OSM green zones vs sports pitches/plazas
    wood_shapes: list[tuple[Any, int]] = []
    park_shapes: list[tuple[Any, int]] = []
    for feat in osm_layers.get("landuse", []):
        tags = feat.get("tags", {})
        nat = tags.get("natural", "")
        lu = tags.get("landuse", "")
        leis = tags.get("leisure", "")
        place = tags.get("place", "")
        try:
            g_xz = enu.geom_to_xz(shape(feat["geometry"]))
        except Exception:
            continue
        if leis in {"pitch", "track", "stadium", "sports_centre", "playground"} or place == "square":
            excl_shapes.append((g_xz.buffer(2.0), 1))
        elif nat in {"wood", "scrub"} or lu == "forest":
            wood_shapes.append((g_xz, 1))
        elif leis in {"park", "garden", "nature_reserve"} or lu in {"park", "grass", "meadow", "recreation_ground", "village_green"} or nat in {"grassland", "wetland"}:
            park_shapes.append((g_xz, 1))

    excl_mask = (terrain.water_mask > 0).astype(np.uint8)
    if excl_shapes:
        r_excl = rasterio.features.rasterize(
            excl_shapes, out_shape=(h, w), transform=grid_transform, fill=0, dtype=np.uint8, all_touched=True
        )
        excl_mask = np.maximum(excl_mask, r_excl)

    wood_mask = np.zeros((h, w), dtype=np.uint8)
    if wood_shapes:
        wood_mask = rasterio.features.rasterize(
            wood_shapes, out_shape=(h, w), transform=grid_transform, fill=0, dtype=np.uint8
        )
    park_mask = np.zeros((h, w), dtype=np.uint8)
    if park_shapes:
        park_mask = rasterio.features.rasterize(
            park_shapes, out_shape=(h, w), transform=grid_transform, fill=0, dtype=np.uint8
        )

    # Precompute cherry blossom zones in ENU
    cherry_zones = []
    for cz_cfg in cfg.get("cherry_blossom_zones", []):
        cx, cz = enu.lonlat_to_xz(cz_cfg["lon"], cz_cfg["lat"])
        cherry_zones.append((float(cx), float(cz), float(cz_cfg["radius_m"]), float(cz_cfg["ratio"])))

    rng = np.random.default_rng(20260518)
    trees: list[dict[str, Any]] = []

    def _is_excluded(x: float, z: float) -> bool:
        r, c = terrain.xz_to_rc(x, z)
        ri = int(round(float(r)))
        ci = int(round(float(c)))
        if ri < 0 or ri >= h or ci < 0 or ci >= w:
            return True
        return bool(excl_mask[ri, ci] > 0)

    def _cherry_prob(x: float, z: float) -> float:
        p = 0.0
        for cx, cz, rad, ratio in cherry_zones:
            d2 = (x - cx) ** 2 + (z - cz) ** 2
            if d2 < rad * rad:
                d = math.sqrt(d2)
                p = max(p, ratio * (1.0 - 0.55 * (d / rad)))
        return p

    # 2) Structured lakeside & East Lake causeway symmetric willow / metasequoia rows (HIGH visual impact!)
    for cw in cfg["hydrology"].get("causeways", []):
        pts_xz = [enu.lonlat_to_xz(lon, lat) for lon, lat in cw["points"]]
        line = LineString(pts_xz)
        spacing = float(cw.get("tree_spacing_m", 18.0))
        half_w = float(cw.get("width_m", 10.0)) * 0.5 + 1.2
        ab_pts = [enu.lonlat_to_xz(ab["lon"], ab["lat"]) for ab in cw.get("arch_bridges", [])]
        dist = 10.0
        while dist < line.length - 10.0:
            p = line.interpolate(dist)
            p2 = line.interpolate(min(line.length, dist + 2.0))
            dx, dz = p2.x - p.x, p2.y - p.y
            norm = math.hypot(dx, dz) + 1e-6
            nx, nz = -dz / norm, dx / norm
            # Skip arch bridge zones
            near_bridge = any(math.hypot(p.x - bx, p.y - bz) < 22.0 for bx, bz in ab_pts)
            if not near_bridge:
                for side in (-1.0, 1.0):
                    tx = p.x + nx * side * half_w + float(rng.uniform(-0.8, 0.8))
                    tz = p.y + nz * side * half_w + float(rng.uniform(-0.8, 0.8))
                    if int(terrain.sample_water_mask(tx, tz)) > 0:
                        continue
                    ty = float(terrain.sample_elevation(tx, tz))
                    trees.append(
                        {
                            "x": round(tx, 1),
                            "y": round(ty - 0.3, 1),
                            "z": round(tz, 1),
                            "h": round(float(rng.uniform(9.5, 14.5)), 1),
                            "r": round(float(rng.uniform(4.2, 6.2)), 1),
                            "eco": ECO_RIPARIAN,
                            "seed": int(rng.integers(0, 255)),
                        }
                    )
            dist += spacing

    # 3) Grid-driven dense mountain forests, riparian Jiangtan parks, wetlands, cherry groves & urban parks
    # Step at 16m grid with jitter -> lush dense mountain canopy (like frames/frame_002, 003, 005!) while keeping instance count crisp & fast
    step_m = 16.0
    xs_grid = np.arange(terrain.min_x + 20.0, terrain.max_x - 20.0, step_m)
    zs_grid = np.arange(terrain.min_z + 20.0, terrain.max_z - 20.0, step_m)

    for z_base in zs_grid:
        for x_base in xs_grid:
            tx = float(x_base + rng.uniform(-6.0, 6.0))
            tz = float(z_base + rng.uniform(-6.0, 6.0))
            r, c = terrain.xz_to_rc(tx, tz)
            ri = int(np.clip(round(float(r)), 0, h - 1))
            ci = int(np.clip(round(float(c)), 0, w - 1))
            if excl_mask[ri, ci] > 0:
                continue

            elev = float(terrain.elevation[ri, ci])
            slope = float(terrain.slope_deg[ri, ci])
            r_dist = float(terrain.river_dist_m[ri, ci])
            l_dist = float(terrain.lake_dist_m[ri, ci])
            is_wood = wood_mask[ri, ci] > 0
            is_park = park_mask[ri, ci] > 0

            wc_val = int(wc_grid[ri, ci]) if wc_grid is not None else 0
            ugs_val = int(ugs_grid[ri, ci]) if ugs_grid is not None else 0
            chm_val = float(chm_grid[ri, ci]) if chm_grid is not None else 0.0
            if not np.isfinite(chm_val) or chm_val < 0:
                chm_val = 0.0

            is_wc_tree = wc_val == 10
            is_wc_shrub_grass = wc_val in {20, 30, 90}
            is_hill = elev > 36.0 or slope > 7.5
            is_jiangtan = 18.0 <= r_dist <= 65.0 and elev < 26.0
            is_lakeshore = 4.0 <= l_dist <= 55.0

            # Compute vegetation spawn probability & ecological class
            prob = 0.0
            eco = ECO_URBAN

            if is_hill and (is_wc_tree or is_wood or is_park or slope > 9.0 or elev > 42.0):
                # Lush dense mountain canopy wrapping Sheshan, Guishan, Luojiashan, Moshan, Hongshan!
                prob = 0.90 if (is_wc_tree or is_wood or elev > 46.0) else 0.65
                eco = ECO_MOUNTAIN
            elif is_wood or is_wc_tree:
                prob = 0.78 if is_wood else 0.56
                eco = ECO_MOUNTAIN if elev > 34.0 else (ECO_RIPARIAN if (l_dist < 140.0 or r_dist < 140.0) else ECO_URBAN)
            elif is_jiangtan:
                prob = 0.52
                eco = ECO_RIPARIAN
            elif is_lakeshore and (is_park or is_wc_shrub_grass or ugs_val > 0 or elev < 28.0):
                prob = 0.58
                eco = ECO_RIPARIAN
            elif is_park or ugs_val > 0:
                prob = 0.44
                eco = ECO_URBAN
            elif is_wc_shrub_grass and l_dist < 300.0:
                prob = 0.25
                eco = ECO_RIPARIAN

            # Cherry blossom boost in WHU / Moshan / Qingchuan
            cp = _cherry_prob(tx, tz)
            if cp > 0.05 and (is_park or is_wood or is_hill or is_wc_tree or is_lakeshore):
                prob = max(prob, 0.62)

            if prob <= 0.0 or rng.random() > prob:
                continue

            if cp > 0.0 and rng.random() < cp:
                eco = ECO_CHERRY

            # Canopy height driven by real CHMv2 when available, else ecological class
            if chm_val >= 4.0:
                tree_h = float(np.clip(chm_val * rng.uniform(0.88, 1.15), 6.0, 26.0))
            elif eco == ECO_MOUNTAIN:
                tree_h = float(rng.uniform(11.0, 20.5))
            elif eco == ECO_RIPARIAN:
                tree_h = float(rng.uniform(9.5, 16.5))
            elif eco == ECO_CHERRY:
                tree_h = float(rng.uniform(7.5, 12.5))
            else:
                tree_h = float(rng.uniform(8.5, 14.5))

            tree_r = tree_h * float(rng.uniform(0.42, 0.58))
            trees.append(
                {
                    "x": round(tx, 1),
                    "y": round(elev - 0.5, 1),
                    "z": round(tz, 1),
                    "h": round(tree_h, 1),
                    "r": round(tree_r, 1),
                    "eco": int(eco),
                    "seed": int(rng.integers(0, 255)),
                }
            )

    # 4) Wuhan signature street trees (法桐 avenues) along main boulevards
    street_count = 0
    for line, rw in avenue_lines:
        if street_count > 16000:
            break
        spacing = 26.0
        dist = 14.0
        while dist < line.length - 14.0:
            p = line.interpolate(dist)
            p2 = line.interpolate(min(line.length, dist + 2.0))
            dx, dz = p2.x - p.x, p2.y - p.y
            norm = math.hypot(dx, dz) + 1e-6
            nx, nz = -dz / norm, dx / norm
            for side in (-1.0, 1.0):
                tx = p.x + nx * side * (rw + 3.2)
                tz = p.y + nz * side * (rw + 3.2)
                if _is_excluded(tx, tz):
                    continue
                ty = float(terrain.sample_elevation(tx, tz))
                eco = ECO_CHERRY if (_cherry_prob(tx, tz) > 0.2 and rng.random() < 0.45) else ECO_URBAN
                trees.append(
                    {
                        "x": round(tx, 1),
                        "y": round(ty - 0.3, 1),
                        "z": round(tz, 1),
                        "h": round(float(rng.uniform(9.0, 13.5)), 1),
                        "r": round(float(rng.uniform(4.2, 5.8)), 1),
                        "eco": int(eco),
                        "seed": int(rng.integers(0, 255)),
                    }
                )
                street_count += 1
            dist += spacing

    eco_counts = [0, 0, 0, 0]
    for t in trees:
        eco_counts[t["eco"]] += 1
    print(
        f"[Vegetation] Generated {len(trees)} ecological trees "
        f"(mountain={eco_counts[0]}, riparian={eco_counts[1]}, cherry={eco_counts[2]}, urban={eco_counts[3]})"
    )
    return trees, wc_grid
