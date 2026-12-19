import * as THREE from 'three';
import { GlobalDemData, Map2DData, WuhanManifest } from '../types/wuhan';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { sampleDemBilinear } from './IndustrialInfraSystem';
import { SurfaceWeather } from './SurfaceWeather';
import { JIANGHAN_SHOWCASE_CENTER, JIANGHAN_SHOWCASE_RADIUS } from './CyberpunkHoloSystem';

/**
 * Cyberpunk 2077 Multi-Level Elevated Viaducts, High-Speed Traffic Light Trails & Cruising AVs
 * (~7 Draw Calls when active, 0 Draw Calls when style !== 'cyberpunk').
 *
 *  1) Sweeping multi-level curved elevated expressway viaducts & interchanges over Wuhan's Two Rivers
 *     waterfront (matching 7-1.webp composition) + wet asphalt decks (`surface = 'road'`) + HDR cyan/amber
 *     under-rail neon guide strips + brutalist concrete piers grounded cleanly on GlobalDemData.
 *  2) High-speed traffic light trails (CatmullRomCurve3 + InstancedMesh): dense bidirectional streams on
 *     all 11 cross-river bridges, curved cyberpunk viaducts, and major Wuhan road corridors
 *     (forward warm-white/amber headlights + reverse saturated crimson-red taillights > 1.05 HDR Bloom).
 *  3) Mid-to-upper airspace cruising AVs (42 low-poly flying vehicles in 1 InstancedMesh + 1 GPU Points
 *     blue/orange/red thruster flare mesh — ZERO THREE.Sprite draw call bloat!).
 */

interface TrafficTrack {
  curve: THREE.CatmullRomCurve3;
  closed: boolean;
  length: number;
  widthM: number;
  cars: number;
  speedMin: number;
  speedMax: number;
}

interface TrafficAgent {
  trackIdx: number;
  phase: number;
  speed: number;
  dir: 1 | -1;
  lateral: number;
  scaleL: number;
}

interface CruisingAV {
  curve: THREE.CatmullRomCurve3;
  length: number;
  speed: number;
  phase: number;
  dir: 1 | -1;
  scale: number;
  hue: number; // 0 = cyan/blue engine, 1 = amber/orange engine
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Swept closed cross-section geometry along a CatmullRomCurve3. */
function buildSweptDeck(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  closed: boolean,
  profile: [number, number][]
): THREE.BufferGeometry {
  const ringLen = profile.length;
  const count = closed ? samples : samples + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();
  const totalLen = curve.getLength();

  for (let i = 0; i < count; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t % 1);
    const tan = curve.getTangentAt(t % 1).normalize();
    right.crossVectors(tan, up).normalize();
    if (right.lengthSq() < 0.001) right.set(1, 0, 0);

    for (let j = 0; j < ringLen; j++) {
      const [lx, ly] = profile[j];
      pos.push(p.x + right.x * lx, p.y + ly, p.z + right.z * lx);
      uv.push((t * totalLen) / 18.0, j / ringLen);
    }
  }

