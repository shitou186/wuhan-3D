import * as THREE from 'three';
import { GlobalDemData, WuhanManifest } from '../types/wuhan';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { IndustrialAnchorPoint, SearchlightAnchor } from './IndustrialInfraSystem';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Heavy Industrial Port Cranes, Freight Rail Trains & Multi-Axis Cargo Trucks (~7 Draw Calls when active, 0 when inactive).
 *  - Port Gantry Cranes deployed at Qingshan Steel Riverfront, Yangsigang Container Port,
 *    Hanyang & Hankou cargo quays, with moving crane trolleys, hazard-striped bases,
 *    tip red aviation beacons & downward cold-white searchlights.
 *  - Heavy Rail Freight Trains running across the Wuhan Yangtze River Bridge LOWER railway deck
 *    (deck_elevation_m - 10.2) and Wuchang-Qingshan / Hankou-Yangsigang heavy steel freight viaducts.
 *  - Heavy Multi-Axis Armored Trucks driving along cross-river bridge highway decks & riverside industrial haul roads,
 *    equipped with HDR warm-yellow/white headlights, HDR red taillights & additive blizzard headlight beams.
 */

interface MovingTrolley {
  cx: number;
  cy: number;
  cz: number;
  dirX: number;
  dirZ: number;
  yaw: number;
  spanHalf: number;
  phase: number;
  speed: number;
}

interface FreightTrain {
  curve: THREE.CatmullRomCurve3;
  length: number;
  speed: number;
  phase: number;
  direction: number;
  cars: number;
  lateralOffset: number;
  yOffset: number;
}

interface HeavyTruck {
  curve: THREE.CatmullRomCurve3;
  length: number;
  speed: number;
  phase: number;
  direction: number;
  lateralOffset: number;
  yOffset: number;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function sampleDemBilinear(dem: GlobalDemData, x: number, z: number): number {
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

function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalV = 0;
  let totalI = 0;
  for (const g of geos) {
    totalV += g.attributes.position.count;
    totalI += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const idx = new Uint32Array(totalI);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos[(vOff + i) * 3] = p.getX(i);
      pos[(vOff + i) * 3 + 1] = p.getY(i);
      pos[(vOff + i) * 3 + 2] = p.getZ(i);
      norm[(vOff + i) * 3] = n.getX(i);
      norm[(vOff + i) * 3 + 1] = n.getY(i);
      norm[(vOff + i) * 3 + 2] = n.getZ(i);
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
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function createHazardStripeTexture(): THREE.CanvasTexture {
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
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Heavy freight boxcar / industrial rail chassis (+Z forward, base at y=0). */
function createFreightCarGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const chassis = new THREE.BoxGeometry(3.3, 0.85, 15.6);
  chassis.translate(0, 0.65, 0);
  parts.push(chassis);
  const cargo = new THREE.BoxGeometry(3.15, 2.75, 14.2);
  cargo.translate(0, 2.45, 0);
  parts.push(cargo);
  for (const bz of [-5.2, 5.2]) {
    const bogie = new THREE.BoxGeometry(3.1, 0.55, 2.4);
    bogie.translate(0, 0.28, bz);
    parts.push(bogie);
  }
  return mergeSimpleGeos(parts);
}

/** Wandering-Earth style heavy multi-axis armored cargo truck (+Z forward, base at y=0). */
function createHeavyTruckGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Multi-axis lower wheel skirt / bogie deck
  const lower = new THREE.BoxGeometry(3.5, 1.15, 13.4);
  lower.translate(0, 0.68, 0);
  parts.push(lower);
  // Forward armored angular cab
  const cab = new THREE.BoxGeometry(3.35, 2.35, 3.6);
  cab.translate(0, 2.35, 4.6);
  parts.push(cab);
  // Heavy cargo container / ore hopper module
  const bed = new THREE.BoxGeometry(3.35, 2.55, 8.6);
  bed.translate(0, 2.48, -2.0);
  parts.push(bed);
  return mergeSimpleGeos(parts);
}

/** Crane trolley cab + cables + hanging shipping container spreader (origin at boom rail y=0). */
function createCraneTrolleyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trolley = new THREE.BoxGeometry(4.2, 2.2, 5.4);
  trolley.translate(0, -1.2, 0);
  parts.push(trolley);
  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.8, 1.8]) {
      const cable = new THREE.BoxGeometry(0.14, 11.0, 0.14);
      cable.translate(sx, -7.5, sz);
      parts.push(cable);
    }
  }
  const container = new THREE.BoxGeometry(3.2, 3.1, 10.5);
  container.translate(0, -14.2, 0);
  parts.push(container);
  return mergeSimpleGeos(parts);
}

