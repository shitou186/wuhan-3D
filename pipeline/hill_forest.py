"""Deterministic woodland infill for the two riverfront ridges."""
import base64
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt, map_coordinates

# Centreline samples in the same local metres as the rendered DEM.
# x, z and half-width follow the bends of the ridges, not the city blocks.
RIDGES = {
    "sheshan": [(-1120, 125, 42), (-820, 188, 130), (-300, 315, 173),
                (160, 412, 186), (750, 565, 170), (1180, 660, 52)],
    "guishan": [(-3860, -784, 68), (-3400, -795, 158), (-2850, -840, 176),
                (-2370, -937, 153), (-2050, -1000, 48)],
}


def fill_ridges(chunk: dict, data_dir: Path, heroes: list[dict], buildings_by_tile: dict) -> None:
    """Append inexpensive canopy instances only on unoccupied green slopes."""
    x0, z0, x1, z1 = chunk["bounds"]
    if not chunk.get("texture"):
        return
    lines = [line for line in RIDGES.values() if line[0][0] < x1 and line[-1][0] > x0
             and min(z - r for _, z, r in line) < z1 and max(z + r for _, z, r in line) > z0]
    if not lines:
        return

    with Image.open(data_dir / chunk["texture"]) as image:
        rgb = np.asarray(image.convert("RGB"), dtype=np.int16)
    green = rgb[:, :, 1]
    mask = Image.fromarray(((green - np.maximum(rgb[:, :, 0], rgb[:, :, 2]) > 13)
                            & (green < 138)).astype(np.uint8) * 255)
    scale = mask.width / (x1 - x0)
    roads = data_dir / "road_masks.json"
    if roads.exists():
        key = f"{chunk['cx']}_{chunk['cz']}"
        layer = json.loads(roads.read_text(encoding="utf-8")).get(key)
        if layer:
            with Image.open(io.BytesIO(base64.b64decode(layer))) as road:
                mask.paste(0, (0, 0, *mask.size), road.resize(mask.size, Image.Resampling.NEAREST))
    draw = ImageDraw.Draw(mask)
    # A footprint can straddle a tile edge while its centroid is in a neighbour.
    for cx in range(chunk["cx"] - 1, chunk["cx"] + 2):
        for cz in range(chunk["cz"] - 1, chunk["cz"] + 2):
            for building in buildings_by_tile.get((cx, cz), []):
                draw.polygon([((x-x0)*scale, (z-z0)*scale) for x, z in building["ring"]], fill=0)
    for hero in heroes:
        if hero["category"] == "hero_bridge":
            continue
        for obj in [hero, *hero.get("sub_elements_enu", {}).values()]:
            x, z = obj["x"] - x0, obj["z"] - z0
            r = min(65, obj.get("exclude_radius_m", 27))
            draw.ellipse(((x-r)*scale, (z-r)*scale, (x+r)*scale, (z+r)*scale), fill=0)

    # Reserve space around paths and existing trunks, including the historic axis.
    trees = chunk["trees"]
    if "forestStart" in chunk:
        del trees[chunk.pop("forestStart") * 7:]
    for x, z in zip(trees[::7], trees[2::7]):
        draw.ellipse(((x-3)*scale, (z-3)*scale, (x+3)*scale, (z+3)*scale), fill=0)
    space = distance_transform_edt(np.asarray(mask)) / scale
    rng = np.random.default_rng([217, int(x0) & 65535, int(z0) & 65535])
    # Staggered rows with jitter. Leave the same half-spacing at every tile edge.
    step = 9.0
    z, x = np.mgrid[0:int((z1-z0)/step), 0:int((x1-x0)/step)]
    x = (x.ravel() + 0.5 + (z.ravel() % 2 - 0.5) * 0.38 + rng.uniform(-0.24, 0.24, x.size)) * step
    z = (z.ravel() + rng.uniform(0.23, 0.77, z.size)) * step
    n = chunk["grid_n"]
    uv = [z * (n-1)/(z1-z0), x * (n-1)/(x1-x0)]
    elevation = map_coordinates(np.asarray(chunk["elev"], float).reshape(n, n), uv, order=1)
    water = map_coordinates(np.asarray(chunk["wmask"], float).reshape(n, n), uv, order=1)
    clearance = space[(z*scale).astype(int), (x*scale).astype(int)]
    eligible = (clearance > 2.3) & (elevation > 34) & (water == 0)
    start = len(trees) // 7
    for line in lines:
        east, south, width = np.transpose(line)
        center = np.interp(x+x0, east, south)
        edge = np.abs(z+z0-center) / np.interp(x+x0, east, width)
        density = np.clip((1.06-edge)*4, 0, 1) * np.clip((elevation-33)/10, 0.22, 1)
        inside = eligible & (x+x0 >= east[0]) & (x+x0 <= east[-1])
        for i in np.flatnonzero(inside & (rng.random(x.size) < density)):
            h = rng.uniform(11, 18) + 1.7*np.sin(x[i]/35 + z[i]/51)
            radius = min(rng.uniform(5.6, 7.7), clearance[i] + 1.9)
            trees.extend([round(float(x[i]), 1), round(float(elevation[i]), 1),
                          round(float(z[i]), 1), round(float(h), 1), round(float(radius), 1),
                          0, int(rng.integers(256))])
    if len(trees) > start * 7:
        chunk["forestStart"] = start
