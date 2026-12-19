"""Multi-source GIS data acquisition with caching, resume, and external enhancement hooks.

Automatically fetches public login-free sources for Wuhan:
  1. Geofabrik Hubei OSM (.osm.pbf) -> streamed via pyosmium into Wuhan BBox layers
  2. AWS Open Data Copernicus GLO-30 DEM (windowed COG read)
  3. AWS Open Data ESA WorldCover 10m (windowed COG read)
  4. AWS Earth Search Sentinel-2 L2A TCI imagery (windowed COG read)
  5. AWS Meta/WRI High Resolution Canopy Height CHMv2 (windowed COG read)

Also auto-discovers optional plug-and-play academic datasets placed in `data_raw/external/`:
  - 3D-GloBFP (building footprints & heights)
  - CNBH-10m (10m Chinese building height raster)
  - GHS-BUILT-H (building height validation raster)
  - UGS-1m (1m urban green space raster)
  - facades/ (custom photographic facade textures)
"""

from __future__ import annotations

import json
import math
import os
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import numpy as np
import requests
from shapely import wkb as shapely_wkb
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, mapping, shape
from shapely.validation import make_valid

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_RAW_DIR = ROOT_DIR / "data_raw"
EXTERNAL_DIR = DATA_RAW_DIR / "external"
DATA_CACHE_DIR = ROOT_DIR / "data_cache"

GEOFABRIK_URLS = [
    "https://download.geofabrik.de/asia/china/hubei-latest.osm.pbf",
    "https://download.geofabrik.de/asia/china/hubei/hubei-latest.osm.pbf",
    "https://download.bbbike.org/osm/bbbike/Wuhan/Wuhan.osm.pbf",
    "https://download.openstreetmap.fr/extracts/asia/china/hubei-latest.osm.pbf",
]

COP_DEM_COG_URL = (
    "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/"
    "Copernicus_DSM_COG_10_N30_00_E114_00_DEM/"
    "Copernicus_DSM_COG_10_N30_00_E114_00_DEM.tif"
)

WORLDCOVER_COG_URL = (
    "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/"
    "v200/2021/map/ESA_WorldCover_10m_2021_v200_N30E114_Map.tif"
)

EARTH_SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"


@dataclass
class ExternalSources:
    globfp_path: Optional[Path] = None
    cnbh_path: Optional[Path] = None
    ghs_path: Optional[Path] = None
    ugs_path: Optional[Path] = None
    facade_dir: Optional[Path] = None


def ensure_external_readme() -> None:
    EXTERNAL_DIR.mkdir(parents=True, exist_ok=True)
    readme = EXTERNAL_DIR / "README.txt"
    if not readme.exists():
        readme.write_text(
            "可选外部高精度数据集即插即用目录（data_raw/external/）\n"
            "====================================================\n"
            "将以下任意学术数据集放入本目录后重新运行管线即可自动融合：\n"
            "1. 3D-GloBFP: 命名包含 'globfp' 的 .gpkg / .parquet / .geojson / .shp 文件\n"
            "2. CNBH-10m:  命名包含 'cnbh' 的 .tif 栅格文件\n"
            "3. GHS-BUILT-H: 命名包含 'ghs' 的 .tif 栅格文件\n"
            "4. UGS-1m:    命名包含 'ugs' 的 .tif 栅格文件\n"
            "5. 实拍立面纹理: 放入 data_raw/external/facades/ 目录下的 .jpg/.png 纹理图\n",
            encoding="utf-8",
        )


