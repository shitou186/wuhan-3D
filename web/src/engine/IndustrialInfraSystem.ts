import * as THREE from 'three';
import { ChunkData, GlobalDemData, WuhanManifest } from '../types/wuhan';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Heavy Industrial Infrastructure System for Wuhan 3D (~7 Draw Calls when active, 0 when inactive).
 *  1) Streaming city-wide building exoskeleton steel trusses, rooftop pressure tanks, modular pipe racks
 *     & exterior industrial chimneys across ALL districts (matIdx 0..9, including historic zones),
 *     synced with ChunkManager's nearest 6 LOD0 chunks via 4 global InstancedMeshes.
 *  2) Hero-scale elevated TubeGeometry pipeline networks & storage tank farms in Qingshan Riverfront,
 *     Yangsigang Port, Hanyang/Wuchang industrial banks, and around the Snake Hill armored citadel,
 *     merged via optimizeStaticGroup & grounded accurately on GlobalDemData.
 */

export interface IndustrialAnchorPoint {
  x: number;
  y: number;
  z: number;
}

export interface SearchlightAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  length: number;
  radius: number;
}

interface ChunkInfraCache {
  serviceBays: { x:number; y:number; z:number; width:number; height:number; yaw:number }[];
  trusses: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }[];
  tanks: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tint: number }[];
  pipes: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tint: number }[];
  chimneys: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }[];
  vents: IndustrialAnchorPoint[];
  beacons: IndustrialAnchorPoint[];
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function sampleDemBilinear(dem: GlobalDemData, x: number, z: number): number {
  const c = (x - dem.min_x) / dem.step_m;
  const r = (z - dem.min_z) / dem.step_m;
  const ci = THREE.MathUtils.clamp(Math.floor(c), 0, dem.width - 2);
  const ri = THREE.MathUtils.clamp(Math.floor(r), 0, dem.height - 2);
  const dc = THREE.MathUtils.clamp(c - ci, 0, 1);
  const dr = THREE.MathUtils.clamp(r - ri, 0, 1);
  const w = dem.width;
  const e00 = dem.elev[ri * w + ci];
  const e01 = dem.elev[ri * w + ci + 1];
  const e10 = dem.elev[(ri + 1) * w + ci];
  const e11 = dem.elev[(ri + 1) * w + ci + 1];
  return (
    e00 * (1 - dr) * (1 - dc) +
    e01 * (1 - dr) * dc +
    e10 * dr * (1 - dc) +
    e11 * dr * dc
  );
}

function ensureCCW(ring: number[]): [number, number][] {
  const n = ring.length >> 1;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) pts.push([ring[i * 2], ring[i * 2 + 1]]);
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    area2 += x0 * z1 - x1 * z0;
  }
  if (area2 > 0) pts.reverse();
  return pts;
}

function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalV = 0;
  let totalI = 0;
  for (const g of geos) {
    totalV += g.attributes.position.count;
    totalI += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const uv = new Float32Array(totalV * 2);
  const idx = new Uint32Array(totalI);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos[(vOff + i) * 3] = p.getX(i);
      pos[(vOff + i) * 3 + 1] = p.getY(i);
      pos[(vOff + i) * 3 + 2] = p.getZ(i);
      norm[(vOff + i) * 3] = n.getX(i);
      norm[(vOff + i) * 3 + 1] = n.getY(i);
      norm[(vOff + i) * 3 + 2] = n.getZ(i);
      uv[(vOff + i) * 2] = u ? u.getX(i) : 0;
      uv[(vOff + i) * 2 + 1] = u ? u.getY(i) : 0;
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
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Unit-height open steel lattice truss bay (y in [0, 1], width ~1.0, depth ~0.6). */
function createTrussFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const postW = 0.085;
  // 4 vertical corner chords
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.26, 0.26]) {
      const p = new THREE.BoxGeometry(postW, 1.0, postW);
      p.translate(sx, 0.5, sz);
      parts.push(p);
    }
  }
  // Horizontal collar struts at 3 levels
  for (const hy of [0.04, 0.50, 0.96]) {
    const fx = new THREE.BoxGeometry(0.96, 0.055, 0.06);
    fx.translate(0, hy, 0.26);
    parts.push(fx);
    const bx = new THREE.BoxGeometry(0.96, 0.055, 0.06);
    bx.translate(0, hy, -0.26);
    parts.push(bx);
    for (const sx of [-0.46, 0.46]) {
      const side = new THREE.BoxGeometry(0.06, 0.055, 0.56);
      side.translate(sx, hy, 0);
      parts.push(side);
    }
  }
  // X diagonal bracing on front face
  for (const dir of [-1, 1]) {
    for (const seg of [0, 1]) {
      const diag = new THREE.BoxGeometry(0.055, 1.02, 0.055);
      diag.rotateZ(dir * 0.92);
      diag.translate(0, seg * 0.5 + 0.25, 0.26);
      parts.push(diag);
    }
  }
  return mergeSimpleGeos(parts);
}

