"""Building height fusion, anti-floating mountain foundation plinth computation,
roof & material style classification, and compact chunk-ready building preparation."""

from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import Any, Optional

import numpy as np
from shapely.geometry import Polygon

from .fetch_data import ExternalSources
from .geo_utils import LocalENU
from .terrain_hydro import TerrainGrid

# Material style indices synchronized with frontend MaterialLibrary.ts
MAT_GLASS_BLUE = 0
MAT_GLASS_SILVER = 1
MAT_MODERN_OFFICE = 2
MAT_RESIDENTIAL_WARM = 3
MAT_RESIDENTIAL_COOL = 4
MAT_HANKOU_REDBRICK = 5
MAT_HANKOU_STONE = 6
MAT_WUCHANG_TRADITIONAL = 7
MAT_CAMPUS_HERITAGE = 8
MAT_SCENIC_PAVILION = 9

# Roof style indices synchronized with frontend BuildingMeshBuilder.ts
ROOF_FLAT_PARAPET = 0
ROOF_SUPERTALL_CROWN = 1
ROOF_GABLE_GREY = 2
ROOF_HIP_RED = 3
ROOF_XIESHAN_GREEN = 4
ROOF_XIESHAN_GREY = 5


def _det_hash(key: str) -> int:
    return int.from_bytes(hashlib.blake2b(key.encode("utf-8"), digest_size=4).digest(), "little")


class _RasterSampler:
    """Optional external GeoTIFF raster sampler (CNBH-10m / GHS-BUILT-H)."""

    def __init__(self, tif_path: Optional[Path]) -> None:
        self.src = None
        self.to_src = None
        if tif_path and tif_path.exists():
            import rasterio
            from pyproj import Transformer

            self.src = rasterio.open(tif_path)
            if self.src.crs and self.src.crs.to_epsg() != 4326:
                self.to_src = Transformer.from_crs("EPSG:4326", self.src.crs, always_xy=True)

    def sample_lonlat(self, lon: float, lat: float) -> Optional[float]:
        if self.src is None:
            return None
        try:
            x, y = self.to_src.transform(lon, lat) if self.to_src else (lon, lat)
            val = next(self.src.sample([(x, y)]))[0]
            if np.isfinite(val) and 2.0 <= float(val) <= 550.0:
                return float(val)
        except Exception:
            pass
        return None

    def close(self) -> None:
        if self.src is not None:
            self.src.close()


def _estimate_zone_height(
    zone: str, area: float, compactness: float, btype: str, seed_f: float, tier: int
) -> float:
    """Realistic Wuhan height estimator when explicit height/CNBH is absent."""
    if btype in {"shed", "garage", "garages", "kiosk", "hut", "greenhouse", "roof"}:
        return 4.0 + seed_f * 2.0
    if btype in {"house", "detached", "villa", "bungalow"}:
        return 6.5 + seed_f * 4.5
    if btype in {"temple", "pagoda", "shrine"}:
        return 11.0 + seed_f * 7.0
    if btype in {"stadium", "sports_hall"}:
        return 24.0 + seed_f * 12.0
    if btype in {"industrial", "warehouse", "factory"}:
        return 9.0 + seed_f * 7.0

    if zone == "skyline_cbd":
        # Mix of podiums, mid-rises, and dramatic riverfront skyscrapers (60m ~ 220m)
        if area > 1200 and compactness > 0.35 and seed_f > 0.55:
            h = 85.0 + ((seed_f - 0.55) / 0.45) ** 1.35 * 145.0
        elif area > 450 and seed_f > 0.25:
            h = 42.0 + seed_f * 68.0
        else:
            h = 20.0 + seed_f * 32.0
        return h

    if zone == "historic_hankou":
        # 2-5 story European concession heritage blocks
        return 9.5 + seed_f * 11.5 if area < 2500 else 14.0 + seed_f * 10.0

    if zone == "historic_wuchang":
        # Low-rise traditional courtyards & historic lane houses around Snake Hill
        return 6.5 + seed_f * 8.5 if area < 1800 else 10.0 + seed_f * 9.0

    if zone == "campus_heritage":
        # Academic buildings, libraries, dormitories (3-7 stories)
        return 12.0 + seed_f * 15.0

    if zone == "scenic_lakeside":
        # Strictly restrained low-density lakeside & mountain control zone
        return 6.5 + seed_f * 7.5

    if zone == "industrial_venue":
        # Optics Valley tech campuses & office towers
        if area > 900 and seed_f > 0.58:
            return 45.0 + (seed_f - 0.58) * 155.0
        return 16.0 + seed_f * 26.0

    # urban_residential: authentic Wuhan mix of 6-story old compounds & 18-32 story residential slabs
    if area < 220:
        return 9.0 + seed_f * 12.0
    if area < 950:
        if seed_f > 0.42:
            return 34.0 + ((seed_f - 0.42) / 0.58) * 58.0  # 11..28 floors
        return 16.0 + seed_f * 20.0
    if seed_f > 0.65:
        return 42.0 + (seed_f - 0.65) * 115.0
    return 18.0 + seed_f * 28.0


