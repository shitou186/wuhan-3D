import * as THREE from 'three';
import { ChunkData } from '../types/wuhan';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Solarpunk V2 Architectural Vertical Forest, Wrap-Around Cantilever Slabs,
 * Planted Green Skybridges & 3D Tilted Rooftop Solar Canopies.
 *
 * Replaces low-poly blocky geometry with:
 *  - Continuous 3D pure-white cantilevered terrace slabs with warm timber undersides
 *  - Alpha-tested photographic botanical leaf-spray shrub clusters & cascading ivy curtains
 *  - Elevated planted skybridges spanning between nearby modern towers
 *  - 3D tilted glossy photovoltaic rooftop pergolas
 *
 * Strictly skips historic districts (matIdx 5..9), pitched roofs (roofStyle >= 2),
 * Tier 0 cultural landmarks, and the Optics Valley Hero Showcase footprint (rendered by SolarpunkOpticsValley).
 * Zero Draw Calls when style !== 'solarpunk'.
 */

/** Shared Optics Valley Hero Showcase exclusion center & radius (in Wuhan ENU meters). */
export const OPTICS_VALLEY_SHOWCASE_CENTER: [number, number] = [10008, 5489];
export const OPTICS_VALLEY_SHOWCASE_RADIUS = 195;

interface SlabRec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  len: number;
  depth: number;
}

interface FoliageRec {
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

interface VineRec {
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

interface SkybridgeRec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  len: number;
  w: number;
}

interface SolarRackRec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}

interface ChunkVerticalData {
  slabs: SlabRec[];
  shrubs: FoliageRec[];
  vines: VineRec[];
  trees: FoliageRec[];
  skybridges: SkybridgeRec[];
  solarRacks: SolarRackRec[];
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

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
  if (area2 > 0) pts.reverse();
  return pts;
}

/**
 * Shared procedural 512x512 alpha-tested botanical foliage atlas:
 *   - Left half  (u in [0.0, 0.5]): dense rounded broadleaf bush & tree crown spray
 *   - Right half (u in [0.5, 1.0]): cascading hanging ivy / trailing vine curtain
 */
