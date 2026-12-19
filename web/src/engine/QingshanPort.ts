import * as T from 'three';
import type { ViewpointMeta, WuhanManifest } from '../types/wuhan';
import type { IndustrialInfraSystem } from './IndustrialInfraSystem';
import { SurfaceWeather } from './SurfaceWeather';

// Local X follows the 957 m east / 752 m north reach of the Qingshan shoreline.
const yaw = Math.atan2(752, 957);
const origin = new T.Vector3(5726, 0, -9308);
const up = new T.Vector3(0, 1, 0);
const world = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyAxisAngle(up, yaw).add(origin);

export function portViews(e: WuhanManifest['enu']): ViewpointMeta[] {
  function view(id: string, name: string, description: string, p: T.Vector3, t: T.Vector3): ViewpointMeta {
    return {
      id,
      name,
      description,
      district: '青山',
      subdistrict: '长江工业岸线 · 青山港',
      camera_xyz: p.toArray(),
      target_xyz: t.toArray(),
      camera_lon: e.origin_lon + p.x / e.meters_per_deg_lon,
      camera_lat: e.origin_lat - p.z / e.meters_per_deg_lat,
      camera_alt: p.y,
      target_lon: e.origin_lon + t.x / e.meters_per_deg_lon,
      target_lat: e.origin_lat - t.z / e.meters_per_deg_lat,
      target_alt: t.y,
    };
  }
  return [
    view(
      'industrial_port',
      '青山重工港',
      '沿江俯瞰深水泊位、岸桥与输送桁架，远望钢铁转运塔群。',
      world(-308, 147, -294),
      world(15, 54, -48),
    ),
    view(
      'industrial_freight',
      '高架货运线',
      '近看穿行于蒸汽和管廊之间的双层货运车流。',
      world(-123, 52, -28),
      world(-17, 52, 54),
    ),
  ];
}

const batch = () => ({ matrices: [] as T.Matrix4[], colors: [] as T.Color[] });
type Batch = ReturnType<typeof batch>;
const steel = 0x515962,
  edge = 0x92999c,
  dark = 0x272e35,
  concrete = 0x797b7b;
const freight = [0x713f34, 0x405462, 0x696359, 0x383f44, 0x81554a, 0x82898a];

// Plan view in metres. The bow projects beyond the forward container bay.
function shipHull() {
  const plan = new T.Shape();
  plan.moveTo(-14.5, 47);
  plan.lineTo(-14.5, -53);
  plan.bezierCurveTo(-14.5, -68, -7, -78, 0, -81);
  plan.bezierCurveTo(7, -78, 14.5, -68, 14.5, -53);
  plan.lineTo(14.5, 47);
  plan.quadraticCurveTo(14.5, 66, 10, 66);
  plan.lineTo(-10, 66);
  plan.quadraticCurveTo(-14.5, 66, -14.5, 47);
  return new T.ExtrudeGeometry(plan, { depth: 1, bevelEnabled: false, curveSegments: 10 }).rotateX(Math.PI / 2);
}

