import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GlobalDemData, Map2DData, WuhanManifest } from '../types/wuhan';
import { sampleDemBilinear, type IndustrialAnchorPoint, type SearchlightAnchor } from './IndustrialInfraSystem';
import { SurfaceWeather } from './SurfaceWeather';
import type { IndustrialEffectsSystem } from './IndustrialEffectsSystem';

type Point = [number, number];
type Span = {
  x: number;
  z: number;
  y: number;
  yaw: number;
  length: number;
  slope: number;
  base: number;
  endY: number;
  endBase: number;
  shore: boolean;
  tower: number;
  quay: number;
};
const steel = 0x48525d,
  rim = 0x879198,
  iron = 0x292e34,
  concrete = 0x6b6c70,
  rust = 0x765043;
const Y = new T.Vector3(0, 1, 0);

// Pre-merge each repeating assembly once. Vertex colours preserve individual
// structural finishes without introducing a material group per girder.
class Assembly {
  private parts: T.BufferGeometry[] = [];
  add(g: T.BufferGeometry, x: number, y: number, z: number, c: number) {
    g.translate(x, y, z);
    const color = new T.Color(c);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    this.parts.push(g);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c = steel) {
    this.add(new T.BoxGeometry(w, h, d), x, y, z, c);
  }
  rod(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    w: number,
    c = steel,
    round = false,
  ) {
    const v = new T.Vector3(dx, dy, dz);
    const shape = round
      ? new T.CylinderGeometry(w / 2, w / 2, v.length(), 10)
      : new T.BoxGeometry(w, v.length(), w);
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(Y, v.normalize()));
    this.add(shape, x + dx / 2, y + dy / 2, z + dz / 2, c);
  }
  finish() {
    const geo = mergeGeometries(this.parts)!;
    for (const g of this.parts) g.dispose();
    return geo;
  }
}

function spanGeometry(close: boolean) {
  const m = new Assembly();
  m.box(50, 0, 0, 100, 1.1, 10, iron);
  for (const s of [-1, 1]) {
    m.box(50, 8, s * 4.6, 100, 0.8, 0.8, rim);
    m.rod(0, 3.4, s * 2, 100, 0, 0, 3.4, s > 0 ? rust : steel, close);
    for (let i = 0; i < 10; i++) {
      m.rod(i * 10, 0, s * 4.6, 10, 8, 0, 0.62);
      if (!close) continue;
      m.rod(i * 10, 8, s * 4.6, 10, -8, 0, 0.5);
      m.rod(i * 10, 8, s * 4.6, 10, 0, -s * 9.2, 0.38);
      m.box(i * 10, 4, s * 4.6, 0.6, 8, 0.6);
      m.rod(i * 10, 3.4, s * 2, 0.62, 0, 0, 3.94, iron, true);
      m.box(i * 10, 9, s * 4.6, 0.13, 1.8, 0.13, rim);
    }
    if (close) m.box(50, 9.8, s * 4.6, 100, 0.15, 0.15, steel);
  }
  return m.finish();
}

function portalGeometry() {
  const m = new Assembly();
  for (const s of [-1, 1]) {
    m.box(0, 19, s * 9, 4, 38, 4, concrete);
    m.box(0, 6, s * 9, 4.6, 9, 4.6, 0xd5a51c);
    m.rod(0, 23, s * 9, 0, 14, -s * 7, 2.3);
    m.box(0, 36, s * 9, 6, 3, 6, iron);
  }
  m.box(0, 39, 0, 7, 2, 24);
  m.box(0, 44, 0, 10, 9, 12, iron);
  m.box(0, 49, 0, 11, 1, 13, rim);
  return m.finish();
}

