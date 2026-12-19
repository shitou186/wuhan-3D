"""Wuhan 3D Offline GIS Pipeline Orchestrator.

Usage:
  python -m pipeline.run_pipeline --profile dev
  python -m pipeline.run_pipeline --profile full
  python -m pipeline.run_pipeline --profile dev --skip-download
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

from .building_processor import process_buildings
from .chunk_exporter import export_chunks_and_manifest
from .fetch_data import DATA_CACHE_DIR, ROOT_DIR, fetch_all_sources
from .geo_utils import LocalENU, enum_chunks_for_bbox, load_config
from .ground_texture import bake_chunk_ground_textures
from .terrain_hydro import build_terrain_and_hydro
from .urban_analyzer import analyze_urban_fabric
from .vegetation_processor import generate_vegetation
from .verify_data import verify_all


def run(profile_name: str, skip_download: bool = False, tex_size: int = 1024) -> bool:
    t_start = time.time()
    cfg = load_config()
    if profile_name not in cfg["city"]["profiles"]:
        raise ValueError(f"Unknown profile '{profile_name}'. Choose from {list(cfg['city']['profiles'])}")

    print("=" * 64)
    print(f"  漫游武汉 · WUHAN 3D GIS Pipeline  [profile={profile_name}]")
    print("=" * 64)

    enu = LocalENU(cfg["city"]["origin_lon"], cfg["city"]["origin_lat"])

    # Step 1: Fetch multi-source public GIS datasets + auto-discover external/
    sources = fetch_all_sources(cfg, profile_name, skip_download=skip_download)
    bbox = sources["bbox"]

    # Step 2: Terrain DEM smoothing + graded hydro-flattening + Wuhan embankments & East Lake causeways
    terrain = build_terrain_and_hydro(
        cfg=cfg,
        enu=enu,
        osm_layers=sources["osm"],
        dem_tif=sources["dem_tif"],
        bbox=bbox,
        res_m=10.0,
    )

    # Step 3: Autonomous Urban Zone Discovery & Landmark Saliency Scoring
    summary_path = DATA_CACHE_DIR / profile_name / "urban_analysis_summary.json"
    analysis = analyze_urban_fabric(
        cfg=cfg,
        enu=enu,
        terrain=terrain,
        osm_layers=sources["osm"],
        out_summary_path=summary_path,
    )

    # Step 4: Building height fusion & anti-floating mountain foundation plinths
    buildings = process_buildings(
        analyzed_buildings=analysis["buildings"],
        enu=enu,
        terrain=terrain,
        external=sources["external"],
    )

    # Step 5: 4-class ecological 3D vegetation strictly masked from buildings/roads/water/pitches
    trees, wc_grid = generate_vegetation(
        cfg=cfg,
        enu=enu,
        terrain=terrain,
        osm_layers=sources["osm"],
        buildings=buildings,
        worldcover_tif=sources["worldcover_tif"],
        chm_tif=sources["chm_tif"],
        external=sources["external"],
    )

    # Enumerate 1000m x 1000m spatial chunks covering BBox
    min_x, min_z, max_x, max_z = enu.bbox_to_xz(bbox)
    chunk_size = float(cfg["city"]["chunk_size_m"])
    chunks = enum_chunks_for_bbox(min_x, min_z, max_x, max_z, chunk_size)
    print(f"[Pipeline] Target spatial chunks ({chunk_size:.0f}m): {len(chunks)}")

    out_public_data_dir = ROOT_DIR / "web" / "public" / "data"
    chunks_dir = out_public_data_dir / "chunks"

    # Step 6: Bake 1024x1024 composite ground textures per chunk
    tex_paths = bake_chunk_ground_textures(
        cfg=cfg,
        enu=enu,
        terrain=terrain,
        osm_layers=sources["osm"],
        wc_grid=wc_grid,
        s2_tif=sources["sentinel2_tif"],
        chunks=chunks,
        out_dir=chunks_dir,
        tex_size=tex_size,
    )

    # Step 7: Export streaming chunks + global DEM + 2D tour map + manifest.json
    export_chunks_and_manifest(
        cfg=cfg,
        profile_name=profile_name,
        enu=enu,
        terrain=terrain,
        osm_layers=sources["osm"],
        buildings=buildings,
        trees=trees,
        tex_paths=tex_paths,
        chunks=chunks,
        urban_summary=analysis["summary"],
        external=sources["external"],
        out_public_data_dir=out_public_data_dir,
    )

    dt = time.time() - t_start
    print(f"\n[Pipeline] Completed in {dt:.1f}s. Running Milestone 1 data self-check...")
    return verify_all(out_public_data_dir)


def main() -> None:
    parser = argparse.ArgumentParser(description="Wuhan 3D Offline GIS Data Fusion Pipeline")
    parser.add_argument(
        "--profile",
        choices=["dev", "full"],
        default="dev",
        help="dev: core two-rivers + Yellow Crane Tower + East Lake + Optics Valley; full: entire 29x21km Wuhan bbox",
    )
    parser.add_argument(
        "--skip-download",
        action="store_true",
        help="Use cached data_raw/ files without hitting network",
    )
    parser.add_argument(
        "--tex-size",
        type=int,
        default=1024,
        help="Composite ground texture resolution per 1km chunk (default: 1024)",
    )
    args = parser.parse_args()
    ok = run(args.profile, skip_download=args.skip_download, tex_size=args.tex_size)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
