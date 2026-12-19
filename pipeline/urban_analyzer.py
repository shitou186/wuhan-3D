"""Autonomous Urban Spatial Semantics Analyzer & Landmark Saliency Scorer.

Automatically discovers Wuhan's 7 architectural style zones from building height
kernel density, footprint compactness, OSM semantic tags, and water/hill proximity,
and scores every building & bridge to drive 4-tier differentiated modeling:
  - Tier 0: Hero Landmarks (matched with config/wuhan.json -> handcrafted sculptural models)
  - Tier 1: Auto-discovered prominent supertalls (>100m), historic/campus/temple icons & major bridges
  - Tier 2: Stylized urban fabric buildings with zone-tailored roofs & materials
  - Tier 3: Distant low-poly/background massing
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from scipy.ndimage import gaussian_filter
from shapely.geometry import Point, shape

from .geo_utils import LocalENU
from .terrain_hydro import TerrainGrid

ZONE_IDS = [
    "skyline_cbd",
    "historic_hankou",
    "historic_wuchang",
    "campus_heritage",
    "scenic_lakeside",
    "industrial_venue",
    "urban_residential",
]


def _extract_polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if geom.geom_type in {"MultiPolygon", "GeometryCollection"}:
        out = []
        for g in geom.geoms:
            out.extend(_extract_polygons(g))
        return out
    return []


def analyze_urban_fabric(
    cfg: dict[str, Any],
    enu: LocalENU,
    terrain: TerrainGrid,
    osm_layers: dict[str, list[dict[str, Any]]],
    out_summary_path: Path,
) -> dict[str, Any]:
    """Run zone discovery and landmark saliency scoring over Wuhan buildings & bridges."""

    # Precompute zone seed centers in local ENU
    zone_seeds: dict[str, list[tuple[float, float, float]]] = {}
    for z in cfg.get("style_zones", []):
        pts = []
        for lon, lat, rad in z["centers"]:
            x, zc = enu.lonlat_to_xz(lon, lat)
            pts.append((float(x), float(zc), float(rad)))
        zone_seeds[z["id"]] = pts

    # Build exclusion zones for Tier 0 Hero Landmarks (including Snake Hill sub-elements!)
    hero_exclusions: list[tuple[str, float, float, float]] = []
    for hl in cfg.get("hero_landmarks", []):
        hx, hz = enu.lonlat_to_xz(hl["lon"], hl["lat"])
        hero_exclusions.append((hl["id"], float(hx), float(hz), float(hl.get("exclude_radius_m", 60.0))))
        for sub_id, sub in hl.get("sub_elements", {}).items():
            sx, sz = enu.lonlat_to_xz(sub["lon"], sub["lat"])
            hero_exclusions.append(
                (f"{hl['id']}:{sub_id}", float(sx), float(sz), float(sub.get("exclude_radius_m", 28.0)))
            )
        if "archway_lon" in hl and "archway_lat" in hl:
            ax, az = enu.lonlat_to_xz(hl["archway_lon"], hl["archway_lat"])
            hero_exclusions.append((f"{hl['id']}:archway", float(ax), float(az), 28.0))

    # Build 100m semantic hint grids from OSM landuse polygons (campus / historic / industrial / scenic)
    grid_res = 100.0
    gw = max(1, int(math.ceil((terrain.max_x - terrain.min_x) / grid_res)))
    gh = max(1, int(math.ceil((terrain.max_z - terrain.min_z) / grid_res)))
    height_sum = np.zeros((gh, gw), dtype=np.float32)
    bldg_count = np.zeros((gh, gw), dtype=np.float32)
    area_sum = np.zeros((gh, gw), dtype=np.float32)

    # First pass: convert OSM buildings to local ENU polygons and accumulate urban density grids
    parsed_buildings: list[dict[str, Any]] = []
    for feat in osm_layers.get("buildings", []):
        try:
            g_wgs = shape(feat["geometry"])
            g_xz = enu.geom_to_xz(g_wgs)
        except Exception:
            continue
        tags = feat.get("tags", {})
        for poly in _extract_polygons(g_xz):
            area = float(poly.area)
            if area < 18.0 or area > 450_000.0:
                continue
            # Simplify tiny jitter vertices cleanly while retaining crisp footprints
            simp = poly.simplify(0.6, preserve_topology=True)
            if simp.is_empty or simp.geom_type != "Polygon" or len(simp.exterior.coords) < 4:
                continue
            c = simp.centroid
            cx, cz = float(c.x), float(c.y)

            # Skip buildings sitting strictly inside water bodies (except piers/bridges handled separately)
            if int(terrain.sample_water_mask(cx, cz)) > 0:
                continue

            h_raw = tags.get("_height_m")
            perim = float(simp.length)
            compactness = float(4.0 * math.pi * area / max(1.0, perim * perim))
            n_verts = len(simp.exterior.coords) - 1

            parsed_buildings.append(
                {
                    "id": feat["id"],
                    "poly": simp,
                    "cx": cx,
                    "cz": cz,
                    "area": area,
                    "compactness": compactness,
                    "n_verts": n_verts,
                    "height_raw": float(h_raw) if h_raw is not None else None,
                    "tags": tags,
                }
            )
            gx = int(np.clip((cx - terrain.min_x) / grid_res, 0, gw - 1))
            gz = int(np.clip((cz - terrain.min_z) / grid_res, 0, gh - 1))
            bldg_count[gz, gx] += 1.0
            area_sum[gz, gx] += area
            if h_raw is not None:
                height_sum[gz, gx] += float(h_raw)

    # Height kernel density & urban compactness fields
    mean_h_grid = np.where(bldg_count > 0, height_sum / np.maximum(bldg_count, 1.0), 0.0)
    height_kde = gaussian_filter(mean_h_grid, sigma=2.4)
    density_kde = gaussian_filter(bldg_count, sigma=2.0)

    # Second pass: assign style zone & compute landmark saliency score for every building
    zone_counts = {z: 0 for z in ZONE_IDS}
    tier_counts = {0: 0, 1: 0, 2: 0}
    scored_candidates: list[dict[str, Any]] = []

    for b in parsed_buildings:
        cx, cz = b["cx"], b["cz"]
        tags = b["tags"]
        btype = (tags.get("building") or "").lower()
        name = tags.get("name") or ""
        historic = tags.get("historic") or ""
        tourism = tags.get("tourism") or ""
        amenity = (tags.get("amenity") or "").lower()

        # Check Tier 0 Hero exclusion
        excluded_by = None
        for hid, hx, hz, rad in hero_exclusions:
            if (cx - hx) ** 2 + (cz - hz) ** 2 <= rad * rad:
                excluded_by = hid
                break
        b["excluded_by"] = excluded_by
        if excluded_by:
            b["tier"] = 0
            tier_counts[0] += 1

        # Evaluate proximity to configured style zones + data-driven KDE/water/hill features
        best_zone = "urban_residential"
        best_weight = 0.25

        for zid, seeds in zone_seeds.items():
            for sx, sz, rad in seeds:
                d = math.hypot(cx - sx, cz - sz)
                if d < rad:
                    w = (1.0 - (d / rad) ** 1.6) * 1.15
                    if zid == "scenic_lakeside":
                        w *= 0.92
                    if w > best_weight:
                        best_weight = w
                        best_zone = zid

        # Override with explicit OSM semantic tags
        if historic or tourism in {"museum", "attraction"} or "寺" in name or "阁" in name or "庙" in name or "塔" in name or "宫" in name:
            if cx < 0.0 and cz < -1500.0:
                best_zone = "historic_hankou"
            elif cx > 3000.0:
                best_zone = "campus_heritage"
            else:
                best_zone = "historic_wuchang"
        elif btype in {"university", "college", "school"} or amenity in {"university", "college"} or "大学" in name or "学院" in name or "博物" in name:
            best_zone = "campus_heritage"
        elif btype in {"industrial", "warehouse", "stadium", "sports_hall"}:
            best_zone = "industrial_venue"
        else:
            # Data-driven CBD elevation detection via height KDE & riverfront exposure
            gx = int(np.clip((cx - terrain.min_x) / grid_res, 0, gw - 1))
            gz = int(np.clip((cz - terrain.min_z) / grid_res, 0, gh - 1))
            r_grid, c_grid = terrain.xz_to_rc(cx, cz)
            ri = int(np.clip(round(float(r_grid)), 0, terrain.height - 1))
            ci = int(np.clip(round(float(c_grid)), 0, terrain.width - 1))
            r_dist = float(terrain.river_dist_m[ri, ci])
            l_dist = float(terrain.lake_dist_m[ri, ci])
            g_elev = float(terrain.elevation[ri, ci])

            if (b["height_raw"] or 0.0) >= 85.0 or (height_kde[gz, gx] > 36.0 and r_dist < 1400.0):
                if best_zone not in {"historic_hankou", "historic_wuchang"}:
                    best_zone = "skyline_cbd"
            elif (l_dist < 280.0 or g_elev > 44.0) and best_zone == "urban_residential":
                best_zone = "scenic_lakeside"

        b["zone"] = best_zone
        zone_counts[best_zone] += 1

        # Compute saliency score S = f(height outlier, area+complexity, OSM prestige, waterfront/hill exposure)
        est_h = b["height_raw"] if b["height_raw"] is not None else (
            58.0 if best_zone == "skyline_cbd" else 18.0
        )
        h_term = max(0.0, (est_h - 28.0) / 35.0)
        area_term = math.log1p(b["area"] / 250.0) * (1.25 - 0.35 * b["compactness"])
        tag_term = 0.0
        if name:
            tag_term += 1.4
        if historic:
            tag_term += 2.6
        if tourism:
            tag_term += 2.2
        if tags.get("wikidata"):
            tag_term += 2.5
        if amenity in {"place_of_worship", "theatre", "museum"}:
            tag_term += 2.0

        r_grid, c_grid = terrain.xz_to_rc(cx, cz)
        ri = int(np.clip(round(float(r_grid)), 0, terrain.height - 1))
        ci = int(np.clip(round(float(c_grid)), 0, terrain.width - 1))
        exposure_term = 0.0
        if float(terrain.river_dist_m[ri, ci]) < 450.0:
            exposure_term += 1.1
        if float(terrain.lake_dist_m[ri, ci]) < 260.0:
            exposure_term += 0.9
        if float(terrain.elevation[ri, ci]) > 48.0:
            exposure_term += 1.3

        saliency = round(float(h_term * 1.5 + area_term * 0.7 + tag_term + exposure_term), 3)
        b["saliency"] = saliency

        if not excluded_by:
            is_tier1 = (
                (b["height_raw"] is not None and b["height_raw"] >= 95.0)
                or saliency >= 5.2
                or bool(historic)
                or amenity in {"place_of_worship", "theatre"}
                or btype in {"cathedral", "temple", "stadium"}
            )
            b["tier"] = 1 if is_tier1 else 2
            tier_counts[b["tier"]] += 1
            if is_tier1:
                scored_candidates.append(
                    {
                        "id": b["id"],
                        "name": name or f"Landmark-{b['id']}",
                        "zone": best_zone,
                        "saliency": saliency,
                        "height_m": round(est_h, 1),
                        "area_m2": round(b["area"], 1),
                        "x": round(cx, 1),
                        "z": round(cz, 1),
                    }
                )

    scored_candidates.sort(key=lambda item: -item["saliency"])

    # Auto-detect major OSM bridges (over water or length > 85m)
    auto_bridges: list[dict[str, Any]] = []
    for feat in osm_layers.get("roads", []):
        tags = feat.get("tags", {})
        if tags.get("bridge") not in {"yes", "viaduct", "suspension", "cable_stayed", "arch"}:
            continue
        if tags.get("highway") not in {"motorway", "trunk", "primary", "secondary", "tertiary", "footway", "cycleway"}:
            continue
        try:
            g_xz = enu.geom_to_xz(shape(feat["geometry"]))
        except Exception:
            continue
        if g_xz.geom_type != "LineString" or g_xz.length < 45.0:
            continue
        mid = g_xz.interpolate(0.5, normalized=True)
        over_water = int(terrain.sample_water_mask(mid.x, mid.y)) > 0
        if over_water or g_xz.length >= 120.0:
            auto_bridges.append(
                {
                    "id": feat["id"],
                    "name": tags.get("name", ""),
                    "highway": tags.get("highway", ""),
                    "over_water": over_water,
                    "length_m": round(float(g_xz.length), 1),
                    "coords": [[round(p[0], 1), round(p[1], 1)] for p in g_xz.coords],
                }
            )

    summary = {
        "total_buildings": len(parsed_buildings),
        "zone_counts": zone_counts,
        "tier_counts": {f"tier_{k}": v for k, v in tier_counts.items()},
        "hero_landmarks_count": len(cfg.get("hero_landmarks", [])),
        "auto_detected_bridges_count": len(auto_bridges),
        "top_salient_buildings": scored_candidates[:40],
    }
    out_summary_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_summary_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print(
        f"[UrbanAnalyzer] Analyzed {len(parsed_buildings)} buildings: "
        f"Tier0(excluded)={tier_counts[0]}, Tier1={tier_counts[1]}, Tier2={tier_counts[2]}, "
        f"AutoBridges={len(auto_bridges)}"
    )
    print(f"  Zones: {zone_counts}")

    return {
        "buildings": parsed_buildings,
        "auto_bridges": auto_bridges,
        "summary": summary,
    }
