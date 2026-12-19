import * as THREE from 'three';
import { MaterialLibrary } from '../MaterialLibrary';

const V = THREE.Vector3;
const HALF_ANGLE = Math.PI / 8;
const SPAN = Math.tan(HALF_ANGLE);
type Point = (s: number, t: number) => THREE.Vector3;

// All faces use +Z as the outward direction. Widths are measured from the
// centre to a flat face (apothem), so the gallery, columns and eaves line up.
function mesh(parent: THREE.Group, geometry: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const part = new THREE.Mesh(geometry, mat);
  part.position.set(x, y, z);
  part.castShadow = part.receiveShadow = true;
  parent.add(part);
  return part;
}

const unit = new THREE.BoxGeometry();
function box(parent: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  const part = mesh(parent, unit, mat, x, y, z);
  part.scale.set(w, h, d);
  return part;
}

function drum(parent: THREE.Group, mat: THREE.Material, y: number, width: number, h: number, taper = 0) {
  const radius = width / Math.cos(HALF_ANGLE);
  const g = new THREE.CylinderGeometry(radius, radius + taper, h, 8, 1, false, HALF_ANGLE);
  return mesh(parent, g, mat, 0, y);
}

function panel(fn: Point, cols: number, rows: number, u = 1, v = 1) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const x = col / cols, t = row / rows;
      const p = fn(2 * x - 1, t);
      positions.push(p.x, p.y, p.z);
      uv.push(x * u, t * v);
      if (row < rows && col < cols) {
        const a = row * (cols + 1) + col, b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function rib(parent: THREE.Group, mat: THREE.Material, arc: (t: number) => THREE.Vector3, width: number, steps = 12) {
  const points = Array.from({ length: steps + 1 }, (_, i) => arc(i / steps));
  const path = new THREE.CatmullRomCurve3(points);
  mesh(parent, new THREE.TubeGeometry(path, steps, width, 5, false), mat);
}

// Painted timber screens with recessed panes, an illuminated transom and
// incised panel doors. Draw the diffuse and lantern masks in the same UVs.
export function windowScreens(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas'), lights = document.createElement('canvas');
  canvas.width = lights.width = 768;
  canvas.height = lights.height = 512;
  const c = canvas.getContext('2d')!, l = lights.getContext('2d')!;
  c.fillStyle = '#361e18';
  c.fillRect(0, 0, 768, 512);
  l.fillStyle = 'black';
  l.fillRect(0, 0, 768, 512);
  for (let i = 0; i < 8; i++) {
    const x = 96 * i;
    c.fillStyle = '#893426';
    c.fillRect(x + 4, 0, 88, 512);
    c.fillStyle = '#542219';
    c.fillRect(x + 11, 342, 74, 152);
    c.strokeStyle = '#c67e3b';
    c.lineWidth = 3;
    c.strokeRect(x + 15, 348, 66, 139);
    c.strokeRect(x + 9, 12, 78, 305);
    for (let row = 0; row < 11; row++) {
      for (let j = 0; j < 3; j++) {
        const xx = x + 13 + j * 24, yy = 18 + row * 27;
        c.fillStyle = row < 2 ? '#9c865d' : '#19272a';
        c.fillRect(xx, yy, 20, 23);
        l.fillStyle = ['#adadad', '#f6f6f6', '#dedede', '#848484'][i % 4];
        l.fillRect(xx, yy, 20, 23);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map, roughness: 0.77, emissiveMap: new THREE.CanvasTexture(lights),
    emissive: 0xffac46, emissiveIntensity: 0,
  });
}

function plaqueMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#101d23';
  c.fillRect(0, 0, 1024, 320);
  c.strokeStyle = '#e9ae4d';
  c.lineWidth = 12;
  c.strokeRect(7, 7, 1010, 306);
  c.lineWidth = 4;
  c.strokeRect(23, 23, 978, 274);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 238px "STKaiti", "KaiTi", "Noto Serif CJK SC", serif';
  c.fillStyle = '#ffdb82';
  ['黄', '鹤', '楼'].forEach((char, i) => c.fillText(char, 216 + i * 296, 174));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffc070, emissiveIntensity: 0.37 });
}

function wood(color: number) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78 });
}