  for (let i = 0; i < samples; i++) {
    const iNext = closed ? (i + 1) % samples : i + 1;
    const baseA = i * ringLen;
    const baseB = iNext * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      idx.push(baseA + j, baseB + j, baseA + jNext, baseA + jNext, baseB + j, baseB + jNext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Flat top road ribbon along spline with +Y normals (surface='road' picks up Cyberpunk wet puddles!). */
function buildRoadSurfaceRibbon(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  closed: boolean,
  halfW: number,
  yOff: number
): THREE.BufferGeometry {
  const count = closed ? samples : samples + 1;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();
  const totalLen = curve.getLength();

  for (let i = 0; i < count; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t % 1);
    const tan = curve.getTangentAt(t % 1).normalize();
    right.crossVectors(tan, up).normalize();
    if (right.lengthSq() < 0.001) right.set(1, 0, 0);

    pos.push(
      p.x - right.x * halfW, p.y + yOff, p.z - right.z * halfW,
      p.x + right.x * halfW, p.y + yOff, p.z + right.z * halfW
    );
    norm.push(0, 1, 0, 0, 1, 0);
    uv.push(0, (t * totalLen) / 20.0, 1, (t * totalLen) / 20.0);
  }

  for (let i = 0; i < samples; i++) {
    const a = i * 2;
    const b = (closed && i === samples - 1 ? 0 : i + 1) * 2;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Elongated HDR traffic light-trail geometry (+Z forward: warm-white/amber headlights front, crimson-red taillights back). */
function createTrafficTrailGeometry(): THREE.BufferGeometry {
  const makeBox = (w: number, h: number, d: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const gBox = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    gBox.translate(x, y, z);
    const cnt = gBox.attributes.position.count;
    const col = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      col[i * 3] = r;
      col[i * 3 + 1] = g;
      col[i * 3 + 2] = b;
    }
    gBox.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return gBox;
  };

  const parts = [
    // Forward twin warm-white/amber HDR headlight beams + streak
    makeBox(0.72, 0.44, 6.2, -0.88, 0.92, 4.4, 3.2, 2.35, 1.32),
    makeBox(0.72, 0.44, 6.2, 0.88, 0.92, 4.4, 3.2, 2.35, 1.32),
    // Trailing high-saturation crimson-red HDR taillight streaks
    makeBox(0.76, 0.44, 7.6, -0.88, 0.96, -5.0, 4.1, 0.14, 0.08),
    makeBox(0.76, 0.44, 7.6, 0.88, 0.96, -5.0, 4.1, 0.14, 0.08),
  ];

  let totalV = 0;
  for (const p of parts) totalV += p.attributes.position.count;
  const pos = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  let off = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, off);
    col.set(p.attributes.color.array as Float32Array, off);
    off += p.attributes.position.count * 3;
    p.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** Sleek low-poly Cyberpunk AV (Aerodyne / Spinner) fuselage geometry (+Z forward). */
function createAVHullGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.BoxGeometry(3.8, 1.5, 9.6);
  parts.push(main);
  const canopy = new THREE.BoxGeometry(2.9, 0.9, 4.8);
  canopy.translate(0, 0.95, 0.9);
  parts.push(canopy);
  for (const sx of [-2.4, 2.4]) {
    const podF = new THREE.BoxGeometry(1.1, 1.1, 3.4);
    podF.translate(sx, -0.15, 2.3);
    parts.push(podF);
    const podR = new THREE.BoxGeometry(1.2, 1.2, 3.6);
    podR.translate(sx, -0.1, -2.5);
    parts.push(podR);
  }

  let totalV = 0;
  const nonIdx = parts.map((g) => {
    const ni = g.toNonIndexed();
    totalV += ni.attributes.position.count;
    return ni;
  });
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  let vOff = 0;
  for (const g of nonIdx) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, vOff * 3);
    norm.set(g.attributes.normal.array as Float32Array, vOff * 3);
    vOff += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  return out;
}

const AV_THRUSTER_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uPixelRatio;
  uniform float uOpacity;
  varying vec3 vCol;
  varying float vAlpha;

  void main() {
    vCol = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPos.z, 1.0);
    float fade = (1.0 - smoothstep(3200.0, 6800.0, dist)) * uOpacity;
    vAlpha = fade;
    gl_PointSize = clamp((aSize * 360.0) / dist, 3.0, 34.0) * uPixelRatio;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const AV_THRUSTER_FRAG = /* glsl */ `
  varying vec3 vCol;
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.004) discard;
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = exp(-r * r * 6.5);
    float halo = pow(max(0.0, 1.0 - r), 2.2) * 0.6;
    vec3 col = vCol * (core * 2.6 + halo * 1.1);
    gl_FragColor = vec4(col, clamp((core + halo * 0.8) * vAlpha, 0.0, 1.0));
  }
`;

export class CyberpunkTrafficSystem {
  public readonly root = new THREE.Group();

