import * as THREE from 'three';
import { GlobalDemData, WuhanManifest } from '../types/wuhan';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Solarpunk V2 Elevated Solar-Canopy Eco-Rail System for Wuhan 3D (Zero offline pipeline re-run!).
 * Builds 4 curated Wuhan verdant viaduct corridors grounded accurately on GlobalDemData:
 *   1. Optics Valley Solarpunk Showcase Corridor (curves directly through the Hero District at 10008, 5489!)
 *   2. Hankou Line 1 Elevated Eco-Corridor (Qiaokou -> Wuguang -> Wuhan Tiandi / Erqi)
 *   3. Wuchang Riverside Eco-Rail (Linjiang/Heping Ave past Wuhan Greenland Center)
 *   4. Optics Valley Sky-Rail Loop (encircling Optics Valley Square)
 *
 * V2 visual upgrades matching Reference Images 1 & 2:
 *   - Wide sculpted warm-white concrete box-girder with timber soffit accents
 *   - Continuous angled deep-blue Photovoltaic Solar Canopy roof lining the viaduct!
 *   - Cascading alpha-tested botanical hanging ivy curtains draping off the viaduct deck!
 *   - Aerodynamic white-and-emerald eco-trains with dark wrap-around panoramic glass!
 */

interface CuratedRailRoute {
  id: string;
  name: string;
  closed: boolean;
  clearanceM: number;
  fixedElevY?: number;
  speedMps: number;
  trainCount: number;
  carsPerTrain: number;
  /** Either WGS84 [lon, lat] waypoints or direct ENU [x, z] waypoints */
  waypoints?: [number, number][];
  enuPoints?: [number, number, number][];
}

const CURATED_ECO_RAIL_ROUTES: CuratedRailRoute[] = [
  {
    // Hero Optics Valley Solarpunk Showcase S-Curve (sweeps right between the Bosco Verticale towers & over the canal!)
    id: 'optics_valley_showcase_rail',
    name: '光谷科创走廊光伏生态轻轨',
    closed: false,
    clearanceM: 14.0,
    speedMps: 18.0,
    trainCount: 2,
    carsPerTrain: 4,
    enuPoints: [
      [9480, 51.5, 5940],
      [9740, 52.8, 5740],
      [9905, 53.6, 5585],
      [9978, 53.8, 5510], // Glides right past the pedestrian canal promenade!
      [10034, 53.8, 5448], // Threads cleanly between the central Hero Eco-Spire & Bosco Verticale towers!
      [10145, 53.6, 5385],
      [10360, 53.2, 5365],
      [10660, 52.5, 5420],
    ],
  },
  {
    id: 'hankou_eco_line1',
    name: '汉口 1 号线生态高架走廊',
    closed: false,
    clearanceM: 14.2,
    speedMps: 24.0,
    trainCount: 3,
    carsPerTrain: 4,
    waypoints: [
      [114.2420, 30.5785],
      [114.2565, 30.5812],
      [114.2695, 30.5842],
      [114.2795, 30.5882],
      [114.2875, 30.5945],
      [114.2948, 30.6025],
      [114.3030, 30.6110],
      [114.3125, 30.6200],
    ],
  },
  {
    id: 'wuchang_riverside_eco',
    name: '武昌滨江生态轻轨线',
    closed: false,
    clearanceM: 14.8,
    speedMps: 22.0,
    trainCount: 3,
    carsPerTrain: 4,
    waypoints: [
      [114.3065, 30.5635],
      [114.3105, 30.5738],
      [114.3152, 30.5855],
      [114.3228, 30.5945],
      [114.3335, 30.6025],
      [114.3465, 30.6105],
    ],
  },
  {
    id: 'optics_valley_skyrail',
    name: '光谷广场生态空轨环线',
    closed: true,
    clearanceM: 15.5,
    speedMps: 19.0,
    trainCount: 2,
    carsPerTrain: 3,
    waypoints: [
      [114.3936, 30.5112],
      [114.3968, 30.5098],
      [114.3970, 30.5068],
      [114.3936, 30.5054],
      [114.3902, 30.5068],
      [114.3904, 30.5098],
    ],
  },
];

