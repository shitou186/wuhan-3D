"""Terrain DEM processing, peak-preserving smoothing, graded hydro-flattening,
Wuhan riverfront embankment shaping, and East Lake causeway/island topology."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, shape
from shapely.ops import unary_union

from .geo_utils import LocalENU


@dataclass
class TerrainGrid:
    """Metric 10m terrain + hydrology field in Wuhan ENU coordinates."""

    min_x: float
    min_z: float
    max_x: float
    max_z: float
    res_m: float
    width: int
    height: int
    elevation: np.ndarray        # float32 (H, W), row 0 = min_z (north), row H-1 = max_z (south)
    water_mask: np.ndarray       # uint8 (H, W), 0 = land, >0 = water body index (1-based)
    water_level: np.ndarray      # float32 (H, W), target water surface level where water_mask > 0 (else NaN)
    river_dist_m: np.ndarray     # float32 (H, W), distance to Yangtze/Hanjiang shoreline
    lake_dist_m: np.ndarray      # float32 (H, W), distance to lake shoreline
    causeway_mask: np.ndarray    # uint8 (H, W), 1 = raised lake causeway (Huzhongdao, Moshandao, etc.)
    slope_deg: np.ndarray        # float32 (H, W)
    water_body_meta: list[dict[str, Any]]

    def xz_to_rc(self, x: np.ndarray | float, z: np.ndarray | float):
        c = (np.asarray(x, dtype=np.float64) - self.min_x) / self.res_m
        r = (np.asarray(z, dtype=np.float64) - self.min_z) / self.res_m
        return r, c

    def sample_elevation(self, x: np.ndarray | float, z: np.ndarray | float) -> np.ndarray:
        """Bilinear interpolation of terrain elevation at (x, z)."""
        r, c = self.xz_to_rc(x, z)
        r = np.clip(r, 0.0, self.height - 1.0001)
        c = np.clip(c, 0.0, self.width - 1.0001)
        r0 = np.floor(r).astype(np.int32)
        c0 = np.floor(c).astype(np.int32)
        dr = (r - r0).astype(np.float32)
        dc = (c - c0).astype(np.float32)
        r1 = np.minimum(r0 + 1, self.height - 1)
        c1 = np.minimum(c0 + 1, self.width - 1)

        e00 = self.elevation[r0, c0]
        e01 = self.elevation[r0, c1]
        e10 = self.elevation[r1, c0]
        e11 = self.elevation[r1, c1]
        return (
            e00 * (1 - dr) * (1 - dc)
            + e01 * (1 - dr) * dc
            + e10 * dr * (1 - dc)
            + e11 * dr * dc
        )

    def sample_water_mask(self, x: np.ndarray | float, z: np.ndarray | float) -> np.ndarray:
        r, c = self.xz_to_rc(x, z)
        ri = np.clip(np.round(r).astype(np.int32), 0, self.height - 1)
        ci = np.clip(np.round(c).astype(np.int32), 0, self.width - 1)
        return self.water_mask[ri, ci]


def _load_reprojected_dem(
    dem_tif: Optional[Path],
    enu: LocalENU,
    min_x: float,
    min_z: float,
    width: int,
    height: int,
    res_m: float,
    cfg: dict[str, Any],
) -> np.ndarray:
    """Reproject Copernicus GLO-30 DEM onto local ENU metric grid (row 0 = min_z north)."""
    if dem_tif and dem_tif.exists():
        import rasterio
        from rasterio.transform import Affine
        from rasterio.warp import Resampling, reproject

        dst_crs = (
            f"+proj=tmerc +lat_0={enu.origin_lat} +lon_0={enu.origin_lon} "
            f"+k=1.0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
        )
        # Note: in our ENU convention, northing = -z.
        # Row 0 is min_z (most northern -> max northing = -min_z), stepping south (-res_m in northing).
        dst_transform = Affine(res_m, 0.0, min_x, 0.0, -res_m, -min_z)
        dst_arr = np.full((height, width), np.nan, dtype=np.float32)

        with rasterio.open(dem_tif) as src:
            reproject(
                source=rasterio.band(src, 1),
                destination=dst_arr,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=dst_transform,
                dst_crs=dst_crs,
                resampling=Resampling.cubic,
                dst_nodata=np.nan,
            )

        # Fill any isolated NaNs via nearest valid neighbor
        nan_mask = ~np.isfinite(dst_arr)
        if np.all(nan_mask):
            print("[Terrain] Warning: DEM reproject returned all NaN, falling back to procedural hills.")
        else:
            if np.any(nan_mask):
                _, inds = distance_transform_edt(nan_mask, return_indices=True)
                dst_arr[nan_mask] = dst_arr[inds[0][nan_mask], inds[1][nan_mask]]
            print(
                f"[Terrain] Loaded real COP-DEM onto {width}x{height} ({res_m}m) grid: "
                f"min={float(np.min(dst_arr)):.1f}m, max={float(np.max(dst_arr)):.1f}m"
            )
            return np.clip(dst_arr, 5.0, 350.0)

    # Fallback if DEM unavailable (should not happen when COP-DEM downloads properly)
    print("[Terrain] Synthesizing fallback Wuhan DEM from config hills...")
    xs = min_x + (np.arange(width, dtype=np.float32) + 0.5) * res_m
    zs = min_z + (np.arange(height, dtype=np.float32) + 0.5) * res_m
    xx, zz = np.meshgrid(xs, zs)
    elev = np.full((height, width), 23.0, dtype=np.float32)
    for hill in cfg.get("hills", []):
        hx, hz = enu.lonlat_to_xz(hill["lon"], hill["lat"])
        ang = math.radians(hill.get("angle_deg", 0.0))
        dx = xx - hx
        dz = zz - hz
        u = dx * math.cos(ang) + dz * math.sin(ang)
        v = -dx * math.sin(ang) + dz * math.cos(ang)
        d2 = (u / hill["rx_m"]) ** 2 + (v / hill["rz_m"]) ** 2
        elev = np.maximum(elev, 23.0 + (hill["peak_m"] - 23.0) * np.exp(-2.2 * d2))
    return elev


def _peak_preserving_smooth(dem: np.ndarray, res_m: float) -> np.ndarray:
    """Remove 30m DEM staircase artifacts while preserving ridge lines & steep hills."""
    smooth_strong = gaussian_filter(dem, sigma=24.0 / res_m)
    smooth_light = gaussian_filter(dem, sigma=9.0 / res_m)
    gy, gx = np.gradient(smooth_light, res_m)
    slope = np.hypot(gx, gy)
    # Weight toward light smoothing where slope or elevation indicates real hills (Sheshan/Guishan/Moshan/Luojia)
    hill_weight = np.clip((slope - 0.03) / 0.14, 0.0, 1.0)
    peak_weight = np.clip((dem - 38.0) / 25.0, 0.0, 1.0)
    w = np.maximum(hill_weight, peak_weight * 0.85)
    out = smooth_strong * (1.0 - w) + smooth_light * w
    # Restore subtle crest sharpness on high hills (>45m)
    ridge_boost = np.maximum(0.0, dem - smooth_strong) * peak_weight * 0.45
    return (out + ridge_boost).astype(np.float32)


def _classify_water_body(
    feat: dict[str, Any], geom_wgs, water_bodies: list[dict[str, Any]]
) -> int:
    """Map an OSM water feature to 1-based index in cfg['hydrology']['water_bodies']."""
    tags = feat.get("tags", {})
    name = (tags.get("name") or "").lower()
    centroid = geom_wgs.centroid
    lon, lat = centroid.x, centroid.y

    # Name checks first
    if "长江" in name or "yangtze" in name:
        return 1
    if "汉江" in name or "汉水" in name or "hanjiang" in name or "han river" in name:
        return 2
    if "东湖" in name or "郭郑湖" in name or "汤菱湖" in name or "团湖" in name or "后湖" in name or "庙湖" in name:
        return 3
    if "沙湖" in name:
        return 4
    if "楚河" in name:
        return 5
    if "月湖" in name:
        return 6
    if "莲花湖" in name:
        return 7
    if "墨水湖" in name:
        return 8
    if "南湖" in name:
        return 9
    if "紫阳湖" in name:
        return 10

    # Spatial bbox match for lakes & canals
    for idx, wb in enumerate(water_bodies, start=1):
        bb = wb.get("bbox")
        if bb and bb[0] <= lon <= bb[2] and bb[1] <= lat <= bb[3]:
            return idx

    # Distinguish Yangtze vs Hanjiang by geographic corridor
    if tags.get("water") == "river" or tags.get("waterway") == "riverbank":
        # Hanjiang enters from west around lat 30.558..30.585 and lon < 114.286
        if lon < 114.286 and 30.556 <= lat <= 30.588:
            return 2
        return 1

    # Default small urban pond/lake -> match nearest configured lake level (18.8m)
    if lon > 114.355 and 30.515 <= lat <= 30.605:
        return 3
    return 1 if (114.27 <= lon <= 114.33 and geom_wgs.area > 0.0002) else 4


def build_terrain_and_hydro(
    cfg: dict[str, Any],
    enu: LocalENU,
    osm_layers: dict[str, list[dict[str, Any]]],
    dem_tif: Optional[Path],
    bbox: list[float],
    res_m: float = 10.0,
) -> TerrainGrid:
    """Build smoothed, hydro-flattened terrain grid with Wuhan embankments and lake causeways."""
    import rasterio.features
    from rasterio.transform import Affine

    min_x, min_z, max_x, max_z = enu.bbox_to_xz(bbox)
    # Snap outer bounds to chunk grid boundaries with 100m padding so every chunk has full coverage
    chunk_size = float(cfg["city"]["chunk_size_m"])
    min_x = math.floor(min_x / chunk_size) * chunk_size - 100.0
    min_z = math.floor(min_z / chunk_size) * chunk_size - 100.0
    max_x = math.ceil(max_x / chunk_size) * chunk_size + 100.0
    max_z = math.ceil(max_z / chunk_size) * chunk_size + 100.0

    width = int(math.ceil((max_x - min_x) / res_m))
    height = int(math.ceil((max_z - min_z) / res_m))

    raw_dem = _load_reprojected_dem(dem_tif, enu, min_x, min_z, width, height, res_m, cfg)
    elev = _peak_preserving_smooth(raw_dem, res_m)

    # Rasterize real OSM water polygons onto (height, width) grid in local (x, z)
    # Transform maps pixel (col, row) -> (min_x + col*res_m, min_z + row*res_m)
    grid_transform = Affine(res_m, 0.0, min_x, 0.0, res_m, min_z)
    water_bodies = cfg["hydrology"]["water_bodies"]
    water_shapes: list[tuple[Any, int]] = []

    for feat in osm_layers.get("water", []):
        try:
            g_wgs = shape(feat["geometry"])
            if g_wgs.is_empty:
                continue
            wb_idx = _classify_water_body(feat, g_wgs, water_bodies)
            g_xz = enu.geom_to_xz(g_wgs)
            if not g_xz.is_empty:
                water_shapes.append((g_xz, wb_idx))
        except Exception:
            continue

    # Also rasterize linear canals/rivers (e.g. Chuhe) with realistic width
    for feat in osm_layers.get("waterways", []):
        tags = feat.get("tags", {})
        ww = tags.get("waterway", "")
        name = tags.get("name", "")
        if ww not in {"canal", "river"} and "楚河" not in name:
            continue
        try:
            g_wgs = shape(feat["geometry"])
            g_xz = enu.geom_to_xz(g_wgs)
            w_m = 22.0 if "楚河" in name else (14.0 if ww == "canal" else 18.0)
            wb_idx = 5 if "楚河" in name else _classify_water_body(feat, g_wgs, water_bodies)
            water_shapes.append((g_xz.buffer(w_m * 0.5), wb_idx))
        except Exception:
            continue

    water_mask = np.zeros((height, width), dtype=np.uint8)
    if water_shapes:
        # Sort so lakes/canals paint cleanly and major rivers take priority in river channels
        water_shapes.sort(key=lambda item: -item[1])
        water_mask = rasterio.features.rasterize(
            water_shapes,
            out_shape=(height, width),
            transform=grid_transform,
            fill=0,
            dtype=np.uint8,
            all_touched=False,
        )

    # Carve curated East Lake causeways & Shahu Jiuquqiao OUT of water (except under arch bridges!)
    causeway_shapes = []
    bridge_gap_shapes = []
    for cw in cfg["hydrology"].get("causeways", []):
        pts_xz = [enu.lonlat_to_xz(lon, lat) for lon, lat in cw["points"]]
        line = LineString(pts_xz)
        half_w = max(cw.get("width_m", 10.0) * 0.5, res_m * 0.65)
        cw_poly = line.buffer(half_w, cap_style=2)
        for ab in cw.get("arch_bridges", []):
            bx, bz = enu.lonlat_to_xz(ab["lon"], ab["lat"])
            gap = Point(bx, bz).buffer(ab.get("span_m", 28.0) * 0.42)
            bridge_gap_shapes.append(gap)
            cw_poly = cw_poly.difference(gap)
        if not cw_poly.is_empty:
            causeway_shapes.append((cw_poly, 1))

    causeway_mask = np.zeros((height, width), dtype=np.uint8)
    if causeway_shapes:
        causeway_mask = rasterio.features.rasterize(
            causeway_shapes,
            out_shape=(height, width),
            transform=grid_transform,
            fill=0,
            dtype=np.uint8,
            all_touched=True,
        )
        # Only keep causeway pixels that actually sit on or adjacent to water
        near_water = distance_transform_edt(water_mask == 0) * res_m < 45.0
        causeway_mask = (causeway_mask & near_water.astype(np.uint8)).astype(np.uint8)
        water_mask[causeway_mask > 0] = 0

    # Ensure famous lake islands exist above water (in case coarse OSM omitted tiny island holes)
    island_mask = np.zeros((height, width), dtype=np.uint8)
    for isl in cfg["hydrology"].get("islands", []):
        ix, iz = enu.lonlat_to_xz(isl["lon"], isl["lat"])
        r_m = float(isl["radius_m"])
        c0 = max(0, int((ix - r_m * 1.4 - min_x) / res_m))
        c1 = min(width, int((ix + r_m * 1.4 - min_x) / res_m) + 1)
        r0 = max(0, int((iz - r_m * 1.4 - min_z) / res_m))
        r1 = min(height, int((iz + r_m * 1.4 - min_z) / res_m) + 1)
        if c1 <= c0 or r1 <= r0:
            continue
        xs_loc = min_x + (np.arange(c0, c1, dtype=np.float32) + 0.5) * res_m - ix
        zs_loc = min_z + (np.arange(r0, r1, dtype=np.float32) + 0.5) * res_m - iz
        xx, zz = np.meshgrid(xs_loc, zs_loc)
        # Organic island silhouette using low-frequency angular modulation
        ang = np.arctan2(zz, xx)
        rad_mod = r_m * (
            1.0
            + 0.14 * np.sin(2 * ang + 0.7)
            + 0.09 * np.cos(3 * ang - 1.1)
        )
        dist = np.hypot(xx, zz)
        # Only reinforce islands that don't already have big OSM landmass there
        sub_water = water_mask[r0:r1, c0:c1]
        if np.mean(sub_water > 0) > 0.45:
            inside = dist < rad_mod
            sub_water[inside] = 0
            island_mask[r0:r1, c0:c1][inside] = 1
            # Gentle green dome profile rising to island peak_m
            wb_lvl = 19.6 if isl["lon"] > 114.35 else (19.0 if isl["lon"] > 114.31 else 18.2)
            dome = wb_lvl + 1.2 + (isl["peak_m"] - wb_lvl - 1.2) * np.clip(1.0 - (dist / rad_mod) ** 2, 0.0, 1.0)
            elev[r0:r1, c0:c1] = np.where(inside, np.maximum(elev[r0:r1, c0:c1], dome), elev[r0:r1, c0:c1])

    # Build per-pixel flat water surface level
    levels = np.array([0.0] + [float(wb["level_m"]) for wb in water_bodies], dtype=np.float32)
    water_level = np.where(water_mask > 0, levels[water_mask], np.nan).astype(np.float32)

    # Distance transforms for riverfront & lakeshore shaping
    is_river = (water_mask == 1) | (water_mask == 2)
    is_lake = water_mask >= 3
    is_any_water = water_mask > 0

    river_dist_m = (distance_transform_edt(~is_river) * res_m).astype(np.float32)
    lake_dist_m = (distance_transform_edt(~is_lake) * res_m).astype(np.float32)
    water_dist_m = (distance_transform_edt(~is_any_water) * res_m).astype(np.float32)

    # Propagate nearest water level to shore buffer pixels
    _, nearest_w_idx = distance_transform_edt(~is_any_water, return_indices=True)
    nearest_wl = levels[water_mask[nearest_w_idx[0], nearest_w_idx[1]]]

    # 1) Hydro-flatten water interior: depress riverbed/lakebed smoothly 2.6m below flat water surface
    in_water_dist = (distance_transform_edt(is_any_water) * res_m).astype(np.float32)
    bed_depth = np.clip(0.8 + in_water_dist * 0.14, 0.8, 3.2)
    elev = np.where(is_any_water, water_level - bed_depth, elev)

    # 2) Graded Wuhan Riverfront Embankment Profile (terraced revetment -> Jiangtan park -> levee)
    # Apply only on low alluvial banks (natural cliffs like Guishan/Yugongji/Sheshan stay intact!)
    low_bank = (~is_any_water) & (causeway_mask == 0) & (elev < nearest_wl + 14.0)
    in_river_buf = low_bank & (river_dist_m > 0) & (river_dist_m <= 85.0)
    if np.any(in_river_buf):
        d = river_dist_m[in_river_buf]
        wl = nearest_wl[in_river_buf]
        # Terraced profile:
        # 0..16m: stone steps 0.8m -> 2.8m above water
        # 16..52m: Jiangtan green park 2.8m -> 5.0m
        # 52..72m: flood levee crest 5.0m -> 6.4m
        # 72..85m: blend smoothly into natural city DEM
        prof = np.where(
            d < 16.0,
            wl + 0.8 + (d / 16.0) * 2.0,
            np.where(
                d < 52.0,
                wl + 2.8 + ((d - 16.0) / 36.0) * 2.2,
                wl + 5.0 + np.clip((d - 52.0) / 20.0, 0.0, 1.0) * 1.4,
            ),
        )
        blend = np.where(d < 62.0, 0.78, 0.78 * (1.0 - (d - 62.0) / 23.0))
        blend = np.clip(blend, 0.0, 1.0)
        elev[in_river_buf] = elev[in_river_buf] * (1.0 - blend) + prof * blend

    # 3) Clean lake shoreline transition (15~30m buffer)
    in_lake_buf = (~is_any_water) & (causeway_mask == 0) & (lake_dist_m > 0) & (lake_dist_m <= 32.0) & (elev < nearest_wl + 16.0)
    if np.any(in_lake_buf):
        d = lake_dist_m[in_lake_buf]
        wl = nearest_wl[in_lake_buf]
        shore_target = np.maximum(elev[in_lake_buf], wl + 0.75 + d * 0.08)
        # Prevent artificial depressions below lake level near shore
        t = np.clip(d / 30.0, 0.0, 1.0)
        elev[in_lake_buf] = (wl + 0.75 + 1.4 * t) * (1.0 - t) + shore_target * t

    # 4) Raise causeways cleanly 1.6m above lake water level
    if np.any(causeway_mask > 0):
        cw_wl = nearest_wl[causeway_mask > 0]
        elev[causeway_mask > 0] = cw_wl + 1.65

    # Guarantee land pixels adjacent to water are strictly above water level (no accidental flooding)
    land_near = (~is_any_water) & (water_dist_m <= 25.0)
    elev = np.where(land_near, np.maximum(elev, nearest_wl + 0.55), elev)

    # Compute terrain slope in degrees for vegetation & shader hillshading
    gy, gx = np.gradient(elev, res_m)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)

    water_pct = float(np.mean(is_any_water)) * 100.0
    print(
        f"[Terrain] Built hydro-flattened Wuhan grid ({width}x{height} @ {res_m}m): "
        f"water={water_pct:.1f}%, causeway_px={int(np.sum(causeway_mask > 0))}, "
        f"elev=[{float(np.min(elev)):.1f}m, {float(np.max(elev)):.1f}m]"
    )

    return TerrainGrid(
        min_x=min_x,
        min_z=min_z,
        max_x=max_x,
        max_z=max_z,
        res_m=res_m,
        width=width,
        height=height,
        elevation=elev.astype(np.float32),
        water_mask=water_mask,
        water_level=water_level,
        river_dist_m=river_dist_m,
        lake_dist_m=lake_dist_m,
        causeway_mask=causeway_mask,
        slope_deg=slope_deg,
        water_body_meta=water_bodies,
    )