  private readonly staticGroup = new THREE.Group();
  private readonly tracks: TrafficTrack[] = [];
  private readonly agents: TrafficAgent[] = [];
  private readonly avs: CruisingAV[] = [];

  private readonly carShellInst: THREE.InstancedMesh;
  private readonly carLightInst: THREE.InstancedMesh;
  private readonly avInst: THREE.InstancedMesh;
  private readonly thrusterPoints: THREE.Points;
  private readonly thrusterMat: THREE.ShaderMaterial;

  private readonly dummy = new THREE.Object3D();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly right = new THREE.Vector3();
  private readonly posA = new THREE.Vector3();
  private readonly tanA = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly mat4 = new THREE.Matrix4();
  private readonly tmpVec = new THREE.Vector3();
  private active = false;
  private elapsed = 0;

  constructor(manifest: WuhanManifest, map2d: Map2DData, dem: GlobalDemData, surfaces: SurfaceWeather) {
    this.root.name = 'CyberpunkTrafficSystem';
    this.root.visible = false;

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#1b242d',
      roughness: 0.65,
      metalness: 0.35,
    });
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#151d24',
      roughness: 0.32,
      metalness: 0.22,
    });
    roadMat.userData.surface = 'road';
    const cyanGuideMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 2.3, 2.8) });
    const amberGuideMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.35, 0.25) });

    // 1) Hero Multi-Level Sweeping Curved Cyberpunk Expressways over Two Rivers / Greenland / Hankou (7-1.webp!)
    this.buildHeroViaductInterchanges(dem, concreteMat, roadMat, cyanGuideMat, amberGuideMat);

    // 2) Populate traffic splines across all 11 Wuhan cross-river bridges
    this.registerBridgeTrafficTracks(manifest);

    // 3) Populate ground-arterial traffic streams along major Wuhan avenues (from map2d.roads_major)
    this.registerMajorRoadTrafficTracks(map2d, dem);

    optimizeStaticGroup(this.staticGroup);
    surfaces.applyToStructures(this.staticGroup);
    this.root.add(this.staticGroup);

    // Build Traffic Agents across all tracks
    for (let ti = 0; ti < this.tracks.length; ti++) {
      const tr = this.tracks[ti];
      for (let k = 0; k < tr.cars; k++) {
        const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
        const laneFrac = 0.22 + hash01(ti * 17.3 + k * 9.7) * 0.20;
        this.agents.push({
          trackIdx: ti,
          phase: (k / tr.cars + hash01(ti * 11.1 + k * 3.7) * (0.45 / tr.cars)) % 1.0,
          speed: tr.speedMin + hash01(ti * 7.7 + k * 5.3) * (tr.speedMax - tr.speedMin),
          dir,
          lateral: dir * tr.widthM * laneFrac,
          scaleL: 0.82 + hash01(ti * 23.1 + k * 13.7) * 0.55,
        });
      }
    }

    // 1 InstancedMesh for vehicle silhouettes + 1 InstancedMesh for HDR light trails
    const carGeo = new THREE.BoxGeometry(2.1, 1.35, 5.2);
    carGeo.translate(0, 0.72, 0);
    const carMat = new THREE.MeshStandardMaterial({ color: '#141c26', metalness: 0.78, roughness: 0.34 });
    this.carShellInst = new THREE.InstancedMesh(carGeo, carMat, Math.max(1, this.agents.length));
    this.carShellInst.count = this.agents.length;
    this.carShellInst.frustumCulled = false;
    this.root.add(this.carShellInst);

    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.carLightInst = new THREE.InstancedMesh(createTrafficTrailGeometry(), lightMat, Math.max(1, this.agents.length));
    this.carLightInst.count = this.agents.length;
    this.carLightInst.frustumCulled = false;
    this.root.add(this.carLightInst);

    // 4) Mid-to-Upper Airspace Cruising AVs (42 flying vehicles + 1 GPU Points thruster glow mesh)
    this.seedCruisingAVs(manifest);
    const avMat = new THREE.MeshStandardMaterial({ color: '#161f29', metalness: 0.84, roughness: 0.32 });
    this.avInst = new THREE.InstancedMesh(createAVHullGeometry(), avMat, Math.max(1, this.avs.length));
    this.avInst.count = this.avs.length;
    this.avInst.frustumCulled = false;
    this.root.add(this.avInst);

    const flaresPerAv = 3; // 2 rear thrusters + 1 forward/under beacon
    const totalFlares = this.avs.length * flaresPerAv;
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(totalFlares * 3), 3));
    const tCols = new Float32Array(totalFlares * 3);
    const tSizes = new Float32Array(totalFlares);
    for (let i = 0; i < this.avs.length; i++) {
      const av = this.avs[i];
      const isCyan = av.hue < 0.5;
      // Left & right rear thrusters
      for (let e = 0; e < 2; e++) {
        const idx = i * flaresPerAv + e;
        if (isCyan) {
          tCols[idx * 3] = 0.25; tCols[idx * 3 + 1] = 1.15; tCols[idx * 3 + 2] = 1.65;
        } else {
          tCols[idx * 3] = 1.65; tCols[idx * 3 + 1] = 0.62; tCols[idx * 3 + 2] = 0.14;
        }
        tSizes[idx] = 6.5 * av.scale;
      }
      // Nose/nav crimson-amber marker
      const nIdx = i * flaresPerAv + 2;
      tCols[nIdx * 3] = 1.55; tCols[nIdx * 3 + 1] = 0.24; tCols[nIdx * 3 + 2] = 0.32;
      tSizes[nIdx] = 4.6 * av.scale;
    }
    tGeo.setAttribute('aColor', new THREE.BufferAttribute(tCols, 3));
    tGeo.setAttribute('aSize', new THREE.BufferAttribute(tSizes, 1));
    this.thrusterMat = new THREE.ShaderMaterial({
      vertexShader: AV_THRUSTER_VERT,
      fragmentShader: AV_THRUSTER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: 1 },
        uOpacity: { value: 0 },
      },
    });
    this.thrusterPoints = new THREE.Points(tGeo, this.thrusterMat);
    this.thrusterPoints.frustumCulled = false;
    this.thrusterPoints.renderOrder = 8;
    this.root.add(this.thrusterPoints);
  }

  private buildHeroViaductInterchanges(
    dem: GlobalDemData,
    concreteMat: THREE.Material,
    roadMat: THREE.Material,
    cyanGuideMat: THREE.Material,
    amberGuideMat: THREE.Material
  ): void {
    // Sweeping multi-level Cyberpunk curved waterfront expressways framing Wuhan Greenland CBD,
    // Hankou Riverfront & Two Rivers Confluence — directly evoking 7-1.webp's iconic layered highway loops!
    const viaductSpecs: {
      points: [number, number, number][];
      closed: boolean;
      widthM: number;
      cars: number;
      guideMat: THREE.Material;
    }[] = [
      // 1) Wuchang Greenland Waterfront Sweeping Lower Expressway Loop (skims riverfront & curves into CBD)
      {
        closed: false,
        widthM: 25,
        cars: 104,
        guideMat: amberGuideMat,
        points: [
          [780, 44, -2680],
          [1040, 48, -3280],
          [1190, 50, -3780],
          [1320, 50, -4240],
          [1560, 46, -4720],
          [1940, 44, -5180],
        ],
      },
      // 2) Wuchang High-Level Intersecting Flyover Overpass (sweeps right across foreground of cyberpunk_panorama!)
      {
        closed: false,
        widthM: 24,
        cars: 108,
        guideMat: cyanGuideMat,
        points: [
          [-640, 52, -4560],
          [120, 62, -4280],
          [740, 66, -4020],
          [1220, 68, -3820],
          [1560, 60, -3480],
          [1960, 50, -3180],
        ],
      },
      // 3) Sweeping River-Curve Connector Ramp (graceful S-curve across river mouth matching 7-1.webp foreground!)
      {
        closed: false,
        widthM: 22,
        cars: 96,
        guideMat: amberGuideMat,
        points: [
          [-320, 46, -3220],
          [240, 54, -3540],
          [760, 56, -3820],
          [1080, 54, -4180],
          [1380, 48, -4680],
        ],
      },
      // 4) Hankou Waterfront Multi-Tier Express Viaduct (sweeps past Jianghan Customs & Hankou CBD)
      {
        closed: false,
        widthM: 21,
        cars: 76,
        guideMat: cyanGuideMat,
        points: [
          [-1680, 46, -2180],
          [-1260, 48, -2620],
          [-880, 50, -3100],
          [-520, 49, -3640],
          [-260, 47, -4240],
        ],
      },
      // 5) Two Rivers Confluence Elevated Interchange Arc (visible in liangjiang_panorama!)
      {
        closed: false,
        widthM: 22,
        cars: 80,
        guideMat: amberGuideMat,
        points: [
          [-2350, 52, -1480],
          [-1880, 56, -1220],
          [-1420, 58, -820],
          [-1040, 55, -240],
          [-780, 48, 420],
        ],
      },
      // 6) Secondary Mid-Tier Cross-Ramp at Two Rivers Confluence
      {
        closed: false,
        widthM: 18,
        cars: 62,
        guideMat: cyanGuideMat,
        points: [
          [-2180, 44, -460],
          [-1680, 48, -940],
          [-1280, 50, -1480],
          [-1020, 46, -2060],
        ],
      },
    ];

    const pierGeo = new THREE.BoxGeometry(2.6, 1.0, 2.6);

    for (const spec of viaductSpecs) {
      const pts = spec.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const curve = new THREE.CatmullRomCurve3(pts, spec.closed, 'catmullrom', 0.45);
      const length = curve.getLength();
      const samples = Math.max(24, Math.min(96, Math.round(length / 42)));
      const hw = spec.widthM * 0.5;

      // Concrete box girder + side parapet profile
      const girderProfile: [number, number][] = [
        [-hw - 0.6, 0.85],
        [-hw - 0.6, -1.2],
        [-hw * 0.72, -2.6],
        [hw * 0.72, -2.6],
        [hw + 0.6, -1.2],
        [hw + 0.6, 0.85],
        [hw, 0.85],
        [hw, 0.05],
        [-hw, 0.05],
        [-hw, 0.85],
      ];
      const girderMesh = new THREE.Mesh(buildSweptDeck(curve, samples, spec.closed, girderProfile), concreteMat);
      girderMesh.receiveShadow = true;
      this.staticGroup.add(girderMesh);

      // Wet reflective road deck ribbon (surface='road')
      const deckMesh = new THREE.Mesh(buildRoadSurfaceRibbon(curve, samples, spec.closed, hw, 0.14), roadMat);
      deckMesh.receiveShadow = true;
      this.staticGroup.add(deckMesh);

      // Twin continuous HDR neon guide strips along outer edges
      for (const side of [-1, 1]) {
        const sx = side * (hw + 0.65);
        const stripProfile: [number, number][] = [
          [sx - 0.16, -0.55],
          [sx + 0.16, -0.55],
          [sx + 0.16, -0.15],
          [sx - 0.16, -0.15],
        ];
        const stripMesh = new THREE.Mesh(buildSweptDeck(curve, samples, spec.closed, stripProfile), spec.guideMat);
        this.staticGroup.add(stripMesh);
      }

      // Grounded twin concrete support piers + overhead highway sodium-amber light poles every ~85m
      const pierCount = Math.max(5, Math.floor(length / 85));
      const poleGeo = new THREE.BoxGeometry(0.45, 7.2, 0.45);
      const lampHeadGeo = new THREE.BoxGeometry(2.8, 0.35, 0.7);
      for (let i = 1; i < pierCount; i++) {
        const t = i / pierCount;
        const p = curve.getPointAt(t);
        const tan = curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3().crossVectors(tan, this.up).normalize();
        const yaw = Math.atan2(tan.x, tan.z);
        const gY = Math.min(sampleDemBilinear(dem, p.x, p.z), 16.0);
        const footY = gY - 5.0;
        const h = p.y - 2.3 - footY;
        if (h >= 4) {
          for (const s of [-1, 1]) {
            const pier = new THREE.Mesh(pierGeo, concreteMat);
            pier.position.set(p.x + right.x * s * (hw * 0.56), footY + h * 0.5, p.z + right.z * s * (hw * 0.56));
            pier.scale.set(1, h, 1);
            pier.rotation.y = yaw;
            this.staticGroup.add(pier);
          }
        }
        // Highway lamp post along outer curb giving sweeping warm-amber viaduct rhythm like 7-1.webp!
        const pole = new THREE.Mesh(poleGeo, concreteMat);
        pole.position.set(p.x + right.x * (hw + 0.2), p.y + 3.8, p.z + right.z * (hw + 0.2));
        pole.rotation.y = yaw;
        this.staticGroup.add(pole);
        const head = new THREE.Mesh(lampHeadGeo, amberGuideMat);
        head.position.set(p.x + right.x * (hw - 1.1), p.y + 7.2, p.z + right.z * (hw - 1.1));
        head.rotation.y = yaw;
        this.staticGroup.add(head);
      }

      this.tracks.push({
        curve,
        closed: spec.closed,
        length,
        widthM: spec.widthM,
        cars: spec.cars,
        speedMin: 24,
        speedMax: 42,
      });
    }
  }

  private registerBridgeTrafficTracks(manifest: WuhanManifest): void {
    const addBridge = (sx: number, sz: number, ex: number, ez: number, deckY: number, widthM: number, cars: number) => {
      const mx = (sx + ex) * 0.5;
      const mz = (sz + ez) * 0.5;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, deckY + 0.45, sz),
        new THREE.Vector3(mx, deckY + 0.65, mz),
        new THREE.Vector3(ex, deckY + 0.45, ez),
      ]);
      this.tracks.push({
        curve,
        closed: false,
        length: curve.getLength(),
        widthM,
        cars,
        speedMin: 22,
        speedMax: 36,
      });
    };

    for (const h of manifest.hero_landmarks) {
      if (h.category === 'hero_bridge' && h.start_xz && h.end_xz) {
        addBridge(h.start_xz[0], h.start_xz[1], h.end_xz[0], h.end_xz[1], h.deck_elevation_m ?? 46, h.width_m ?? 22, 42);
      }
    }
    for (const b of manifest.tier1_bridges) {
      addBridge(b.start_xz[0], b.start_xz[1], b.end_xz[0], b.end_xz[1], b.deck_elevation_m, b.width_m, 26);
    }
  }

  private registerMajorRoadTrafficTracks(map2d: Map2DData, dem: GlobalDemData): void {
    const [jhX, jhZ] = JIANGHAN_SHOWCASE_CENTER;
    const jhR2 = (JIANGHAN_SHOWCASE_RADIUS + 30) ** 2;
    let added = 0;

    for (let i = 0; i < map2d.roads_major.length && added < 28; i++) {
      const line = map2d.roads_major[i];
      if (line.length < 3) continue;
      // Prioritize central Two Rivers / Hankou / Wuchang arteries
      const mid = line[line.length >> 1];
      if (Math.abs(mid[0]) > 4200 || Math.abs(mid[1] + 2200) > 3600) continue;

      let totalLen = 0;
      for (let j = 1; j < line.length; j++) {
        totalLen += Math.hypot(line[j][0] - line[j - 1][0], line[j][1] - line[j - 1][1]);
      }
      if (totalLen < 580) continue;

      const pts: THREE.Vector3[] = [];
      let hitsShowcaseOrWater = false;
      const step = Math.max(1, Math.floor(line.length / 10));
      for (let j = 0; j < line.length; j += step) {
        const [x, z] = line[j];
        if ((x - jhX) ** 2 + (z - jhZ) ** 2 < jhR2) {
          hitsShowcaseOrWater = true;
          break;
        }
        const gY = sampleDemBilinear(dem, x, z);
        if (gY < 18.5) {
          hitsShowcaseOrWater = true;
          break;
        }
        pts.push(new THREE.Vector3(x, gY + 0.65, z));
      }
      if (hitsShowcaseOrWater || pts.length < 3) continue;

      const curve = new THREE.CatmullRomCurve3(pts, false);
      const len = curve.getLength();
      this.tracks.push({
        curve,
        closed: false,
        length: len,
        widthM: 12,
        cars: Math.min(18, Math.max(8, Math.round(len / 95))),
        speedMin: 16,
        speedMax: 28,
      });
      added++;
    }
  }

  private seedCruisingAVs(manifest: WuhanManifest): void {
    const gl = manifest.hero_landmarks.find((h) => h.id === 'wuhan_greenland_center');
    const glX = gl?.x ?? 1669;
    const glZ = gl?.z ?? -3969;

    const corridors: { pts: [number, number, number][]; count: number; speed: number }[] = [
      // Corridor 1: Two Rivers Panorama -> Greenland Center upper skyscraper flight lane (7-1.webp foreground & mid!)
      {
        count: 10,
        speed: 22,
        pts: [
          [-2650, 205, 850],
          [-1650, 175, -650],
          [-680, 165, -2150],
          [320, 185, -3450],
          [1120, 215, -4250],
          [2350, 240, -5150],
        ],
      },
      // Corridor 2: Greenland Megastructure Cross-River Airway (frames directly in front of Greenland CBD!)
      {
        count: 10,
        speed: 19,
        pts: [
          [-1450, 155, -3550],
          [-380, 148, -3720],
          [580, 165, -3880],
          [1280, 195, -3520],
          [1980, 210, -2880],
        ],
      },
      // Corridor 3: High-altitude Orbital AV Highway circling Two Rivers & Yellow Crane Citadel
      {
        count: 12,
        speed: 26,
        pts: [
          [-2450, 255, -2650],
          [-580, 268, -4550],
          [1520, 295, -4680],
          [2250, 265, -2380],
          [720, 235, -380],
          [-1180, 225, 680],
          [-2650, 240, -780],
        ],
      },
      // Corridor 4: Mid-low patrol AV corridor over Hankou CBD & Jianghan Road skyline
      {
        count: 10,
        speed: 16,
        pts: [
          [-2550, 128, -4280],
          [-1650, 122, -3720],
          [-880, 134, -3180],
          [-150, 142, -2680],
          [780, 152, -2320],
        ],
      },
    ];

    let idx = 0;
    for (const c of corridors) {
      const closed = c.pts.length >= 7;
      const curve = new THREE.CatmullRomCurve3(
        c.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
        closed
      );
      const length = curve.getLength();
      for (let k = 0; k < c.count; k++) {
        this.avs.push({
          curve,
          length,
          speed: c.speed * (0.78 + hash01(idx * 9.3) * 0.45),
          phase: (k / c.count + hash01(idx * 4.7) * 0.08) % 1.0,
          dir: k % 2 === 0 ? 1 : -1,
          scale: 1.55 + hash01(idx * 13.7) * 1.15,
          hue: idx % 2 === 0 ? 0.2 : 0.8,
        });
        idx++;
      }
    }
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (active) this.root.visible = true;
  }

  public update(dt: number, cyberF: number, pixelRatio: number): void {
    if (!this.active && cyberF <= 0.002) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.elapsed += dt;

    const dummy = this.dummy;
    const right = this.right;

    // 1) Update high-speed bridge, viaduct & major road traffic light trails
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const tr = this.tracks[a.trackIdx];
      a.phase = (a.phase + (a.speed * dt * a.dir) / Math.max(40, tr.length) + 1.0) % 1.0;

      tr.curve.getPointAt(a.phase, this.posA);
      tr.curve.getTangentAt(a.phase, this.tanA).normalize();
      if (a.dir < 0) this.tanA.negate();
      right.crossVectors(this.tanA, this.up).normalize();

      dummy.position.set(
        this.posA.x + right.x * a.lateral,
        this.posA.y,
        this.posA.z + right.z * a.lateral
      );
      const yaw = Math.atan2(this.tanA.x, this.tanA.z);
      const pitch = -Math.asin(THREE.MathUtils.clamp(this.tanA.y, -0.5, 0.5));
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(1.0, 1.0, a.scaleL);
      dummy.updateMatrix();
      this.carShellInst.setMatrixAt(i, dummy.matrix);
      this.carLightInst.setMatrixAt(i, dummy.matrix);
    }
    this.carShellInst.instanceMatrix.needsUpdate = true;
    this.carLightInst.instanceMatrix.needsUpdate = true;

    // 2) Update mid-to-upper airspace cruising AVs + GPU Points thruster flares
    const tPos = this.thrusterPoints.geometry.attributes.position as THREE.BufferAttribute;
    this.thrusterMat.uniforms.uPixelRatio.value = pixelRatio;
    this.thrusterMat.uniforms.uOpacity.value = cyberF;

    for (let i = 0; i < this.avs.length; i++) {
      const av = this.avs[i];
      av.phase = (av.phase + (av.speed * dt * av.dir) / Math.max(80, av.length) + 1.0) % 1.0;
      av.curve.getPointAt(av.phase, this.posA);
      av.curve.getTangentAt(av.phase, this.tanA).normalize();
      if (av.dir < 0) this.tanA.negate();

      // Gentle hover bobbing
      this.posA.y += Math.sin(this.elapsed * 1.4 + i * 2.1) * 1.8;

      const yaw = Math.atan2(this.tanA.x, this.tanA.z);
      const pitch = -Math.asin(THREE.MathUtils.clamp(this.tanA.y, -0.35, 0.35));
      dummy.position.copy(this.posA);
      dummy.rotation.set(pitch, yaw, Math.sin(this.elapsed * 0.7 + i) * 0.06, 'YXZ');
      dummy.scale.setScalar(av.scale);
      dummy.updateMatrix();
      this.avInst.setMatrixAt(i, dummy.matrix);

      // Transform 3 local thruster/beacon offsets directly into world positions
      this.mat4.copy(dummy.matrix);
      this.quat.setFromRotationMatrix(this.mat4);
      const offsets: [number, number, number][] = [
        [-2.4, -0.2, -4.4],
        [2.4, -0.2, -4.4],
        [0, -0.6, 4.9],
      ];
      for (let e = 0; e < 3; e++) {
        this.tmpVec.set(offsets[e][0], offsets[e][1], offsets[e][2]).applyMatrix4(this.mat4);
        tPos.setXYZ(i * 3 + e, this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);
      }
    }
    this.avInst.instanceMatrix.needsUpdate = true;
    tPos.needsUpdate = true;
  }

  public dispose(): void {
    this.staticGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o.material instanceof THREE.Material) o.material.dispose();
      }
    });
    this.carShellInst.geometry.dispose();
    (this.carShellInst.material as THREE.Material).dispose();
    this.carLightInst.geometry.dispose();
    (this.carLightInst.material as THREE.Material).dispose();
    this.avInst.geometry.dispose();
    (this.avInst.material as THREE.Material).dispose();
    this.thrusterPoints.geometry.dispose();
    this.thrusterMat.dispose();
  }
}