def discover_external_sources() -> ExternalSources:
    ensure_external_readme()
    src = ExternalSources()
    for p in sorted(EXTERNAL_DIR.rglob("*")):
        if not p.is_file():
            continue
        low = p.name.lower()
        suf = p.suffix.lower()
        if "globfp" in low and suf in {".gpkg", ".parquet", ".geojson", ".shp"}:
            src.globfp_path = p
        elif "cnbh" in low and suf in {".tif", ".tiff"}:
            src.cnbh_path = p
        elif "ghs" in low and suf in {".tif", ".tiff"}:
            src.ghs_path = p
        elif "ugs" in low and suf in {".tif", ".tiff"}:
            src.ugs_path = p

    fac_dir = EXTERNAL_DIR / "facades"
    if fac_dir.is_dir() and any(
        f.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"} for f in fac_dir.iterdir()
    ):
        src.facade_dir = fac_dir

    print("[External] Auto-discovery:")
    print(f"  - 3D-GloBFP : {src.globfp_path or 'Not mounted (fallback to OSM + urban fusion)'}")
    print(f"  - CNBH-10m  : {src.cnbh_path or 'Not mounted (fallback to OSM + urban fusion)'}")
    print(f"  - GHS-BUILT : {src.ghs_path or 'Not mounted'}")
    print(f"  - UGS-1m    : {src.ugs_path or 'Not mounted (fallback to WorldCover + OSM parks)'}")
    print(f"  - Facades   : {src.facade_dir or 'Not mounted (using procedural 1024px PBR atlas)'}")
    return src


def download_file_resumable(
    urls: list[str], dest: Path, timeout: int = 45, desc: str = ""
) -> bool:
    """Download a file with HTTP Range resume support across fallback mirrors (requests + curl fallback)."""
    import subprocess

    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 100_000:
        print(f"[Fetch] Cache hit: {dest} ({dest.stat().st_size / 1e6:.1f} MB)")
        return True

    part = dest.with_suffix(dest.suffix + ".part")
    for url in urls:
        # Try curl first (better HTTP/2, retry, and proxy resilience on large PBFs)
        if shutil.which("curl"):
            print(f"[Fetch] Downloading {desc or dest.name} via curl from {url} ...")
            cmd = [
                "curl", "-fL", "-C", "-",
                "--connect-timeout", "8",
                "--speed-time", "20",
                "--speed-limit", "1000",
                "--max-time", "600",
                "--retry", "20",
                "--retry-all-errors",
                "--retry-delay", "2",
                "-A", "Wuhan3D-Pipeline/1.0",
                "-o", str(part),
                url,
            ]
            res = subprocess.run(cmd, check=False)
            if res.returncode == 0 and part.exists() and part.stat().st_size > 100_000:
                part.rename(dest)
                print(f"[Fetch] Saved {dest} ({dest.stat().st_size / 1e6:.1f} MB)")
                return True
            print(f"  curl failed (rc={res.returncode}) for {url}, trying next mirror...")
            continue

        try:
            existing = part.stat().st_size if part.exists() else 0
            headers = {"User-Agent": "Wuhan3D-Pipeline/1.0"}
            if existing > 0:
                headers["Range"] = f"bytes={existing}-"
            print(f"[Fetch] Downloading {desc or dest.name} from {url} (resume={existing})...")
            with requests.get(url, headers=headers, stream=True, timeout=(25, timeout)) as r:
                if r.status_code == 416:
                    part.rename(dest)
                    return True
                if r.status_code not in (200, 206):
                    print(f"  HTTP {r.status_code} from {url}")
                    continue
                total = int(r.headers.get("Content-Length", 0))
                if r.status_code == 200:
                    existing = 0
                mode = "ab" if r.status_code == 206 else "wb"
                downloaded = existing
                t0 = time.time()
                last_log = t0
                with open(part, mode) as f:
                    for chunk in r.iter_content(chunk_size=1024 * 256):
                        if not chunk:
                            continue
                        f.write(chunk)
                        downloaded += len(chunk)
                        now = time.time()
                        if now - last_log > 5.0:
                            mb = downloaded / 1e6
                            tot_mb = (existing + total) / 1e6 if total else 0
                            spd = (downloaded - existing) / max(0.1, now - t0) / 1e6
                            print(f"  ... {mb:.1f} / {tot_mb:.1f} MB ({spd:.2f} MB/s)")
                            last_log = now
                if downloaded > 100_000:
                    part.rename(dest)
                    print(f"[Fetch] Saved {dest} ({downloaded / 1e6:.1f} MB)")
                    return True
        except Exception as exc:
            print(f"  Mirror failed ({url}): {exc}")
    return False