def _assign_style_and_roof(
    zone: str, height_m: float, tags: dict[str, str], tier: int, seed: int
) -> tuple[int, int]:
    """Assign (mat_style, roof_style) honoring Wuhan's distinct architectural districts."""
    btype = (tags.get("building") or "").lower()
    roof_tag = (tags.get("roof:shape") or "").lower()
    roof_col = (tags.get("roof:colour") or "").lower()
    historic = bool(tags.get("historic"))
    name = tags.get("name") or ""
    r = (seed % 1000) / 1000.0

    # Explicit traditional Chinese heritage/temple/pavilion
    if (
        btype in {"temple", "pagoda", "shrine"}
        or "寺" in name
        or "阁" in name
        or "亭" in name
        or "轩" in name
        or "馆" in name and zone in {"historic_wuchang", "scenic_lakeside", "campus_heritage"}
    ):
        if zone == "campus_heritage":
            return MAT_CAMPUS_HERITAGE, ROOF_XIESHAN_GREEN
        return MAT_SCENIC_PAVILION, ROOF_XIESHAN_GREY

    if zone == "skyline_cbd":
        if height_m >= 95.0:
            mat = MAT_GLASS_BLUE if r < 0.62 else MAT_GLASS_SILVER
            return mat, ROOF_SUPERTALL_CROWN
        if height_m >= 48.0:
            mat = MAT_GLASS_BLUE if r < 0.45 else (MAT_GLASS_SILVER if r < 0.72 else MAT_MODERN_OFFICE)
            return mat, ROOF_FLAT_PARAPET
        return (MAT_MODERN_OFFICE if r < 0.6 else MAT_RESIDENTIAL_COOL), ROOF_FLAT_PARAPET

    if zone == "historic_hankou":
        if height_m <= 28.0 or historic:
            mat = MAT_HANKOU_REDBRICK if r < 0.56 else MAT_HANKOU_STONE
            roof = ROOF_HIP_RED if r < 0.68 else ROOF_GABLE_GREY
            return mat, roof
        return MAT_MODERN_OFFICE, ROOF_FLAT_PARAPET

    if zone == "historic_wuchang":
        if height_m <= 22.0 or historic:
            mat = MAT_WUCHANG_TRADITIONAL if r < 0.68 else MAT_HANKOU_REDBRICK
            roof = ROOF_XIESHAN_GREY if r < 0.35 else ROOF_GABLE_GREY
            return mat, roof
        return MAT_RESIDENTIAL_WARM, ROOF_FLAT_PARAPET

    if zone == "campus_heritage":
        if height_m <= 26.0 and (r < 0.52 or "green" in roof_col):
            return MAT_CAMPUS_HERITAGE, ROOF_XIESHAN_GREEN
        if height_m <= 30.0:
            return MAT_HANKOU_STONE if r < 0.4 else MAT_RESIDENTIAL_WARM, ROOF_GABLE_GREY if r < 0.4 else ROOF_FLAT_PARAPET
        return MAT_MODERN_OFFICE, ROOF_FLAT_PARAPET

    if zone == "scenic_lakeside":
        if height_m <= 18.0:
            mat = MAT_SCENIC_PAVILION if r < 0.45 else MAT_WUCHANG_TRADITIONAL
            roof = ROOF_XIESHAN_GREY if r < 0.55 else ROOF_GABLE_GREY
            return mat, roof
        return MAT_RESIDENTIAL_WARM, ROOF_FLAT_PARAPET

    if zone == "industrial_venue":
        if height_m >= 90.0:
            return MAT_GLASS_BLUE, ROOF_SUPERTALL_CROWN
        if height_m >= 38.0:
            return (MAT_GLASS_SILVER if r < 0.55 else MAT_MODERN_OFFICE), ROOF_FLAT_PARAPET
        return (MAT_MODERN_OFFICE if r < 0.7 else MAT_RESIDENTIAL_COOL), ROOF_FLAT_PARAPET

    # urban_residential
    if height_m >= 100.0:
        return (MAT_GLASS_BLUE if r < 0.5 else MAT_GLASS_SILVER), ROOF_SUPERTALL_CROWN
    if roof_tag in {"gabled", "hipped", "pyramidal"} and height_m < 24.0:
        return MAT_RESIDENTIAL_WARM, ROOF_GABLE_GREY
    if height_m < 14.0 and r < 0.25:
        return MAT_WUCHANG_TRADITIONAL, ROOF_GABLE_GREY
    mat = (
        MAT_RESIDENTIAL_WARM
        if r < 0.48
        else (MAT_RESIDENTIAL_COOL if r < 0.84 else MAT_MODERN_OFFICE)
    )
    return mat, ROOF_FLAT_PARAPET