// A compressor station sits on top of a portal, keeping a clear lane below it.
function stationGeometry(close = true) {
  const m = new Assembly();
  m.box(0, 10, 0, 33, 20, 29, iron);
  m.box(0, 35, 0, 24, 45, 21);
  for (const s of [-1, 1]) {
    m.box(s * 12, 35, 0, 3.6, 45, 24, iron);
    m.rod(s * 16, 12, 0, -s * 5, 21, 0, 4, concrete);
    if (close)
      for (const b of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
          const x = s * (2 + j * 3.2);
          m.rod(x, 2, b * 14, 0, 49, 0, 2.45, j === 0 ? rust : rim, true);
          for (let h = 9; h < 52; h += 13) m.rod(x, h, b * 14, 0, 0.8, 0, 2.92, iron, true);
        }
        for (let j = -2; j <= 2; j++) m.box(s * 13.9, 37, j * 4, 0.55, 36, 0.85, steel);
      }
    m.rod(s * 7, 55, 0, 0, 12, 0, 5, iron, true);
    m.rod(s * 7, 65, 0, 0, 1.3, 0, 5.7, rim, true);
  }
  for (const h of [1, 19, 42, 57]) {
    m.box(0, h, 0, 36, 1.5, 33, iron);
    m.box(0, h + 0.9, 0, 37, 0.35, 34, rim);
  }
  m.rod(0, 57, 0, 0, 15, 0, 0.65);
  return m.finish();
}

/** Short finger wharf with a travelling ship loader, warehouses, tanks and cargo.
 * Local +Z always points into the water. Elevations are relative to the apron. */
function quayGeometry() {
  const m = new Assembly();
  m.box(0, -8, 21, 92, 16, 92, concrete);
  m.box(0, 0, 20, 94, 0.8, 94, steel);
  for (const s of [-1, 1]) {
    m.box(s * 44, 1, 20, 1.2, 2, 94, rim);
    m.box(s * 10, 0.7, 40, 0.6, 0.6, 50, rim);
    m.box(s * 30, 9, -5, 26, 18, 37, iron);
    m.box(s * 30, 18, -5, 28, 1.2, 39, rim);
    for (let j = -2; j <= 2; j++) {
      m.box(s * 30 + j * 5, 8, 14, 4, 15, 1.4, steel);
      m.box(s * 30 + j * 5, 7, 15, 3.3, 11, 1.2, iron);
    }
    for (let i = 0; i < 3; i++) {
      m.rod(s * 30 + i * 6 - 6, 18, -10, 0, 9, 0, 5, rim, true);
      m.rod(s * 30 + i * 6 - 6, 25, -10, 0, 0.8, 0, 5.5, iron, true);
    }
    for (let j = 0; j < 6; j++)
      for (let k = 0; k < 3; k++) {
        const h = 3 * (1 + ((j * 5 + k) % 3));
        m.box(s * (20 + k * 9), h / 2, 20 + j * 8, 8.6, h, 7.6, [rust, steel, concrete, iron][(j + k) % 4]);
      }
    for (const b of [-1, 1]) {
      m.rod(10 * s, 0, 44 + 10 * b, -4 * s, 34, -5 * b, 1.8);
      m.rod(6 * s, 34, 44 + 5 * b, -4 * s, 18, -3 * b, 0.85);
      m.rod(2 * s, 52, 44 + 2 * b, 0, -18, b * 36, 0.25, iron);
    }
    m.box(3 * s, 34, 52, 1.8, 2, 85);
    m.rod(2 * s, 34, 78, 0, -14, 0, 0.18, iron);
    m.box(s * 31, 3.5, 67, 4, 7, 1.3, iron);
  }
  m.box(0, 52, 44, 6, 1.5, 6);
  m.box(0, 37, 26, 11, 6, 13, concrete);
  m.box(0, 20, 78, 8, 1.5, 4, rust);
  m.box(0, -6, 81, 86, 8, 19, iron);
  m.box(0, -2, 81, 85, 1, 18, rim);
  m.box(-33, 2, 81, 10, 8, 13, concrete);
  m.box(-33, 6, 81, 13, 2, 15, steel);
  for (let j = -2; j <= 3; j++)
    for (let k = -1; k <= 1; k++)
      m.box(10 * j, 1.4, 81 + 4.6 * k, 9.6, 6, 4.3, [steel, rust, iron][(j + k + 3) % 3]);
  return m.finish();
}

