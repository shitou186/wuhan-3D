"""Geospatial utilities: WGS84 <-> Wuhan local ENU metric coordinate projection.

Coordinate convention (matches Three.js right-handed Y-up):
  +X : East  (meters from origin 114.3000° E)
  +Y : Up    (elevation meters above sea level)
  +Z : South (meters south of origin 30.5500° N; -Z is North)
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Iterable, Tuple

import numpy as np
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform as shapely_transform

CONFIG_PATH = Path(__file__).resolve().parent.parent / "config" / "wuhan.json"


def load_config(path: Path = CONFIG_PATH) -> dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


class LocalENU:
    """High-precision Transverse Mercator projection anchored at Wuhan origin."""

    def __init__(self, origin_lon: float = 114.3000, origin_lat: float = 30.5500) -> None:
        self.origin_lon = float(origin_lon)
        self.origin_lat = float(origin_lat)
        proj_str = (
            f"+proj=tmerc +lat_0={self.origin_lat} +lon_0={self.origin_lon} "
            f"+k=1.0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
        )
        self._to_tm = Transformer.from_crs("EPSG:4326", proj_str, always_xy=True)
        self._to_wgs = Transformer.from_crs(proj_str, "EPSG:4326", always_xy=True)

        # Precompute exact local meters-per-degree linear factors for fast frontend sync
        e1, _ = self._to_tm.transform(self.origin_lon + 0.01, self.origin_lat)
        _, n1 = self._to_tm.transform(self.origin_lon, self.origin_lat + 0.01)
        self.meters_per_deg_lon = float(e1 / 0.01)
        self.meters_per_deg_lat = float(n1 / 0.01)

    def lonlat_to_xz(
        self, lon: float | np.ndarray, lat: float | np.ndarray
    ) -> Tuple[Any, Any]:
        easting, northing = self._to_tm.transform(lon, lat)
        return easting, -northing

    def xz_to_lonlat(
        self, x: float | np.ndarray, z: float | np.ndarray
    ) -> Tuple[Any, Any]:
        return self._to_wgs.transform(x, -z)

    def geom_to_xz(self, geom):
        """Transform a Shapely geometry from WGS84 (lon, lat) to local (x, z)."""
        def _fn(x, y, z=None):
            ex, ez = self.lonlat_to_xz(x, y)
            if z is None:
                return ex, ez
            return ex, ez, z

        return shapely_transform(_fn, geom)

    def bbox_to_xz(self, bbox: Iterable[float]) -> Tuple[float, float, float, float]:
        """Convert [min_lon, min_lat, max_lon, max_lat] -> (min_x, min_z, max_x, max_z)."""
        min_lon, min_lat, max_lon, max_lat = bbox
        x0, z_south = self.lonlat_to_xz(min_lon, min_lat)
        x1, z_north = self.lonlat_to_xz(max_lon, max_lat)
        return (
            float(min(x0, x1)),
            float(min(z_south, z_north)),
            float(max(x0, x1)),
            float(max(z_south, z_north)),
        )


def chunk_index(x: float, z: float, chunk_size: float = 1000.0) -> Tuple[int, int]:
    return int(math.floor(x / chunk_size)), int(math.floor(z / chunk_size))


def chunk_bounds(
    cx: int, cz: int, chunk_size: float = 1000.0
) -> Tuple[float, float, float, float]:
    return (
        cx * chunk_size,
        cz * chunk_size,
        (cx + 1) * chunk_size,
        (cz + 1) * chunk_size,
    )


def enum_chunks_for_bbox(
    min_x: float, min_z: float, max_x: float, max_z: float, chunk_size: float = 1000.0
) -> list[Tuple[int, int]]:
    cx0 = int(math.floor(min_x / chunk_size))
    cx1 = int(math.floor((max_x - 1e-6) / chunk_size))
    cz0 = int(math.floor(min_z / chunk_size))
    cz1 = int(math.floor((max_z - 1e-6) / chunk_size))
    out: list[Tuple[int, int]] = []
    for cz in range(cz0, cz1 + 1):
        for cx in range(cx0, cx1 + 1):
            out.append((cx, cz))
    return out