export class QingshanPort {
  readonly root = new T.Group();
  private lanes: { mesh: T.InstancedMesh; speed: number }[] = [];
  private cube = new T.BoxGeometry();
  private hull = shipHull();
  private cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 12);
  private metal = new T.MeshStandardMaterial({ roughness: 0.57, metalness: 0.39 });
  private glow = new T.MeshBasicMaterial({ color: new T.Color(4, 4, 4) });

  constructor(infra: IndustrialInfraSystem, surfaces: SurfaceWeather) {
    this.root.position.copy(origin);
    this.root.rotation.y = yaw;
    surfaces.apply(this.metal, 'industrial');
    const hulls = batch(),
      boxes = batch(),
      pipes = batch(),
      lamps = batch();
    const obj = new T.Object3D();
    const put = (
      b: Batch,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      c = steel,
      q = new T.Quaternion(),
    ) => {
      obj.position.set(x, y, z);
      obj.scale.set(w, h, d);
      obj.quaternion.copy(q);
      obj.updateMatrix();
      b.matrices.push(obj.matrix.clone());
      b.colors.push(new T.Color(c));
    };
    const box = put.bind(null, boxes);
    const beam = (
      x: number,
      y: number,
      z: number,
      dx: number,
      dy: number,
      dz: number,
      w: number,
      c = steel,
      round = false,
    ) => {
      const v = new T.Vector3(dx, dy, dz);
      put(
        round ? pipes : boxes,
        x + dx / 2,
        y + dy / 2,
        z + dz / 2,
        w,
        v.length(),
        w,
        c,
        new T.Quaternion().setFromUnitVectors(up, v.normalize()),
      );
    };
    const lamp = (x: number, y: number, z: number, w = 0.55, c = 0xffac60) =>
      put(lamps, x, y, z, w, 0.32, 0.42, c);
    const flood = (x: number, y: number, z: number, pitch = 0.18) => {
      const p = world(x, y, z);
      infra.staticSearchlights.push({ x: p.x, y, z: p.z, yaw, pitch, length: y - 21, radius: (y - 21) * 0.26 });
      lamp(x, y, z, 1, 0xd7ecff);
    };
    const mast = (x: number, y: number, z: number, h: number) => {
      beam(x, y, z, 0, h, 0, 0.24);
      infra.staticBeacons.push(world(x, y + h, z));
    };

    // Quay, finger piers, moored barges and cable-stayed loading cranes.
    box(0, 18, 85, 1080, 16, 240, concrete);
    for (const x of [-260, 0, 260]) {
      box(x, 18, -141, 66, 16, 214, concrete);
      for (const s of [-1, 1]) {
        box(x + s * 32, 26, -141, 1, 0.7, 214, edge);
        for (let z = -240; z < -40; z += 12) box(x + s * 33, 21, z, 1.4, 9, 2, dark);
        for (let z = -240; z < -50; z += 24) {
          lamp(x + s * 31, 26.6, z, 1.2);
          box(x + s * 24, 26.1, z, 0.45, 0.2, 23, edge);
          box(x + s * 21, 26.1, z, 0.45, 0.2, 23, edge);
          box(x + s * 10, 28, z, 6, 4, 12, freight[Math.abs(z / 24) % 6]);
        }
        const bx = x + s * 57;
        put(hulls, bx, 22.6, -147, 1, 11, 1, 0x202832);
        put(hulls, bx, 18.5, -147, 1.012, 2.4, 1.003, 0x7c382a);
        put(hulls, bx, 23, -147, 0.98, 0.45, 0.996, edge);
        beam(bx, 23, -216, 0, 1.3, 0, 3, dark, true);
        mast(bx, 23, -223, 4);
        for (const b of [-1, 1]) {
          beam(bx + b * 12, 23.6, -207, -b * 10, 0, -19, 0.28, edge);
          for (let j = 0; j < 5; j++) beam(bx + b * (12 - j * 2), 22.8, -207 - j * 3.8, 0, 0.88, 0, 0.16);
          box(bx + b * 10, 29, -96, 4.5, 1, 19, edge);
          box(bx + b * 11, 36, -92, 2.3, 5, 3, dark);
          lamp(bx + b * 11, 38.5, -92, 0.66, b > 0 ? 0xff3c20 : 0x56e4be);
          for (let j = 0; j < 5; j++) box(bx + b * 11.6, 30, -101 + j * 2.7, 0.4, 1, 1.6, dark);
        }
        box(bx, 28, -95, 23, 11, 16, concrete);
        box(bx, 34, -95, 26, 3, 10, edge);
        box(bx, 34, -95, 26.2, 1.3, 10.2, dark);
        mast(bx, 35, -95, 7);
        for (let j = -5; j <= 5; j++) lamp(bx + j * 2, 34, -100.2, 1.1);
        for (const b of [-1, 1]) {
          box(bx + b * 14, 23.5, -147, 0.35, 1.2, 130, dark);
          for (let j = 0; j < 11; j++) box(bx + b * 14.5, 20, -205 + j * 12, 1, 4, 1.8, dark);
        }
        for (let j = 0; j < 7; j++)
          for (let k = -3; k <= 3; k++)
            box(bx + k * 3.5, 26, -200 + j * 13, 3.3, 6, 12.6, freight[(j * 11 + k + 5) % 6]);
      }
      for (const z of [-206, -105]) {
        for (const a of [-1, 1])
          for (const b of [-1, 1]) {
            beam(x + a * 21, 26, z + b * 10, -a * 5, 36, -b * 4, 1.9);
            beam(x + a * 16, 62, z + b * 6, -a * 12, 23, -b * 4, 0.95);
            for (const span of [28, 60]) beam(x + a * 4, 85, z + b * 2, a * span, -23, b * 2, 0.24, dark);
          }
        for (const b of [-1, 1]) {
          box(x, 62, z + b * 4, 138, 2, 1.8);
          box(x, 65, z + b * 4, 138, 0.46, 0.46, edge);
          for (let j = -68; j < 68; j += 4) beam(x + j, 62, z + b * 4, 4, 3, 0, 0.33);
          lamp(x + b * 68, 63, z, 0.7, 0xff3714);
          box(x + b * 68, 62, z, 1.4, 1.7, 9, steel);
        }
        box(x, 85, z, 10, 1.5, 6);
        mast(x, 86, z, 2);
        box(x + 23, 65, z, 13, 5, 11, edge);
        for (const a of [-1, 1]) {
          flood(x + a * 49, 61, z);
          for (const b of [-1, 1]) beam(x + a * 57, 62, z + b * 3, 0, -22, 0, 0.14, dark);
          box(x + a * 57, 40, z, 4, 1, 8, 0xa86c34);
        }
      }
    }

    // Twelve-metre truss bays with twin pipes and roof bracing.
    function gallery(x: number, y: number, z: number, bays: number, across = false) {
      const line = (
        u: number,
        v: number,
        t: number,
        du: number,
        dv: number,
        dt: number,
        w: number,
        c = steel,
        pipe = false,
      ) =>
        across
          ? beam(x + t, y + v, z + u, dt, dv, du, w, c, pipe)
          : beam(x + u, y + v, z + t, du, dv, dt, w, c, pipe);
      for (const s of [-1, 1]) {
        for (const h of [0, 10]) line(0, h, s * 5, bays * 12, 0, 0, 0.85, edge);
        line(0, 4, s * 2, bays * 12, 0, 0, 3.3, steel, true);
        for (let i = 0; i < bays; i++) {
          line(i * 12, 0, s * 5, 0, 10, 0, 0.55);
          line(i * 12, 0, s * 5, 12, 10, 0, 0.55);
          line(i * 12, 10, s * 5, 12, -10, 0, 0.42);
          line(i * 12, 10, s * 5, 12, 0, -s * 10, 0.36);
        }
      }
      for (let i = 0; i <= bays; i += 6) {
        const px = x + (across ? 0 : i * 12),
          pz = z + (across ? i * 12 : 0);
        box(px, y + 5, pz, 13, 13, 13, dark);
        box(px, y + 11, pz, 14, 1.4, 14, edge);
        box(px, 18, pz, 15, 14, 15, concrete);
        for (const s of [-1, 1])
          for (const b of [-1, 1]) box(px + s * 5, 27.4, pz + b * 5, 1.8, 3, 1.8, 0xd5a51c);
        for (const b of [-1, 1]) {
          box(px + b * 6.5, y + 5, pz, 0.6, 12, 13.5, steel);
          box(px, y + 5, pz + b * 6.5, 13.5, 12, 0.6, steel);
          for (let r = -2; r <= 2; r++) box(px + r * 2, y + 5, pz + b * 6.8, 0.28, 10, 0.3, dark);
        }
        for (const s of [-1, 1])
          for (const b of [-1, 1]) {
            beam(px + s * 5, 14, pz + b * 5, 0, y - 14, 0, 1.5);
            for (let h = 16; h < y - 10; h += 11) beam(px + s * 5, h, pz + b * 5, -s * 10, 11, 0, 0.65);
          }
        lamp(px, y + 7, pz - 7, 4);
      }
    }
    gallery(-504, 71, -69, 84);
    gallery(-504, 94, 97, 84);
    for (const x of [-260, 0, 260]) gallery(x, 80, -237, 30, true);

    // Stepped transfer towers with external risers and service galleries.
    for (let i = -5; i <= 5; i++) {
      const x = i * 96,
        z = 102 + (i % 2) * 12,
        h = 113 + Math.round(47 * Math.cos(i * 2.5) ** 2);
      box(x, 45, z, 82, 42, 72);
      box(x, (h + 54) / 2, z, 44, h - 54, 43);
      for (let j = -6; j <= 6; j++) {
        box(x + j * 6, 48, z - 36, 0.85, 36, 1.8, steel);
        for (let b = 46; b <= 61; b += 5) {
          box(x + j * 6, b, z - 36.2, 5.4, 1.7, 0.5, dark);
          if ((i + j + b) % 4 === 0) lamp(x + j * 6, b, z - 36.6, 3);
        }
      }
      for (const side of [-1, 1]) {
        for (let j = -3; j <= 3; j++) box(x + side * 25.6, (h + 58) / 2, z + j * 7, 1.2, h - 58, 1.1, steel);
        for (let b = 72; b < h; b += 8) box(x + side * 25.6, b, z, 1, 0.65, 51, steel);
      }
      if (i % 2 === 0) {
        const cx = x + 29,
          top = h + 28;
        for (const s of [-1, 1]) {
          beam(cx + 2 * s, 65, z, 0, top - 65, 0, 0.58);
          for (let b = 65; b < top - 4; b += 5) beam(cx + 2 * s, b, z, -4 * s, 5, 0, 0.34);
          beam(cx, top + 9, z, 32 * s, -9, 0, 0.16, dark);
          box(cx - 16, top + s, z, 96, 0.4, 2);
        }
        for (let j = -64; j < 32; j += 4) beam(cx + j, top - 1, z, 4, 2, 0, 0.32);
        box(cx + 24, top - 2, z, 10, 4, 5, concrete);
        mast(cx, top, z, 9);
      }
      for (const s of [-1, 1]) {
        box(x + s * 22, h / 2 + 13, z, 7, h - 26, 50, dark);
        beam(x + s * 36, 56, z - 29, -s * 14, 30, 0, 5);
        for (let j = 0; j < 4; j++) {
          const px = x + s * (6 + j * 4);
          beam(px, 28, z - 26, 0, h - 37, 0, 3.4, j % 2 ? edge : steel, true);
          for (let b = 38; b < h - 10; b += 16) beam(px, b, z - 26, 0, 1, 0, 3.9, dark, true);
        }
        mast(x + s * 20, h, z - 15, 9);
        beam(x + s * 12, h - 5, z + 8, 0, 19, 0, 7, steel, true);
        beam(x + s * 12, h + 12, z + 8, 0, 2, 0, 8, edge, true);
        infra.staticVents.push(world(x + s * 12, h + 14, z + 8));
      }
      for (const b of [65, 88, h - 12, h]) {
        box(x, b, z, 56, 2, 59, dark);
        box(x, b + 1, z, 57, 0.45, 60, edge);
        for (let j = -3; j <= 3; j++) lamp(x + j * 7, b - 0.7, z - 29.6, 2);
        box(x, b + 2.6, z - 29, 57, 0.2, 0.2, edge);
        for (let j = -9; j <= 9; j++) box(x + j * 3, b + 1.8, z - 29, 0.15, 1.6, 0.15, edge);
      }
      for (let j = -3; j <= 3; j++) {
        box(x + j * 11, 34, z - 36, 9, 16, 1, dark);
        lamp(x + j * 11, 41, z - 36.6, 8);
      }
    }
    for (let i = -37; i <= 37; i++)
      for (let j = 0; j < 7; j++) {
        if (Math.abs(i * 13) % 260 < 36 || i % 6 === 0) continue;
        const h = 3 * (1 + (Math.abs(i * 43 + j * 7) % 4));
        box(i * 13, 26 + h / 2, -31 + j * 4, 12.6, h, 3.5, freight[Math.abs(i * 5 + j * 7) % 6]);
      }

    const flush = (data: Batch, geo: T.BufferGeometry, mat: T.Material) => {
      const mesh = new T.InstancedMesh(geo, mat, data.matrices.length);
      data.matrices.forEach((matrix, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, data.colors[i]);
      });
      mesh.receiveShadow = true;
      mesh.castShadow = mat === this.metal;
      this.root.add(mesh);
      return mesh;
    };
    for (const [y, z] of [
      [35, 8],
      [47, 31],
    ]) {
      box(0, y - 1.2, z, 1008, 2.4, 17, concrete);
      box(0, y - 0.1, z, 1008, 0.22, 16, dark);
      for (const s of [-1, 1]) {
        box(0, y + 1, z + s * 8, 1008, 0.24, 0.24, edge);
        box(0, y - 1, z + s * 8.5, 1008, 0.4, 0.2, dark);
        for (let x = -504; x <= 504; x += 4) box(x, y + 0.5, z + s * 8, 0.15, 1, 0.15);
        for (let x = -480; x <= 480; x += 48) {
          box(x, (y + 21) / 2, z + s * 5, 3.6, y - 23, 3.6, concrete);
          box(x, 27.6, z + s * 5, 4, 3.2, 4, 0xd5a51c);
          lamp(x, y - 1, z + s * 8.7);
          if (s === -1) {
            box(x, y - 3, z, 6, 2, 17);
            beam(x, y, z - 8, 0, 8, 0, 0.21);
            beam(x, y + 8, z - 8, 0, 1, 3, 0.2);
            lamp(x, y + 9, z - 5, 1.2, 0xffdbab);
          }
        }
        // Hide the repeating lane ends inside enclosed loading halls.
        box(s * 481, y - 4, z, 114, 8, 21, concrete);
        box(s * 481, y + 10, z, 114, 5, 22, steel);
        for (const side of [-1, 1]) box(s * 481, y + 4, z + side * 10, 114, 9, 2, steel);
        box(s * 536, y + 4, z, 4, 9, 20, dark);
        lamp(s * 423.9, y + 8, z, 0.6);
        const trucks = batch(),
          lights = batch(),
          wheels = batch();
        const axle = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2);
        for (let i = 0; i < 16; i++) {
          const x = -480 + i * 64 - s * 32,
            lane = z + s * 3.4;
          put(trucks, x, y + 1, lane, 18, 0.8, 3.2, dark);
          put(trucks, x - 2 * s, y + 3, lane, 13.6, 3.5, 3.2, freight[s + 1 + (y === 35 ? 1 : 0)]);
          for (let k = -8; k <= 4; k++) put(trucks, x + k * s, y + 3, lane, 0.12, 3.5, 3.32, steel);
          put(trucks, x + 8.9 * s, y + 2, lane, 0.3, 1.2, 2.3, dark);
          put(lights, x - 9 * s, y + 1, lane, 0.2, 0.3, 2.4, 0xff2905);
          put(trucks, x + 7 * s, y + 2.6, lane, 3.6, 3, 3.2, steel);
          put(trucks, x + 7 * s, y + 4.23, lane, 3.7, 0.25, 3.32, edge);
          put(trucks, x + 9 * s, y + 1.08, lane, 0.45, 0.46, 3.54, dark);
          for (const b of [-1, 1]) {
            put(trucks, x + 8.3 * s, y + 3.05, lane + b * 1.86, 0.32, 0.68, 0.22, dark);
            put(trucks, x + 6.7 * s, y + 1.25, lane + b * 1.64, 2.75, 0.19, 0.31, edge);
            for (let j = -7; j < 5; j += 3)
              put(lights, x + j * s, y + 1.23, lane + b * 1.69, 0.26, 0.12, 0.09, 0xff973a);
          }
          put(trucks, x + 7.2 * s, y + 3.2, lane, 3.5, 1, 3.25, dark);
          for (const a of [-7, -5, 4, 7]) {
            put(wheels, x + a * s, y + 0.7, lane, 1.4, 3.5, 1.4, 0x141619, axle);
            put(wheels, x + a * s, y + 0.7, lane, 0.76, 3.6, 0.76, steel, axle);
          }
          for (const b of [-1, 1]) put(lights, x + 9 * s, y + 1.4, lane + b, 0.2, 0.35, 0.65, 0xffe3bd);
        }
        for (const mesh of [
          flush(trucks, this.cube, this.metal),
          flush(lights, this.cube, this.glow),
          flush(wheels, this.cylinder, this.metal),
        ])
          this.lanes.push({ mesh, speed: s * (y === 35 ? 10 : 13) });
      }
    }
    for (let x = -480; x <= 480; x += 48) {
      flood(x, 70, -64, -0.33);
      box(x, 70, -64, 2, 2, 2, dark);
      box(x, 74, -12, 1.8, 1.5, 1.8, steel);
      flood(x, 73, -12, -0.42);
    }
    gallery(-504, 75, -12, 84);
    flush(hulls, this.hull, this.metal);
    flush(boxes, this.cube, this.metal);
    flush(pipes, this.cylinder, this.metal);
    flush(lamps, this.cube, this.glow);
  }

  update(time: number) {
    for (const { mesh, speed } of this.lanes) mesh.position.x = (time * speed) % 64;
  }

  dispose() {
    for (const mesh of this.root.children as T.InstancedMesh[]) mesh.dispose();
    for (const resource of [this.hull, this.cube, this.cylinder, this.metal, this.glow]) resource.dispose();
  }
}