interface AnimatedTrain {
  curve: THREE.CatmullRomCurve3;
  closed: boolean;
  length: number;
  speed: number;
  phase: number;
  direction: number;
  cars: number;
  lateralOffset: number;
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

/** Build swept ribbon profile geometry along a 3D spline. */
function buildSweptProfile(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  closed: boolean,
  profile: [number, number][]
): THREE.BufferGeometry {
  const ringLen = profile.length;
  const count = closed ? samples : samples + 1;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const t = closed ? i / samples : i / samples;
    const p = curve.getPointAt(t % 1);
    const tan = curve.getTangentAt(t % 1).normalize();
    right.crossVectors(tan, up).normalize();
    if (right.lengthSq() < 0.001) right.set(1, 0, 0);

    for (let j = 0; j < ringLen; j++) {
      const [lx, ly] = profile[j];
      pos.push(p.x + right.x * lx, p.y + ly, p.z + right.z * lx);
      const nl = Math.hypot(lx, ly) || 1;
      norm.push((right.x * lx) / nl, ly / nl, (right.z * lx) / nl);
      uv.push(t * 28, j / ringLen);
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
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Build cascading botanical hanging-ivy skirt ribbons draped cleanly along both sides of the viaduct! */
function buildViaductVineSkirt(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  closed: boolean,
  lateral: number,
  dropH: number
): THREE.BufferGeometry {
  const count = closed ? samples : samples + 1;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();
  const sign = Math.sign(lateral) || 1;
  const totalLen = curve.getLength();

  for (let i = 0; i < count; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t % 1);
    const tan = curve.getTangentAt(t % 1).normalize();
    right.crossVectors(tan, up).normalize();
    if (right.lengthSq() < 0.001) right.set(1, 0, 0);

    // Map into right half of foliageAtlas (u in [0.51, 0.99]) tiled every ~9m along viaduct!
    const tile = ((t * totalLen) / 9.0) % 1.0;
    const uCoord = 0.52 + tile * 0.46;
    const nx = right.x * sign;
    const nz = right.z * sign;

    // Top pinned along planter lip (y = +0.55), bottom hanging organically down to -dropH
    const dropMod = dropH * (0.78 + 0.22 * Math.sin(t * 48.0));
    pos.push(p.x + right.x * lateral, p.y + 0.55, p.z + right.z * lateral);
    norm.push(nx, 0.12, nz);
    uv.push(uCoord, 1.0);

    pos.push(p.x + right.x * (lateral + sign * 0.35), p.y - dropMod, p.z + right.z * (lateral + sign * 0.35));
    norm.push(nx, -0.05, nz);
    uv.push(uCoord, 0.04);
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

/** Sleek aerodynamic white eco-train shell (centered at origin, +Z forward, base at y=0). */
function createCarriageBodyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(2.95, 3.15, 16.8, 2, 2, 4);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    let nx = x;
    let ny = y + 1.62;
    if (y > 0.7) nx *= 0.80;
    if (Math.abs(z) > 6.6) {
      nx *= 0.86;
      if (y > 0.3) ny -= 0.36;
    }
    p.setXYZ(i, nx, ny, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Dark panoramic glass band + signature emerald-green eco-rail stripe (Reference Image 2!). */
function createCarriageWindowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(3.02, 1.15, 15.2);
  geo.translate(0, 1.98, 0);
  return geo;
}

function createCarriageGreenStripeGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(3.04, 0.34, 15.8);
  geo.translate(0, 1.10, 0);
  return geo;
}

export class EcoRailSystem {
  public readonly root = new THREE.Group();
  private readonly trains: AnimatedTrain[] = [];
  private readonly bodyInst: THREE.InstancedMesh;
  private readonly windowInst: THREE.InstancedMesh;
  private readonly stripeInst: THREE.InstancedMesh;
  private readonly windowMat: THREE.MeshStandardMaterial;
  private readonly viaductGroup = new THREE.Group();
  private readonly vineGroup = new THREE.Group();
  private readonly dummy = new THREE.Object3D();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly rightVec = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private active = false;

  constructor(
    manifest: WuhanManifest,
    dem: GlobalDemData,
    surfaces: SurfaceWeather,
    foliageAtlas: THREE.Texture
  ) {
    this.root.name = 'SolarpunkEcoRailSystem';
    this.root.visible = false;

    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat, bbox_xz } = manifest.enu;
    const [minX, minZ, maxX, maxZ] = bbox_xz;

    const deckMat = new THREE.MeshStandardMaterial({
      color: '#f0ebe0',
      roughness: 0.48,
      metalness: 0.06,
    });
    const planterGreenMat = new THREE.MeshStandardMaterial({
      color: '#254618',
      roughness: 0.84,
      metalness: 0.02,
    });
    planterGreenMat.userData.surface = 'vegetation';

    // Glossy deep-cobalt tilted solar canopy running along the viaduct!
    const solarCanopyMat = new THREE.MeshStandardMaterial({
      color: '#172d52',
      roughness: 0.14,
      metalness: 0.88,
      envMapIntensity: 1.65,
    });

    const vineMat = new THREE.MeshStandardMaterial({
      map: foliageAtlas,
      color: '#c8d8b0',
      alphaTest: 0.30,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });
    surfaces.apply(vineMat, 'vegetation');

    // Wider sculpted box-girder + dual green planter borders + tilted side solar canopy strip (Image 1 & 2!)
    const deckProfile: [number, number][] = [
      [-4.6, 0.0],
      [-3.5, -1.95],
      [3.5, -1.95],
      [4.6, 0.0],
      [4.6, 0.55],
      [-4.6, 0.55],
    ];
    const hedgeLeftProfile: [number, number][] = [
      [-5.15, 0.25],
      [-4.15, 0.25],
      [-4.05, 1.65],
      [-5.05, 1.65],
    ];
    const hedgeRightProfile: [number, number][] = [
      [4.15, 0.25],
      [5.15, 0.25],
      [5.05, 1.65],
      [4.05, 1.65],
    ];
    // Angled blue photovoltaic roof canopy overhanging the side of the viaduct (Reference Image 1 & 2!)
    const solarCanopyProfile: [number, number][] = [
      [-5.4, 3.65],
      [-1.1, 4.55],
      [-1.1, 4.72],
      [-5.4, 3.82],
    ];

    let totalCars = 0;

    for (const route of CURATED_ECO_RAIL_ROUTES) {
      const pts3: THREE.Vector3[] = [];
      if (route.enuPoints) {
        for (const [x, y, z] of route.enuPoints) {
          if (x < minX + 50 || x > maxX - 50 || z < minZ + 50 || z > maxZ - 50) continue;
          pts3.push(new THREE.Vector3(x, y, z));
        }
      } else if (route.waypoints) {
        for (const [lon, lat] of route.waypoints) {
          const x = (lon - origin_lon) * meters_per_deg_lon;
          const z = -(lat - origin_lat) * meters_per_deg_lat;
          if (x < minX + 100 || x > maxX - 100 || z < minZ + 100 || z > maxZ - 100) continue;
          const groundY = sampleDemBilinear(dem, x, z);
          pts3.push(new THREE.Vector3(x, groundY + route.clearanceM, z));
        }
        const smoothY = pts3.map((p, i) => {
          const prev = pts3[(i - 1 + pts3.length) % pts3.length].y;
          const next = pts3[(i + 1) % pts3.length].y;
          return route.closed || (i > 0 && i < pts3.length - 1) ? prev * 0.25 + p.y * 0.5 + next * 0.25 : p.y;
        });
        pts3.forEach((p, i) => { p.y = smoothY[i]; });
      }
      if (pts3.length < 3) continue;

      const curve = new THREE.CatmullRomCurve3(pts3, route.closed, 'centripetal', 0.5);
      const length = curve.getLength();
      const samples = Math.max(44, Math.min(180, Math.round(length / 26)));

      const deckMesh = new THREE.Mesh(buildSweptProfile(curve, samples, route.closed, deckProfile), deckMat);
      deckMesh.castShadow = true;
      deckMesh.receiveShadow = true;
      this.viaductGroup.add(deckMesh);

      const hL = new THREE.Mesh(buildSweptProfile(curve, samples, route.closed, hedgeLeftProfile), planterGreenMat);
      hL.receiveShadow = true;
      const hR = new THREE.Mesh(buildSweptProfile(curve, samples, route.closed, hedgeRightProfile), planterGreenMat);
      hR.receiveShadow = true;
      this.viaductGroup.add(hL, hR);

      const canopy = new THREE.Mesh(
        buildSweptProfile(curve, samples, route.closed, solarCanopyProfile),
        solarCanopyMat
      );
      canopy.castShadow = false;
      canopy.receiveShadow = true;
      this.viaductGroup.add(canopy);

      // Cascading botanical ivy curtains hanging off BOTH sides of the viaduct!
      const vL = new THREE.Mesh(buildViaductVineSkirt(curve, samples, route.closed, -5.05, 4.4), vineMat);
      const vR = new THREE.Mesh(buildViaductVineSkirt(curve, samples, route.closed, 5.05, 4.4), vineMat);
      this.vineGroup.add(vL, vR);

      // Sculpted Y-piers & canopy support arches every ~48m
      const pierCount = Math.max(5, Math.floor(length / 48));
      for (let pi = 0; pi < pierCount; pi++) {
        const t = route.closed ? pi / pierCount : (pi + 0.5) / pierCount;
        const pt = curve.getPointAt(t);
        const tan = curve.getTangentAt(t);
        const yaw = Math.atan2(tan.x, tan.z);
        const gY = sampleDemBilinear(dem, pt.x, pt.z) - 3.5;
        const topPierY = pt.y - 1.7;
        const h = Math.max(6.0, topPierY - gY);

        const col = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.55, h, 7), deckMat);
        col.position.set(pt.x, gY + h * 0.5, pt.z);
        col.receiveShadow = true;
        this.viaductGroup.add(col);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.4, 2.4), deckMat);
        cap.position.set(pt.x, topPierY - 0.4, pt.z);
        cap.rotation.y = yaw;
        this.viaductGroup.add(cap);

        // Sleek canopy strut holding the tilted blue solar roof
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.8, 0.42), deckMat);
        const rightX = tan.z / (Math.hypot(tan.x, tan.z) || 1);
        const rightZ = -tan.x / (Math.hypot(tan.x, tan.z) || 1);
        post.position.set(pt.x - rightX * 4.7, pt.y + 2.1, pt.z - rightZ * 4.7);
        post.rotation.y = yaw;
        this.viaductGroup.add(post);
      }

      for (let ti = 0; ti < route.trainCount; ti++) {
        const dir = route.closed ? 1 : ti % 2 === 0 ? 1 : -1;
        // Position the showcase train prominently right over the canal plaza at t = 0.48!
        const startPhase =
          route.id === 'optics_valley_showcase_rail' && ti === 0
            ? 0.48
            : (ti / route.trainCount + 0.15) % 1;
        this.trains.push({
          curve,
          closed: route.closed,
          length,
          speed: route.speedMps,
          phase: startPhase,
          direction: dir,
          cars: route.carsPerTrain,
          lateralOffset: dir > 0 ? 1.8 : -1.8,
        });
        totalCars += route.carsPerTrain;
      }
    }

    optimizeStaticGroup(this.viaductGroup);
    surfaces.applyToStructures(this.viaductGroup);
    optimizeStaticGroup(this.vineGroup);
    this.root.add(this.viaductGroup, this.vineGroup);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#f8faf8',
      roughness: 0.22,
      metalness: 0.28,
      envMapIntensity: 1.35,
    });
    surfaces.apply(bodyMat, 'structure');

    const stripeMat = new THREE.MeshStandardMaterial({
      color: '#348c44',
      roughness: 0.30,
      metalness: 0.22,
    });
    surfaces.apply(stripeMat, 'structure');

    this.windowMat = new THREE.MeshStandardMaterial({
      color: '#10222b',
      emissive: new THREE.Color('#ffe09e'),
      emissiveIntensity: 0.14,
      roughness: 0.12,
      metalness: 0.85,
      envMapIntensity: 1.55,
    });

    const capacity = Math.max(1, totalCars);
    this.bodyInst = new THREE.InstancedMesh(createCarriageBodyGeometry(), bodyMat, capacity);
    this.windowInst = new THREE.InstancedMesh(createCarriageWindowGeometry(), this.windowMat, capacity);
    this.stripeInst = new THREE.InstancedMesh(createCarriageGreenStripeGeometry(), stripeMat, capacity);

    for (const inst of [this.bodyInst, this.windowInst, this.stripeInst]) {
      inst.count = totalCars;
      inst.frustumCulled = false;
      inst.castShadow = inst === this.bodyInst;
      inst.receiveShadow = true;
    }

    this.root.add(this.bodyInst, this.windowInst, this.stripeInst);
    this.updateTrainMatrices(0);
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.root.visible = active;
  }

  public setNightFactor(f: number): void {
    this.windowMat.emissiveIntensity = 0.14 + f * 2.5;
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.updateTrainMatrices(dt);
  }

  private updateTrainMatrices(dt: number): void {
    let idx = 0;
    const carSpacingM = 17.8;

    for (const tr of this.trains) {
      const step = (tr.speed * dt) / Math.max(100, tr.length);
      tr.phase += step * tr.direction;
      if (tr.closed) {
        tr.phase = ((tr.phase % 1) + 1) % 1;
      } else if (tr.phase >= 0.94) {
        tr.phase = 0.94;
        tr.direction = -1;
        tr.lateralOffset = -1.8;
      } else if (tr.phase <= 0.06) {
        tr.phase = 0.06;
        tr.direction = 1;
        tr.lateralOffset = 1.8;
      }

      const dPhaseCar = carSpacingM / Math.max(100, tr.length);
      for (let c = 0; c < tr.cars; c++) {
        let u = tr.phase - c * dPhaseCar * tr.direction;
        if (tr.closed) u = ((u % 1) + 1) % 1;
        else u = THREE.MathUtils.clamp(u, 0.01, 0.99);

        const pt = tr.curve.getPointAt(u);
        const tan = tr.curve.getTangentAt(u).normalize();
        if (tr.direction < 0) tan.negate();
        this.rightVec.crossVectors(tan, this.upVec).normalize();

        this.tmpPos.copy(pt).addScaledVector(this.rightVec, tr.lateralOffset);
        this.tmpPos.y += 0.58;

        this.dummy.position.copy(this.tmpPos);
        this.dummy.rotation.order = 'YXZ';
        this.dummy.rotation.y = Math.atan2(tan.x, tan.z);
        this.dummy.rotation.x = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
        this.dummy.rotation.z = 0;
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();

        this.bodyInst.setMatrixAt(idx, this.dummy.matrix);
        this.windowInst.setMatrixAt(idx, this.dummy.matrix);
        this.stripeInst.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
    }

    this.bodyInst.count = idx;
    this.windowInst.count = idx;
    this.stripeInst.count = idx;
    this.bodyInst.instanceMatrix.needsUpdate = true;
    this.windowInst.instanceMatrix.needsUpdate = true;
    this.stripeInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const grp of [this.viaductGroup, this.vineGroup]) {
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (obj.material instanceof THREE.Material) obj.material.dispose();
        }
      });
    }
    this.bodyInst.geometry.dispose();
    (this.bodyInst.material as THREE.Material).dispose();
    this.windowInst.geometry.dispose();
    this.windowMat.dispose();
    this.stripeInst.geometry.dispose();
    (this.stripeInst.material as THREE.Material).dispose();
  }
}