def _gdal_env_options() -> dict[str, str]:
    return {
        "AWS_NO_SIGN_REQUEST": "YES",
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.tiff,.vrt",
        "GDAL_HTTP_CONNECTTIMEOUT": "15",
        "GDAL_HTTP_TIMEOUT": "35",
        "GDAL_HTTP_MAX_RETRY": "2",
        "GDAL_HTTP_RETRY_DELAY": "2",
    }


def fetch_cog_window(
    vsi_url: str, bbox: list[float], out_tif: Path, pad_deg: float = 0.015, label: str = ""
) -> Optional[Path]:
    """Window-read a remote Cloud-Optimized GeoTIFF over Wuhan BBox and cache locally."""
    if out_tif.exists() and out_tif.stat().st_size > 4096:
        print(f"[Fetch] Cache hit ({label}): {out_tif.name}")
        return out_tif

    import rasterio
    from rasterio.windows import from_bounds
    from rasterio.warp import transform_bounds

    out_tif.parent.mkdir(parents=True, exist_ok=True)
    min_lon, min_lat, max_lon, max_lat = bbox
    req = (min_lon - pad_deg, min_lat - pad_deg, max_lon + pad_deg, max_lat + pad_deg)

    try:
        print(f"[Fetch] Reading COG window for {label}...")
        with rasterio.Env(**_gdal_env_options()):
            with rasterio.open(vsi_url) as src:
                if src.crs and src.crs.to_epsg() != 4326:
                    b = transform_bounds("EPSG:4326", src.crs, *req)
                else:
                    b = req
                win = from_bounds(*b, transform=src.transform)
                win = win.intersection(
                    rasterio.windows.Window(0, 0, src.width, src.height)
                )
                if win.width <= 1 or win.height <= 1:
                    print(f"  Window outside raster extent for {label}")
                    return None
                data = src.read(window=win)
                profile = src.profile.copy()
                profile.update(
                    height=data.shape[1],
                    width=data.shape[2],
                    transform=src.window_transform(win),
                    driver="GTiff",
                    compress="deflate",
                )
                tmp = out_tif.with_suffix(".tif.part")
                with rasterio.open(tmp, "w", **profile) as dst:
                    dst.write(data)
                tmp.rename(out_tif)
                print(
                    f"[Fetch] Saved {label}: {out_tif.name} "
                    f"({data.shape[2]}x{data.shape[1]}, {out_tif.stat().st_size / 1e6:.2f} MB)"
                )
                return out_tif
    except Exception as exc:
        print(f"[Fetch] COG read failed for {label}: {exc}")
        return None


def fetch_cop_dem(bbox: list[float], profile_name: str, skip_download: bool = False) -> Optional[Path]:
    out = DATA_RAW_DIR / f"cop_dem_wuhan_{profile_name}.tif"
    if out.exists() and out.stat().st_size > 4096:
        print(f"[Fetch] Cache hit (COP-DEM): {out.name}")
        return out
    local_full = DATA_RAW_DIR / "cop_dem_N30_E114.tif"
    if local_full.exists() and local_full.stat().st_size > 1_000_000:
        return fetch_cog_window(str(local_full), bbox, out, pad_deg=0.02, label="Copernicus GLO-30 DEM (local tile)")
    if skip_download:
        return None

    res = fetch_cog_window(COP_DEM_COG_URL, bbox, out, pad_deg=0.02, label="Copernicus GLO-30 DEM")
    if res:
        return res

    # Fallback: Terrarium elevation tiles (AWS Open Data)
    terrarium_res = _fetch_terrarium_dem(bbox, out)
    if terrarium_res:
        return terrarium_res
    return None