/** Horizontal industrial pressure tank with saddle cradles & domed end caps (base at y=0). */
function createPressureTankGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CylinderGeometry(0.42, 0.42, 1.55, 10);
  body.rotateZ(Math.PI * 0.5);
  body.translate(0, 0.56, 0);
  parts.push(body);
  for (const sx of [-0.78, 0.78]) {
    const cap = new THREE.SphereGeometry(0.42, 8, 6);
    cap.scale(0.55, 1, 1);
    cap.translate(sx, 0.56, 0);
    parts.push(cap);
  }
  for (const sx of [-0.48, 0.48]) {
    const leg = new THREE.BoxGeometry(0.14, 0.48, 0.72);
    leg.translate(sx, 0.24, 0);
    parts.push(leg);
  }
  // Top valve manifold
  const manifold = new THREE.CylinderGeometry(0.10, 0.12, 0.32, 6);
  manifold.translate(0.18, 1.06, 0);
  parts.push(manifold);
  return mergeSimpleGeos(parts);
}

/** Modular twin rooftop pipe-rack bend segment (base at y=0, length ~2.4). */
function createPipeRackSegmentGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sz of [-0.24, 0.24]) {
    const run = new THREE.CylinderGeometry(0.15, 0.15, 2.4, 8);
    run.rotateZ(Math.PI * 0.5);
    run.translate(0, 0.55, sz);
    parts.push(run);
    for (const sx of [-1.15, 1.15]) {
      const drop = new THREE.CylinderGeometry(0.14, 0.14, 0.58, 7);
      drop.translate(sx, 0.28, sz);
      parts.push(drop);
    }
  }
  for (const sx of [-0.65, 0.65]) {
    const frame = new THREE.BoxGeometry(0.10, 0.56, 0.74);
    frame.translate(sx, 0.28, 0);
    parts.push(frame);
  }
  return mergeSimpleGeos(parts);
}

/** Industrial exhaust chimney stack with reinforced flange rings (unit height 1.0, base y=0). */
function createChimneyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tube = new THREE.CylinderGeometry(0.24, 0.34, 1.0, 8);
  tube.translate(0, 0.5, 0);
  parts.push(tube);
  for (const fy of [0.22, 0.62, 0.92]) {
    const ring = new THREE.CylinderGeometry(0.36 - fy * 0.07, 0.36 - fy * 0.07, 0.045, 8);
    ring.translate(0, fy, 0);
    parts.push(ring);
  }
  return mergeSimpleGeos(parts);
}

/** Procedural rusted weathered metal texture with seams & salt grime for trusses/pipes/tanks. */
function createWeatheredMetalTextures(seed: number, baseHex: string): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 256;
  const cCol = document.createElement('canvas');
  cCol.width = cCol.height = S;
  const ctxCol = cCol.getContext('2d')!;
  const cRough = document.createElement('canvas');
  cRough.width = cRough.height = S;
  const ctxRough = cRough.getContext('2d')!;

  ctxCol.fillStyle = baseHex;
  ctxCol.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(148,148,148)';
  ctxRough.fillRect(0, 0, S, S);

  for (let i = 0; i < 180; i++) {
    const x = hash01(seed + i * 3.1) * S;
    const y = hash01(seed + i * 7.3) * S;
    const w = 4 + hash01(seed + i * 11.7) * 20;
    const h = 10 + hash01(seed + i * 17.9) * 44;
    const kind = hash01(seed + i * 23.1);
    if (kind < 0.48) {
      ctxCol.fillStyle = 'rgba(118,52,22,0.34)';
      ctxRough.fillStyle = 'rgb(214,214,214)';
    } else if (kind < 0.78) {
      ctxCol.fillStyle = 'rgba(182,198,214,0.16)';
      ctxRough.fillStyle = 'rgb(192,192,192)';
    } else {
      ctxCol.fillStyle = 'rgba(12,16,22,0.32)';
      ctxRough.fillStyle = 'rgb(168,168,168)';
    }
    ctxCol.fillRect(x, y, w, h);
    ctxRough.fillRect(x, y, w, h);
  }
  // Welded flange ring bands
  for (let y = 0; y < S; y += 64) {
    ctxCol.fillStyle = 'rgba(12,16,22,0.52)';
    ctxCol.fillRect(0, y, S, 4);
  }

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, roughnessMap };
}

