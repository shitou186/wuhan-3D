import * as THREE from 'three';
import type { WuhanManifest } from '../types/wuhan';
import type { AtmosphereSystem } from './AtmosphereSystem';
import type { Climate } from './Climate';
import type { IndustrialAnchorPoint, SearchlightAnchor } from './IndustrialInfraSystem';

/**
 * Heavy Industrial Atmospheric & Optical Effects System (4 Draw Calls total when active, 0 when inactive):
 *  1) High-frequency HDR red blinking aviation beacons (#ff1100, sin(uTime * 12.0 + phase)) via 1 Points mesh.
 *  2) Cold-white HDR industrial floodlight lamp housings (#e6f2ff > bloomThreshold) via 1 InstancedMesh.
 *  3) Volumetric cold-white searchlight cones (Fresnel-faded AdditiveBlending ShaderMaterial) via 1 InstancedMesh.
 *  4) Wind-slanted rising industrial steam plumes via 1 GPU-animated Points billboard ShaderMaterial (zero Sprites!).
 */

const BEACON_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  varying float vPulse;
  varying float vDistFade;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPos.z, 1.0);
    // Sharp industrial strobe pulse (frequency = 12.0 rad/s, staggered per-node phase)
    float s = 0.5 + 0.5 * sin(uTime * 12.0 + aPhase);
    vPulse = 0.22 + 0.78 * pow(s, 3.0);
    vDistFade = (1.0 - smoothstep(4200.0, 9500.0, dist)) * uOpacity;
    float px = aSize * (280.0 / dist) * (0.75 + 0.45 * vPulse);
    gl_PointSize = clamp(px, 3.2, 24.0) * uPixelRatio;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BEACON_FRAG = /* glsl */ `
  varying float vPulse;
  varying float vDistFade;

  void main() {
    if (vDistFade <= 0.004) discard;
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = exp(-r * r * 7.5);
    float halo = pow(max(0.0, 1.0 - r), 2.2) * 0.55;
    float intensity = (core * 1.45 + halo) * vPulse;
    // HDR red (#ff1100 boosted > 1.0 to drive crisp UnrealBloomPass halo)
    vec3 col = vec3(3.8, 0.14, 0.05) * intensity;
    float alpha = clamp((core + halo * 0.8) * vDistFade, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

const CONE_VERT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vSeed;

  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING
      mat4 worldMat = modelMatrix * instanceMatrix;
      vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      // Subtle slow patrol sweep on ~50% of industrial searchlights
      vec3 p = position;
      vec3 n = normal;
      if (vSeed > 0.45) {
        float ang = sin(uTime * (0.28 + vSeed * 0.25) + vSeed * 19.0) * 0.22;
        float c = cos(ang), s = sin(ang);
        p.xz = mat2(c, -s, s, c) * p.xz;
        n.xz = mat2(c, -s, s, c) * n.xz;
      }
      vec4 wp = worldMat * vec4(p, 1.0);
      vWorldNormal = normalize(mat3(worldMat) * n);
    #else
      mat4 worldMat = modelMatrix;
      vSeed = 0.5;
      vec4 wp = worldMat * vec4(position, 1.0);
      vWorldNormal = normalize(mat3(worldMat) * normal);
    #endif
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CONE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uNightFactor;
  uniform vec3 uCamPos;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vSeed;

  void main() {
    if (uOpacity <= 0.002) discard;
    vec3 V = normalize(uCamPos - vWorldPos);
    float ndv = abs(dot(normalize(vWorldNormal), V));
    float edgeFade = pow(ndv, 1.55);

    // vUv.y = 1.0 at lamp apex -> 0.0 at wide far end
    float beamLen = smoothstep(0.0, 0.65, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    float apexBoost = smoothstep(0.50, 0.96, vUv.y) * 0.65 + 0.35;
    // Drifting blizzard mist ribbons inside searchlight cone
    float snowHaze = 0.80 + 0.20 * sin(vUv.y * 16.0 + uTime * 1.9 + vSeed * 25.0)
                          * cos(vUv.x * 12.566 - uTime * 0.8);

    float dist = distance(uCamPos, vWorldPos);
    float distFade = smoothstep(22.0, 95.0, dist) * (1.0 - smoothstep(2600.0, 6200.0, dist));

    float strength = mix(0.19, 0.26, uNightFactor) * uOpacity;
    float alpha = edgeFade * beamLen * apexBoost * snowHaze * distFade * strength;
    if (alpha <= 0.001) discard;

    // Cold-white industrial arc-lamp (#e6f2ff)
    vec3 col = vec3(1.12, 1.26, 1.42) * (0.78 + 0.45 * vUv.y);
    gl_FragColor = vec4(col, alpha);
  }
`;

