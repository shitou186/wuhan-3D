import * as THREE from 'three';
import { pitchedRoof } from './PitchedRoof';
import { ChunkData } from '../types/wuhan';
import { FACADE_COUNT, MaterialLibrary } from './MaterialLibrary';

/**
 * High-performance batched Building Mesh Builder for 1km Wuhan chunks.
 * Produces merged BufferGeometries per material with:
 *  - Anti-floating stone foundation plinths plunging below hillside ground
 *  - World-scale UVs (~3.2m floor rhythm)
 *  - Baked vertical ground-contact AO + per-building color temperature variation
 *  - Differentiated roofs: parapet rims + mechanical penthouses, supertall crowns,
 *    and pitched/hip roofs for Hankou/Wuchang/Campus/Lakeside zones.
 */

interface GeoBucket {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

function newBucket(): GeoBucket {
  return { pos: [], norm: [], uv: [], col: [], idx: [] };
}

function bucketToGeometry(b: GeoBucket): THREE.BufferGeometry | null {
  if (b.idx.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  return g;
}

function pushQuad(
  b: GeoBucket,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number,
  nx: number, ny: number, nz: number,
  u0: number, v0: number, u1: number, v1: number,
  cBot: [number, number, number],
  cTop: [number, number, number]
): void {
  const base = b.pos.length / 3;
  b.pos.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
  b.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  b.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  b.col.push(
    cBot[0], cBot[1], cBot[2],
    cBot[0], cBot[1], cBot[2],
    cTop[0], cTop[1], cTop[2],
    cTop[0], cTop[1], cTop[2]
  );
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function pushTri(
  b: GeoBucket,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  u0: number, v0: number, u1: number, v1: number, u2: number, v2: number,
  c0: [number, number, number],
  c1: [number, number, number],
  c2: [number, number, number]
): void {
  const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
  const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;

  const base = b.pos.length / 3;
  b.pos.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  b.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  b.uv.push(u0, v0, u1, v1, u2, v2);
  b.col.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
  b.idx.push(base, base + 1, base + 2);
}

/** Ensure polygon ring is counter-clockwise in (x, z) so outward normals point cleanly outside. */
function ensureCCW(ring: number[]): [number, number][] {
  const n = ring.length >> 1;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    pts.push([ring[i * 2], ring[i * 2 + 1]]);
  }
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    area2 += x0 * z1 - x1 * z0;
  }
  // In Three.js X-right, Z-south, positive signed area in (x, z) is clockwise when viewed from +Y.
  // For outward normal (dz, 0, -dx) to point outward from polygon, we want signed area < 0 (CCW from +Y).
  if (area2 > 0) pts.reverse();
  return pts;
}

function pushBoxToBucket(
  b: GeoBucket,
  cx: number, y0: number, cz: number,
  w: number, h: number, d: number,
  cBot: [number, number, number],
  cTop: [number, number, number]
): void {
  const hw = w * 0.5, hd = d * 0.5, y1 = y0 + h;
  // 4 walls
  pushQuad(b, cx - hw, y0, cz + hd, cx + hw, y0, cz + hd, cx + hw, y1, cz + hd, cx - hw, y1, cz + hd, 0, 0, 1, 0, 0, 1, 1, cBot, cTop);
  pushQuad(b, cx + hw, y0, cz - hd, cx - hw, y0, cz - hd, cx - hw, y1, cz - hd, cx + hw, y1, cz - hd, 0, 0, -1, 0, 0, 1, 1, cBot, cTop);
  pushQuad(b, cx + hw, y0, cz + hd, cx + hw, y0, cz - hd, cx + hw, y1, cz - hd, cx + hw, y1, cz + hd, 1, 0, 0, 0, 0, 1, 1, cBot, cTop);
  pushQuad(b, cx - hw, y0, cz - hd, cx - hw, y0, cz + hd, cx - hw, y1, cz + hd, cx - hw, y1, cz - hd, -1, 0, 0, 0, 0, 1, 1, cBot, cTop);
  // Roof cap
  pushQuad(b, cx - hw, y1, cz + hd, cx + hw, y1, cz + hd, cx + hw, y1, cz - hd, cx - hw, y1, cz - hd, 0, 1, 0, 0, 0, 1, 1, cTop, cTop);
}

export function buildChunkBuildings(
  chunk: ChunkData,
  mats: MaterialLibrary,
  detailLevel: 'lod0' | 'lod1',
  excludeCircle?: [number, number, number]
): THREE.Group {
  const group = new THREE.Group();
  const [x0, z0] = chunk.bounds;
  const exX = excludeCircle?.[0] ?? 0;
  const exZ = excludeCircle?.[1] ?? 0;
  const exR2 = excludeCircle ? excludeCircle[2] * excludeCircle[2] : -1;

  // LOD1 Fast Path: merge ALL distant buildings in this chunk into ONE SINGLE Draw Call
  // preserving per-building glass/brick/residential vertex tint + warm nighttime window glow!
  if (detailLevel === 'lod1') {
    const lod1Bucket = newBucket();
    const matTints: [number, number, number][] = [
      [0.62, 0.78, 0.94], // glass blue
      [0.78, 0.84, 0.90], // glass silver
      [0.92, 0.94, 0.96], // modern office
      [0.96, 0.92, 0.86], // residential warm
      [0.90, 0.93, 0.96], // residential cool
      [0.86, 0.56, 0.46], // hankou red brick
      [0.92, 0.88, 0.80], // hankou stone
      [0.84, 0.83, 0.80], // wuchang grey
      [0.88, 0.86, 0.78], // campus heritage
      [0.86, 0.76, 0.60], // scenic pavilion
    ];
    for (let bi = 0; bi < chunk.buildings.length; bi++) {
      const rec = chunk.buildings[bi];
      const [cxRel, czRel, baseY, plinthY, height, , matIdxRaw, roofStyle, colorSeed, litSeed, flatRing] = rec;
      if (flatRing.length < 6 || height < 11.0) continue;
      if (exR2 > 0) {
        const dxE = x0 + cxRel - exX;
        const dzE = z0 + czRel - exZ;
        if (dxE * dxE + dzE * dzE < exR2) continue;
      }
      const pts = ensureCCW(flatRing);
      const n = pts.length;
      const tint = matTints[Math.max(0, Math.min(FACADE_COUNT - 1, matIdxRaw))];
      const vShift = (((colorSeed >> 4) & 15) / 15 - 0.5) * 0.1;
      const cBot: [number, number, number] = [tint[0] * (0.74 + vShift), tint[1] * (0.74 + vShift), tint[2] * (0.76 + vShift)];
      const cTop: [number, number, number] = [tint[0] * (1.0 + vShift), tint[1] * (1.0 + vShift), tint[2] * (1.0 + vShift)];
      const topY = baseY + height;
      const botY = Math.min(baseY, plinthY);
      let uAcc = (litSeed / 255) * 0.8;
      for (let i = 0; i < n; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % n];
        const dx = bx - ax, dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen === 0) continue;
        const uNext = uAcc + segLen / 28.0;
        pushQuad(lod1Bucket, ax, botY, az, bx, botY, bz, bx, topY, bz, ax, topY, az, -dz / segLen, 0, dx / segLen, uAcc, 0, uNext, height / 36.0, cBot, cTop);
        uAcc = uNext;
      }
      const contour = pts.map(([px, pz]) => new THREE.Vector2(px, pz));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const rCol: [number, number, number] =
        roofStyle === 3 ? [0.76, 0.42, 0.34] : roofStyle === 4 ? [0.24, 0.56, 0.46] : [0.76 * tint[0], 0.78 * tint[1], 0.80 * tint[2]];
      const baseV = lod1Bucket.pos.length / 3;
      for (let i = 0; i < n; i++) {
        lod1Bucket.pos.push(pts[i][0], topY, pts[i][1]);
        lod1Bucket.norm.push(0, 1, 0);
        lod1Bucket.uv.push(0.02, 0.02);
        lod1Bucket.col.push(rCol[0], rCol[1], rCol[2]);
      }
      for (let t = 0; t < tris.length; t++) {
        const [a, bIdx, cIdx] = tris[t];
        lod1Bucket.idx.push(baseV + a, baseV + cIdx, baseV + bIdx);
      }
    }
    const geo = bucketToGeometry(lod1Bucket);
    if (geo) {
      const m = new THREE.Mesh(geo, mats.facades[2]);
      m.castShadow = false;
      m.receiveShadow = true;
      group.add(m);
    }
    group.position.set(x0, 0, z0);
    return group;
  }

  const wallBuckets: GeoBucket[] = Array.from({ length: FACADE_COUNT }, newBucket);
  const plinthBucket = newBucket();
  const flatRoofBucket = newBucket();
  const greyTileBucket = newBucket();
  const redTileBucket = newBucket();
  const greenTileBucket = newBucket();
  const crownBucket = newBucket();
  const beaconPositions: [number, number, number][] = [];

  for (let bi = 0; bi < chunk.buildings.length; bi++) {
    const rec = chunk.buildings[bi];
    const [cxRel, czRel, baseY, plinthY, height, tier, matIdxRaw, roofStyle, colorSeed, litSeed, flatRing] = rec;
    if (flatRing.length < 6) continue;
    if (exR2 > 0) {
      const dxE = x0 + cxRel - exX;
      const dzE = z0 + czRel - exZ;
      if (dxE * dxE + dzE * dzE < exR2) continue;
    }

    const pts = ensureCCW(flatRing);
    const n = pts.length;
    const matIdx = Math.max(0, Math.min(FACADE_COUNT - 1, matIdxRaw));
    const wb = wallBuckets[matIdx];

    // Subtle per-building color temperature & brightness variation (±6%) + ground-contact AO
    const hShift = ((colorSeed & 15) / 15 - 0.5) * 0.11;
    const vShift = (((colorSeed >> 4) & 15) / 15 - 0.5) * 0.12;
    const rTint = THREE.MathUtils.clamp(1.0 + vShift + hShift * 0.5, 0.84, 1.12);
    const gTint = THREE.MathUtils.clamp(1.0 + vShift, 0.84, 1.12);
    const bTint = THREE.MathUtils.clamp(1.0 + vShift - hShift * 0.6, 0.84, 1.12);

    // Contact AO darkened at base_y, bright & clean at roof
    const cWallBot: [number, number, number] = [rTint * 0.72, gTint * 0.73, bTint * 0.75];
    const cWallTop: [number, number, number] = [rTint * 1.03, gTint * 1.03, bTint * 1.03];
    const cPlinthBot: [number, number, number] = [0.66, 0.65, 0.63];
    const cPlinthTop: [number, number, number] = [0.92, 0.91, 0.89];

    const topY = baseY + height;
    const uScale = 1 / 28.0; // ~28m per texture repeat width
    const vScale = 1 / 36.0; // ~36m (~11 floors) per texture repeat height
    const uOff = (litSeed / 255) * 0.85;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let uAccum = uOff;

    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % n];
      if (ax < minX) minX = ax;
      if (ax > maxX) maxX = ax;
      if (az < minZ) minZ = az;
      if (az > maxZ) maxZ = az;

      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      if (segLen === 0) continue;

      // Outward normal for CCW ring in (x, z)
      const nx = -dz / segLen;
      const nz = dx / segLen;
      const uNext = uAccum + segLen * uScale;
      const vSpan = height * vScale;

      // 1) Main building facade wall
      pushQuad(
        wb,
        ax, baseY, az,
        bx, baseY, bz,
        bx, topY, bz,
        ax, topY, az,
        nx, 0, nz,
        uAccum, 0, uNext, vSpan,
        cWallBot, cWallTop
      );

      // 2) Anti-floating stone foundation plinth plunging down to plinthY
      const pDepth = baseY - plinthY;
      if (pDepth > 0.25) {
        pushQuad(
          plinthBucket,
          ax, plinthY, az,
          bx, plinthY, bz,
          bx, baseY + 0.08, bz,
          ax, baseY + 0.08, az,
          nx, 0, nz,
          uAccum * 1.4, 0, uNext * 1.4, pDepth * 0.14,
          cPlinthBot, cPlinthTop
        );
      }

      // 3) Parapet rim on flat-roofed buildings (LOD0)
      if (detailLevel === 'lod0' && (roofStyle === 0 || roofStyle === 1)) {
        const paraH = height > 45 ? 1.6 : 1.05;
        const cP: [number, number, number] = [rTint * 0.9, gTint * 0.91, bTint * 0.92];
        pushQuad(
          flatRoofBucket,
          ax, topY, az,
          bx, topY, bz,
          bx, topY + paraH, bz,
          ax, topY + paraH, az,
          nx, 0, nz,
          0, 0, segLen * 0.08, 0.3,
          cP, cP
        );
      }

      uAccum = uNext;
    }

    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    // 4) Roof Geometry (Triangulated flat roof OR Pitched Tile Roof)
    if (roofStyle >= 2 && detailLevel === 'lod0' && Math.min(spanX, spanZ) >= 4.5 && n <= 16) {
      const targetRoof =
        roofStyle === 3 ? redTileBucket : roofStyle === 4 ? greenTileBucket : greyTileBucket;
      const pitchH = THREE.MathUtils.clamp(Math.min(spanX, spanZ) * 0.24, 1.8, 6.2);
      const { points, faces } = pitchedRoof(pts);
      const cEave: [number, number, number] = [0.84 * rTint, 0.84 * gTint, 0.85 * bTint];
      const cRidge: [number, number, number] = [1.06 * rTint, 1.06 * gTint, 1.06 * bTint];

      // Keep small wings and recesses from rising as high as the main span.
      // Compute each shared ridge height once, relative to the nearest wall.
      const heights = points.map(([x, z], i) => {
        if (i < n) return topY;
        let rise = pitchH;
        for (let j = 0; j < n; j++) {
          const [ax, az] = pts[j], [bx, bz] = pts[(j + 1) % n];
          const dx = bx - ax, dz = bz - az;
          const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          rise = Math.min(rise, 0.55 * Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
        return topY + rise;
      });
      const shade = (i: number) => i < n ? cEave : cRidge;
      for (const [a, b, c] of faces) {
        const [ax, az] = points[a], [bx, bz] = points[b], [cx, cz] = points[c];
        pushTri(targetRoof,
          ax, heights[a], az, bx, heights[b], bz, cx, heights[c], cz,
          ax * 0.12, az * 0.12, bx * 0.12, bz * 0.12, cx * 0.12, cz * 0.12,
          shade(a), shade(b), shade(c));
      }
    } else {
      // Triangulate roof polygon cleanly via THREE.ShapeUtils (handles concave L/U/T courtyard buildings!)
      const contour = pts.map(([px, pz]) => new THREE.Vector2(px, pz));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const roofCol: [number, number, number] = [rTint * 0.88, gTint * 0.89, bTint * 0.91];
      const baseV = flatRoofBucket.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const [px, pz] = pts[i];
        flatRoofBucket.pos.push(px, topY, pz);
        flatRoofBucket.norm.push(0, 1, 0);
        flatRoofBucket.uv.push(px * 0.04, pz * 0.04);
        flatRoofBucket.col.push(roofCol[0], roofCol[1], roofCol[2]);
      }
      for (let t = 0; t < tris.length; t++) {
        const [a, bIdx, cIdx] = tris[t];
        // Winding so normal points +Y
        flatRoofBucket.idx.push(baseV + a, baseV + cIdx, baseV + bIdx);
      }

      // Rooftop mechanical penthouse / elevator core box (LOD0, buildings >= 14m)
      if (detailLevel === 'lod0' && height >= 14.0 && Math.min(spanX, spanZ) >= 9.0) {
        const mw = Math.min(spanX * 0.32, 11.0);
        const md = Math.min(spanZ * 0.32, 11.0);
        const mh = height > 65 ? 4.2 : 2.6;
        const cM: [number, number, number] = [rTint * 0.82, gTint * 0.83, bTint * 0.85];
        pushBoxToBucket(flatRoofBucket, cxRel, topY, czRel, mw, mh, md, cM, cWallTop);
      }

      // Tier-1 Supertall Architectural Setback Crown + Glowing Rim + Aviation Warning Beacon
      if (roofStyle === 1 && height >= 90.0) {
        const cw = Math.min(spanX * 0.56, 22.0);
        const cd = Math.min(spanZ * 0.56, 22.0);
        const ch = THREE.MathUtils.clamp(height * 0.065, 5.0, 14.0);
        pushBoxToBucket(crownBucket, cxRel, topY, czRel, cw, ch, cd, [0.95, 0.95, 0.98], [1.0, 1.0, 1.0]);
        if (detailLevel === 'lod0' && tier === 1) {
          beaconPositions.push([cxRel, topY + ch + 1.8, czRel]);
        }
      }
    }
  }

  const addMesh = (bucket: GeoBucket, mat: THREE.Material, castShadow = true) => {
    const geo = bucketToGeometry(bucket);
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, mat);
    const allow = castShadow && detailLevel === 'lod0';
    mesh.userData.allowShadow = allow;
    mesh.castShadow = allow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  for (let i = 0; i < FACADE_COUNT; i++) {
    addMesh(wallBuckets[i], mats.facades[i], true);
  }
  addMesh(plinthBucket, mats.stonePlinthMat, false);
  addMesh(flatRoofBucket, mats.roofFlatMat, false);
  addMesh(greyTileBucket, mats.roofGreyTileMat, false);
  addMesh(redTileBucket, mats.roofRedTileMat, false);
  addMesh(greenTileBucket, mats.roofGreenTileMat, false);
  addMesh(crownBucket, mats.crownGlowMat, false);

  // Subtle red aviation beacons on Tier-1 supertalls (single InstancedMesh per chunk)
  if (beaconPositions.length > 0) {
    const bGeo = new THREE.SphereGeometry(1.15, 6, 5);
    const inst = new THREE.InstancedMesh(bGeo, mats.aviationRedMat, beaconPositions.length);
    const dummy = new THREE.Object3D();
    beaconPositions.forEach(([bx, by, bz], idx) => {
      dummy.position.set(bx, by, bz);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  group.position.set(x0, 0, z0);
  return group;
}
