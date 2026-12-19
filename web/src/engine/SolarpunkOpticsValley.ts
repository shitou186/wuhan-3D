import * as THREE from 'three';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { SurfaceWeather } from './SurfaceWeather';
import { createHeroEzTree } from './VegetationBuilder';
import { OPTICS_VALLEY_SHOWCASE_CENTER } from './VerticalForestSystem';
import { WaterMaterialController } from './WaterShader';
import {
  createHorizontalMastGeometry,
  createHorizontalRotorGeometry,
  WindTurbineSystem,
} from './WindTurbineSystem';

/**
 * Hero Solarpunk Showcase District at Wuhan Optics Valley Science & Tech Corridor (10008, 5489).
 * Directly modeled after photographic Solarpunk reference architecture:
 *   - 178m central twisted sculpted white-exoskeleton Leaf Eco-Spire with rooftop wind turbines
 *   - 4 stacked "Bosco Verticale" cantilevered white-slab & timber-louver eco-towers wrapped in
 *     alpha-tested botanical leaf clusters & cascading hanging ivy curtains
 *   - 6 sweeping arched elevated green skybridges linking the towers above the passing eco-rail
 *   - 3 stepped green-roof terraced campus pavilions with 3D tilted photovoltaic solar canopies
 *   - Sunken stepped emerald eco-canal with white limestone weirs, stepping stones, curved
 *     timber-railed pedestrian promenade, wooden waterside pergola, and dense botanical park canopy
 *
 * Completely hidden (0 Draw Calls) when style !== 'solarpunk'.
 */

const BASE_X = OPTICS_VALLEY_SHOWCASE_CENTER[0];
const BASE_Y = 40.5;
const BASE_Z = OPTICS_VALLEY_SHOWCASE_CENTER[1];

interface FoliageCardInst {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  r: number;
  g: number;
  b: number;
}

interface VineCardInst {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  drop: number;
  r: number;
  g: number;
  b: number;
}

function createPlushShrubCardGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vOff = 0;
  for (const ry of [0, Math.PI / 3, -Math.PI / 3]) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const corners: [number, number, number, number][] = [
      [-0.56, 0.0, 0.02, 0.02],
      [0.56, 0.0, 0.48, 0.02],
      [0.56, 1.0, 0.48, 0.98],
      [-0.56, 1.0, 0.02, 0.98],
    ];
    for (const [lx, ly, u, v] of corners) {
      const px = lx * c;
      const pz = lx * s;
      pos.push(px, ly, pz);
      const nx = px * 1.1;
      const ny = 0.55 + (ly - 0.35) * 1.2;
      const nz = pz * 1.1 + 0.22;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uv.push(u, v);
    }
    idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  }
  // Top crown card for lush aerial fill
  for (const [px, py, pz, u, v] of [
    [-0.52, 0.68, -0.46, 0.02, 0.02],
    [0.52, 0.68, -0.46, 0.48, 0.02],
    [0.52, 0.74, 0.46, 0.48, 0.98],
    [-0.52, 0.74, 0.46, 0.02, 0.98],
  ]) {
    pos.push(px, py, pz);
    norm.push(0, 1, 0);
    uv.push(u, v);
  }
  idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function createHangingVineCardGeo(): THREE.BufferGeometry {
  const segs = 3;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const y = -t;
    const zOut = 0.08 + Math.sin(t * Math.PI) * 0.16;
    pos.push(-0.5, y, zOut, 0.5, y, zOut);
    norm.push(-0.1, 0.25, 0.95, 0.1, 0.25, 0.95);
    uv.push(0.51, 1.0 - t, 0.99, 1.0 - t);
  }
  for (let k = 0; k < segs; k++) {
    const r0 = k * 2;
    const r1 = r0 + 2;
    idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Build swept curved ribbon with arbitrary 2D cross-section along a 3D spline. */
function buildCurvedSweep(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  profile: [number, number][]
): THREE.BufferGeometry {
  const ringLen = profile.length;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    right.crossVectors(tan, up).normalize();
    if (right.lengthSq() < 0.001) right.set(1, 0, 0);
    for (let j = 0; j < ringLen; j++) {
      const [lx, ly] = profile[j];
      pos.push(p.x + right.x * lx, p.y + ly, p.z + right.z * lx);
      const nl = Math.hypot(lx, ly) || 1;
      norm.push((right.x * lx) / nl, ly / nl, (right.z * lx) / nl);
      uv.push(t * 16, j / ringLen);
    }
  }
  for (let i = 0; i < samples; i++) {
    const baseA = i * ringLen;
    const baseB = (i + 1) * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      idx.push(baseA + j, baseB + j, baseA + jNext, baseA + jNext, baseB + j, baseB + jNext);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Procedural warm travertine limestone paving texture for the Optics Valley eco-plaza. */
function createPlazaPavingTexture(): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#cfc5b2';
  ctx.fillRect(0, 0, S, S);
  let state = 3391;
  const rand = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const step = 32;
  for (let y = 0; y < S; y += step) {
    const off = ((y / step) % 2) * (step * 0.5);
    for (let x = -step; x < S; x += step) {
      const v = Math.floor(194 + (rand() - 0.5) * 26);
      ctx.fillStyle = `rgb(${v + 8},${v + 1},${v - 12})`;
      ctx.fillRect(x + off + 1.5, y + 1.5, step - 2.5, step - 2.5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export class SolarpunkOpticsValley {
  public readonly root = new THREE.Group();
  private readonly windUniform = { value: 0 };
  private readonly plazaTex: THREE.CanvasTexture;
  private readonly nightGlowMats: THREE.MeshStandardMaterial[] = [];
  private readonly staticGroup = new THREE.Group();
  private readonly waterGroup = new THREE.Group();
  private readonly treesGroup = new THREE.Group();
  private readonly shrubInst: THREE.InstancedMesh;
  private readonly vineInst: THREE.InstancedMesh;
  private readonly turbineMastInst: THREE.InstancedMesh;
  private readonly turbineRotorInst: THREE.InstancedMesh;
  private active = false;

  constructor(
    surfaces: SurfaceWeather,
    foliageAtlas: THREE.Texture,
    waterCtrl: WaterMaterialController,
    windTurbines: WindTurbineSystem
  ) {
    this.root.name = 'SolarpunkOpticsValleyShowcase';
    this.root.position.set(BASE_X, BASE_Y, BASE_Z);
    this.root.visible = false;

    // Architectural PBR Palette (matching Reference Images 1 & 2)
    const whiteSlabMat = new THREE.MeshStandardMaterial({
      color: '#f5f1e8',
      roughness: 0.42,
      metalness: 0.04,
      envMapIntensity: 0.72,
    });
    this.plazaTex = createPlazaPavingTexture();
    const stonePlazaMat = new THREE.MeshStandardMaterial({
      map: this.plazaTex,
      color: '#e5dccb',
      roughness: 0.78,
      metalness: 0.03,
    });
    const canalBedMat = new THREE.MeshStandardMaterial({
      color: '#0f2622',
      roughness: 0.92,
      metalness: 0.02,
    });
    const lawnMat = new THREE.MeshStandardMaterial({
      color: '#2d521e',
      roughness: 0.88,
      metalness: 0.02,
    });
    lawnMat.userData.surface = 'vegetation';

    const timberMat = new THREE.MeshStandardMaterial({
      color: '#9c5d2c',
      roughness: 0.64,
      metalness: 0.04,
    });
    const darkGlassMat = new THREE.MeshStandardMaterial({
      color: '#132633',
      roughness: 0.12,
      metalness: 0.86,
      envMapIntensity: 1.75,
      emissive: new THREE.Color('#ffda96'),
      emissiveIntensity: 0.06,
    });
    this.nightGlowMats.push(darkGlassMat);

    const warmInteriorMat = new THREE.MeshStandardMaterial({
      color: '#3c3123',
      emissive: new THREE.Color('#ffcf78'),
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.18,
    });
    this.nightGlowMats.push(warmInteriorMat);

    const pvBlueMat = new THREE.MeshStandardMaterial({
      color: '#14284a',
      roughness: 0.14,
      metalness: 0.90,
      envMapIntensity: 1.7,
    });

    const shrubs: FoliageCardInst[] = [];
    const vines: VineCardInst[] = [];
    const turbines: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];

    const leafPalette: [number, number, number][] = [
      [0.74, 0.86, 0.62],
      [0.84, 0.94, 0.68],
      [0.92, 0.98, 0.74],
      [0.66, 0.78, 0.54],
    ];
    let randState = 20269;
    const rand = () => {
      randState = (Math.imul(1664525, randState) + 1013904223) >>> 0;
      return randState / 4294967296;
    };

    const addShrub = (x: number, y: number, z: number, sx: number, sy: number, sz = sx) => {
      const c = leafPalette[Math.floor(rand() * leafPalette.length)];
      const j = (rand() - 0.5) * 0.14;
      shrubs.push({
        x, y, z, yaw: rand() * Math.PI * 2, sx, sy, sz,
        r: c[0] + j, g: c[1] + j, b: c[2] + j * 0.5,
      });
    };
    const addVine = (x: number, y: number, z: number, yaw: number, w: number, drop: number) => {
      const c = leafPalette[Math.floor(rand() * leafPalette.length)];
      vines.push({ x, y, z, yaw, w, drop, r: c[0], g: c[1], b: c[2] });
    };

    // -------------------------------------------------------------------------
    // 1. Terraced Eco-Campus Base Plinth, Stepped Canal & Lagoon
    // -------------------------------------------------------------------------
    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(186, 194, 13.5, 40), stonePlazaMat);
    basePlinth.position.set(0, -6.75, 0);
    basePlinth.receiveShadow = true;
    this.staticGroup.add(basePlinth);

    // Lush landscaped park islands across the campus plinth
    const parkPlots: [number, number, number, number, number][] = [
      [-92, 68, 44, 0.35, 32],
      [88, 72, 48, 0.35, 36],
      [-118, -32, 38, 0.35, 44],
      [115, 22, 36, 0.35, 34],
      [42, 82, 34, 0.35, 24],
      [-34, -112, 54, 0.35, 32],
    ];
    for (const [px, pz, r1, h, r2] of parkPlots) {
      const plot = new THREE.Mesh(new THREE.CylinderGeometry(r1, r1 + 1.5, h, 18), lawnMat);
      plot.scale.set(1, 1, r2 / r1);
      plot.position.set(px, h * 0.5, pz);
      plot.receiveShadow = true;
      this.staticGroup.add(plot);
    }

    // Winding sunken stepped Eco-Canal + Eastern Eco-Lagoon using project's WaterMaterialController!
    const canalCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-82, 0, 118),
      new THREE.Vector3(-36, 0, 74),
      new THREE.Vector3(-6, 0, 46),
      new THREE.Vector3(24, 0, 26),
      new THREE.Vector3(64, 0, 2),
      new THREE.Vector3(114, 0, -28),
      new THREE.Vector3(156, 0, -56),
    ]);
    const canalSamples = 48;
    const wPos: number[] = [];
    const bedPos: number[] = [];
    const wShore: number[] = [];
    const wType: number[] = [];
    const wIdx: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3();

    for (let i = 0; i <= canalSamples; i++) {
      const t = i / canalSamples;
      const p = canalCurve.getPointAt(t);
      const tan = canalCurve.getTangentAt(t).normalize();
      right.crossVectors(tan, up).normalize();
      // Wide crystal emerald canal opening into an eastern lagoon (clear of z-fighting!)
      const halfW = 11.5 + THREE.MathUtils.smoothstep(t, 0.50, 0.95) * 30.0;
      const waterY = 0.62;
      const bedY = 0.18;

      const baseV = i * 3;
      wPos.push(
        p.x - right.x * halfW, waterY, p.z - right.z * halfW,
        p.x, waterY, p.z,
        p.x + right.x * halfW, waterY, p.z + right.z * halfW
      );
      bedPos.push(
        p.x - right.x * (halfW + 0.6), bedY, p.z - right.z * (halfW + 0.6),
        p.x, bedY, p.z,
        p.x + right.x * (halfW + 0.6), bedY, p.z + right.z * (halfW + 0.6)
      );
      wShore.push(1.2, Math.min(48, halfW * 1.4), 1.2);
      wType.push(3, 3, 3);

      if (i < canalSamples) {
        wIdx.push(
          baseV, baseV + 3, baseV + 1,
          baseV + 1, baseV + 3, baseV + 4,
          baseV + 1, baseV + 4, baseV + 2,
          baseV + 2, baseV + 4, baseV + 5
        );
      }
      if (i % 2 === 0) {
        const yaw = Math.atan2(tan.x, tan.z);
        for (const side of [-1, 1]) {
          const curb = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.95, 8.6), stonePlazaMat);
          curb.position.set(p.x + right.x * (halfW + 0.9) * side, 0.48, p.z + right.z * (halfW + 0.9) * side);
          curb.rotation.y = yaw;
          curb.receiveShadow = true;
          this.staticGroup.add(curb);

          if (rand() < 0.72) {
            addShrub(
              p.x + right.x * (halfW + 2.4) * side,
              0.75,
              p.z + right.z * (halfW + 2.4) * side,
              3.8 + rand() * 2.4,
              2.4 + rand() * 1.8
            );
          }
        }
      }
    }

    const bedGeo = new THREE.BufferGeometry();
    bedGeo.setAttribute('position', new THREE.Float32BufferAttribute(bedPos, 3));
    bedGeo.setIndex(wIdx);
    bedGeo.computeVertexNormals();
    this.staticGroup.add(new THREE.Mesh(bedGeo, canalBedMat));

    const canalGeo = new THREE.BufferGeometry();
    canalGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    canalGeo.setAttribute('aShoreDist', new THREE.Float32BufferAttribute(wShore, 1));
    canalGeo.setAttribute('aWaterType', new THREE.Float32BufferAttribute(wType, 1));
    canalGeo.setIndex(wIdx);
    const canalWaterMesh = new THREE.Mesh(canalGeo, waterCtrl.material);
    canalWaterMesh.renderOrder = 2;
    this.waterGroup.add(canalWaterMesh);

    // Stepping stones & white stone cascade weirs across the foreground canal (Reference Image 2!)
    for (const stT of [0.22, 0.34, 0.44]) {
      const p = canalCurve.getPointAt(stT);
      const tan = canalCurve.getTangentAt(stT).normalize();
      right.crossVectors(tan, up).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      if (stT === 0.34) {
        for (let k = -4; k <= 4; k++) {
          const stone = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.75, 1.45), whiteSlabMat);
          stone.position.set(p.x + right.x * k * 2.3, 0.42, p.z + right.z * k * 2.3);
          stone.rotation.y = yaw;
          this.staticGroup.add(stone);
        }
      } else {
        const weir = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.72, 1.0), whiteSlabMat);
        weir.position.set(p.x, 0.40, p.z);
        weir.rotation.y = yaw;
        this.staticGroup.add(weir);
      }
    }

    // -------------------------------------------------------------------------
    // 2. Curved Elevated Pedestrian Walkway + Timber Pergola Pavilion (Reference Image 2!)
    // -------------------------------------------------------------------------
    const walkwayCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-44, 4.2, 86),
      new THREE.Vector3(-24, 4.2, 62),
      new THREE.Vector3(-14, 4.2, 34),
      new THREE.Vector3(-28, 4.2, 4),
      new THREE.Vector3(-56, 4.2, -8),
    ]);
    const walkDeck = new THREE.Mesh(
      buildCurvedSweep(walkwayCurve, 36, [
        [-3.2, -0.45],
        [3.2, -0.45],
        [3.4, 0.35],
        [-3.4, 0.35],
      ]),
      whiteSlabMat
    );
    walkDeck.castShadow = true;
    walkDeck.receiveShadow = true;
    this.staticGroup.add(walkDeck);

    // Warm curved timber handrail & soffit accent along the pedestrian walkway
    const walkRailL = new THREE.Mesh(
      buildCurvedSweep(walkwayCurve, 36, [
        [-3.35, 1.28],
        [-3.08, 1.28],
        [-3.08, 1.48],
        [-3.35, 1.48],
      ]),
      timberMat
    );
    const walkRailR = new THREE.Mesh(
      buildCurvedSweep(walkwayCurve, 36, [
        [3.08, 1.28],
        [3.35, 1.28],
        [3.35, 1.48],
        [3.08, 1.48],
      ]),
      timberMat
    );
    const walkSoffit = new THREE.Mesh(
      buildCurvedSweep(walkwayCurve, 36, [
        [-2.8, -0.68],
        [2.8, -0.68],
        [2.8, -0.44],
        [-2.8, -0.44],
      ]),
      timberMat
    );
    this.staticGroup.add(walkRailL, walkRailR, walkSoffit);

    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const p = walkwayCurve.getPointAt(t);
      const tan = walkwayCurve.getTangentAt(t).normalize();
      right.crossVectors(tan, up).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      if (i % 3 === 0) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 4.2, 8), whiteSlabMat);
        col.position.set(p.x, 2.0, p.z);
        this.staticGroup.add(col);
      }
      // Lush planter greenery & trailing vines along the curved walkway edge!
      addShrub(p.x + right.x * 2.6, 4.4, p.z + right.z * 2.6, 3.0, 1.8, 2.2);
      addVine(p.x + right.x * 3.35, 4.4, p.z + right.z * 3.35, yaw + Math.PI * 0.5, 4.8, 3.6);
      addVine(p.x - right.x * 3.35, 4.4, p.z - right.z * 3.35, yaw - Math.PI * 0.5, 4.8, 3.2);
    }

    // Waterside warm timber cafe pergola pavilion (bottom-right of Reference Image 2!)
    const pergX = 14;
    const pergZ = 48;
    for (const [dx, dz] of [[-4.5, -3.5], [4.5, -3.5], [-4.5, 3.5], [4.5, 3.5]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.38, 4.4, 0.38), timberMat);
      post.position.set(pergX + dx, 2.2, pergZ + dz);
      this.staticGroup.add(post);
    }
    for (let s = -4; s <= 4; s++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.24, 0.36), timberMat);
      beam.position.set(pergX, 4.45, pergZ + s * 0.92);
      this.staticGroup.add(beam);
    }
    const benchDeck = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.35, 9.2), timberMat);
    benchDeck.position.set(pergX, 0.18, pergZ);
    this.staticGroup.add(benchDeck);

    // -------------------------------------------------------------------------
    // 3. Central 178m Twisted Sculpted Leaf Eco-Spire (Hero Centerpiece of Reference Image 1!)
    // -------------------------------------------------------------------------
    const spireX = -12;
    const spireZ = -68;
    const spireTiers = 30;
    const spireH = 178;
    const spireSegH = spireH / spireTiers;

    for (let t = 0; t < spireTiers; t++) {
      const frac = t / spireTiers;
      const y = t * spireSegH;
      // Graceful aerodynamic leaf taper + gentle sculptural twist
      const taper = 1.0 - Math.pow(frac, 1.55) * 0.44;
      const rx = 20.5 * taper;
      const rz = 13.5 * taper;
      const twist = frac * 0.46;

      // Deep reflective dark blue-slate glass core
      const core = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, spireSegH + 0.15, 16), darkGlassMat);
      core.scale.set(rx * 0.92, 1, rz * 0.92);
      core.position.set(spireX, y + spireSegH * 0.5, spireZ);
      core.rotation.y = twist;
      core.castShadow = t < 24;
      core.receiveShadow = true;
      this.staticGroup.add(core);

      // Pure-white protruding horizontal cantilevered terrace ring every 2 floors
      if (t > 0 && t % 2 === 0) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.72, 18), whiteSlabMat);
        ring.scale.set(rx * 1.04, 1, rz * 1.04);
        ring.position.set(spireX, y, spireZ);
        ring.rotation.y = twist;
        this.staticGroup.add(ring);
      }

      // Sculptural diagonal sweeping white exo-ribs (leaf-petal silhouette like Reference Image 1!)
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const ribAng = twist + rIdx * Math.PI + Math.sin(frac * Math.PI) * 0.65;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(2.4, spireSegH * 1.22, 2.2), whiteSlabMat);
        rib.position.set(
          spireX + Math.cos(ribAng) * rx * 0.98,
          y + spireSegH * 0.5,
          spireZ + Math.sin(ribAng) * rz * 0.98
        );
        rib.rotation.y = -ribAng;
        this.staticGroup.add(rib);

        // Spiral botanical garden cascade climbing along the white exo-rib
        if (t >= 3 && t <= spireTiers - 2 && t % 2 === 1) {
          const ga = ribAng + 0.42;
          const gx = spireX + Math.cos(ga) * rx * 1.03;
          const gz = spireZ + Math.sin(ga) * rz * 1.03;
          addShrub(gx, y + 0.4, gz, 5.2 * taper, 4.4, 4.2 * taper);
          addVine(gx, y + 0.3, gz, Math.atan2(Math.cos(ga), Math.sin(ga)), 5.0 * taper, 5.6);
        }
      }
    }

    // Slanted landscaped green crown atop the 178m Hero Eco-Spire + 3 spinning white wind turbines!
    const crownCap = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 13.5, 4.5, 16), whiteSlabMat);
    crownCap.scale.set(1.0, 1.0, 0.68);
    crownCap.position.set(spireX, spireH + 1.0, spireZ);
    crownCap.rotation.z = 0.22;
    this.staticGroup.add(crownCap);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      addShrub(spireX + Math.cos(a) * 8.5, spireH + 1.8, spireZ + Math.sin(a) * 5.8, 5.2, 4.6);
    }
    turbines.push(
      { x: spireX - 5.5, y: spireH + 2.8, z: spireZ - 2.0, scale: 14.5, yaw: 0.62 },
      { x: spireX + 1.0, y: spireH + 3.8, z: spireZ + 1.5, scale: 16.0, yaw: 0.62 },
      { x: spireX + 6.5, y: spireH + 4.8, z: spireZ - 1.5, scale: 13.5, yaw: 0.62 }
    );

    // -------------------------------------------------------------------------
    // 4. Four Stacked "Bosco Verticale" Cantilevered Eco-Towers (Exact Image 1 & Image 2 Style!)
    // -------------------------------------------------------------------------
    const buildBoscoTower = (
      tx: number,
      tz: number,
      w: number,
      d: number,
      floors: number,
      rotY: number,
      turbineCount: number
    ) => {
      const floorH = 3.9;
      const totalH = floors * floorH;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const toLocal = (lx: number, lz: number): [number, number] => [
        tx + lx * cosR - lz * sinR,
        tz + lx * sinR + lz * cosR,
      ];

      // Deep dark reflective glazed structural core (recessed inside white cantilever slabs!)
      const core = new THREE.Mesh(new THREE.BoxGeometry(w * 0.80, totalH, d * 0.80), darkGlassMat);
      core.position.set(tx, totalH * 0.5, tz);
      core.rotation.y = rotY;
      core.castShadow = true;
      core.receiveShadow = true;
      this.staticGroup.add(core);

      // Warm lit ground-floor double-height retail/cafe lobby
      const lobby = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 7.2, d * 0.86), warmInteriorMat);
      lobby.position.set(tx, 3.6, tz);
      lobby.rotation.y = rotY;
      this.staticGroup.add(lobby);

      // Sculpted ground colonnade pillars (like Reference Image 2!)
      for (const sx of [-0.42, 0, 0.42]) {
        for (const sz of [-0.42, 0.42]) {
          const [px, pz] = toLocal(sx * w, sz * d);
          const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 7.6, 8), whiteSlabMat);
          pillar.position.set(px, 3.8, pz);
          this.staticGroup.add(pillar);
        }
      }

      // Every single floor gets a crisp protruding pure-white cantilevered terrace slab + timber soffit + dense greenery!
      for (let f = 2; f <= floors; f++) {
        const y = f * floorH;
        // Organic alternating cantilever terrace extension (Bosco Verticale stepped balcony rhythm!)
        const wave = (f % 3 === 0 ? 1.08 : f % 3 === 1 ? 1.0 : 1.04);
        const sw = w * wave;
        const sd = d * wave;

        const slab = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.62, sd), whiteSlabMat);
        slab.position.set(tx, y, tz);
        slab.rotation.y = rotY;
        slab.castShadow = f % 3 === 0;
        slab.receiveShadow = true;
        this.staticGroup.add(slab);

        // Warm cedar wood underside soffit (visible when looking up from street level in Image 2!)
        const soffit = new THREE.Mesh(new THREE.BoxGeometry(sw * 0.96, 0.22, sd * 0.96), timberMat);
        soffit.position.set(tx, y - 0.36, tz);
        soffit.rotation.y = rotY;
        this.staticGroup.add(soffit);

        // Vertical timber louver accent screens on alternating faces
        if (f % 2 === 0 && f < floors) {
          const side = f % 4 === 0 ? 1 : -1;
          const [lx, lz] = toLocal(side * w * 0.415, ((f % 3) - 1) * d * 0.22);
          const louver = new THREE.Mesh(new THREE.BoxGeometry(0.35, floorH * 0.84, d * 0.28), timberMat);
          louver.position.set(lx, y + floorH * 0.48, lz);
          louver.rotation.y = rotY;
          this.staticGroup.add(louver);
        }

        // Dense alpha-tested botanical foliage wrapping ALL 4 perimeter edges of the cantilever slab!
        if (f % 2 === 0 || f === floors) {
          const hw = sw * 0.5;
          const hd = sd * 0.5;
          const stepsX = Math.max(2, Math.round(sw / 7.5));
          const stepsZ = Math.max(2, Math.round(sd / 7.5));

          for (let ix = 0; ix < stepsX; ix++) {
            const lx = -hw + ((ix + 0.5) / stepsX) * sw;
            for (const sgn of [-1, 1]) {
              const [wx, wz] = toLocal(lx, sgn * (hd - 0.4));
              addShrub(wx, y + 0.28, wz, 5.4 + rand() * 2.4, 3.8 + rand() * 2.4);
              if (rand() < 0.68) {
                const faceYaw = Math.atan2(-sgn * sinR, sgn * cosR);
                addVine(wx, y + 0.25, wz, faceYaw, 5.8, 3.8 + rand() * 3.4);
              }
            }
          }
          for (let iz = 0; iz < stepsZ; iz++) {
            const lz = -hd + ((iz + 0.5) / stepsZ) * sd;
            for (const sgn of [-1, 1]) {
              const [wx, wz] = toLocal(sgn * (hw - 0.4), lz);
              addShrub(wx, y + 0.28, wz, 5.4 + rand() * 2.4, 3.8 + rand() * 2.4);
              if (rand() < 0.68) {
                const faceYaw = Math.atan2(sgn * cosR, sgn * sinR);
                addVine(wx, y + 0.25, wz, faceYaw, 5.8, 3.8 + rand() * 3.4);
              }
            }
          }
        }
      }

      // Lush green rooftop forest & spinning 3-blade white horizontal wind turbines!
      const roofLawn = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.5, d * 0.88), lawnMat);
      roofLawn.position.set(tx, totalH + 0.45, tz);
      roofLawn.rotation.y = rotY;
      this.staticGroup.add(roofLawn);

      for (let rt = 0; rt < 6; rt++) {
        const [wx, wz] = toLocal((rand() - 0.5) * w * 0.65, (rand() - 0.5) * d * 0.65);
        addShrub(wx, totalH + 0.6, wz, 5.6 + rand() * 2.5, 5.2 + rand() * 2.5);
      }
      for (let ti = 0; ti < turbineCount; ti++) {
        const offX = (ti - (turbineCount - 1) * 0.5) * (w * 0.34);
        const [wx, wz] = toLocal(offX, 0);
        turbines.push({ x: wx, y: totalH + 0.65, z: wz, scale: 12.5 + ti * 1.4, yaw: 0.62 });
      }
    };

    // Place the 4 iconic Bosco Verticale towers cleanly flanking the diagonal eco-rail!
    buildBoscoTower(-54, -22, 26, 24, 30, 0.24, 2); // Tower B (117m, NW foreground-left)
    buildBoscoTower(44, -4, 25, 24, 28, -0.18, 2);  // Tower D (109m, SE flanking rail)
    buildBoscoTower(-82, -78, 24, 22, 22, 0.32, 2); // Tower C (86m, Far-NW)
    buildBoscoTower(74, 48, 24, 20, 19, -0.26, 2);  // Tower E (74m, East-South)

    // -------------------------------------------------------------------------
    // 5. Sweeping Arched Planted Skybridges Linking the Towers (Reference Image 1 & Image 2!)
    // -------------------------------------------------------------------------
    const addArchedSkybridge = (
      ax: number, az: number, bx: number, bz: number, y: number, archLift: number, width = 6.2
    ) => {
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      // Gentle horizontal curve for organic futuristic architecture
      const perpX = -dz / len;
      const perpZ = dx / len;
      const bend = len * 0.10;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ax, y, az),
        new THREE.Vector3(mx + perpX * bend, y + archLift, mz + perpZ * bend),
        new THREE.Vector3(bx, y, bz),
      ]);
      const hw = width * 0.5;
      const deck = new THREE.Mesh(
        buildCurvedSweep(curve, 18, [
          [-hw, -0.45],
          [hw, -0.45],
          [hw + 0.35, 0.65],
          [-hw - 0.35, 0.65],
        ]),
        whiteSlabMat
      );
      deck.castShadow = true;
      deck.receiveShadow = true;
      const soffit = new THREE.Mesh(
        buildCurvedSweep(curve, 18, [
          [-hw * 0.85, -0.95],
          [hw * 0.85, -0.95],
          [hw * 0.85, -0.44],
          [-hw * 0.85, -0.44],
        ]),
        timberMat
      );
      this.staticGroup.add(deck, soffit);

      const segs = Math.max(5, Math.round(len / 8.5));
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const p = curve.getPointAt(t);
        const tan = curve.getTangentAt(t).normalize();
        right.crossVectors(tan, up).normalize();
        const yaw = Math.atan2(tan.x, tan.z);
        for (const sgn of [-1, 1]) {
          const sx = p.x + right.x * (hw + 0.1) * sgn;
          const sz = p.z + right.z * (hw + 0.1) * sgn;
          addShrub(sx, p.y + 0.65, sz, 4.6, 3.6);
          addVine(sx, p.y + 0.4, sz, yaw + sgn * Math.PI * 0.5, 6.2, 5.2 + rand() * 3.8);
        }
      }
    };

    // Multi-level skybridges arching OVER the eco-rail & connecting the tower cluster!
    addArchedSkybridge(-54, -22, -12, -68, 48, 2.2, 6.4); // Tower B <-> Hero Spire (mid)
    addArchedSkybridge(-54, -22, -12, -68, 84, 2.4, 5.8); // Tower B <-> Hero Spire (high)
    addArchedSkybridge(-82, -78, -54, -22, 38, 1.8, 5.8); // Tower C <-> Tower B
    addArchedSkybridge(-54, -22, 44, -4, 34, 3.2, 6.6);   // Tower B <-> Tower D (sweeping right over canal & eco-rail!)
    addArchedSkybridge(-12, -68, 44, -4, 66, 2.6, 6.2);   // Hero Spire <-> Tower D (high skybridge!)
    addArchedSkybridge(44, -4, 74, 48, 44, 2.0, 5.6);     // Tower D <-> Tower E

    // -------------------------------------------------------------------------
    // 6. Stepped Green-Roof Terraced Pavilions + 3D Tilted Blue Solar Canopies (Image 1 Foreground!)
    // -------------------------------------------------------------------------
    const buildSteppedPavilion = (
      px: number,
      pz: number,
      w: number,
      d: number,
      tiers: number,
      rotY: number
    ) => {
      const th = 4.2;
      for (let t = 0; t < tiers; t++) {
        const shrink = 1.0 - t * 0.16;
        const tw = w * shrink;
        const td = d * shrink;
        const y = t * th;
        const glass = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.88, th - 0.5, td * 0.88), darkGlassMat);
        glass.position.set(px, y + th * 0.5, pz);
        glass.rotation.y = rotY;
        glass.castShadow = true;
        glass.receiveShadow = true;

        const slab = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.58, td), whiteSlabMat);
        slab.position.set(px, y + th, pz);
        slab.rotation.y = rotY;
        slab.receiveShadow = true;

        const grass = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.90, 0.32, td * 0.90), lawnMat);
        grass.position.set(px, y + th + 0.36, pz);
        grass.rotation.y = rotY;
        this.staticGroup.add(glass, slab, grass);

        // Perimeter shrubs around stepped terrace roof
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        for (const [ox, oz] of [[-tw * 0.42, td * 0.42], [tw * 0.42, td * 0.42], [-tw * 0.42, -td * 0.42], [tw * 0.42, -td * 0.42]]) {
          addShrub(px + ox * cosR - oz * sinR, y + th + 0.45, pz + ox * sinR + oz * cosR, 4.4, 3.0);
        }
      }

      // Prominent 3D tilted blue photovoltaic roof pergola crowning the top terrace!
      const topY = tiers * th + 0.55;
      const topW = w * (1.0 - (tiers - 1) * 0.16) * 0.72;
      const topD = d * (1.0 - (tiers - 1) * 0.16) * 0.62;
      const pvGrp = new THREE.Group();
      pvGrp.position.set(px, topY, pz);
      pvGrp.rotation.y = rotY;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(topW, 0.22, topD), pvBlueMat);
      panel.position.y = 2.6;
      panel.rotation.x = 0.32;
      pvGrp.add(panel);
      for (const [lx, lz] of [[-topW * 0.42, -topD * 0.36], [topW * 0.42, -topD * 0.36], [-topW * 0.42, topD * 0.36], [topW * 0.42, topD * 0.36]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.6, 0.32), whiteSlabMat);
        leg.position.set(lx, 1.3, lz);
        pvGrp.add(leg);
      }
      this.staticGroup.add(pvGrp);
    };

    buildSteppedPavilion(22, 82, 34, 24, 5, 0.22);   // Foreground-center terraced block (like Image 1 bottom-center!)
    buildSteppedPavilion(-74, 44, 32, 26, 6, -0.18); // Left stepped podium block
    buildSteppedPavilion(92, -52, 36, 26, 7, 0.12);  // Eastern lagoon stepped terrace pavilion

    // -------------------------------------------------------------------------
    // 7. Dense Lush Ground-Level Botanical Forest Parkland (EZ-Tree Broadleaves!)
    // -------------------------------------------------------------------------
    const parkTrees: [number, number, number, 'Oak Large' | 'Oak Medium' | 'Ash Large' | 'Bush 1'][] = [
      [-58, 72, 16, 'Oak Large'], [-72, 84, 14, 'Ash Large'], [-38, 92, 13, 'Oak Medium'],
      [-18, 96, 15, 'Oak Large'], [6, 98, 12, 'Oak Medium'], [48, 92, 16, 'Oak Large'],
      [68, 86, 15, 'Ash Large'], [84, 68, 13, 'Oak Medium'], [104, 48, 16, 'Oak Large'],
      [108, 14, 15, 'Ash Large'], [48, 36, 13, 'Oak Medium'], [32, 46, 11, 'Oak Medium'],
      [-2, 62, 12, 'Ash Large'], [-12, 76, 11, 'Oak Medium'], [-44, 28, 14, 'Oak Large'],
      [-64, 14, 15, 'Oak Large'], [-88, 12, 16, 'Ash Large'], [-108, -16, 17, 'Oak Large'],
      [-112, -52, 16, 'Ash Large'], [-54, -108, 17, 'Oak Large'], [-18, -114, 16, 'Ash Large'],
      [24, -102, 15, 'Oak Large'], [58, -74, 16, 'Oak Large'], [118, -82, 15, 'Ash Large'],
      [132, -16, 14, 'Oak Medium'], [-96, 54, 14, 'Oak Medium'], [-82, 102, 15, 'Oak Large'],
      [56, 18, 12, 'Oak Medium'], [26, 12, 11, 'Bush 1'], [-34, 48, 10, 'Bush 1'],
      // Dense sunlit urban park canopy framing foreground & plaza rim (Image 1 & Image 2 richness)
      [-116, 86, 18, 'Oak Large'], [-102, 112, 17, 'Ash Large'], [-64, 118, 16, 'Oak Large'],
      [-26, 124, 18, 'Oak Large'], [12, 122, 16, 'Ash Large'], [48, 118, 17, 'Oak Large'],
      [88, 106, 18, 'Oak Large'], [118, 84, 17, 'Ash Large'], [134, 48, 16, 'Oak Large'],
      [-126, 46, 17, 'Oak Large'], [-134, 8, 16, 'Ash Large'], [2, 30, 11, 'Oak Medium'],
      [34, 62, 13, 'Ash Large'], [-16, 54, 11, 'Oak Medium'], [62, 56, 13, 'Oak Medium'],
      [-48, 86, 15, 'Oak Large'],
    ];
    parkTrees.forEach(([px, pz, h, preset], i) => {
      const t = createHeroEzTree(preset, h, '#284a1c', 701 + i * 37);
      t.position.set(px, 0.2, pz);
      t.rotation.y = i * 1.17;
      this.treesGroup.add(t);
    });

    // Optimize static meshes by material (massive draw-call reduction!)
    optimizeStaticGroup(this.staticGroup);
    surfaces.applyToStructures(this.staticGroup);
    optimizeStaticGroup(this.treesGroup);
    surfaces.applyToStructures(this.treesGroup);

    // Build shared alpha-tested botanical shrub & cascading vine InstancedMeshes
    const shrubMat = new THREE.MeshStandardMaterial({
      map: foliageAtlas,
      color: '#ffffff',
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });
    shrubMat.customProgramCacheKey = () => 'sp_hero_shrub';
    shrubMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float m = smoothstep(0.15, 1.0, position.y);
             float ph = uWindTime * 1.45 + ip.x * 0.06 + ip.z * 0.05 + ip.y * 0.07;
             transformed.x += sin(ph) * 0.035 * m;
             transformed.z += cos(ph * 0.85) * 0.025 * m;
           #endif`
        );
    };
    surfaces.apply(shrubMat, 'vegetation');

    const vineMat = new THREE.MeshStandardMaterial({
      map: foliageAtlas,
      color: '#ffffff',
      alphaTest: 0.30,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });
    vineMat.customProgramCacheKey = () => 'sp_hero_vine';
    vineMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float m = smoothstep(0.05, 1.0, -position.y);
             float ph = uWindTime * 1.65 + ip.x * 0.07 + ip.z * 0.06 + ip.y * 0.09;
             transformed.x += sin(ph) * 0.11 * m;
             transformed.z += cos(ph * 0.9) * 0.08 * m;
           #endif`
        );
    };
    surfaces.apply(vineMat, 'vegetation');

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();

    this.shrubInst = new THREE.InstancedMesh(createPlushShrubCardGeo(), shrubMat, Math.max(1, shrubs.length));
    shrubs.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.sx, s.sy, s.sz);
      dummy.updateMatrix();
      this.shrubInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setRGB(s.r, s.g, s.b);
      this.shrubInst.setColorAt(i, tmpCol);
    });
    this.shrubInst.instanceMatrix.needsUpdate = true;
    if (this.shrubInst.instanceColor) this.shrubInst.instanceColor.needsUpdate = true;
    this.shrubInst.receiveShadow = true;

    this.vineInst = new THREE.InstancedMesh(createHangingVineCardGeo(), vineMat, Math.max(1, vines.length));
    vines.forEach((v, i) => {
      dummy.position.set(v.x, v.y, v.z);
      dummy.rotation.set(0, v.yaw, 0);
      dummy.scale.set(v.w, v.drop, 1.0);
      dummy.updateMatrix();
      this.vineInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setRGB(v.r, v.g, v.b);
      this.vineInst.setColorAt(i, tmpCol);
    });
    this.vineInst.instanceMatrix.needsUpdate = true;
    if (this.vineInst.instanceColor) this.vineInst.instanceColor.needsUpdate = true;
    this.vineInst.receiveShadow = true;

    // Rooftop 3-blade spinning horizontal wind turbines sharing WindTurbineSystem's GPU spin material!
    this.turbineMastInst = new THREE.InstancedMesh(
      createHorizontalMastGeometry(),
      windTurbines.mastMat,
      Math.max(1, turbines.length)
    );
    this.turbineRotorInst = new THREE.InstancedMesh(
      createHorizontalRotorGeometry(),
      windTurbines.rotorMat,
      Math.max(1, turbines.length)
    );
    turbines.forEach((tb, i) => {
      dummy.position.set(tb.x, tb.y, tb.z);
      dummy.rotation.set(0, tb.yaw, 0);
      dummy.scale.setScalar(tb.scale);
      dummy.updateMatrix();
      this.turbineMastInst.setMatrixAt(i, dummy.matrix);
      this.turbineRotorInst.setMatrixAt(i, dummy.matrix);
    });
    this.turbineMastInst.instanceMatrix.needsUpdate = true;
    this.turbineRotorInst.instanceMatrix.needsUpdate = true;

    this.root.add(
      this.staticGroup,
      this.waterGroup,
      this.treesGroup,
      this.shrubInst,
      this.vineInst,
      this.turbineMastInst,
      this.turbineRotorInst
    );
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.root.visible = active;
  }

  public setNightFactor(f: number): void {
    this.nightGlowMats[0].emissiveIntensity = 0.04 + f * 0.42;
    this.nightGlowMats[1].emissiveIntensity = 0.25 + f * 1.15;
  }

  public update(elapsed: number): void {
    if (!this.active) return;
    this.windUniform.value = elapsed;
  }

  public dispose(): void {
    for (const grp of [this.staticGroup, this.waterGroup, this.treesGroup]) {
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
    }
    this.shrubInst.geometry.dispose();
    (this.shrubInst.material as THREE.Material).dispose();
    this.vineInst.geometry.dispose();
    (this.vineInst.material as THREE.Material).dispose();
    this.turbineMastInst.geometry.dispose();
    this.turbineRotorInst.geometry.dispose();
    this.plazaTex.dispose();
  }
}