// One roof sector. Both the curve along the hip and the rise toward the
// corners are sampled by the tile field, edge mouldings and ridge ornaments.
function roofSector(
  face: THREE.Group, tile: THREE.Material, soffit: THREE.Material, ridge: THREE.Material,
  glow: THREE.Material, inner: number, outer: number, eave: number,
  rise: number, lift: number, porch: boolean
) {
  const surface = (s: number, t: number) => {
    const wing = Math.pow(Math.abs(s), 3.4) * t * t;
    const radius = inner + (outer - inner) * t + wing * 0.94;
    const y = eave + rise * Math.pow(1 - t, 1.58) + lift * wing + 0.16 * t ** 6;
    return new V(s * radius * SPAN, y, radius);
  };
  const underside: Point = (s, t) => surface(s, t).add(new V(0, -0.26, 0));
  mesh(face, panel(surface, 24, 12, outer * 0.084, rise * 0.26), tile);
  mesh(face, panel(underside, 20, 7), soffit);
  mesh(face, panel((s, t) => surface(s, 1).lerp(underside(s, 1), t), 24, 1), soffit);
  rib(face, glow, t => surface(2 * t - 1, 1).add(new V(0, -0.14, 0.03)), 0.073, 24);
  rib(face, ridge, t => surface(2 * t - 1, 1).add(new V(0, 0.02, 0)), 0.098, 24);
  rib(face, ridge, t => surface(1, t).add(new V(0, 0.12 + t ** 8 * 0.28, 0)), 0.156, 16);

  for (let i = 0; i < 4; i++) {
    const t = 0.79 + 0.068 * i;
    const p = surface(1, t);
    const h = i === 3 ? 0.73 : 0.34;
    mesh(face, new THREE.CylinderGeometry(0.058, 0.138, h, 6), ridge,
      p.x, p.y + 0.16 + h * 0.5 + t ** 8 * 0.28, p.z);
  }
  // Round tile ends follow the curved drip line, including its raised corners.
  const count = Math.ceil(outer * 2.85);
  const end = new THREE.CylinderGeometry(0.115, 0.115, 0.19, 7).rotateX(Math.PI / 2);
  for (let i = 0; i < count; i++) {
    const p = surface((i + 0.5) * 2 / count - 1, 1);
    mesh(face, end, ridge, p.x, p.y - 0.07, p.z + 0.057);
  }

  if (!porch) return;
  const w = outer * 0.244;
  const gable: Point = (s, t) => {
    const peak = 1.73 * Math.pow(1 - Math.abs(s), 1.55);
    const back = surface(s * 0.5, 0.38);
    const front = new V(s * w, eave + 0.23 + peak + 0.63 * s ** 4, outer + 1.35);
    // Embed the rear edge in the slope, then flare the tips at the drip line.
    const p = back.lerp(front, t);
    p.y -= 0.08 * (1 - t) + 0.44 * t * (1 - t);
    return p;
  };
  // Glazed channels on a gable run down from the centre ridge to either side.
  const tiles = panel(gable, 24, 10);
  const uv = tiles.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.68, uv.getX(i) * 0.80);
  mesh(face, tiles, tile);
  mesh(face, panel((s, t) => gable(s, t).add(new V(0, -0.14, 0)), 24, 10), soffit);
  for (const side of [-1, 1]) {
    rib(face, ridge, t => gable(side, t), 0.11);
  }
  mesh(face, panel((s, t) => {
    const p = gable(s, 1);
    p.y = THREE.MathUtils.lerp(p.y, eave - 0.08, t);
    return p;
  }, 20, 1), soffit);
  rib(face, ridge, t => gable(2 * t - 1, 1), 0.112, 22);
  rib(face, glow, t => gable(2 * t - 1, 1).add(new V(0, -0.12, 0.04)), 0.055, 22);
  rib(face, ridge, t => gable(0, t).add(new V(0, 0.08, 0)), 0.12);
  box(face, ridge, 0, eave + 0.06, outer + 1.37, 2 * w, 0.10, 0.12);
  for (let i = -3; i <= 3; i++) {
    const h = gable(i / 5, 1).y - eave - 0.31;
    box(face, glow, i * w / 5, eave + 0.11 + h / 2, outer + 1.37, 0.085, h, 0.1);
  }
}