export function createSolarpunkFoliageAtlas(): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  let state = 7193;
  const rand = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  // Left half: lush broadleaf shrub / crown cluster (deep olive-forest base -> sunlit warm-olive outer leaves)
  const cx = 128;
  const cy = 266;
  for (let i = 0; i < 620; i++) {
    const a = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 114;
    const lx = cx + Math.cos(a) * rad * 1.02;
    const ly = cy + Math.sin(a) * rad * 1.65;
    if (lx < 8 || lx > 248 || ly < 14 || ly > 498) continue;

    // Top & outer leaves catch warm sunlight; core & underside hold deep botanical shadow
    const heightLit = 1.0 - (ly - 14) / 484;
    const rimLit = Math.min(1, rad / 114);
    const shade = 0.42 + heightLit * 0.40 + rimLit * 0.16 + (rand() - 0.5) * 0.18;
    const r = Math.round(Math.min(255, (74 + 78 * shade) * 0.92));
    const g = Math.round(Math.min(255, (108 + 94 * shade) * 0.95));
    const b = Math.round(Math.min(255, (44 + 44 * shade) * 0.84));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.ellipse(lx, ly, 6 + rand() * 8.5, 3.2 + rand() * 4.5, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Right half: cascading hanging ivy curtain pinned at top (y=0) tapering into delicate leafy strands
  const strands = 18;
  for (let s = 0; s < strands; s++) {
    const sx = 264 + (s / (strands - 1)) * 238 + (rand() - 0.5) * 8;
    const len = 260 + rand() * 238;
    ctx.strokeStyle = 'rgba(42, 68, 28, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx, 2);
    for (let y = 8; y < len; y += 12) {
      const wx = sx + Math.sin(y * 0.032 + s * 1.4) * 7.5;
      ctx.lineTo(wx, y);
    }
    ctx.stroke();

    for (let y = 4; y < len; y += 6.5) {
      const t = y / len;
      const wx = sx + Math.sin(y * 0.032 + s * 1.4) * 7.5 + (rand() - 0.5) * 14 * (1 - t * 0.4);
      const shade = 0.46 + (1 - t) * 0.25 + rand() * 0.34;
      const r = Math.round(Math.min(255, 68 + 80 * shade));
      const g = Math.round(Math.min(255, 102 + 96 * shade));
      const b = Math.round(Math.min(255, 42 + 40 * shade));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      const lw = (5.2 + rand() * 4.2) * (1 - t * 0.35);
      const lh = (3.4 + rand() * 2.8) * (1 - t * 0.35);
      ctx.beginPath();
      ctx.ellipse(wx, y, lw, lh, (rand() - 0.5) * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function mergeColoredParts(
  parts: { geo: THREE.BufferGeometry; col: [number, number, number]; aoBase: number; aoGain: number }[]
): THREE.BufferGeometry {
  let totalV = 0;
  let totalI = 0;
  for (const p of parts) {
    totalV += p.geo.attributes.position.count;
    totalI += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  const idx = new Uint32Array(totalI);
  let vOff = 0;
  let iOff = 0;

  for (const pt of parts) {
    const g = pt.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const py = p.getY(i);
      pos[(vOff + i) * 3] = p.getX(i);
      pos[(vOff + i) * 3 + 1] = py;
      pos[(vOff + i) * 3 + 2] = p.getZ(i);
      norm[(vOff + i) * 3] = n.getX(i);
      norm[(vOff + i) * 3 + 1] = n.getY(i);
      norm[(vOff + i) * 3 + 2] = n.getZ(i);
      const ao = THREE.MathUtils.clamp(pt.aoBase + py * pt.aoGain, 0.35, 1.15);
      col[(vOff + i) * 3] = pt.col[0] * ao;
      col[(vOff + i) * 3 + 1] = pt.col[1] * ao;
      col[(vOff + i) * 3 + 2] = pt.col[2] * ao;
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[iOff + i] = g.index.getX(i) + vOff;
      iOff += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) idx[iOff + i] = vOff + i;
      iOff += p.count;
    }
    vOff += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** 3D protruding pure-white cantilevered balcony terrace slab with warm timber soffit (local X=along wall, Z=outward). */
function createCantileverSlabGeometry(): THREE.BufferGeometry {
  const fascia = new THREE.BoxGeometry(1.0, 0.52, 1.0);
  fascia.translate(0, 0.0, 0.46);
  const soffit = new THREE.BoxGeometry(0.98, 0.14, 0.92);
  soffit.translate(0, -0.30, 0.42);
  return mergeColoredParts([
    { geo: fascia, col: [0.96, 0.94, 0.90], aoBase: 0.95, aoGain: 0.14 },
    { geo: soffit, col: [0.58, 0.38, 0.21], aoBase: 0.65, aoGain: 0.10 },
  ]);
}

/** Crossed 3-plane botanical leaf-cluster card with outward-wrapped normals for plush 3D foliage lighting. */
function createBotanicalShrubCardGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vOff = 0;

  const planes: [number, number, number][] = [
    [0, 0, 0],
    [Math.PI / 3, 0.05, 0],
    [-Math.PI / 3, -0.05, 0],
  ];

  for (const [ry, ox, oz] of planes) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const corners: [number, number, number, number][] = [
      [-0.55, 0.0, 0.02, 0.02],
      [0.55, 0.0, 0.48, 0.02],
      [0.55, 1.0, 0.48, 0.98],
      [-0.55, 1.0, 0.02, 0.98],
    ];
    for (const [lx, ly, u, v] of corners) {
      const px = lx * c + ox;
      const pz = lx * s + oz;
      pos.push(px, ly, pz);
      // Spherical outward normals prevent flat dark card seams
      const nx = px * 1.1;
      const ny = 0.55 + (ly - 0.35) * 1.2;
      const nz = pz * 1.1 + 0.25;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uv.push(u, v);
    }
    idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  }

  // Soft angled top cap card so aerial views see lush rounded crown tops
  const topCorners: [number, number, number, number, number][] = [
    [-0.52, 0.66, -0.42, 0.02, 0.02],
    [0.52, 0.66, -0.42, 0.48, 0.02],
    [0.52, 0.72, 0.42, 0.48, 0.98],
    [-0.52, 0.72, 0.42, 0.02, 0.98],
  ];
  for (const [px, py, pz, u, v] of topCorners) {
    pos.push(px, py, pz);
    norm.push(0, 1, 0);
    uv.push(u, v);
  }
  idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Alpha-tested cascading ivy curtain pinned at y = 0, draping down to y = -1 with gentle outward bow. */
function createBotanicalVineCardGeometry(): THREE.BufferGeometry {
  const segs = 3;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const y = -t;
    const zOut = 0.08 + Math.sin(t * Math.PI) * 0.16;
    const vCoord = 1.0 - t;
    pos.push(-0.5, y, zOut, 0.5, y, zOut);
    norm.push(-0.15, 0.25, 0.95, 0.15, 0.25, 0.95);
    uv.push(0.51, vCoord, 0.99, vCoord);
  }
  for (let k = 0; k < segs; k++) {
    const r0 = k * 2;
    const r1 = r0 + 2;
    idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Curved warm-white & timber planted skybridge module (unit length=1 along Z, unit width=1 along X). */
function createSkybridgeGeometry(): THREE.BufferGeometry {
  const deck = new THREE.BoxGeometry(1.0, 0.72, 1.0);
  deck.translate(0, 0.0, 0);
  const soffit = new THREE.BoxGeometry(0.92, 0.34, 0.96);
  soffit.translate(0, -0.45, 0);
  const hedgeL = new THREE.BoxGeometry(0.22, 0.85, 1.0);
  hedgeL.translate(-0.42, 0.68, 0);
  const hedgeR = new THREE.BoxGeometry(0.22, 0.85, 1.0);
  hedgeR.translate(0.42, 0.68, 0);
  return mergeColoredParts([
    { geo: deck, col: [0.95, 0.93, 0.88], aoBase: 0.94, aoGain: 0.1 },
    { geo: soffit, col: [0.64, 0.44, 0.25], aoBase: 0.72, aoGain: 0.1 },
    { geo: hedgeL, col: [0.22, 0.39, 0.15], aoBase: 0.78, aoGain: 0.3 },
    { geo: hedgeR, col: [0.22, 0.39, 0.15], aoBase: 0.78, aoGain: 0.3 },
  ]);
}

/** 3D angled rooftop photovoltaic solar pergola (tilted ~20 deg toward south sun, unit W=1, D=1). */
function createTiltedSolarRackGeometry(): THREE.BufferGeometry {
  const panel = new THREE.BoxGeometry(1.0, 0.08, 1.0);
  panel.rotateX(0.34);
  panel.translate(0, 0.95, 0);
  const leg1 = new THREE.BoxGeometry(0.06, 1.0, 0.06);
  leg1.translate(-0.42, 0.45, -0.38);
  const leg2 = new THREE.BoxGeometry(0.06, 1.0, 0.06);
  leg2.translate(0.42, 0.45, -0.38);
  const leg3 = new THREE.BoxGeometry(0.06, 0.72, 0.06);
  leg3.translate(-0.42, 0.34, 0.38);
  const leg4 = new THREE.BoxGeometry(0.06, 0.72, 0.06);
  leg4.translate(0.42, 0.34, 0.38);
  return mergeColoredParts([
    { geo: panel, col: [0.13, 0.25, 0.46], aoBase: 0.88, aoGain: 0.25 },
    { geo: leg1, col: [0.88, 0.85, 0.78], aoBase: 0.85, aoGain: 0.1 },
    { geo: leg2, col: [0.88, 0.85, 0.78], aoBase: 0.85, aoGain: 0.1 },
    { geo: leg3, col: [0.88, 0.85, 0.78], aoBase: 0.85, aoGain: 0.1 },
    { geo: leg4, col: [0.88, 0.85, 0.78], aoBase: 0.85, aoGain: 0.1 },
  ]);
}

export class VerticalForestSystem {
  public readonly root = new THREE.Group();
  public readonly foliageAtlas: THREE.CanvasTexture;
  private readonly windUniform = { value: 0 };

  private readonly slabInst: THREE.InstancedMesh;
  private readonly shrubInst: THREE.InstancedMesh;
  private readonly vineInst: THREE.InstancedMesh;
  private readonly treeInst: THREE.InstancedMesh;
  private readonly skybridgeInst: THREE.InstancedMesh;
  private readonly solarRackInst: THREE.InstancedMesh;

  private readonly maxSlabs = 5200;
  private readonly maxShrubs = 7600;
  private readonly maxVines = 4800;
  private readonly maxTrees = 1800;
  private readonly maxSkybridges = 120;
  private readonly maxSolarRacks = 1200;

  private readonly chunkCache = new Map<string, ChunkVerticalData>();
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();
  private lastKeys: string[] = [];
  private active = false;
  private dirty = false;

  constructor(surfaces: SurfaceWeather) {
    this.root.name = 'SolarpunkVerticalForest';
    this.root.visible = false;
    this.foliageAtlas = createSolarpunkFoliageAtlas();

    const slabMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.04,
      envMapIntensity: 0.65,
    });
    surfaces.apply(slabMat, 'structure');

    const shrubMat = new THREE.MeshStandardMaterial({
      map: this.foliageAtlas,
      color: '#ffffff',
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });
    shrubMat.customProgramCacheKey = () => 'sp_vforest_leaf_shrub';
    shrubMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float swayMask = smoothstep(0.15, 1.0, position.y);
             float ph = uWindTime * 1.5 + ip.x * 0.055 + ip.z * 0.048 + ip.y * 0.06;
             transformed.x += sin(ph) * 0.04 * swayMask;
             transformed.z += cos(ph * 0.82) * 0.03 * swayMask;
           #endif`
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb *= (vec3(1.00, 1.04, 0.90) * uSeason.x + vec3(0.88, 0.98, 0.84) * uSeason.y
                            + vec3(1.42, 1.02, 0.56) * uSeason.z + vec3(0.82, 0.84, 0.76) * uSeason.w);`
      );
    };
    surfaces.apply(shrubMat, 'vegetation');

    const vineMat = new THREE.MeshStandardMaterial({
      map: this.foliageAtlas,
      color: '#ffffff',
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });
    vineMat.customProgramCacheKey = () => 'sp_vforest_leaf_vine';
    vineMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float dropMask = smoothstep(0.05, 1.0, -position.y);
             float ph = uWindTime * 1.65 + ip.x * 0.062 + ip.z * 0.051 + ip.y * 0.09 + position.x * 2.4;
             transformed.x += sin(ph) * 0.12 * dropMask;
             transformed.z += cos(ph * 0.9) * 0.09 * dropMask;
           #endif`
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb *= (vec3(1.00, 1.04, 0.90) * uSeason.x + vec3(0.88, 0.98, 0.84) * uSeason.y
                            + vec3(1.38, 1.00, 0.58) * uSeason.z + vec3(0.82, 0.84, 0.76) * uSeason.w);`
      );
    };
    surfaces.apply(vineMat, 'vegetation');

    const skybridgeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.06,
    });
    surfaces.apply(skybridgeMat, 'structure');

    const solarRackMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.84,
      envMapIntensity: 1.55,
    });
    surfaces.apply(solarRackMat, 'structure');

    const shrubGeo = createBotanicalShrubCardGeometry();
    this.slabInst = new THREE.InstancedMesh(createCantileverSlabGeometry(), slabMat, this.maxSlabs);
    this.shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, this.maxShrubs);
    this.vineInst = new THREE.InstancedMesh(createBotanicalVineCardGeometry(), vineMat, this.maxVines);
    this.treeInst = new THREE.InstancedMesh(shrubGeo.clone(), shrubMat, this.maxTrees);
    this.skybridgeInst = new THREE.InstancedMesh(createSkybridgeGeometry(), skybridgeMat, this.maxSkybridges);
    this.solarRackInst = new THREE.InstancedMesh(createTiltedSolarRackGeometry(), solarRackMat, this.maxSolarRacks);

    this.shrubInst.setColorAt(0, this.tmpCol.setRGB(0.82, 0.90, 0.72));
    this.vineInst.setColorAt(0, this.tmpCol.setRGB(0.80, 0.88, 0.70));
    this.treeInst.setColorAt(0, this.tmpCol.setRGB(0.85, 0.92, 0.74));

    for (const inst of [
      this.slabInst,
      this.shrubInst,
      this.vineInst,
      this.treeInst,
      this.skybridgeInst,
      this.solarRackInst,
    ]) {
      inst.count = 0;
      inst.visible = false;
      inst.frustumCulled = false;
      inst.receiveShadow = true;
      inst.castShadow = false;
    }

    this.root.add(
      this.slabInst,
      this.shrubInst,
      this.vineInst,
      this.treeInst,
      this.skybridgeInst,
      this.solarRackInst
    );
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.root.visible = active;
    if (active && this.dirty) {
      this.rebuildInternal();
    }
  }

  public registerChunk(key: string, chunk: ChunkData): void {
    if (this.chunkCache.has(key)) return;
    const [x0, z0] = chunk.bounds;
    const slabs: SlabRec[] = [];
    const shrubs: FoliageRec[] = [];
    const vines: VineRec[] = [];
    const trees: FoliageRec[] = [];
    const skybridges: SkybridgeRec[] = [];
    const solarRacks: SolarRackRec[] = [];

    // Photographic olive-forest multipliers applied over the rich green botanical leaf texture
    const leafTints: [number, number, number][] = [
      [0.72, 0.84, 0.62],
      [0.82, 0.92, 0.68],
      [0.92, 0.96, 0.72],
      [0.68, 0.78, 0.56],
    ];

    const tallTowers: { x: number; z: number; baseY: number; height: number; rad: number }[] = [];

    for (let bi = 0; bi < chunk.buildings.length; bi++) {
      const rec = chunk.buildings[bi];
      const [cxRel, czRel, baseY, , height, , matIdx, roofStyle, colorSeed, , flatRing] = rec;
      // Preserve historic districts (matIdx 5..9) & pitched roofs (>= 2)
      if (matIdx > 4 || (roofStyle !== 0 && roofStyle !== 1) || height < 15.0 || flatRing.length < 6) {
        continue;
      }

      const wxCenter = x0 + cxRel;
      const wzCenter = z0 + czRel;
      // Skip buildings inside the bespoke Optics Valley Hero Showcase footprint
      if (
        Math.hypot(wxCenter - OPTICS_VALLEY_SHOWCASE_CENTER[0], wzCenter - OPTICS_VALLEY_SHOWCASE_CENTER[1]) <
        OPTICS_VALLEY_SHOWCASE_RADIUS
      ) {
        continue;
      }

      const pts = ensureCCW(flatRing);
      const n = pts.length;
      const topY = baseY + height;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < n; i++) {
        const [px, pz] = pts[i];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;

      if (height >= 42.0) {
        tallTowers.push({ x: wxCenter, z: wzCenter, baseY, height, rad: Math.hypot(spanX, spanZ) * 0.42 });
      }

      // 1) Continuous 3D Wrap-Around Pure-White Cantilevered Terrace Slabs + Lush Alpha-Tested Foliage Rings
      const floorStep = height > 85 ? 12.8 : height > 44 ? 9.6 : 6.4;
      const maxSlabsPerBldg = height > 70 ? 28 : 16;
      let slabUsed = 0;

      for (let ei = 0; ei < n && slabUsed < maxSlabsPerBldg; ei++) {
        const [ax, az] = pts[ei];
        const [bx, bz] = pts[(ei + 1) % n];
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 7.0) continue;

        const nx = -dz / segLen;
        const nz = dx / segLen;
        const yaw = Math.atan2(nx, nz);
        const mx = x0 + (ax + bx) * 0.5;
        const mz = z0 + (az + bz) * 0.5;

        for (let y = baseY + floorStep; y <= topY - 2.4 && slabUsed < maxSlabsPerBldg; y += floorStep) {
          const h1 = hash01(bi * 17.3 + ei * 5.1 + y * 0.31 + colorSeed);
          const slabDepth = (height > 44 ? 1.85 : 1.45) + (h1 - 0.5) * 0.35;

          // Full-span cantilevered pure-white terrace slab along edge
          slabs.push({ x: mx, y, z: mz, yaw, len: segLen + 1.4, depth: slabDepth });
          slabUsed++;

          // Continuous botanical foliage clusters lining the terrace rim
          const clusterCount = Math.min(4, Math.max(1, Math.round(segLen / 7.2)));
          for (let ci = 0; ci < clusterCount; ci++) {
            const h2 = hash01(bi * 29.7 + ei * 11.3 + y * 0.71 + ci * 7.3);
            if (h2 > 0.84) continue;
            const t = (ci + 0.5) / clusterCount;
            const fx = x0 + ax + dx * t + nx * (slabDepth * 0.68);
            const fz = z0 + az + dz * t + nz * (slabDepth * 0.68);
            const tint = leafTints[(colorSeed + ei + ci + Math.floor(y)) & 3];
            const j = (h2 - 0.5) * 0.14;
            const shrubW = THREE.MathUtils.clamp((segLen / clusterCount) * 0.92, 3.6, 8.2);
            const shrubH = (2.4 + h2 * 1.9) * (height > 44 ? 1.18 : 1.0);

            shrubs.push({
              x: fx,
              y: y + 0.16,
              z: fz,
              yaw: yaw + (h2 - 0.5) * 0.5,
              sx: shrubW,
              sy: shrubH,
              sz: Math.min(shrubW * 0.62, slabDepth * 1.6),
              r: tint[0] + j,
              g: tint[1] + j,
              b: tint[2] + j * 0.6,
            });

            // Cascading botanical hanging ivy curtains draping over the white cantilever lip
            if (h2 < 0.56) {
              const drop = Math.min(y - baseY - 1.2, 3.6 + h1 * 4.4);
              if (drop > 2.0) {
                vines.push({
                  x: x0 + ax + dx * t + nx * (slabDepth * 0.95),
                  y: y + 0.18,
                  z: z0 + az + dz * t + nz * (slabDepth * 0.95),
                  yaw,
                  w: shrubW * 0.95,
                  drop,
                  r: tint[0] * 0.94 + j,
                  g: tint[1] * 0.98 + j,
                  b: tint[2] * 0.92,
                });
              }
            }
          }
        }
      }

      // 2) Rooftop Sky-Gardens + 3D Tilted Blue Solar Canopies (on flat roofs)
      if (roofStyle === 0 && Math.min(spanX, spanZ) >= 12.0 && n <= 16) {
        const mwHalf = Math.min(spanX * 0.32, 11.0) * 0.62;
        const mdHalf = Math.min(spanZ * 0.32, 11.0) * 0.62;

        // Place 1-2 angled 3D blue photovoltaic solar pergolas on rooftop!
        const rackW = THREE.MathUtils.clamp(spanX * 0.38, 6.0, 14.0);
        const rackD = THREE.MathUtils.clamp(spanZ * 0.28, 4.5, 9.0);
        const sideSign = (colorSeed & 1) === 0 ? 1 : -1;
        const rx = cxRel + sideSign * Math.min(spanX * 0.22, mwHalf + rackW * 0.35);
        const rz = czRel - sideSign * Math.min(spanZ * 0.18, mdHalf + rackD * 0.35);
        if (rx > minX + 2.5 && rx < maxX - 2.5 && rz > minZ + 2.5 && rz < maxZ - 2.5) {
          solarRacks.push({
            x: x0 + rx,
            y: topY,
            z: z0 + rz,
            yaw: 0, // South-facing tilt
            w: rackW,
            d: rackD,
          });
        }

        // Lush rooftop garden perimeter trees
        const roofCount = Math.min(4, n);
        for (let ri = 0; ri < roofCount; ri++) {
          const [vx, vz] = pts[Math.floor((ri * n) / roofCount)];
          const rxRel = THREE.MathUtils.lerp(vx, cxRel, 0.28);
          const rzRel = THREE.MathUtils.lerp(vz, czRel, 0.28);
          if (Math.abs(rxRel - cxRel) < mwHalf && Math.abs(rzRel - czRel) < mdHalf) continue;
          const hr = hash01(bi * 53.1 + ri * 11.7 + colorSeed);
          const tint = leafTints[(colorSeed + ri) & 3];
          trees.push({
            x: x0 + rxRel,
            y: topY + 0.08,
            z: z0 + rzRel,
            yaw: hr * Math.PI * 2,
            sx: 4.5 + hr * 2.8,
            sy: 4.8 + hr * 3.0,
            sz: 4.5 + hr * 2.8,
            r: tint[0],
            g: tint[1],
            b: tint[2],
          });
        }
      }
    }

    // 3) Connect neighboring modern high-rises with planted Green Skybridges!
    const linked = new Uint8Array(tallTowers.length);
    for (let i = 0; i < tallTowers.length && skybridges.length < 8; i++) {
      if (linked[i]) continue;
      const a = tallTowers[i];
      let bestJ = -1;
      let bestDist = 92.0;
      for (let j = i + 1; j < tallTowers.length; j++) {
        if (linked[j]) continue;
        const b = tallTowers[j];
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d >= 26.0 && d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) {
        linked[i] = 1;
        linked[bestJ] = 1;
        const b = tallTowers[bestJ];
        const minTop = Math.min(a.baseY + a.height, b.baseY + b.height);
        const maxBase = Math.max(a.baseY, b.baseY);
        const spanH = minTop - maxBase;
        if (spanH > 26.0) {
          const by = maxBase + spanH * 0.64;
          const yaw = Math.atan2(b.x - a.x, b.z - a.z);
          skybridges.push({
            x: (a.x + b.x) * 0.5,
            y: by,
            z: (a.z + b.z) * 0.5,
            yaw,
            len: bestDist,
            w: 5.6,
          });
          // Drape hanging ivy along the skybridge underside!
          vines.push({
            x: (a.x + b.x) * 0.5,
            y: by,
            z: (a.z + b.z) * 0.5,
            yaw: yaw + Math.PI * 0.5,
            w: Math.max(12, bestDist * 0.55),
            drop: 6.5,
            r: 0.78,
            g: 0.88,
            b: 0.64,
          });
        }
      }
    }

    this.chunkCache.set(key, { slabs, shrubs, vines, trees, skybridges, solarRacks });
  }

  public unregisterChunk(key: string): void {
    this.chunkCache.delete(key);
  }

  public rebuildFromVisibleChunks(activeKeys: string[]): void {
    this.lastKeys = activeKeys;
    if (!this.active) {
      this.dirty = true;
      return;
    }
    this.rebuildInternal();
  }

  private rebuildInternal(): void {
    this.dirty = false;
    let slCount = 0;
    let shCount = 0;
    let vCount = 0;
    let tCount = 0;
    let sbCount = 0;
    let srCount = 0;

    for (const key of this.lastKeys) {
      const data = this.chunkCache.get(key);
      if (!data) continue;

      for (let i = 0; i < data.slabs.length && slCount < this.maxSlabs; i++) {
        const p = data.slabs[i];
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(p.len, 1.0, p.depth);
        this.dummy.updateMatrix();
        this.slabInst.setMatrixAt(slCount++, this.dummy.matrix);
      }

      for (let i = 0; i < data.shrubs.length && shCount < this.maxShrubs; i++) {
        const s = data.shrubs[i];
        this.dummy.position.set(s.x, s.y, s.z);
        this.dummy.rotation.set(0, s.yaw, 0);
        this.dummy.scale.set(s.sx, s.sy, s.sz);
        this.dummy.updateMatrix();
        this.shrubInst.setMatrixAt(shCount, this.dummy.matrix);
        this.tmpCol.setRGB(s.r, s.g, s.b);
        this.shrubInst.setColorAt(shCount++, this.tmpCol);
      }

      for (let i = 0; i < data.vines.length && vCount < this.maxVines; i++) {
        const v = data.vines[i];
        this.dummy.position.set(v.x, v.y, v.z);
        this.dummy.rotation.set(0, v.yaw, 0);
        this.dummy.scale.set(v.w, v.drop, 1.0);
        this.dummy.updateMatrix();
        this.vineInst.setMatrixAt(vCount, this.dummy.matrix);
        this.tmpCol.setRGB(v.r, v.g, v.b);
        this.vineInst.setColorAt(vCount++, this.tmpCol);
      }

      for (let i = 0; i < data.trees.length && tCount < this.maxTrees; i++) {
        const t = data.trees[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.sx, t.sy, t.sz);
        this.dummy.updateMatrix();
        this.treeInst.setMatrixAt(tCount, this.dummy.matrix);
        this.tmpCol.setRGB(t.r, t.g, t.b);
        this.treeInst.setColorAt(tCount++, this.tmpCol);
      }

      for (let i = 0; i < data.skybridges.length && sbCount < this.maxSkybridges; i++) {
        const sb = data.skybridges[i];
        this.dummy.position.set(sb.x, sb.y, sb.z);
        this.dummy.rotation.set(0, sb.yaw, 0);
        this.dummy.scale.set(sb.w, 1.0, sb.len);
        this.dummy.updateMatrix();
        this.skybridgeInst.setMatrixAt(sbCount++, this.dummy.matrix);
      }

      for (let i = 0; i < data.solarRacks.length && srCount < this.maxSolarRacks; i++) {
        const sr = data.solarRacks[i];
        this.dummy.position.set(sr.x, sr.y, sr.z);
        this.dummy.rotation.set(0, sr.yaw, 0);
        this.dummy.scale.set(sr.w, 1.0, sr.d);
        this.dummy.updateMatrix();
        this.solarRackInst.setMatrixAt(srCount++, this.dummy.matrix);
      }
    }

    const sync = (inst: THREE.InstancedMesh, count: number) => {
      inst.count = count;
      inst.visible = count > 0;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    };
    sync(this.slabInst, slCount);
    sync(this.shrubInst, shCount);
    sync(this.vineInst, vCount);
    sync(this.treeInst, tCount);
    sync(this.skybridgeInst, sbCount);
    sync(this.solarRackInst, srCount);
  }

  public update(elapsed: number): void {
    if (!this.active) return;
    this.windUniform.value = elapsed;
  }

  public dispose(): void {
    for (const inst of [
      this.slabInst,
      this.shrubInst,
      this.vineInst,
      this.treeInst,
      this.skybridgeInst,
      this.solarRackInst,
    ]) {
      inst.geometry.dispose();
      (inst.material as THREE.Material).dispose();
    }
    this.foliageAtlas.dispose();
    this.chunkCache.clear();
  }
}