def _lonlat_to_tile(lon: float, lat: float, zoom: int) -> tuple[int, int]:
    lat_rad = math.radians(lat)
    n = 2.0 ** zoom
    xtile = int((lon + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return xtile, ytile


def _tile_bounds(x: int, y: int, zoom: int) -> tuple[float, float, float, float]:
    n = 2.0 ** zoom
    lon_w = x / n * 360.0 - 180.0
    lon_e = (x + 1) / n * 360.0 - 180.0
    lat_n = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    lat_s = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return lon_w, lat_s, lon_e, lat_n


def _fetch_terrarium_dem(bbox: list[float], out_tif: Path, zoom: int = 12) -> Optional[Path]:
    """Fallback DEM fetcher from AWS Open Data Mapzen Terrarium PNG tiles."""
    import io
    from PIL import Image
    import rasterio
    from rasterio.transform import from_bounds

    min_lon, min_lat, max_lon, max_lat = bbox
    x0, y0 = _lonlat_to_tile(min_lon - 0.01, max_lat + 0.01, zoom)
    x1, y1 = _lonlat_to_tile(max_lon + 0.01, min_lat - 0.01, zoom)
    nx = x1 - x0 + 1
    ny = y1 - y0 + 1
    if nx * ny > 80:
        zoom = 11
        x0, y0 = _lonlat_to_tile(min_lon - 0.01, max_lat + 0.01, zoom)
        x1, y1 = _lonlat_to_tile(max_lon + 0.01, min_lat - 0.01, zoom)
        nx, ny = x1 - x0 + 1, y1 - y0 + 1

    print(f"[Fetch] Trying Terrarium DEM fallback (z={zoom}, {nx}x{ny} tiles)...")
    mosaic = np.zeros((ny * 256, nx * 256), dtype=np.float32)
    ok_count = 0
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{tx}/{ty}.png"
            try:
                r = requests.get(url, timeout=12)
                if r.status_code != 200:
                    continue
                rgb = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGB"), dtype=np.float32)
                elev = (rgb[:, :, 0] * 256.0 + rgb[:, :, 1] + rgb[:, :, 2] / 256.0) - 32768.0
                row0 = (ty - y0) * 256
                col0 = (tx - x0) * 256
                mosaic[row0 : row0 + 256, col0 : col0 + 256] = elev
                ok_count += 1
            except Exception:
                return None

    if ok_count < nx * ny:
        return None
    w0, _, _, n0 = _tile_bounds(x0, y0, zoom)
    _, s1, e1, _ = _tile_bounds(x1, y1, zoom)
    transform = from_bounds(w0, s1, e1, n0, mosaic.shape[1], mosaic.shape[0])
    out_tif.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        out_tif,
        "w",
        driver="GTiff",
        height=mosaic.shape[0],
        width=mosaic.shape[1],
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        transform=transform,
        compress="deflate",
    ) as dst:
        dst.write(mosaic, 1)
    print(f"[Fetch] Saved Terrarium DEM: {out_tif.name}")
    return out_tif


def fetch_worldcover(bbox: list[float], profile_name: str, skip_download: bool = False) -> Optional[Path]:
    out = DATA_RAW_DIR / f"worldcover_wuhan_{profile_name}.tif"
    if out.exists() and out.stat().st_size > 4096:
        print(f"[Fetch] Cache hit (WorldCover): {out.name}")
        return out
    full_cache = DATA_RAW_DIR / "worldcover_wuhan_full.tif"
    if full_cache.exists() and full_cache.stat().st_size > 4096:
        print(f"[Fetch] Reusing full WorldCover cache: {full_cache.name}")
        return full_cache
    local_full = DATA_RAW_DIR / "worldcover_N30E114.tif"
    if local_full.exists() and local_full.stat().st_size > 1_000_000:
        return fetch_cog_window(str(local_full), bbox, out, pad_deg=0.015, label="ESA WorldCover 10m (local tile)")
    if skip_download:
        return None
    return fetch_cog_window(WORLDCOVER_COG_URL, bbox, out, pad_deg=0.015, label="ESA WorldCover 10m")


def fetch_sentinel2(bbox: list[float], profile_name: str, skip_download: bool = False) -> Optional[Path]:
    out = DATA_RAW_DIR / f"sentinel2_wuhan_{profile_name}.tif"
    if out.exists() and out.stat().st_size > 4096:
        print(f"[Fetch] Cache hit (Sentinel-2): {out.name}")
        return out
    full_cache = DATA_RAW_DIR / "sentinel2_wuhan_full.tif"
    if full_cache.exists() and full_cache.stat().st_size > 4096:
        print(f"[Fetch] Reusing full Sentinel-2 cache: {full_cache.name}")
        return full_cache
    if skip_download:
        return None
    try:
        print("[Fetch] Searching AWS Earth Search for clear Sentinel-2 L2A scene over Wuhan...")
        payload = {
            "collections": ["sentinel-2-l2a"],
            "bbox": bbox,
            "datetime": "2024-03-01T00:00:00Z/2026-10-31T23:59:59Z",
            "limit": 12,
            "query": {"eo:cloud_cover": {"lt": 12}},
        }
        r = requests.post(EARTH_SEARCH_URL, json=payload, timeout=20)
        if r.status_code != 200:
            print(f"  Earth Search HTTP {r.status_code}")
            return None
        feats = r.json().get("features", [])
        # Prefer spring/summer scenes with lowest cloud cover covering full bbox
        feats.sort(key=lambda f: f.get("properties", {}).get("eo:cloud_cover", 99))
        for feat in feats:
            assets = feat.get("assets", {})
            visual = assets.get("visual") or assets.get("TCI")
            if not visual or not visual.get("href"):
                continue
            href = visual["href"]
            vsi = f"/vsicurl/{href}" if href.startswith("http") else href
            res = fetch_cog_window(vsi, bbox, out, pad_deg=0.01, label="Sentinel-2 L2A Visual")
            if res:
                return res
    except Exception as exc:
        print(f"[Fetch] Sentinel-2 fetch failed (graceful fallback active): {exc}")
    return None


def fetch_chm(bbox: list[float], profile_name: str, skip_download: bool = False) -> Optional[Path]:
    """Fetch Meta/WRI CHMv2 canopy height over Wuhan (N30 E114 quadkey 132120030)."""
    out = DATA_RAW_DIR / f"chm_wuhan_{profile_name}.tif"
    if out.exists() and out.stat().st_size > 4096:
        print(f"[Fetch] Cache hit (CHMv2): {out.name}")
        return out
    full_cache = DATA_RAW_DIR / "chm_wuhan_full.tif"
    if full_cache.exists() and full_cache.stat().st_size > 4096:
        print(f"[Fetch] Reusing full CHMv2 cache: {full_cache.name}")
        return full_cache
    if skip_download:
        return None

    # Compute level-9 Bing quadkey for Wuhan center (114.30, 30.55)
    tx, ty = _lonlat_to_tile(114.30, 30.55, 9)
    qk = []
    for i in range(9, 0, -1):
        digit = 0
        mask = 1 << (i - 1)
        if (tx & mask) != 0:
            digit += 1
        if (ty & mask) != 0:
            digit += 2
        qk.append(str(digit))
    quadkey = "".join(qk)
    vsi = (
        f"/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/"
        f"forests/v1/alsgedi_global_v6_float/chm/{quadkey}.tif"
    )
    return fetch_cog_window(vsi, bbox, out, pad_deg=0.01, label=f"Meta/WRI CHMv2 ({quadkey})")


def _parse_height_m(tags: dict[str, str]) -> Optional[float]:
    raw = tags.get("height") or tags.get("building:height")
    if raw:
        s = raw.strip().lower().replace("meters", "").replace("meter", "").replace("m", "").strip()
        try:
            v = float(s.split()[0].replace(",", "."))
            if 2.0 <= v <= 650.0:
                return v
        except Exception:
            pass
    lv = tags.get("building:levels") or tags.get("levels")
    if lv:
        try:
            n = float(lv.strip().split(";")[0].split()[0])
            if 1.0 <= n <= 150.0:
                return n * 3.3 + 1.5
        except Exception:
            pass
    return None


def extract_osm_layers(
    bbox: list[float], profile_name: str, skip_download: bool = False
) -> dict[str, list[dict[str, Any]]]:
    """Download Hubei OSM PBF (if needed) and extract Wuhan BBox vector layers via pyosmium."""
    cache_dir = DATA_CACHE_DIR / profile_name
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / "osm_layers.json"
    if cache_file.exists() and cache_file.stat().st_size > 10_000:
        print(f"[OSM] Loading cached Wuhan OSM layers from {cache_file}")
        with open(cache_file, "r", encoding="utf-8") as f:
            return json.load(f)

    pbf_path = DATA_RAW_DIR / "hubei-latest.osm.pbf"
    if not pbf_path.exists():
        if skip_download:
            raise FileNotFoundError(f"OSM PBF missing and --skip-download set: {pbf_path}")
        ok = download_file_resumable(GEOFABRIK_URLS, pbf_path, timeout=45, desc="Geofabrik Hubei OSM")
        if not ok:
            raise RuntimeError(
                "Failed to download Geofabrik Hubei OSM PBF. Check network connectivity or place "
                f"hubei-latest.osm.pbf at {pbf_path}"
            )

    import osmium

    min_lon, min_lat, max_lon, max_lat = bbox
    clip_box = box(min_lon, min_lat, max_lon, max_lat)
    pad_box = box(min_lon - 0.015, min_lat - 0.015, max_lon + 0.015, max_lat + 0.015)
    wkbfab = osmium.geom.WKBFactory()

    layers: dict[str, list[dict[str, Any]]] = {
        "buildings": [],
        "water": [],
        "waterways": [],
        "roads": [],
        "landuse": [],
        "pois": [],
    }

    class WuhanOSMHandler(osmium.SimpleHandler):
        def node(self, n) -> None:
            if not n.location.valid():
                return
            lon, lat = n.location.lon, n.location.lat
            if not (min_lon <= lon <= max_lon and min_lat <= lat <= max_lat):
                return
            tags = {t.k: t.v for t in n.tags}
            if not tags:
                return
            if (
                tags.get("natural") == "peak"
                or "tourism" in tags
                or "historic" in tags
                or tags.get("man_made") in {"tower", "lighthouse", "observatory"}
                or tags.get("amenity") in {"place_of_worship", "theatre", "university"}
            ):
                if "name" in tags:
                    layers["pois"].append(
                        {
                            "id": f"n{n.id}",
                            "lon": round(lon, 6),
                            "lat": round(lat, 6),
                            "tags": {
                                k: tags[k]
                                for k in (
                                    "name",
                                    "name:en",
                                    "natural",
                                    "ele",
                                    "tourism",
                                    "historic",
                                    "man_made",
                                    "amenity",
                                    "wikidata",
                                )
                                if k in tags
                            },
                        }
                    )

        def way(self, w) -> None:
            tags = {t.k: t.v for t in w.tags}
            if not tags:
                return
            is_road = "highway" in tags
            is_waterway = tags.get("waterway") in {"river", "canal", "stream"}
            if not is_road and not is_waterway:
                return
            try:
                wkb = wkbfab.create_linestring(w)
                geom = shapely_wkb.loads(wkb, hex=True)
            except Exception:
                return
            if not geom.intersects(clip_box):
                return
            clipped = geom.intersection(clip_box)
            if clipped.is_empty:
                return

            keep = {}
            if is_road:
                hw = tags.get("highway", "")
                if hw in {
                    "motorway",
                    "motorway_link",
                    "trunk",
                    "trunk_link",
                    "primary",
                    "primary_link",
                    "secondary",
                    "secondary_link",
                    "tertiary",
                    "tertiary_link",
                    "residential",
                    "unclassified",
                    "living_street",
                    "pedestrian",
                    "service",
                    "cycleway",
                    "footway",
                    "path",
                }:
                    keep = {
                        k: tags[k]
                        for k in ("highway", "name", "bridge", "tunnel", "lanes", "layer", "width", "surface")
                        if k in tags
                    }
                    layers["roads"].append(
                        {"id": f"w{w.id}", "geometry": mapping(clipped), "tags": keep}
                    )
            elif is_waterway:
                keep = {k: tags[k] for k in ("waterway", "name", "width") if k in tags}
                layers["waterways"].append(
                    {"id": f"w{w.id}", "geometry": mapping(clipped), "tags": keep}
                )

        def area(self, a) -> None:
            tags = {t.k: t.v for t in a.tags}
            if not tags:
                return
            is_building = "building" in tags or "building:part" in tags
            is_water = (
                tags.get("natural") == "water"
                or tags.get("waterway") == "riverbank"
                or "water" in tags
                or tags.get("landuse") in {"reservoir", "basin"}
            )
            is_landuse = (
                tags.get("natural") in {"wood", "scrub", "grassland", "wetland", "beach", "sand", "heath"}
                or tags.get("landuse")
                in {
                    "forest",
                    "grass",
                    "meadow",
                    "park",
                    "recreation_ground",
                    "residential",
                    "commercial",
                    "industrial",
                    "retail",
                    "education",
                    "village_green",
                    "cemetery",
                }
                or tags.get("leisure")
                in {"park", "garden", "pitch", "track", "stadium", "sports_centre", "nature_reserve", "playground"}
                or tags.get("amenity") in {"university", "college", "school", "place_of_worship", "hospital"}
                or tags.get("place") == "square"
            )
            if not (is_building or is_water or is_landuse):
                return

            try:
                wkb = wkbfab.create_multipolygon(a)
                geom = shapely_wkb.loads(wkb, hex=True)
            except Exception:
                return
            if not geom.intersects(pad_box):
                return
            if not geom.is_valid:
                geom = make_valid(geom)
            clipped = geom.intersection(clip_box)
            if clipped.is_empty:
                return

            if is_building:
                h = _parse_height_m(tags)
                keep = {
                    k: tags[k]
                    for k in (
                        "name",
                        "building",
                        "building:part",
                        "building:levels",
                        "height",
                        "min_height",
                        "historic",
                        "tourism",
                        "amenity",
                        "roof:shape",
                        "roof:colour",
                        "roof:material",
                        "wikidata",
                    )
                    if k in tags
                }
                if h is not None:
                    keep["_height_m"] = round(h, 2)
                layers["buildings"].append(
                    {"id": f"a{a.id}", "geometry": mapping(clipped), "tags": keep}
                )
            elif is_water:
                keep = {
                    k: tags[k] for k in ("name", "natural", "water", "waterway", "landuse") if k in tags
                }
                layers["water"].append(
                    {"id": f"a{a.id}", "geometry": mapping(clipped), "tags": keep}
                )
            elif is_landuse:
                keep = {
                    k: tags[k]
                    for k in ("name", "natural", "landuse", "leisure", "amenity", "sport", "place")
                    if k in tags
                }
                layers["landuse"].append(
                    {"id": f"a{a.id}", "geometry": mapping(clipped), "tags": keep}
                )

    print(f"[OSM] Streaming {pbf_path.name} into Wuhan BBox {bbox}...")
    t0 = time.time()
    handler = WuhanOSMHandler()
    handler.apply_file(str(pbf_path), locations=True, idx="flex_mem")
    dt = time.time() - t0
    print(
        f"[OSM] Extracted in {dt:.1f}s: "
        f"buildings={len(layers['buildings'])}, water={len(layers['water'])}, "
        f"roads={len(layers['roads'])}, landuse={len(layers['landuse'])}, pois={len(layers['pois'])}"
    )

    tmp = cache_file.with_suffix(".json.part")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(layers, f, ensure_ascii=False)
    tmp.rename(cache_file)
    return layers


def fetch_all_sources(
    cfg: dict[str, Any], profile_name: str, skip_download: bool = False
) -> dict[str, Any]:
    bbox = cfg["city"]["profiles"][profile_name]["bbox"]
    ext = discover_external_sources()
    osm_layers = extract_osm_layers(bbox, profile_name, skip_download=skip_download)
    dem_tif = fetch_cop_dem(bbox, profile_name, skip_download=skip_download)
    wc_tif = fetch_worldcover(bbox, profile_name, skip_download=skip_download)
    s2_tif = fetch_sentinel2(bbox, profile_name, skip_download=skip_download)
    chm_tif = fetch_chm(bbox, profile_name, skip_download=skip_download)
    return {
        "bbox": bbox,
        "external": ext,
        "osm": osm_layers,
        "dem_tif": dem_tif,
        "worldcover_tif": wc_tif,
        "sentinel2_tif": s2_tif,
        "chm_tif": chm_tif,
    }