/** Combined HDR vehicle headlights (+Z) & taillights (-Z) geometry with vertex colors for 1-draw-call Bloom! */
function createVehicleLightGeometry(): THREE.BufferGeometry {
  const makeColoredBox = (w: number, h: number, d: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    geo.translate(x, y, z);
    const cnt = geo.attributes.position.count;
    const cols = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      cols[i * 3] = r;
      cols[i * 3 + 1] = g;
      cols[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  };
  const boxes = [
    // Warm-yellow/white HDR headlights at +Z nose
    makeColoredBox(0.55, 0.45, 0.3, -1.15, 1.45, 6.85, 2.8, 2.45, 1.75),
    makeColoredBox(0.55, 0.45, 0.3, 1.15, 1.45, 6.85, 2.8, 2.45, 1.75),
    // Bright HDR red taillights at -Z tail
    makeColoredBox(0.55, 0.40, 0.3, -1.15, 1.45, -6.85, 3.4, 0.16, 0.06),
    makeColoredBox(0.55, 0.40, 0.3, 1.15, 1.45, -6.85, 3.4, 0.16, 0.06),
  ];
  let totalV = 0;
  for (const g of boxes) totalV += g.attributes.position.count;
  const pos = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  let off = 0;
  for (const g of boxes) {
    pos.set(g.attributes.position.array as Float32Array, off);
    col.set(g.attributes.color.array as Float32Array, off);
    off += g.attributes.position.count * 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

const HEADLIGHT_BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    #else
      vec4 wp = modelMatrix * vec4(position, 1.0);
    #endif
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HEADLIGHT_BEAM_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uNightFactor;
  uniform vec3 uCamPos;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    if (uOpacity <= 0.002) discard;
    float along = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
    float dist = distance(uCamPos, vWorldPos);
    float distFade = 1.0 - smoothstep(1600.0, 3600.0, dist);
    float alpha = along * distFade * mix(0.18, 0.38, uNightFactor) * uOpacity;
    if (alpha <= 0.002) discard;
    vec3 col = vec3(1.25, 1.15, 0.90);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface CraneQuaySpec {
  id: string;
  startLonLat: [number, number];
  endLonLat: [number, number];
  count: number;
  facingSign: 1 | -1; // Side toward river
  heightM: number;
}

const PORT_CRANE_QUAYS: CraneQuaySpec[] = [
  // 1. Qingshan Steel / Riverfront Heavy Port Terminal (DEM-verified east bank land >= 23m, booms reach W over river)
  { id: 'qingshan_port', startLonLat: [114.3510, 30.6250], endLonLat: [114.3728, 30.6405], count: 6, facingSign: -1, heightM: 44 },
  // 2. Yangsigang Container Port Terminal (DEM-verified Hanyang west bank >= 22m, booms reach E over river)
  { id: 'yangsigang_port', startLonLat: [114.2356, 30.4980], endLonLat: [114.2502, 30.5160], count: 6, facingSign: 1, heightM: 46 },
  // 3. Hanyang Cargo Quay (DEM-verified west bank >= 21m, booms reach E over river)
  { id: 'hanyang_quay', startLonLat: [114.2666, 30.5350], endLonLat: [114.2744, 30.5488], count: 4, facingSign: 1, heightM: 38 },
  // 4. Hankou Industrial Riverfront Quay (DEM-verified west bank >= 21m, booms reach E over river)
  { id: 'hankou_quay', startLonLat: [114.2940, 30.5800], endLonLat: [114.3055, 30.5980], count: 4, facingSign: 1, heightM: 40 },
];

const FREIGHT_VIADUCT_ROUTES: {
  id: string;
  clearanceM: number;
  speedMps: number;
  trains: number;
  cars: number;
  waypoints: [number, number][];
}[] = [
  // Wuchang-Qingshan Heavy Industrial Steel Rail Corridor (strictly on east bank land >= 22m)
  {
    id: 'wuchang_qingshan_rail',
    clearanceM: 14.5,
    speedMps: 18.0,
    trains: 2,
    cars: 7,
    waypoints: [
      [114.3105, 30.5740],
      [114.3155, 30.5835],
      [114.3230, 30.5940],
      [114.3440, 30.6140],
      [114.3630, 30.6320],
    ],
  },
  // Hankou West-Bank Freight Logistics Corridor (strictly inland on Hankou bank, zero river crossings)
  {
    id: 'hankou_industrial_rail',
    clearanceM: 14.0,
    speedMps: 17.0,
    trains: 2,
    cars: 6,
    waypoints: [
      [114.2720, 30.5820],
      [114.2830, 30.5880],
      [114.2925, 30.5950],
      [114.3015, 30.6040],
    ],
  },
];

export class IndustrialTrafficSystem {
  public readonly root = new THREE.Group();
  public readonly craneBeacons: IndustrialAnchorPoint[] = [];
  public readonly craneSearchlights: SearchlightAnchor[] = [];

  private readonly staticGroup = new THREE.Group();
  private readonly trolleyInst: THREE.InstancedMesh;
  private readonly trainInst: THREE.InstancedMesh;
  private readonly truckInst: THREE.InstancedMesh;
  private readonly lightInst: THREE.InstancedMesh;
  private readonly beamInst: THREE.InstancedMesh;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly hazardTex: THREE.CanvasTexture;

  private readonly trolleys: MovingTrolley[] = [];
  private readonly trains: FreightTrain[] = [];
  private readonly trucks: HeavyTruck[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly rightVec = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private active = false;
  private elapsed = 0;

  constructor(manifest: WuhanManifest, dem: GlobalDemData, surfaces: SurfaceWeather) {
    this.root.name = 'IndustrialTrafficSystem';
    this.root.visible = false;

    this.hazardTex = createHazardStripeTexture();
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#4a5663',
      metalness: 0.88,
      roughness: 0.56,
      envMapIntensity: 1.25,
    });
    steelMat.userData.surface = 'industrial';
    const hazardMat = new THREE.MeshStandardMaterial({
      map: this.hazardTex,
      metalness: 0.25,
      roughness: 0.62,
    });
    hazardMat.userData.surface = 'industrial';

    // 1) Port Gantry Cranes along Wuhan industrial riverfronts (share 1 weathered steel + 1 hazard mat for ultra-low Draw Calls)
    this.buildPortGantryCranes(manifest, dem, steelMat, steelMat, hazardMat);

    // 2) Heavy Freight Rail Viaducts + Wuhan Yangtze River Bridge Lower Railway Deck!
    this.buildFreightRoutes(manifest, dem, steelMat, hazardMat);

    // 3) Heavy Multi-Axis Truck Routes across Cross-River Bridges & Riverfront Haul Roads
    this.buildTruckRoutes(manifest, dem);

    optimizeStaticGroup(this.staticGroup);
    surfaces.applyToStructures(this.staticGroup);
    this.root.add(this.staticGroup);

    // Animated InstancedMeshes
    const trolleyMat = new THREE.MeshStandardMaterial({
      color: '#5a6672',
      metalness: 0.82,
      roughness: 0.56,
    });
    trolleyMat.userData.surface = 'industrial';
    surfaces.apply(trolleyMat, 'industrial');
    this.trolleyInst = new THREE.InstancedMesh(createCraneTrolleyGeometry(), trolleyMat, Math.max(1, this.trolleys.length));
    this.trolleyInst.count = this.trolleys.length;
    this.trolleyInst.frustumCulled = false;

    const totalTrainCars = this.trains.reduce((acc, t) => acc + t.cars, 0);
    const vehicleMat = new THREE.MeshStandardMaterial({
      color: '#9aa6b2',
      metalness: 0.82,
      roughness: 0.56,
      envMapIntensity: 1.2,
    });
    vehicleMat.userData.surface = 'industrial';
    surfaces.apply(vehicleMat, 'industrial');
    this.trainInst = new THREE.InstancedMesh(createFreightCarGeometry(), vehicleMat, Math.max(1, totalTrainCars));
    this.trainInst.count = totalTrainCars;
    this.trainInst.frustumCulled = false;
    this.trainInst.castShadow = false;
    this.trainInst.receiveShadow = true;

    const carColors = ['#46525e', '#743b2a', '#3a4e5c', '#525b52', '#646e78'];
    const cTmp = new THREE.Color();
    for (let i = 0; i < totalTrainCars; i++) {
      cTmp.set(carColors[i % carColors.length]);
      this.trainInst.setColorAt(i, cTmp);
    }
    if (this.trainInst.instanceColor) this.trainInst.instanceColor.needsUpdate = true;

    const totalTrucks = this.trucks.length;
    this.truckInst = new THREE.InstancedMesh(createHeavyTruckGeometry(), vehicleMat, Math.max(1, totalTrucks));
    this.truckInst.count = totalTrucks;
    this.truckInst.frustumCulled = false;
    this.truckInst.castShadow = false;
    this.truckInst.receiveShadow = true;
    const truckColors = ['#535d68', '#685947', '#444e58', '#6d4b36'];
    for (let i = 0; i < totalTrucks; i++) {
      cTmp.set(truckColors[i % truckColors.length]);
      this.truckInst.setColorAt(i, cTmp);
    }
    if (this.truckInst.instanceColor) this.truckInst.instanceColor.needsUpdate = true;

    // Combined HDR headlights + taillights for all locomotives + trucks (1 Draw Call!)
    const maxLights = this.trains.length * 2 + totalTrucks;
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.lightInst = new THREE.InstancedMesh(createVehicleLightGeometry(), lightMat, Math.max(1, maxLights));
    this.lightInst.count = 0;
    this.lightInst.frustumCulled = false;

    // Additive forward headlight beam cones for locomotives & heavy trucks (1 Draw Call!)
    const beamGeo = new THREE.CylinderGeometry(0.4, 4.8, 34.0, 8, 1, true);
    beamGeo.rotateX(-Math.PI * 0.5);
    beamGeo.translate(0, 1.35, 24.0); // projects along +Z ahead of vehicle nose
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: HEADLIGHT_BEAM_VERT,
      fragmentShader: HEADLIGHT_BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uOpacity: { value: 0 },
        uNightFactor: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
    });
    this.beamInst = new THREE.InstancedMesh(beamGeo, this.beamMat, Math.max(1, this.trains.length + totalTrucks));
    this.beamInst.count = 0;
    this.beamInst.frustumCulled = false;
    this.beamInst.renderOrder = 7;

    this.root.add(this.trolleyInst, this.trainInst, this.truckInst, this.lightInst, this.beamInst);
    this.updateMatrices(0);
  }

  private buildPortGantryCranes(
    manifest: WuhanManifest,
    dem: GlobalDemData,
    craneMat: THREE.MeshStandardMaterial,
    steelMat: THREE.MeshStandardMaterial,
    hazardMat: THREE.MeshStandardMaterial
  ): void {
    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat, bbox_xz } = manifest.enu;
    const [minX, minZ, maxX, maxZ] = bbox_xz;

    for (const q of PORT_CRANE_QUAYS) {
      const sx = (q.startLonLat[0] - origin_lon) * meters_per_deg_lon;
      const sz = -(q.startLonLat[1] - origin_lat) * meters_per_deg_lat;
      const ex = (q.endLonLat[0] - origin_lon) * meters_per_deg_lon;
      const ez = -(q.endLonLat[1] - origin_lat) * meters_per_deg_lat;
      if (sx < minX + 100 || sx > maxX - 100 || ex < minX + 100 || ex > maxX - 100) continue;
      if (sz < minZ + 100 || sz > maxZ - 100 || ez < minZ + 100 || ez > maxZ - 100) continue;

      const dx = ex - sx;
      const dz = ez - sz;
      const len = Math.hypot(dx, dz) || 1;
      const tx = dx / len;
      const tz = dz / len;
      // Normal facing river
      const nx = -tz * q.facingSign;
      const nz = tx * q.facingSign;
      const boomYaw = Math.atan2(nx, nz);

      for (let i = 0; i < q.count; i++) {
        const f = q.count > 1 ? i / (q.count - 1) : 0.5;
        let cx = THREE.MathUtils.lerp(sx, ex, f);
        let cz = THREE.MathUtils.lerp(sz, ez, f);
        // Ensure crane legs sit strictly on solid riverbank land (elev >= 19.5m); nudge inland if near water edge
        let landY = sampleDemBilinear(dem, cx, cz);
        for (let step = 0; step < 6 && landY < 19.5; step++) {
          cx -= nx * 24.0;
          cz -= nz * 24.0;
          landY = sampleDemBilinear(dem, cx, cz);
        }
        if (landY < 19.5) continue;
        const gy = landY - 2.0;
        const h = q.heightM;

        const g = new THREE.Group();
        g.position.set(cx, gy, cz);
        g.rotation.y = boomYaw;

        // 4 massive portal legs + hazard-striped bases
        const legSpanX = 14.0;
        const legSpanZ = 16.0;
        for (const lx of [-legSpanX * 0.5, legSpanX * 0.5]) {
          for (const lz of [-legSpanZ * 0.5, legSpanZ * 0.5]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), craneMat);
            leg.position.set(lx, h * 0.5, lz);
            leg.castShadow = false;
            g.add(leg);

            const foot = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.2, 2.6), hazardMat);
            foot.position.set(lx, 2.1, lz);
            g.add(foot);
          }
          // Longitudinal rail bogie sill with hazard striping
          const sill = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.4, legSpanZ + 3.0), hazardMat);
          sill.position.set(lx, 1.4, 0);
          g.add(sill);
        }

        // Cross portal girders
        for (const gyLvl of [h * 0.42, h * 0.78]) {
          const cross = new THREE.Mesh(new THREE.BoxGeometry(legSpanX + 2.0, 1.6, 1.6), craneMat);
          cross.position.set(0, gyLvl, legSpanZ * 0.5);
          g.add(cross);
          const crossB = new THREE.Mesh(new THREE.BoxGeometry(legSpanX + 2.0, 1.6, 1.6), craneMat);
          crossB.position.set(0, gyLvl, -legSpanZ * 0.5);
          g.add(crossB);
        }

        // Upper A-frame apex mast
        const apexH = h + 15.0;
        const mast = new THREE.Mesh(new THREE.BoxGeometry(legSpanX * 0.72, 15.0, 2.0), craneMat);
        mast.position.set(0, h + 7.5, 0);
        g.add(mast);

        // Long cantilevered steel box boom (+Z reaches over river!)
        const boomLen = 58.0;
        const boomY = h * 0.78;
        const boom = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, boomLen), craneMat);
        boom.position.set(0, boomY, 9.0);
        boom.castShadow = false;
        g.add(boom);

        // Twin tension tie-back stays from A-frame apex to boom tips
        for (const zTip of [-18.0, 35.0]) {
          const stayDiff = new THREE.Vector3(0, boomY - apexH, zTip);
          const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, stayDiff.length(), 5), steelMat);
          stay.position.set(0, (apexH + boomY) * 0.5, zTip * 0.5);
          stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stayDiff.clone().normalize());
          g.add(stay);
        }

        // Machinery house atop portal
        const house = new THREE.Mesh(new THREE.BoxGeometry(9.5, 5.2, 11.5), steelMat);
        house.position.set(0, boomY + 4.2, -4.5);
        g.add(house);

        this.staticGroup.add(g);

        // Register crane tip red aviation beacon + boom searchlight + animated trolley
        this.craneBeacons.push({ x: cx, y: gy + apexH + 1.5, z: cz });
        this.craneBeacons.push({ x: cx + nx * 36.0, y: gy + boomY + 2.2, z: cz + nz * 36.0 });
        this.craneSearchlights.push({
          x: cx + nx * 16.0,
          y: gy + boomY - 1.5,
          z: cz + nz * 16.0,
          yaw: boomYaw,
          pitch: 0.28,
          length: 85,
          radius: 22,
        });
        this.trolleys.push({
          cx: cx + nx * 9.0,
          cy: gy + boomY - 1.4,
          cz: cz + nz * 9.0,
          dirX: nx,
          dirZ: nz,
          yaw: boomYaw,
          spanHalf: 18.0,
          phase: hash01(cx * 0.013 + cz * 0.029 + i) * Math.PI * 2,
          speed: 0.22 + hash01(i * 11.7) * 0.14,
        });
      }
    }
  }

  private buildFreightRoutes(
    manifest: WuhanManifest,
    dem: GlobalDemData,
    steelMat: THREE.MeshStandardMaterial,
    hazardMat: THREE.MeshStandardMaterial
  ): void {
    // 1) Wuhan Yangtze River Bridge LOWER Railway Deck Freight Line!
    const yzBridge = manifest.hero_landmarks.find((h) => h.id === 'wuhan_yangtze_bridge');
    if (yzBridge && yzBridge.start_xz && yzBridge.end_xz) {
      const [sx, sz] = yzBridge.start_xz;
      const [ex, ez] = yzBridge.end_xz;
      const lowerDeckY = (yzBridge.deck_elevation_m ?? 46.5) - 10.2 + 0.85;
      const dx = ex - sx;
      const dz = ez - sz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      // Extend 260m beyond both bridgeheads along alignment
      const pts = [
        new THREE.Vector3(sx - ux * 260, lowerDeckY, sz - uz * 260),
        new THREE.Vector3(sx, lowerDeckY, sz),
        new THREE.Vector3((sx + ex) * 0.5, lowerDeckY, (sz + ez) * 0.5),
        new THREE.Vector3(ex, lowerDeckY, ez),
        new THREE.Vector3(ex + ux * 260, lowerDeckY, ez + uz * 260),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const curveLen = curve.getLength();
      for (let t = 0; t < 2; t++) {
        this.trains.push({
          curve,
          length: curveLen,
          speed: 19.5,
          phase: t === 0 ? 0.22 : 0.78,
          direction: t === 0 ? 1 : -1,
          cars: 8,
          lateralOffset: t === 0 ? 2.8 : -2.8,
          yOffset: 0.0,
        });
      }
    }

    // 2) Curated Heavy Steel Freight Rail Viaducts
    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat, bbox_xz } = manifest.enu;
    const [minX, minZ, maxX, maxZ] = bbox_xz;

    for (const route of FREIGHT_VIADUCT_ROUTES) {
      const pts: THREE.Vector3[] = [];
      for (const [lon, lat] of route.waypoints) {
        const x = (lon - origin_lon) * meters_per_deg_lon;
        const z = -(lat - origin_lat) * meters_per_deg_lat;
        if (x < minX + 100 || x > maxX - 100 || z < minZ + 100 || z > maxZ - 100) continue;
        const gy = sampleDemBilinear(dem, x, z);
        pts.push(new THREE.Vector3(x, gy + route.clearanceM, z));
      }
      if (pts.length < 3) continue;

      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      const len = curve.getLength();

      // Heavy steel truss box girder segments & grounded hazard-base piers
      const segs = Math.max(16, Math.min(72, Math.round(len / 48)));
      for (let i = 0; i < segs; i++) {
        const a = curve.getPointAt(i / segs);
        const b = curve.getPointAt((i + 1) / segs);
        const diff = b.clone().sub(a);
        const segLen = diff.length();
        const yaw = Math.atan2(diff.x, diff.z);
        const pitch = -Math.atan2(diff.y, Math.hypot(diff.x, diff.z));

        const girder = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.2, segLen + 0.4), steelMat);
        girder.position.copy(a).add(b).multiplyScalar(0.5);
        girder.position.y -= 1.1;
        girder.rotation.order = 'YXZ';
        girder.rotation.y = yaw;
        girder.rotation.x = pitch;
        this.staticGroup.add(girder);

        if (i % 2 === 0) {
          const gy = sampleDemBilinear(dem, a.x, a.z) - 3.0;
          const pH = Math.max(6.0, a.y - 2.0 - gy);
          const pier = new THREE.Mesh(new THREE.BoxGeometry(5.6, pH, 2.6), steelMat);
          pier.position.set(a.x, gy + pH * 0.5, a.z);
          pier.rotation.y = yaw;
          this.staticGroup.add(pier);

          const foot = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.0, 3.4), hazardMat);
          foot.position.set(a.x, gy + 3.8, a.z);
          foot.rotation.y = yaw;
          this.staticGroup.add(foot);
        }
      }

      for (let ti = 0; ti < route.trains; ti++) {
        const dir = ti % 2 === 0 ? 1 : -1;
        this.trains.push({
          curve,
          length: len,
          speed: route.speedMps,
          phase: (ti / route.trains + 0.15) % 1,
          direction: dir,
          cars: route.cars,
          lateralOffset: dir > 0 ? 2.0 : -2.0,
          yOffset: 0.05,
        });
      }
    }
  }

  private buildTruckRoutes(manifest: WuhanManifest, dem: GlobalDemData): void {
    // 1) Cross-river bridge upper highway deck heavy multi-axis truck convoys
    const bridgeSpans: { sx: number; sz: number; ex: number; ez: number; deckY: number; lane: number; trucks: number }[] = [];
    for (const h of manifest.hero_landmarks) {
      if (h.category === 'hero_bridge' && h.start_xz && h.end_xz) {
        bridgeSpans.push({
          sx: h.start_xz[0],
          sz: h.start_xz[1],
          ex: h.end_xz[0],
          ez: h.end_xz[1],
          deckY: (h.deck_elevation_m ?? 46.0) + (h.bridge_type === 'double_deck_truss' ? 0.95 : 1.65),
          lane: (h.width_m ?? 24) * 0.24,
          trucks: 8,
        });
      }
    }
    for (const br of manifest.tier1_bridges) {
      if (['second_yangtze_bridge', 'erqi_bridge', 'yangsigang_bridge'].includes(br.id)) {
        bridgeSpans.push({
          sx: br.start_xz[0],
          sz: br.start_xz[1],
          ex: br.end_xz[0],
          ez: br.end_xz[1],
          deckY: br.deck_elevation_m + 1.25,
          lane: br.width_m * 0.24,
          trucks: 6,
        });
      }
    }

    for (const sp of bridgeSpans) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sp.sx, sp.deckY, sp.sz),
        new THREE.Vector3((sp.sx + sp.ex) * 0.5, sp.deckY, (sp.sz + sp.ez) * 0.5),
        new THREE.Vector3(sp.ex, sp.deckY, sp.ez),
      ]);
      const len = curve.getLength();
      for (let i = 0; i < sp.trucks; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        this.trucks.push({
          curve,
          length: len,
          speed: 14.5 + (i % 3) * 2.2,
          phase: (i / sp.trucks + 0.07) % 1,
          direction: dir,
          lateralOffset: dir > 0 ? sp.lane : -sp.lane,
          yOffset: 0.0,
        });
      }
    }

    // 2) Ground-level riverside heavy haul roads (Qingshan & Hankou industrial avenues)
    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat, bbox_xz } = manifest.enu;
    const [minX, minZ, maxX, maxZ] = bbox_xz;
    const groundCorridors: [number, number][][] = [
      [
        [114.3515, 30.6252],
        [114.3570, 30.6292],
        [114.3626, 30.6332],
        [114.3690, 30.6372],
      ],
      [
        [114.2932, 30.5800],
        [114.2968, 30.5860],
        [114.3008, 30.5920],
        [114.3048, 30.5980],
      ],
    ];
    for (const wps of groundCorridors) {
      const pts: THREE.Vector3[] = [];
      for (const [lon, lat] of wps) {
        const x = (lon - origin_lon) * meters_per_deg_lon;
        const z = -(lat - origin_lat) * meters_per_deg_lat;
        if (x < minX + 100 || x > maxX - 100 || z < minZ + 100 || z > maxZ - 100) continue;
        const gy = Math.max(sampleDemBilinear(dem, x, z), 19.0) + 0.3;
        pts.push(new THREE.Vector3(x, gy, z));
      }
      if (pts.length < 3) continue;
      const curve = new THREE.CatmullRomCurve3(pts);
      const len = curve.getLength();
      for (let i = 0; i < 6; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        this.trucks.push({
          curve,
          length: len,
          speed: 13.0 + (i % 3) * 1.8,
          phase: (i / 6 + 0.11) % 1,
          direction: dir,
          lateralOffset: dir > 0 ? 4.0 : -4.0,
          yOffset: 0.0,
        });
      }
    }
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.root.visible = active;
  }

  public update(dt: number, cameraPos: THREE.Vector3, nightFactor: number, industrialFactor: number): void {
    if (!this.active && industrialFactor <= 0.002) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.elapsed += dt;
    this.beamMat.uniforms.uOpacity.value = industrialFactor;
    this.beamMat.uniforms.uNightFactor.value = nightFactor;
    this.beamMat.uniforms.uCamPos.value.copy(cameraPos);
    this.updateMatrices(dt);
  }

  private updateMatrices(dt: number): void {
    // 1) Animated crane trolleys oscillating smoothly along gantry booms
    for (let i = 0; i < this.trolleys.length; i++) {
      const t = this.trolleys[i];
      const offset = Math.sin(this.elapsed * t.speed + t.phase) * t.spanHalf;
      this.dummy.position.set(t.cx + t.dirX * offset, t.cy, t.cz + t.dirZ * offset);
      this.dummy.rotation.set(0, t.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.trolleyInst.setMatrixAt(i, this.dummy.matrix);
    }
    if (this.trolleys.length > 0) this.trolleyInst.instanceMatrix.needsUpdate = true;

    let trainIdx = 0;
    let lightIdx = 0;
    let beamIdx = 0;

    // 2) Heavy Freight Trains
    const carSpacing = 16.5;
    for (const tr of this.trains) {
      const step = (tr.speed * dt) / Math.max(100, tr.length);
      tr.phase += step * tr.direction;
      if (tr.phase >= 0.94) {
        tr.phase = 0.94;
        tr.direction = -1;
        tr.lateralOffset = -Math.abs(tr.lateralOffset);
      } else if (tr.phase <= 0.06) {
        tr.phase = 0.06;
        tr.direction = 1;
        tr.lateralOffset = Math.abs(tr.lateralOffset);
      }

      const dPhase = carSpacing / Math.max(100, tr.length);
      for (let c = 0; c < tr.cars; c++) {
        const u = THREE.MathUtils.clamp(tr.phase - c * dPhase * tr.direction, 0.01, 0.99);
        const pt = tr.curve.getPointAt(u);
        const tan = tr.curve.getTangentAt(u).normalize();
        if (tr.direction < 0) tan.negate();
        this.rightVec.crossVectors(tan, this.upVec).normalize();

        this.tmpPos.copy(pt).addScaledVector(this.rightVec, tr.lateralOffset);
        this.tmpPos.y += tr.yOffset;
        this.dummy.position.copy(this.tmpPos);
        this.dummy.rotation.order = 'YXZ';
        this.dummy.rotation.y = Math.atan2(tan.x, tan.z);
        this.dummy.rotation.x = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
        this.dummy.rotation.z = 0;
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.trainInst.setMatrixAt(trainIdx++, this.dummy.matrix);

        if (c === 0) {
          this.lightInst.setMatrixAt(lightIdx++, this.dummy.matrix);
          this.beamInst.setMatrixAt(beamIdx++, this.dummy.matrix);
        } else if (c === tr.cars - 1) {
          this.lightInst.setMatrixAt(lightIdx++, this.dummy.matrix);
        }
      }
    }

    // 3) Heavy Multi-Axis Trucks
    for (let i = 0; i < this.trucks.length; i++) {
      const tk = this.trucks[i];
      const step = (tk.speed * dt) / Math.max(80, tk.length);
      tk.phase += step * tk.direction;
      if (tk.phase >= 0.97) {
        tk.phase = 0.03;
      } else if (tk.phase <= 0.03) {
        tk.phase = 0.97;
      }
      const pt = tk.curve.getPointAt(tk.phase);
      const tan = tk.curve.getTangentAt(tk.phase).normalize();
      if (tk.direction < 0) tan.negate();
      this.rightVec.crossVectors(tan, this.upVec).normalize();

      this.tmpPos.copy(pt).addScaledVector(this.rightVec, tk.lateralOffset);
      this.tmpPos.y += tk.yOffset;
      this.dummy.position.copy(this.tmpPos);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.y = Math.atan2(tan.x, tan.z);
      this.dummy.rotation.x = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
      this.dummy.rotation.z = 0;
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();

      this.truckInst.setMatrixAt(i, this.dummy.matrix);
      this.lightInst.setMatrixAt(lightIdx++, this.dummy.matrix);
      this.beamInst.setMatrixAt(beamIdx++, this.dummy.matrix);
    }

    this.trainInst.count = trainIdx;
    this.trainInst.instanceMatrix.needsUpdate = true;
    this.truckInst.count = this.trucks.length;
    this.truckInst.instanceMatrix.needsUpdate = true;
    this.lightInst.count = lightIdx;
    this.lightInst.instanceMatrix.needsUpdate = true;
    this.beamInst.count = beamIdx;
    this.beamInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    const mats = new Set<THREE.Material>();
    this.staticGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj.material instanceof THREE.Material) mats.add(obj.material);
      }
    });
    for (const inst of [this.trolleyInst, this.trainInst, this.truckInst, this.lightInst, this.beamInst]) {
      inst.geometry.dispose();
      mats.add(inst.material as THREE.Material);
    }
    for (const m of mats) m.dispose();
    this.hazardTex.dispose();
  }
}