/** Procedural diagonal Yellow-and-Black Hazard Striping texture for pipe supports & industrial footings. */
function createHazardTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181d23';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#e0ad14';
  const sw = 28;
  for (let x = -S; x < S * 2; x += sw * 2) {
    ctx.beginPath();
    ctx.moveTo(x, S);
    ctx.lineTo(x + sw, S);
    ctx.lineTo(x + sw + S, 0);
    ctx.lineTo(x + S, 0);
    ctx.closePath();
    ctx.fill();
  }
  for (let i = 0; i < 80; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(18,22,28,0.28)' : 'rgba(102,48,20,0.22)';
    ctx.fillRect(hash01(i * 5.7) * S, hash01(i * 9.3) * S, 8 + hash01(i * 13.1) * 18, 4 + hash01(i * 17.3) * 12);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface PipelineCorridorSpec {
  id: string;
  clearanceM: number;
  waypoints: [number, number][]; // WGS84 [lon, lat]
  hasTankFarm?: boolean;
}

const HERO_PIPELINE_CORRIDORS: PipelineCorridorSpec[] = [
  // 1. Qingshan Steel / Riverside Heavy Industrial Pipeline & Tank Farm (DEM-verified east bank land >= 23m)
  {
    id: 'qingshan_steel_pipes',
    clearanceM: 11.5,
    hasTankFarm: true,
    waypoints: [
      [114.3516, 30.6250],
      [114.3568, 30.6290],
      [114.3624, 30.6330],
      [114.3690, 30.6370],
    ],
  },
  // 2. Yangsigang Heavy Container Port Pipeline & Cryogenic Tanks (DEM-verified Hanyang bank >= 22m)
  {
    id: 'yangsigang_port_pipes',
    clearanceM: 10.5,
    hasTankFarm: true,
    waypoints: [
      [114.2348, 30.4980],
      [114.2400, 30.5040],
      [114.2442, 30.5100],
      [114.2498, 30.5160],
    ],
  },
  // 3. Hanyang Riverfront Industrial Utility Conduit (DEM-verified west bank >= 21m)
  {
    id: 'hanyang_riverfront_pipes',
    clearanceM: 10.0,
    hasTankFarm: true,
    waypoints: [
      [114.2660, 30.5350],
      [114.2700, 30.5400],
      [114.2726, 30.5450],
      [114.2742, 30.5490],
    ],
  },
  // 4. Wuchang Riverside / Greenland Center Heavy Energy Trunk Line (DEM-verified east bank >= 22m)
  {
    id: 'wuchang_greenland_pipes',
    clearanceM: 12.0,
    hasTankFarm: true,
    waypoints: [
      [114.3098, 30.5760],
      [114.3138, 30.5820],
      [114.3178, 30.5880],
      [114.3218, 30.5940],
    ],
  },
  // 5. Hankou Riverfront Heavy Dock Pipeline Corridor (DEM-verified west bank >= 21m)
  {
    id: 'hankou_dock_pipes',
    clearanceM: 10.2,
    hasTankFarm: false,
    waypoints: [
      [114.2932, 30.5800],
      [114.2968, 30.5860],
      [114.3008, 30.5920],
      [114.3048, 30.5980],
    ],
  },
  // 6. Snake Hill Armored Citadel Perimeter Conduit (wraps safely outside Yellow Crane Tower terrace)
  {
    id: 'snake_hill_citadel_pipes',
    clearanceM: 6.8,
    hasTankFarm: false,
    waypoints: [
      [114.2942, 30.5466],
      [114.2962, 30.5460],
      [114.2988, 30.5464],
      [114.3002, 30.5476],
    ],
  },
];

/** One facade bay, anchored at the outside face. Local Z points away from the wall.
 * The deck spans a complete edge while the risers sit against its two ends. */
function serviceGeometry() {
  const parts:THREE.BufferGeometry[]=[];
  const box=(x:number,y:number,z:number,w:number,h:number,d:number)=>{
    parts.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  };
  for(const s of [-1,1]){
    box(s*0.443,0.5,0.38,0.046,1.0,1.1);
    const x=s*0.37;
    parts.push(new THREE.CylinderGeometry(0.017,0.017,1,8)
      .scale(1,1,29).translate(x,0.5,0.65));
    for(const y of [0.12,0.61,0.93]) box(x,y,0.65,0.045,0.024,1.36);
  }
  box(0,0.93,0.84,1,0.046,2.2);
  box(0,0.994,1.82,1,0.009,0.12);
  for(let i=-4;i<=4;i++) box(i*0.12,0.96,1.82,0.005,0.075,0.1);
  return mergeSimpleGeos(parts);
}

export class IndustrialInfraSystem {
  public readonly root = new THREE.Group();
  public readonly staticVents: IndustrialAnchorPoint[] = [];
  public readonly staticBeacons: IndustrialAnchorPoint[] = [];
  public readonly staticSearchlights: SearchlightAnchor[] = [];
  public dynamicVents: IndustrialAnchorPoint[] = [];
  public dynamicBeacons: IndustrialAnchorPoint[] = [];
  public onDynamicAnchorsChanged?: () => void;

  private readonly serviceInst: THREE.InstancedMesh;
  private readonly trussInst: THREE.InstancedMesh;
  private readonly tankInst: THREE.InstancedMesh;
  private readonly pipeInst: THREE.InstancedMesh;
  private readonly chimneyInst: THREE.InstancedMesh;
  private readonly staticCorridors = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];

  private readonly maxTrusses = 3600;
  private readonly maxTanks = 2600;
  private readonly maxPipes = 3200;
  private readonly maxChimneys = 2400;

  private readonly chunkCache = new Map<string, ChunkInfraCache>();
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private lastKeys: string[] = [];
  private active = false;
  private dirty = false;

  constructor(manifest: WuhanManifest, dem: GlobalDemData, surfaces: SurfaceWeather) {
    this.root.name = 'IndustrialInfraSystem';
    this.root.visible = false;

    const steelTex = createWeatheredMetalTextures(101, '#44505c');
    const pipeTex = createWeatheredMetalTextures(207, '#586470');
    const tankTex = createWeatheredMetalTextures(313, '#4c5763');
    const hazardTex = createHazardTexture();
    this.textures.push(steelTex.map, steelTex.roughnessMap, pipeTex.map, pipeTex.roughnessMap, tankTex.map, tankTex.roughnessMap, hazardTex);

    const trussMat = new THREE.MeshStandardMaterial({
      map: steelTex.map,
      roughnessMap: steelTex.roughnessMap,
      color: '#8f9daa',
      metalness: 0.9,
      roughness: 0.6,
      envMapIntensity: 1.25,
    });
    trussMat.userData.surface = 'industrial';
    surfaces.apply(trussMat, 'industrial');

    const tankMat = new THREE.MeshStandardMaterial({
      map: tankTex.map,
      roughnessMap: tankTex.roughnessMap,
      color: '#a2aeb9',
      metalness: 0.88,
      roughness: 0.58,
      envMapIntensity: 1.25,
    });
    tankMat.userData.surface = 'industrial';
    surfaces.apply(tankMat, 'industrial');

    const pipeMat = new THREE.MeshStandardMaterial({
      map: pipeTex.map,
      roughnessMap: pipeTex.roughnessMap,
      color: '#a8b4bf',
      metalness: 0.9,
      roughness: 0.56,
      envMapIntensity: 1.3,
    });
    pipeMat.userData.surface = 'industrial';
    surfaces.apply(pipeMat, 'industrial');

    const hazardMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      metalness: 0.24,
      roughness: 0.64,
    });
    hazardMat.userData.surface = 'industrial';
    surfaces.apply(hazardMat, 'industrial');

    const serviceMat = new THREE.MeshStandardMaterial({ color:0x59616b, metalness:0.53, roughness:0.58 });
    surfaces.apply(serviceMat,'industrial');
    this.serviceInst = new THREE.InstancedMesh(serviceGeometry(),serviceMat,3400);
    this.trussInst = new THREE.InstancedMesh(createTrussFrameGeometry(), trussMat, this.maxTrusses);
    this.tankInst = new THREE.InstancedMesh(createPressureTankGeometry(), tankMat, this.maxTanks);
    this.pipeInst = new THREE.InstancedMesh(createPipeRackSegmentGeometry(), pipeMat, this.maxPipes);
    this.chimneyInst = new THREE.InstancedMesh(createChimneyGeometry(), trussMat, this.maxChimneys);

    for (const inst of [this.serviceInst, this.trussInst, this.tankInst, this.pipeInst, this.chimneyInst]) {
      inst.count = 0;
      inst.visible = false;
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = true;
      this.root.add(inst);
    }

    this.buildHeroPipelineCorridors(manifest, dem, pipeMat, pipeMat, pipeMat, hazardMat);
    optimizeStaticGroup(this.staticCorridors);
    surfaces.applyToStructures(this.staticCorridors);
    this.root.add(this.staticCorridors);
  }

  private buildHeroPipelineCorridors(
    manifest: WuhanManifest,
    dem: GlobalDemData,
    pipeMat: THREE.MeshStandardMaterial,
    tankMat: THREE.MeshStandardMaterial,
    trussMat: THREE.MeshStandardMaterial,
    hazardMat: THREE.MeshStandardMaterial
  ): void {
    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat, bbox_xz } = manifest.enu;
    const [minX, minZ, maxX, maxZ] = bbox_xz;
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3();

    for (const spec of HERO_PIPELINE_CORRIDORS) {
      const pts: THREE.Vector3[] = [];
      for (const [lon, lat] of spec.waypoints) {
        const x = (lon - origin_lon) * meters_per_deg_lon;
        const z = -(lat - origin_lat) * meters_per_deg_lat;
        if (x < minX + 80 || x > maxX - 80 || z < minZ + 80 || z > maxZ - 80) continue;
        const gy = sampleDemBilinear(dem, x, z);
        pts.push(new THREE.Vector3(x, gy + spec.clearanceM, z));
      }
      if (pts.length < 3) continue;

      const baseCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      const len = baseCurve.getLength();
      const segs = Math.max(24, Math.min(96, Math.round(len / 24)));

      // 3 parallel large-diameter exposed TubeGeometry pipes forming an industrial utility trunk
      const offsets: [number, number, number][] = [
        [-2.2, 0.0, 1.15],
        [0.0, 0.55, 1.35],
        [2.2, 0.0, 1.05],
      ];
      for (const [latOff, yOff, radius] of offsets) {
        const pipePts: THREE.Vector3[] = [];
        for (let i = 0; i <= 16; i++) {
          const t = i / 16;
          const p = baseCurve.getPointAt(t);
          const tan = baseCurve.getTangentAt(t).normalize();
          right.crossVectors(tan, up).normalize();
          pipePts.push(new THREE.Vector3(p.x + right.x * latOff, p.y + yOff, p.z + right.z * latOff));
        }
        const pCurve = new THREE.CatmullRomCurve3(pipePts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(pCurve, segs, radius, 7, false), pipeMat);
        tube.castShadow = false;
        tube.receiveShadow = true;
        this.staticCorridors.add(tube);
      }

      // Grounded steel H-frame pipe-rack supports + Yellow-Black Hazard Striping footings every ~58m
      const rackCount = Math.max(3, Math.floor(len / 58));
      for (let i = 0; i <= rackCount; i++) {
        const t = i / rackCount;
        const p = baseCurve.getPointAt(t);
        const tan = baseCurve.getTangentAt(t).normalize();
        const yaw = Math.atan2(tan.x, tan.z);
        right.crossVectors(tan, up).normalize();
        const gy = sampleDemBilinear(dem, p.x, p.z) - 2.5;
        const h = Math.max(6.0, p.y - 1.2 - gy);

        for (const side of [-3.2, 3.2]) {
          const lx = p.x + right.x * side;
          const lz = p.z + right.z * side;
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, h, 0.95), trussMat);
          col.position.set(lx, gy + h * 0.5, lz);
          col.rotation.y = yaw;
          this.staticCorridors.add(col);

          // Hazard-striped concrete/steel base bollard
          const foot = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.8, 1.75), hazardMat);
          foot.position.set(lx, gy + 3.2, lz);
          foot.rotation.y = yaw;
          this.staticCorridors.add(foot);
        }

        // Cross beam carrying pipes
        const beam = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.9, 1.1), trussMat);
        beam.position.set(p.x, p.y - 1.35, p.z);
        beam.rotation.y = yaw;
        this.staticCorridors.add(beam);

        // Register steam vent & red beacon + searchlight on alternating pipe-rack towers
        if (i % 2 === 1) {
          const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.9, 8.5, 7), trussMat);
          stack.position.set(p.x + right.x * 3.2, p.y + 3.5, p.z + right.z * 3.2);
          this.staticCorridors.add(stack);
          this.staticVents.push({ x: p.x + right.x * 3.2, y: p.y + 8.0, z: p.z + right.z * 3.2 });
          this.staticBeacons.push({ x: p.x + right.x * 3.2, y: p.y + 8.3, z: p.z + right.z * 3.2 });
          this.staticSearchlights.push({
            x: p.x - right.x * 3.2,
            y: p.y + 2.2,
            z: p.z - right.z * 3.2,
            yaw: yaw + Math.PI * 0.5,
            pitch: 0.45,
            length: 85,
            radius: 18,
          });
        }
      }

      // Adjacent industrial storage tank farm & tall flare chimney (strictly placed on land elev >= 19.5m)
      if (spec.hasTankFarm) {
        const mid = baseCurve.getPointAt(0.5);
        const tan = baseCurve.getTangentAt(0.5).normalize();
        right.crossVectors(tan, up).normalize();
        // Pick inland normal direction by testing DEM on both sides
        const testA = sampleDemBilinear(dem, mid.x + right.x * 26, mid.z + right.z * 26);
        const testB = sampleDemBilinear(dem, mid.x - right.x * 26, mid.z - right.z * 26);
        const sideSign = testA >= testB ? 1 : -1;
        for (let ti = 0; ti < 3; ti++) {
          const tx = mid.x + right.x * sideSign * (14.5 + ti * 13.5) + tan.x * ((ti - 1) * 14.0);
          const tz = mid.z + right.z * sideSign * (14.5 + ti * 13.5) + tan.z * ((ti - 1) * 14.0);
          const landY = sampleDemBilinear(dem, tx, tz);
          if (landY < 19.5) continue;
          const tgy = landY - 1.5;
          const r = 6.2 + (ti % 2) * 1.8;
          const th = 14.0 + (ti % 2) * 4.5;
          const silo = new THREE.Mesh(new THREE.CylinderGeometry(r, r, th, 12), tankMat);
          silo.position.set(tx, tgy + th * 0.5, tz);
          silo.castShadow = false;
          silo.receiveShadow = true;
          this.staticCorridors.add(silo);

          const collar = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.35, r + 0.35, 2.2, 12), hazardMat);
          collar.position.set(tx, tgy + 2.6, tz);
          this.staticCorridors.add(collar);

          if (ti === 1) {
            const sx = tx + right.x * sideSign * 11.0;
            const sz = tz + right.z * sideSign * 11.0;
            const chLandY = sampleDemBilinear(dem, sx, sz);
            if (chLandY >= 19.5) {
              const sgy = chLandY - 1.5;
              const sh = 46.0;
              const ch = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.5, sh, 10), trussMat);
              ch.position.set(sx, sgy + sh * 0.5, sz);
              ch.castShadow = false;
              this.staticCorridors.add(ch);
              const band = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 3.6, 10), hazardMat);
              band.position.set(sx, sgy + sh * 0.72, sz);
              this.staticCorridors.add(band);

              this.staticVents.push({ x: sx, y: sgy + sh + 0.8, z: sz });
              this.staticBeacons.push({ x: sx, y: sgy + sh + 1.2, z: sz });
              this.staticSearchlights.push({
                x: sx,
                y: sgy + sh * 0.65,
                z: sz,
                yaw: Math.atan2(-right.x * sideSign, -right.z * sideSign),
                pitch: 0.52,
                length: 115,
                radius: 24,
              });
            }
          }
        }
      }
    }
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
    const cache: ChunkInfraCache = {
      serviceBays: [],
      trusses: [],
      tanks: [],
      pipes: [],
      chimneys: [],
      vents: [],
      beacons: [],
    };

    for (let bi = 0; bi < chunk.buildings.length; bi++) {
      const rec = chunk.buildings[bi];
      // Apply industrial infrastructure across ALL districts (matIdx 0..9, including historic zones!)
      const [cxRel, czRel, baseY, , height, , , roofStyle, colorSeed, , flatRing] = rec;
      if (height < 11.0 || flatRing.length < 6) continue;

      const pts = ensureCCW(flatRing);
      const n = pts.length;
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
      const minSpan = Math.min(spanX, spanZ);
      const topY = baseY + height;
      const h0 = hash01(bi * 29.3 + colorSeed * 1.7 + x0 * 0.01);

      if (height >= 36 || (height >= 19 && h0<0.35)) {
        for(let i=0;i<n;i++){
          const [ax,az]=pts[i], [bx,bz]=pts[(i+1)%n];
          const dx=bx-ax, dz=bz-az, length=Math.hypot(dx,dz);
          if(length<13) continue;
          const columns=Math.ceil(length/48);
          for(let col=0;col<columns;col++) {
            const k=(col+0.5)/columns;
            cache.serviceBays.push({ x:x0+ax+dx*k, y:baseY, z:z0+az+dz*k,
              width:length/columns, height, yaw:Math.atan2(-dz,dx) });
          }
        }
      }
      // 1) Exterior facade steel exo-truss towers (covers both flat & pitched historic buildings!)
      if (height >= 13.0 && h0 < 0.68) {
        let bestLen = 0;
        let bestMx = 0, bestMz = 0, bestNx = 0, bestNz = 1;
        for (let i = 0; i < n; i++) {
          const [ax, az] = pts[i];
          const [bx, bz] = pts[(i + 1) % n];
          const dx = bx - ax, dz = bz - az;
          const segLen = Math.hypot(dx, dz);
          if (segLen > bestLen) {
            bestLen = segLen;
            bestMx = (ax + bx) * 0.5;
            bestMz = (az + bz) * 0.5;
            bestNx = -dz / segLen;
            bestNz = dx / segLen;
          }
        }
        if (bestLen >= 9.0) {
          const trussW = Math.min(bestLen * 0.32, 7.2);
          const trussH = Math.min(height, 120.0);
          const tx = x0 + bestMx + bestNx * 0.72;
          const tz = z0 + bestMz + bestNz * 0.72;
          // Keep the diagonal braces at a plausible angle even on skyscrapers.
          const floors = Math.min(6,Math.ceil(trussH/19));
          for(let bay=0;bay<floors;bay++){
            cache.trusses.push({
              x: tx, y: baseY + trussH*bay/floors, z: tz, sx: trussW, sy: trussH/floors,
              sz: 2.1, yaw: Math.atan2(bestNx, bestNz),
            });
          }
          if (height >= 48.0) {
            cache.beacons.push({ x: tx, y: baseY + trussH + 1.2, z: tz });
          }
        }
      }

      // 2) Roof-mounted industrial equipment (differentiated cleanly for flat vs pitched roofs!)
      if (roofStyle === 0 || roofStyle === 1) {
        if (minSpan >= 10.5 && h0 < 0.58) {
          const mwHalf = Math.min(spanX * 0.32, 11.0) * 0.58;
          const mdHalf = Math.min(spanZ * 0.32, 11.0) * 0.58;
          const vi = Math.floor(h0 * n) % n;
          const [vx, vz] = pts[vi];
          const rx = THREE.MathUtils.lerp(vx, cxRel, 0.30);
          const rz = THREE.MathUtils.lerp(vz, czRel, 0.30);
          if (Math.abs(rx - cxRel) >= mwHalf || Math.abs(rz - czRel) >= mdHalf) {
            const wx = x0 + rx;
            const wz = z0 + rz;
            const scale = THREE.MathUtils.clamp(minSpan * 0.14, 1.8, 4.4);
            if (h0 < 0.30) {
              cache.tanks.push({
                x: wx, y: topY, z: wz,
                sx: scale, sy: scale, sz: scale,
                yaw: h0 * Math.PI * 2,
                tint: hash01(bi * 7.1),
              });
            } else {
              cache.pipes.push({
                x: wx, y: topY, z: wz,
                sx: scale * 1.15, sy: scale * 0.9, sz: scale * 1.15,
                yaw: h0 * Math.PI * 2,
                tint: hash01(bi * 11.3),
              });
            }
          }
          // Rooftop exhaust chimney + steam vent on larger flat buildings
          if (minSpan >= 14.0 && h0 < 0.22) {
            const vi2 = (vi + Math.max(1, n >> 1)) % n;
            const [vx2, vz2] = pts[vi2];
            const chX = x0 + THREE.MathUtils.lerp(vx2, cxRel, 0.25);
            const chZ = z0 + THREE.MathUtils.lerp(vz2, czRel, 0.25);
            const chH = 5.5 + hash01(bi * 19.7) * 6.5;
            cache.chimneys.push({
              x: chX, y: topY, z: chZ,
              sx: 1.5, sy: chH, sz: 1.5, yaw: 0,
            });
            cache.vents.push({ x: chX, y: topY + chH + 0.5, z: chZ });
            if (height >= 36.0) {
              cache.beacons.push({ x: chX, y: topY + chH + 0.9, z: chZ });
            }
          }
        }
      } else {
        // Pitched-roof historic/campus buildings: mount exterior wall chimney rising cleanly above gable ridge
        if (h0 < 0.36 && minSpan >= 5.0) {
          const pitchH = THREE.MathUtils.clamp(minSpan * 0.24, 1.8, 6.2);
          const [ax, az] = pts[0];
          const [bx, bz] = pts[1 % n];
          const dx = bx - ax, dz = bz - az;
          const segLen = Math.hypot(dx, dz) || 1;
          const nx = -dz / segLen, nz = dx / segLen;
          const chX = x0 + (ax + bx) * 0.5 + nx * 0.62;
          const chZ = z0 + (az + bz) * 0.5 + nz * 0.62;
          const chH = height + pitchH + 3.2;
          cache.chimneys.push({
            x: chX, y: baseY, z: chZ,
            sx: 1.15, sy: chH, sz: 1.15, yaw: 0,
          });
          if (h0 < 0.14) {
            cache.vents.push({ x: chX, y: baseY + chH + 0.4, z: chZ });
          }
          if (height >= 18.0 && h0 < 0.18) {
            cache.beacons.push({ x: x0 + cxRel, y: topY + pitchH + 0.9, z: z0 + czRel });
          }
        }
      }
    }

    this.chunkCache.set(key, cache);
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
    let cTruss = 0, cTank = 0, cPipe = 0, cChim = 0, cService=0;
    const vents: IndustrialAnchorPoint[] = [];
    const beacons: IndustrialAnchorPoint[] = [];
    const palette = ['#5c6874', '#6d5c52', '#4c5b68', '#737d85'];

    for (const key of this.lastKeys) {
      const ch = this.chunkCache.get(key);
      if (!ch) continue;

      for (const bay of ch.serviceBays) {
        const rows=Math.ceil(bay.height/27);
        if(cService+rows>this.serviceInst.instanceMatrix.count) break;
        this.dummy.rotation.set(0,bay.yaw,0);
        this.dummy.scale.set(bay.width,bay.height/rows,1);
        for(let level=0;level<rows;level++){
          this.dummy.position.set(bay.x,bay.y+bay.height*level/rows,bay.z);
          this.dummy.updateMatrix();
          this.serviceInst.setMatrixAt(cService++,this.dummy.matrix);
        }
      }
      for (let i = 0; i < ch.trusses.length && cTruss < this.maxTrusses; i++) {
        const t = ch.trusses[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.sx, t.sy, t.sz);
        this.dummy.updateMatrix();
        this.trussInst.setMatrixAt(cTruss++, this.dummy.matrix);
      }

      for (let i = 0; i < ch.tanks.length && cTank < this.maxTanks; i++) {
        const t = ch.tanks[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.sx, t.sy, t.sz);
        this.dummy.updateMatrix();
        this.tankInst.setMatrixAt(cTank, this.dummy.matrix);
        this.tmpColor.set(palette[Math.floor(t.tint * palette.length) % palette.length]);
        this.tankInst.setColorAt(cTank, this.tmpColor);
        cTank++;
      }

      for (let i = 0; i < ch.pipes.length && cPipe < this.maxPipes; i++) {
        const p = ch.pipes[i];
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(p.sx, p.sy, p.sz);
        this.dummy.updateMatrix();
        this.pipeInst.setMatrixAt(cPipe, this.dummy.matrix);
        this.tmpColor.set(palette[Math.floor(p.tint * palette.length) % palette.length]);
        this.pipeInst.setColorAt(cPipe, this.tmpColor);
        cPipe++;
      }

      for (let i = 0; i < ch.chimneys.length && cChim < this.maxChimneys; i++) {
        const c = ch.chimneys[i];
        this.dummy.position.set(c.x, c.y, c.z);
        this.dummy.rotation.set(0, c.yaw, 0);
        this.dummy.scale.set(c.sx, c.sy, c.sz);
        this.dummy.updateMatrix();
        this.chimneyInst.setMatrixAt(cChim++, this.dummy.matrix);
      }

      for (let i = 0; i < ch.vents.length && vents.length < 180; i++) vents.push(ch.vents[i]);
      for (let i = 0; i < ch.beacons.length && beacons.length < 240; i++) beacons.push(ch.beacons[i]);
    }

    this.serviceInst.count=cService;
    this.serviceInst.visible=cService>0;
    this.serviceInst.instanceMatrix.needsUpdate=true;
    this.trussInst.count = cTruss;
    this.trussInst.visible = cTruss > 0;
    this.trussInst.instanceMatrix.needsUpdate = true;

    this.tankInst.count = cTank;
    this.tankInst.visible = cTank > 0;
    this.tankInst.instanceMatrix.needsUpdate = true;
    if (this.tankInst.instanceColor) this.tankInst.instanceColor.needsUpdate = true;

    this.pipeInst.count = cPipe;
    this.pipeInst.visible = cPipe > 0;
    this.pipeInst.instanceMatrix.needsUpdate = true;
    if (this.pipeInst.instanceColor) this.pipeInst.instanceColor.needsUpdate = true;

    this.chimneyInst.count = cChim;
    this.chimneyInst.visible = cChim > 0;
    this.chimneyInst.instanceMatrix.needsUpdate = true;

    this.dynamicVents = vents;
    this.dynamicBeacons = beacons;
    this.onDynamicAnchorsChanged?.();
  }

  public dispose(): void {
    const mats = new Set<THREE.Material>();
    for (const inst of [this.serviceInst, this.trussInst, this.tankInst, this.pipeInst, this.chimneyInst]) {
      inst.dispose();
      inst.geometry.dispose();
      mats.add(inst.material as THREE.Material);
    }
    this.staticCorridors.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj.material instanceof THREE.Material) mats.add(obj.material);
      }
    });
    for (const m of mats) m.dispose();
    for (const t of this.textures) t.dispose();
    this.chunkCache.clear();
  }
}