const STEAM_VERT = /* glsl */ `
  attribute vec3 aParams; // x: seed phase, y: speed, z: base scale
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  varying float vAge;
  varying float vSeed;
  varying float vFogDepth;
  varying float vAlpha;

  void main() {
    float age = fract(uTime * aParams.y + aParams.x);
    vAge = age;
    vSeed = aParams.x;

    // Buoyant rise + strong wind-slanted horizontal drift matching Precipitation.ts blizzard wind
    float swirl = sin(uTime * 1.4 + aParams.x * 37.0 + age * 5.0) * (1.2 + age * 3.4);
    vec3 drift = vec3(
      age * 16.5 + swirl,
      age * (22.0 + aParams.z * 0.9),
      -age * 6.2 + cos(uTime * 1.1 + aParams.x * 23.0) * (0.9 + age * 2.4)
    );
    vec3 wp = position + drift;
    vec4 mvPos = modelViewMatrix * vec4(wp, 1.0);
    float dist = max(-mvPos.z, 1.0);
    vFogDepth = dist;

    float fadeIn = smoothstep(0.0, 0.14, age);
    float fadeOut = 1.0 - smoothstep(0.45, 1.0, age);
    float distFade = (1.0 - smoothstep(2200.0, 5200.0, dist)) * smoothstep(8.0, 24.0, dist);
    vAlpha = fadeIn * fadeOut * distFade * uOpacity * 0.42;

    float worldRad = aParams.z * (1.1 + age * 4.4);
    gl_PointSize = clamp((worldRad * 340.0) / dist, 2.0, 96.0) * uPixelRatio;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STEAM_FRAG = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;
  varying float vAge;
  varying float vSeed;
  varying float vFogDepth;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    // Soft billowing cloud puff silhouette
    float puff = pow(max(0.0, 1.0 - r), 1.85);
    float billow = 0.78 + 0.22 * sin(p.x * 11.0 + vSeed * 21.0) * cos(p.y * 11.0 - vAge * 4.0);
    float alpha = puff * billow * vAlpha;
    if (alpha <= 0.002) discard;

    vec3 steamCol = mix(vec3(0.66, 0.73, 0.80), vec3(0.24, 0.30, 0.38), uNightFactor * 0.78);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    steamCol = mix(steamCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(steamCol, alpha);
  }
`;

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class IndustrialEffectsSystem {
  public readonly root = new THREE.Group();

  private readonly beaconPoints: THREE.Points;
  private readonly beaconMat: THREE.ShaderMaterial;
  private readonly maxBeacons = 900;

  private readonly lampInst: THREE.InstancedMesh;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private readonly coneInst: THREE.InstancedMesh;
  private readonly coneMat: THREE.ShaderMaterial;
  private readonly maxSearchlights = 330;

  private readonly steamPoints: THREE.Points;
  private readonly steamMat: THREE.ShaderMaterial;
  private readonly puffsPerVent = 10;
  private readonly maxVents = 300;

  private readonly staticBeacons: IndustrialAnchorPoint[] = [];
  private readonly staticVents: IndustrialAnchorPoint[] = [];
  private readonly searchlights: SearchlightAnchor[] = [];
  private readonly localLights = Array.from({length:3},()=>new THREE.SpotLight(0xd4eaff,0,90,0.38,0.68,2));
  private readonly lightOrigin = new THREE.Vector3(Infinity,Infinity,Infinity);
  private networkBeacons: IndustrialAnchorPoint[] = [];
  private networkVents: IndustrialAnchorPoint[] = [];
  private networkLights: SearchlightAnchor[] = [];
  private dynamicBeacons: IndustrialAnchorPoint[] = [];
  private dynamicVents: IndustrialAnchorPoint[] = [];

  private readonly dummy = new THREE.Object3D();
  private active = false;
  private dirtyBeacons = true;
  private dirtySteam = true;
  private dirtyLights = true;

  constructor(manifest: WuhanManifest) {
    this.root.name = 'IndustrialEffectsSystem';
    for(const lamp of this.localLights) this.root.add(lamp,lamp.target);
    this.root.visible = false;

    // 1) Seed curated beacons, searchlights & steam vents from Wuhan hero landmarks & bridges
    this.seedManifestAnchors(manifest);

    // 2) Red High-Frequency Aviation Beacons (1 Draw Call)
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxBeacons * 3), 3));
    bGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(this.maxBeacons), 1));
    bGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(this.maxBeacons), 1));
    bGeo.setDrawRange(0, 0);

    this.beaconMat = new THREE.ShaderMaterial({
      vertexShader: BEACON_VERT,
      fragmentShader: BEACON_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uOpacity: { value: 0 },
      },
    });
    this.beaconPoints = new THREE.Points(bGeo, this.beaconMat);
    this.beaconPoints.frustumCulled = false;
    this.beaconPoints.renderOrder = 8;
    this.root.add(this.beaconPoints);

    // 3) HDR Cold-White Industrial Floodlight Housings + Volumetric Searchlight Cones (2 Draw Calls)
    this.lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 3.4, 4.0) });
    const lampGeo = new THREE.BoxGeometry(2.2, 1.3, 1.5);
    this.lampInst = new THREE.InstancedMesh(lampGeo, this.lampMat, this.maxSearchlights);
    this.lampInst.count = 0;
    this.lampInst.frustumCulled = false;
    this.root.add(this.lampInst);

    // Cone apex at y = 0, expanding downward to y = -1.0 (uv.y = 1 at apex, 0 at base)
    const coneGeo = new THREE.CylinderGeometry(0.10, 1.0, 1.0, 24, 1, true);
    coneGeo.translate(0, -0.5, 0);
    this.coneMat = new THREE.ShaderMaterial({
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uNightFactor: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
    });
    this.coneInst = new THREE.InstancedMesh(coneGeo, this.coneMat, this.maxSearchlights);
    this.coneInst.count = 0;
    this.coneInst.frustumCulled = false;
    this.coneInst.renderOrder = 7;
    this.root.add(this.coneInst);

    // 4) GPU-animated Wind-Slanted Steam Plumes (1 Draw Call, zero Sprites)
    const maxSteam = this.maxVents * this.puffsPerVent;
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxSteam * 3), 3));
    sGeo.setAttribute('aParams', new THREE.BufferAttribute(new Float32Array(maxSteam * 3), 3));
    sGeo.setDrawRange(0, 0);

    this.steamMat = new THREE.ShaderMaterial({
      vertexShader: STEAM_VERT,
      fragmentShader: STEAM_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uOpacity: { value: 0 },
        uFogColor: { value: new THREE.Color('#1d2630') },
        uFogDensity: { value: 0.000255 },
        uNightFactor: { value: 0 },
      },
    });
    this.steamPoints = new THREE.Points(sGeo, this.steamMat);
    this.steamPoints.frustumCulled = false;
    this.steamPoints.renderOrder = 6;
    this.root.add(this.steamPoints);
  }

  private seedManifestAnchors(manifest: WuhanManifest): void {
    for (const h of manifest.hero_landmarks) {
      // Galaxy's centre is an open lawn. Its rails and perimeter paths carry their own lighting.
      if (h.id === 'optics_valley_galaxy') continue;
      if (h.category === 'hero_bridge' && h.start_xz && h.end_xz) {
        const [sx, sz] = h.start_xz;
        const [ex, ez] = h.end_xz;
        const deckY = h.deck_elevation_m ?? 46.0;
        const yaw = Math.atan2(ex - sx, ez - sz);
        if (h.bridge_type === 'double_deck_truss') {
          // Wuhan Yangtze River Bridge twin bridgehead towers -> beacons + downward searchlights
          for (const [bx, bz, dir] of [[sx, sz, 1], [ex, ez, -1]] as [number, number, number][]) {
            this.staticBeacons.push({ x: bx, y: deckY + 41.0, z: bz });
            this.searchlights.push({
              x: bx, y: deckY + 28.0, z: bz,
              yaw: yaw + (dir > 0 ? 0 : Math.PI),
              pitch: 0.58,
              length: 135,
              radius: 28,
            });
          }
        } else if (h.bridge_type === 'three_pylon_orange_suspension') {
          for (const frac of [0.16, 0.5, 0.84]) {
            const px = THREE.MathUtils.lerp(sx, ex, frac);
            const pz = THREE.MathUtils.lerp(sz, ez, frac);
            this.staticBeacons.push({ x: px, y: deckY + 120.0, z: pz });
            this.searchlights.push({
              x: px, y: deckY + 92.0, z: pz,
              yaw: yaw + Math.PI * 0.5,
              pitch: 0.42,
              length: 155,
              radius: 34,
            });
          }
        }
        continue;
      }

      const topY = h.ground_y + (h.height_m ?? 35);
      this.staticBeacons.push({ x: h.x, y: topY + 2.5, z: h.z });

      if (
        h.id === 'yellow_crane_tower' ||
        h.id === 'wuhan_greenland_center' ||
        h.id === 'guishan_tv_tower' ||
        h.id === 'jianghan_customs' ||
        h.id === 'whu_old_dormitory'
      ) {
        const isMega = h.id === 'wuhan_greenland_center' || h.id === 'guishan_tv_tower';
        const isYct = h.id === 'yellow_crane_tower';
        const count = isMega ? 4 : 2;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + (isYct ? 0.75 : 0.4);
          const off = isMega ? 24 : isYct ? 28 : 16;
          this.searchlights.push({
            x: h.x + Math.cos(ang) * off,
            y: isYct ? h.ground_y + 12.0 : h.ground_y + (h.height_m ?? 45) * (isMega ? 0.72 : 0.85),
            z: h.z + Math.sin(ang) * off,
            yaw: ang,
            // Bastion perimeter anti-air/weather searchlights project outward/upward, never clipping tower roof
            pitch: isYct ? Math.PI - 0.52 : isMega ? 0.72 : 0.65,
            length: isMega ? 210 : isYct ? 160 : 120,
            radius: isMega ? 32 : 22,
          });
        }
        // Exhaust steam plume from major armored landmark citadels
        this.staticVents.push({ x: h.x + 12, y: h.ground_y + Math.min(35, (h.height_m ?? 30) * 0.65), z: h.z - 8 });
      }
    }

    // Tier-1 cross-river bridges: beacons & floodlight cones on major cable-stayed / suspension pylons
    for (const br of manifest.tier1_bridges) {
      if (br.pylon_height_m < 45) continue;
      const [sx, sz] = br.start_xz;
      const [ex, ez] = br.end_xz;
      const yaw = Math.atan2(ex - sx, ez - sz);
      const fracs = br.type === 'cable_stayed_triple' ? [0.2, 0.5, 0.8] : [0.26, 0.74];
      for (const f of fracs) {
        const px = THREE.MathUtils.lerp(sx, ex, f);
        const pz = THREE.MathUtils.lerp(sz, ez, f);
        const topY = br.deck_elevation_m + br.pylon_height_m;
        this.staticBeacons.push({ x: px, y: topY + 2.0, z: pz });
        this.searchlights.push({
          x: px,
          y: topY - 12.0,
          z: pz,
          yaw: yaw + Math.PI * 0.5,
          pitch: 0.48,
          length: 145,
          radius: 30,
        });
      }
    }
  }

  public addStaticAnchors(
    beacons: IndustrialAnchorPoint[],
    vents: IndustrialAnchorPoint[],
    searchlights: SearchlightAnchor[]
  ): void {
    this.staticBeacons.push(...beacons);
    this.staticVents.push(...vents);
    this.searchlights.push(...searchlights);
    this.dirtyBeacons = true;
    this.dirtySteam = true;
    this.dirtyLights = true;
  }

  public setDynamicAnchors(beacons: IndustrialAnchorPoint[], vents: IndustrialAnchorPoint[]): void {
    this.dynamicBeacons = beacons;
    this.dynamicVents = vents;
    this.dirtyBeacons = true;
    this.dirtySteam = true;
  }

  public setNetworkAnchors(beacons:IndustrialAnchorPoint[],vents:IndustrialAnchorPoint[],lights:SearchlightAnchor[]) {
    this.networkBeacons=beacons;
    this.networkVents=vents.slice(0,65);
    this.networkLights=lights;
    this.dirtyBeacons=this.dirtySteam=this.dirtyLights=true;
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.root.visible = active;
  }

  private rebuildBeacons(): void {
    this.dirtyBeacons = false;
    const pos = this.beaconPoints.geometry.attributes.position as THREE.BufferAttribute;
    const phase = this.beaconPoints.geometry.attributes.aPhase as THREE.BufferAttribute;
    const size = this.beaconPoints.geometry.attributes.aSize as THREE.BufferAttribute;

    let count = 0;
    const pushList = (list: IndustrialAnchorPoint[], baseSz: number) => {
      for (let i = 0; i < list.length && count < this.maxBeacons; i++) {
        const pt = list[i];
        pos.setXYZ(count, pt.x, pt.y, pt.z);
        phase.setX(count, hash01(pt.x * 0.037 + pt.z * 0.053 + i) * Math.PI * 2);
        size.setX(count, baseSz * (0.85 + hash01(pt.y * 0.19 + i) * 0.35));
        count++;
      }
    };
    pushList(this.staticBeacons, 24.0);
    pushList(this.networkBeacons, 20.0);
    pushList(this.dynamicBeacons, 16.0);

    pos.needsUpdate = true;
    phase.needsUpdate = true;
    size.needsUpdate = true;
    this.beaconPoints.geometry.setDrawRange(0, count);
  }

  /** Limit actual PBR illumination to the three closest fixtures. The rest
   * retain inexpensive emissive housings and visible haze. */
  private aimLights(camera: THREE.Vector3) {
    this.lightOrigin.copy(camera);
    const candidates=this.networkLights.concat(this.searchlights)
      .filter(s=>s.length<100 && Math.hypot(camera.x-s.x,camera.z-s.z)<380)
      .sort((a,b)=>Math.hypot(a.x-camera.x,a.z-camera.z)-Math.hypot(b.x-camera.x,b.z-camera.z));
    this.localLights.forEach((lamp,i)=>{
      const s=candidates[i];
      if(!s){ lamp.intensity=0; return; }
      lamp.position.set(s.x,s.y-1,s.z);
      lamp.target.position.set(0,-1,0).applyEuler(new THREE.Euler(s.pitch,s.yaw,0,'YXZ')).add(lamp.position);
      lamp.angle=Math.atan2(s.radius*1.55,s.length);
      lamp.distance=s.length*1.5;
      lamp.intensity=3.5*s.length*s.length;
    });
  }

  private rebuildSearchlights(): void {
    this.dirtyLights = false;
    const lights = this.searchlights.concat(this.networkLights);
    const count = Math.min(lights.length, this.maxSearchlights);
    for (let i = 0; i < count; i++) {
      const s = lights[i];
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.set(s.pitch, s.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.lampInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.scale.set(s.radius, s.length, s.radius);
      this.dummy.updateMatrix();
      this.coneInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.lampInst.count = count;
    this.coneInst.count = count;
    this.lampInst.instanceMatrix.needsUpdate = true;
    this.coneInst.instanceMatrix.needsUpdate = true;
  }

  private rebuildSteam(): void {
    this.dirtySteam = false;
    const pos = this.steamPoints.geometry.attributes.position as THREE.BufferAttribute;
    const params = this.steamPoints.geometry.attributes.aParams as THREE.BufferAttribute;

    const allVents: IndustrialAnchorPoint[] = [...this.networkVents];
    for (let i = 0; i < this.staticVents.length && allVents.length < this.maxVents; i++) {
      allVents.push(this.staticVents[i]);
    }
    for (let i = 0; i < this.dynamicVents.length && allVents.length < this.maxVents; i++) {
      allVents.push(this.dynamicVents[i]);
    }

    let idx = 0;
    for (let vi = 0; vi < allVents.length; vi++) {
      const v = allVents[vi];
      const isStatic = vi < this.staticVents.length + this.networkVents.length;
      const baseScale = isStatic ? 7.2 : 4.2;
      for (let p = 0; p < this.puffsPerVent; p++) {
        const seed = (p / this.puffsPerVent + hash01(vi * 13.7 + p * 3.1) * 0.08) % 1;
        const speed = (isStatic ? 0.12 : 0.16) + hash01(vi * 5.3 + p * 9.7) * 0.06;
        pos.setXYZ(idx, v.x, v.y, v.z);
        params.setXYZ(idx, seed, speed, baseScale * (0.85 + hash01(vi + p * 17.1) * 0.35));
        idx++;
      }
    }
    pos.needsUpdate = true;
    params.needsUpdate = true;
    this.steamPoints.geometry.setDrawRange(0, idx);
  }

  public update(
    elapsed: number,
    cameraPos: THREE.Vector3,
    atmo: AtmosphereSystem,
    climate: Climate,
    pixelRatio: number
  ): void {
    const indF = climate.uniforms.uIndustrialFactor.value;
    if (!this.active && indF <= 0.002) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    if (this.dirtyBeacons) this.rebuildBeacons();
    if(this.dirtyLights || this.lightOrigin.distanceToSquared(cameraPos)>225) this.aimLights(cameraPos);
    if (this.dirtyLights) this.rebuildSearchlights();
    if (this.dirtySteam) this.rebuildSteam();

    const s = atmo.currentState;
    this.beaconMat.uniforms.uTime.value = elapsed;
    this.beaconMat.uniforms.uPixelRatio.value = pixelRatio;
    this.beaconMat.uniforms.uOpacity.value = indF;

    this.coneMat.uniforms.uTime.value = elapsed;
    this.coneMat.uniforms.uOpacity.value = indF;
    this.coneMat.uniforms.uNightFactor.value = s.nightFactor;
    this.coneMat.uniforms.uCamPos.value.copy(cameraPos);

    this.steamMat.uniforms.uTime.value = elapsed;
    this.steamMat.uniforms.uPixelRatio.value = pixelRatio;
    this.steamMat.uniforms.uOpacity.value = indF;
    this.steamMat.uniforms.uFogColor.value.copy(atmo.fog.color);
    this.steamMat.uniforms.uFogDensity.value = atmo.fog.density;
    this.steamMat.uniforms.uNightFactor.value = s.nightFactor;
  }

  public dispose(): void {
    this.beaconPoints.geometry.dispose();
    this.beaconMat.dispose();
    this.lampInst.geometry.dispose();
    this.lampMat.dispose();
    this.coneInst.geometry.dispose();
    this.coneMat.dispose();
    this.steamPoints.geometry.dispose();
    this.steamMat.dispose();
  }
}