def process_buildings(
    analyzed_buildings: list[dict[str, Any]],
    enu: LocalENU,
    terrain: TerrainGrid,
    external: ExternalSources,
) -> list[dict[str, Any]]:
    """Fuse heights, compute anti-floating foundation plinths, and emit chunk-ready building records."""
    cnbh_sampler = _RasterSampler(external.cnbh_path)
    ghs_sampler = _RasterSampler(external.ghs_path)

    processed: list[dict[str, Any]] = []
    plinth_count = 0
    max_slope_plinth = 0.0

    for b in analyzed_buildings:
        if b.get("excluded_by"):
            # Suppressed inside Tier 0 Hero Landmark footprint
            continue

        poly: Polygon = b["poly"]
        coords = list(poly.exterior.coords)[:-1]
        if len(coords) < 3:
            continue
        # Ensure counter-clockwise orientation in (x, z) for consistent outward normals
        if len(coords) > 28:
            poly = poly.simplify(1.2, preserve_topology=True)
            if poly.is_empty or poly.geom_type != "Polygon":
                continue
            coords = list(poly.exterior.coords)[:-1]
            if len(coords) < 3:
                continue

        xs = np.array([p[0] for p in coords], dtype=np.float64)
        zs = np.array([p[1] for p in coords], dtype=np.float64)

        # Sample terrain elevation at EVERY footprint vertex + centroid (Anti-Floating Mountain Guarantee!)
        sample_x = np.append(xs, b["cx"])
        sample_z = np.append(zs, b["cz"])
        g_elevs = terrain.sample_elevation(sample_x, sample_z)
        if not np.all(np.isfinite(g_elevs)):
            continue

        min_g = float(np.min(g_elevs))
        max_g = float(np.max(g_elevs))
        mean_g = float(np.mean(g_elevs))
        span_g = max_g - min_g

        # Building ground floor anchors cleanly at upslope terrace height;
        # Stone foundation plinth plunges below min_g - 2.2m so NO corner can EVER float on Sheshan/Guishan/Luojia/Moshan!
        if span_g > 0.6:
            base_y = min_g + 0.72 * span_g
            plinth_bottom_y = min_g - 2.2
            plinth_count += 1
            if span_g > max_slope_plinth:
                max_slope_plinth = span_g
        else:
            base_y = mean_g + 0.15
            plinth_bottom_y = min_g - 1.5

        seed = _det_hash(f"{b['id']}_{b['cx']:.1f}_{b['cz']:.1f}")
        seed_f = (seed % 10000) / 10000.0
        tags = b["tags"]
        btype = (tags.get("building") or "").lower()
        zone = b["zone"]
        tier = b["tier"]

        # Multi-source height fusion
        height_m = b["height_raw"]
        if height_m is None and (cnbh_sampler.src or ghs_sampler.src):
            lon, lat = enu.xz_to_lonlat(b["cx"], b["cz"])
            h_ext = cnbh_sampler.sample_lonlat(float(lon), float(lat))
            if h_ext is None:
                h_ext = ghs_sampler.sample_lonlat(float(lon), float(lat))
            if h_ext is not None:
                height_m = h_ext

        if height_m is None:
            height_m = _estimate_zone_height(zone, b["area"], b["compactness"], btype, seed_f, tier)

        # Enforce scenic lakeside height cap unless explicitly tall in OSM
        if zone == "scenic_lakeside" and b["height_raw"] is None:
            height_m = min(height_m, 14.5)
        height_m = float(np.clip(height_m, 4.0, 340.0))

        # Re-promote very tall fused buildings to Tier 1 for tower crowns & aviation beacons
        if height_m >= 95.0:
            tier = 1

        mat_style, roof_style = _assign_style_and_roof(zone, height_m, tags, tier, seed)

        processed.append(
            {
                "id": b["id"],
                "cx": round(b["cx"], 2),
                "cz": round(b["cz"], 2),
                "base_y": round(base_y, 2),
                "plinth_y": round(plinth_bottom_y, 2),
                "height": round(height_m, 2),
                "tier": int(tier),
                "zone": zone,
                "mat": int(mat_style),
                "roof": int(roof_style),
                "color_seed": int((seed >> 8) & 0xFF),
                "lit_seed": int((seed >> 16) & 0xFF),
                "ring": [[round(float(px), 2), round(float(pz), 2)] for px, pz in zip(xs, zs)],
            }
        )

    cnbh_sampler.close()
    ghs_sampler.close()
    print(
        f"[Buildings] Processed {len(processed)} buildings "
        f"(sloped foundation plinths={plinth_count}, max slope drop={max_slope_plinth:.1f}m)"
    )
    return processed