// Open galleries with timber post-and-lintel frames and bracket sets.
export function buildTowerFloors(
  group: THREE.Group, mats: MaterialLibrary, windows: THREE.MeshStandardMaterial,
  glow: THREE.MeshStandardMaterial
) {
  const red = mats.vermilionWoodMat, gold = mats.goldAccentMat;
  const teal = wood(0x185053), beam = wood(0x512219), plaster = wood(0xd9c49d);
  const fascia = wood(0x302122), ridge = wood(0xcc8524), rail = wood(0xb84123);
  const trim = wood(0xd3bc90), plaque = plaqueMaterial();
  fascia.side = THREE.DoubleSide;
  const tiers = [
    // gallery floor, wall, gallery edge, eave edge, eave height, wing rise
    [8.0, 10.75, 13.68, 17.7, 6.15, 1.70],
    [17.4, 9.00, 11.84, 15.2, 5.18, 1.54],
    [25.6, 7.72, 10.35, 13.5, 4.75, 1.43],
    [33.2, 6.58, 9.20, 12.0, 4.47, 1.32],
    [40.4, 5.64, 8.10, 10.9, 4.56, 1.41],
  ];

  tiers.forEach(([floor, body, gallery, outer, height, lift], level) => {
    const top = level === tiers.length - 1;
    const rise = top ? 6.45 : tiers[level + 1][0] - floor - height - 0.38;
    const inner = top ? 0.18 : tiers[level + 1][1] - 0.25;
    const eave = floor + height;
    drum(group, plaster, floor + height / 2, body, height);
    drum(group, beam, floor - 0.47, gallery - 0.35, 0.60, -0.45);
    drum(group, trim, floor - 0.14, gallery, 0.28);
    drum(group, fascia, eave - 0.24, gallery + 0.66, 0.61, -0.53);
    drum(group, teal, eave - 0.69, gallery - 0.08, 0.38);
    drum(group, gold, eave - 0.9, gallery - 0.1, 0.07);

    for (let i = 0; i < 8; i++) {
      const face = new THREE.Group();
      face.rotation.y = i * Math.PI / 4;
      group.add(face);
      const cardinal = i % 2 === 0;
      const half = gallery * SPAN;
      const wallSpan = body * SPAN * 2;
      const screenH = height - 1.19;
      const w = wallSpan * 0.84;
      mesh(face, new THREE.PlaneGeometry(w, screenH), windows, 0, floor + screenH / 2, body + 0.03);
      box(face, beam, 0, floor + screenH, body + 0.072, wallSpan, 0.29, 0.2);

      // The guardrail is set forward of the columns, with a gap at the entries.
      const railZ = gallery - 0.16;
      if (level > 0 || !cardinal) {
        for (const y of [0.22, 0.73, 1.00]) {
          box(face, y === 1 ? rail : red, 0, floor + y, railZ, half * 2, 0.10, 0.14);
        }
        const posts = Math.ceil(half * 2.35);
        for (let p = 0; p < posts; p++) {
          const x = (2 * p / posts - 1) * half;
          const size = p % 3 ? 0.095 : 0.15;
          box(face, rail, x, floor + 0.55, railZ, size, 1.1, size);
        }
      }
      const colZ = gallery - 0.65;
      const bays = level < 3 ? 3 : 2;
      for (let k = 0; k < bays; k++) {
        const x = (k * 2 / bays - 1) * colZ * SPAN;
        const radius = level === 0 ? 0.30 : 0.215;
        const pillar = new THREE.CylinderGeometry(radius * 0.88, radius, height - 0.62, 10);
        mesh(face, pillar, red, x, floor + (height - 0.62) * 0.5, colZ);
        box(face, trim, x, floor + 0.18, colZ, radius * 2.6, 0.36, radius * 2.6);
        box(face, gold, x, eave - 1.18, colZ, radius * 1.97, 0.16, radius * 1.97);
      }
      const brackets = Math.ceil(half * 1.38);
      for (let j = 0; j < brackets; j++) {
        const x = half * (2 * (j + 0.5) / brackets - 1);
        box(face, red, x, eave - 0.65, gallery, 0.42, 0.45, 1.60);
        box(face, teal, x, eave - 0.41, gallery + 0.17, 0.96, 0.31, 1.88);
        box(face, trim, x, eave - 0.20, gallery + 0.34, 0.28, 0.18, 2.14);
      }

      roofSector(face, mats.roofGoldTileMat, fascia, ridge, glow,
        inner, outer, eave, rise, lift, cardinal && level <= 2);
      if (cardinal && (level === 0 || level === 3)) {
        const width = level ? 4.05 : 5.72;
        const y = eave - (level === 0 ? 2.47 : 1.14);
        // Hang the entrance sign below the projecting porch so it is readable
        // from both the staircase and the elevated tour camera.
        if (level === 0) {
          for (const sign of [-1, 1]) {
            box(face, beam, sign * width * 0.35, eave - 0.96, gallery + 0.90, 0.23, 1.31, 0.23);
            box(face, gold, sign * width * 0.35, eave - 1.39, gallery + 0.90, 0.31, 0.14, 0.31);
          }
        }
        box(face, gold, 0, y, gallery + 0.90, width + 0.16, width * 0.33 + 0.12, 0.24);
        mesh(face, new THREE.PlaneGeometry(width, width * 0.33), plaque, 0, y, gallery + 1.04);
      }
    }
  });

  const last = tiers[tiers.length - 1];
  const summit = last[0] + last[4] + 6.45;
  // Turned bronze lotus, double gourd and lightning finial.
  const profile = [
    [1.58, -0.40], [1.58, 0.06], [1.14, 0.42], [1.3, 0.57], [0.7, 0.8],
    [0.58, 1.02], [0.88, 1.15], [1.03, 1.68], [1.00, 2.12], [0.72, 2.42],
    [0.36, 2.72], [0.64, 3.02], [0.70, 3.32], [0.58, 3.65], [0.20, 4.04],
    [0.32, 4.15], [0.20, 4.34], [0.075, 6.65], [0, 6.76],
  ];
  mesh(group, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24),
    gold, 0, summit);
}