function lampGeometry() {
  const m = new Assembly();
  for (const s of [-1, 1]) {
    m.box(0, 4, s * 6.1, 5.5, 0.55, 0.36, 0xffab59);
    for (let j = 1; j <= 3; j++) m.box(25 * j, -0.6, s * 4.7, 1.6, 0.35, 0.6, 0xd9ecff);
  }
  return m.finish();
}

class Pool extends T.InstancedMesh<T.BufferGeometry, T.Material> {
  constructor(geo: T.BufferGeometry, mat: T.Material, capacity: number) {
    super(geo, mat, capacity);
    this.count = 0;
    this.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.frustumCulled = false;
    this.receiveShadow = true;
  }
  write(obj: T.Object3D) {
    obj.updateMatrix();
    this.setMatrixAt(this.count++, obj.matrix);
  }
}

export class IndustrialNetwork {
  readonly root = new T.Group();
  private readonly spans: Span[] = [];
  private readonly material = new T.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.52,
    roughness: 0.53,
  });
  private readonly light = new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(3.6, 3.6, 3.6) });
  private readonly near = new Pool(spanGeometry(true), this.material, 220);
  private readonly far = new Pool(spanGeometry(false), this.material, 980);
  private readonly piers = new Pool(portalGeometry(), this.material, 2400);
  private readonly stations = new Pool(stationGeometry(), this.material, 155);
  private readonly distantStations = new Pool(stationGeometry(false), this.material, 180);
  private readonly quays = new Pool(quayGeometry(), this.material, 60);
  private readonly lamps = new Pool(lampGeometry(), this.light, 1200);
  private readonly pools = [
    this.near,
    this.far,
    this.piers,
    this.stations,
    this.distantStations,
    this.lamps,
    this.quays,
  ];
  private readonly previousDir = new T.Vector3();
  private readonly dir = new T.Vector3();
  private lastAspect = 0;
  private previous = new T.Vector3(Infinity, Infinity, Infinity);
  private aim = new T.Vector3();
  private dummy = new T.Object3D();

  constructor(map: Map2DData, manifest: WuhanManifest, dem: GlobalDemData, surfaces: SurfaceWeather) {
    this.root.name = 'IndustrialNetwork';
    surfaces.apply(this.material, 'industrial');
    this.root.add(...this.pools);
    this.near.castShadow = this.stations.castShadow = this.quays.castShadow = true;
    const forbidden = manifest.hero_landmarks.filter((h) => !h.start_xz);
    const bridges = [...manifest.hero_landmarks, ...manifest.tier1_bridges].flatMap((b) => {
      if (!b.start_xz || !b.end_xz) return [];
      const [x, z] = b.start_xz,
        dx = b.end_xz[0] - x,
        dz = b.end_xz[1] - z;
      return [{ x, z, dx, dz, length2: dx * dx + dz * dz }];
    });
    const blocked = (x: number, z: number) => {
      if (Math.hypot(x - 5726, z + 9308) < 625) return true;
      if (forbidden.some((p) => Math.hypot(x - p.x, z - p.z) < 85)) return true;
      return bridges.some((b) => {
        const k = T.MathUtils.clamp(((x - b.x) * b.dx + (z - b.z) * b.dz) / b.length2, 0, 1);
        return Math.hypot(x - b.x - k * b.dx, z - b.z - k * b.dz) < 64;
      });
    };
    // Adjacent clipped polygons share cut lines. Suppress those edges so the
    // waterfront line does not inadvertently cross the shipping channel.
    const cut = new Set<string>(),
      seen = new Set<string>();
    const key = (a: Point, b: Point) => [a.join(','), b.join(',')].sort().join('/');
    for (const w of map.water)
      for (let i = 1; i < w.ext.length; i++) {
        const id = key(w.ext[i - 1], w.ext[i]);
        if (seen.has(id)) cut.add(id);
        seen.add(id);
      }
    const used = new Set<string>();
    const route = (points: Point[], shore: boolean, index: number) => {
      const lift = shore ? 46 + (index % 3) * 7 : 24 + (index % 4) * 6;
      const area = shore
        ? points.reduce((sum, a, i) => {
            const b = points[(i + 1) % points.length];
            return sum + a[0] * b[1] - a[1] * b[0];
          }, 0)
        : 0;
      let sequence = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          dx = b[0] - a[0],
          dz = b[1] - a[1],
          len = Math.hypot(dx, dz);
        if (len < 42 || (shore && cut.has(key(a, b)))) continue;
        const n = Math.max(1, Math.round(len / 108)),
          length = len / n,
          yaw = Math.atan2(-dz, dx);
        for (let j = 0; j < n; j++, sequence++) {
          const x = a[0] + (dx * j) / n,
            z = a[1] + (dz * j) / n;
          const ex = x + dx / n,
            ez = z + dz / n;
          const id = Math.round((x + ex) / 108) + ',' + Math.round((z + ez) / 108);
          if (used.has(id) || blocked(x, z) || blocked(ex, ez)) continue;
          const base = sampleDemBilinear(dem, x, z),
            endBase = sampleDemBilinear(dem, ex, ez);
          if (!shore && Math.min(base, endBase) < 19.4) continue;
          if (Math.abs(endBase - base) > length * 0.28) continue;
          used.add(id);
          const y = base + lift,
            endY = endBase + lift;
          const tower = (sequence + index) % (shore ? 4 : 9) === 0 ? 0.72 + 0.17 * ((index + j) % 4) : 0;
          this.spans.push({
            x,
            z,
            y,
            yaw,
            length,
            slope: Math.atan2(endY - y, length),
            base,
            endBase,
            endY,
            shore,
            tower,
            quay: Math.abs(area) > 4e6 && length > 78 && (sequence + index) % 3 === 1 ? Math.sign(area) : 0,
          });
        }
      }
    };
    map.water.forEach((w, i) => {
      if (w.ext.length >= 10) route(w.ext, true, i);
    });
    map.roads_major.forEach((line, i) => {
      const distance = line
        .slice(1)
        .reduce((acc, p, j) => acc + Math.hypot(p[0] - line[j][0], p[1] - line[j][1]), 0);
      if (distance > 640 || (distance > 235 && i % 3 === 0)) route(line, false, i);
    });
  }

  update(eye: T.PerspectiveCamera, focus: T.Vector3, effects: IndustrialEffectsSystem) {
    const camera = eye.position;
    eye.getWorldDirection(this.dir);
    if (
      camera.distanceToSquared(this.previous) < 6400 &&
      focus.distanceToSquared(this.aim) < 6400 &&
      this.dir.dot(this.previousDir) > 0.996 &&
      this.lastAspect === eye.aspect
    )
      return;
    this.lastAspect = eye.aspect;
    this.previousDir.copy(this.dir);
    const horizontal = Math.hypot(this.dir.x, this.dir.z);
    const width = eye.aspect * Math.tan((eye.fov * Math.PI) / 360) + 0.22;
    this.previous.copy(camera);
    this.aim.copy(focus);
    const selected: { span: Span; distance: number }[] = [];
    for (const span of this.spans) {
      const { x, z } = span;
      const distance = Math.min(Math.hypot(x - camera.x, z - camera.z), Math.hypot(x - focus.x, z - focus.z));
      if (distance > 3150) continue;
      // Keep a margin for cast shadows and the reflected image under the skyline.
      const dx = x - camera.x,
        dz = z - camera.z;
      const ahead = dx * this.dir.x + dz * this.dir.z + (75 - camera.y) * this.dir.y;
      const lateral = Math.abs(dx * this.dir.z - dz * this.dir.x);
      if (distance > 450 && (ahead < -220 || lateral > (width * Math.max(ahead, 0) + 290) * horizontal))
        continue;
      selected.push({ span, distance });
    }
    selected.sort((a, b) => a.distance - b.distance);
    const obj = this.dummy;
    const beacons: IndustrialAnchorPoint[] = [],
      vents: IndustrialAnchorPoint[] = [],
      lights: SearchlightAnchor[] = [];
    const ends = new Set<string>();
    for (const pool of this.pools) pool.count = 0;
    for (const { span, distance } of selected) {
      const { x, y, z, yaw, length, slope, shore, tower } = span;
      const pool = distance < 850 && this.near.count < 220 ? this.near : this.far;
      if (pool.count === pool.instanceMatrix.count) break;
      obj.position.set(x, y, z);
      obj.rotation.set(0, yaw, slope, 'YXZ');
      obj.scale.set(length / Math.cos(slope) / 100, 1, 1);
      pool.write(obj);
      this.lamps.write(obj);
      obj.rotation.set(0, yaw, 0);
      const post = (px: number, py: number, pz: number, base: number) => {
        const id = Math.round(px) + ',' + Math.round(pz);
        if (ends.has(id)) return;
        ends.add(id);
        const foot = base - (shore ? 15 : 6);
        obj.position.set(px, foot, pz);
        obj.scale.set(1, (py - foot) / 40, 1);
        this.piers.write(obj);
      };
      post(x, y, z, span.base);
      post(x + length * Math.cos(yaw), span.endY, z - length * Math.sin(yaw), span.endBase);
      const stations = distance < 1050 ? this.stations : this.distantStations;
      if (tower && stations.count < stations.instanceMatrix.count) {
        obj.position.set(x, y, z);
        obj.scale.set(1, tower, 1);
        stations.write(obj);
        beacons.push({ x, y: y + 72 * tower, z });
        vents.push({ x: x + 7 * Math.cos(yaw), y: y + 67 * tower, z: z - 7 * Math.sin(yaw) });
      }
      if (span.quay && distance < 2350 && this.quays.count < this.quays.instanceMatrix.count) {
        const cx = x + length * 0.5 * Math.cos(yaw),
          cz = z - length * 0.5 * Math.sin(yaw);
        const quayYaw = yaw + (span.quay < 0 ? Math.PI : 0);
        const deck = 23.4;
        obj.position.set(cx, deck, cz);
        obj.rotation.set(0, quayYaw, 0);
        obj.scale.set(1, 1, 1);
        this.quays.write(obj);
        beacons.push({ x: cx + 44 * Math.sin(quayYaw), y: deck + 53, z: cz + 44 * Math.cos(quayYaw) });
        lights.push({
          x: cx + 65 * Math.sin(quayYaw),
          y: deck + 33,
          z: cz + 65 * Math.cos(quayYaw),
          yaw: quayYaw,
          pitch: -0.31,
          length: 38,
          radius: 9,
        });
      }
      if (distance < 950 && lights.length < 42) {
        lights.push({
          x: x + length * 0.5 * Math.cos(yaw),
          y: (y + span.endY) / 2 - 1,
          z: z - length * 0.5 * Math.sin(yaw),
          yaw,
          pitch: 0.21,
          length: y - span.base,
          radius: (y - span.base) * 0.22,
        });
      }
    }
    effects.setNetworkAnchors(beacons, vents, lights);
    for (const pool of this.pools) {
      pool.visible = pool.count > 0;
      pool.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() {
    for (const pool of this.pools) {
      pool.dispose();
      pool.geometry.dispose();
    }
    this.light.dispose();
    this.material.dispose();
  }
}