export function buildTerraces(group: THREE.Group, retainHeight: number, mats: MaterialLibrary) {
  const stone = wood(0xb3aea1), coping = wood(0xe1ded1), course = wood(0x83847d);
  const base = box(group, mats.stonePlinthHeroMat, 0, -retainHeight / 2, 0, 55.4, retainHeight, 55.4);
  // Give the stone courses a consistent scale even on the tall downhill side.
  base.geometry = unit.clone();
  const uv = base.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * retainHeight / 7);
  box(group, course, 0, -0.16, 0, 56, 0.42, 56);

  const steps = [[17, 8, 5.25], [21.5, 5.25, 2.5], [26, 2.5, 0.02]];
  for (const [edge, top, bottom] of steps) {
    const h = top - bottom;
    box(group, stone, 0, bottom + h / 2, 0, 2 * edge, h, 2 * edge);
    box(group, course, 0, top - 0.38, 0, 2 * edge + 0.4, 0.15, 2 * edge + 0.4);
    box(group, coping, 0, top - 0.135, 0, 2 * edge + 0.7, 0.27, 2 * edge + 0.7);
    box(group, course, 0, bottom + 0.22, 0, 2 * edge + 0.4, 0.44, 2 * edge + 0.4);
    for (let k = 0; k < 4; k++) {
      const face = new THREE.Group();
      face.rotation.y = k * Math.PI / 2;
      group.add(face);
      const run = 4.5, n = 13;
      if (bottom < 1) {
        // The last treads extend past the main foundation on the downhill side.
        box(face, stone, 0, bottom - retainHeight / 2, edge + run - 0.8, 10.1, retainHeight, 4.4);
        box(face, coping, 0, bottom - 0.1, edge + run + 0.7, 10.35, 0.22, 1.46);
      }
      for (let j = 0; j < n; j++) {
        const y = top - (j + 1) * h / (n + 1);
        const z = edge + run * (j + 0.5) / n;
        box(face, stone, 0, (y + bottom) / 2, z, 9.2, y - bottom, run / n + 0.02);
        box(face, coping, 0, y, z, 9.2, 0.065, run / n + 0.075);
      }
      const pitch = Math.atan2(h, run);
      for (const sign of [-1, 1]) {
        const stairSide = sign * 4.85;
        for (const dy of [0.08, 0.94]) {
          const rail = box(face, dy > 0.5 ? coping : stone, stairSide, top - h / 2 + dy, edge + run / 2,
            0.62, dy > 0.5 ? 0.16 : 0.74, Math.hypot(h, run) + 0.1);
          rail.rotation.x = pitch;
        }
        for (let j = 0; j <= 4; j++) {
          box(face, coping, stairSide, top - j * h / 4 + 0.59, edge + j * run / 4, 0.27, 0.85, 0.28);
        }

        const width = edge - 5.45;
        const center = sign * (width / 2 + 5.15);
        for (const dy of [0.15, 1.02]) {
          box(face, coping, center, top + dy, edge - 0.32, width, 0.2, 0.32);
        }
        const count = Math.ceil(width / 1.28);
        for (let j = 0; j <= count; j++) {
          const x = sign * (5.15 + j * width / count);
          const major = j % 3 === 0 || j === count;
          const size = major ? 0.39 : 0.19;
          box(face, coping, x, top + 0.6, edge - 0.32, size, major ? 1.35 : 0.8, size);
          if (major) box(face, coping, x, top + 1.31, edge - 0.32, 0.48, 0.18, 0.48);
        }
        // Inset rectangular stone panels break up the risers under the rails.
        for (let j = 0; j < 4; j++) {
          const x = sign * (5.45 + (j + 0.5) * (width - 0.65) / 4);
          box(face, course, x, bottom + h / 2, edge + 0.009, width / 4 - 0.51, h - 1.26, 0.06);
          box(face, stone, x, bottom + h / 2, edge + 0.053, width / 4 - 0.72, h - 1.45, 0.06);
        }
      }
    }
  }
}
