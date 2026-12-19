import * as THREE from 'three';
import { AtmosphereSystem } from './AtmosphereSystem';
import { Climate } from './Climate';
import { JIANGHAN_SHOWCASE_CENTER } from './CyberpunkHoloSystem';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Hero Street-Level Cyberpunk 2077 Showcase at Wuhan Jianghan Road Pedestrian Street
 * (BASE_X = -1610, BASE_Y = 37.4, BASE_Z = -3650), directly modeled after Reference Image 7-2.webp:
 *
 *  - Rain-soaked dark asphalt road with real-time planar puddle reflection (reuses WaterReflection)
 *    contrasted with damp concrete sidewalks, storm-drain grates & neon color reflections
 *  - Dense 5-8 story Kowloon/Kabuki-style wet concrete apartment canyon walls with recessed warm/magenta/cyan
 *    lit windows, balconies, exterior AC units, vertical pipes, awnings & sagging overhead power cables
 *  - 3 glazed elevated steel skybridges + massive high highway overpass looming into the mist with moving cars
 *  - 70+ dense glowing neon shopfront & upper-story signs (1 InstancedMesh sharing the Cyberpunk Neon Atlas)
 *  - Hero hovering patrol AV centered down the canyon with dual volumetric downward searchlight cones
 *  - Retro-futuristic wedge sports cars, cyberpunk sedans, motorcycles with glowing headlights/taillights,
 *    steaming food stalls with warm lanterns, streetlamps & strolling pedestrians with transparent umbrellas
 *
 * Completely hidden (0 Draw Calls) when style !== 'cyberpunk' or far from Jianghan Road.
 */

export const JIANGHAN_STREET_Y = 37.4;

const BASE_X = JIANGHAN_SHOWCASE_CENTER[0];
const BASE_Y = JIANGHAN_STREET_Y;
const BASE_Z = JIANGHAN_SHOWCASE_CENTER[1];

const WET_STREET_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vLocalXZ;
  varying float vFogDepth;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vLocalXZ = position.xz;
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const WET_STREET_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorLevel;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec2 vLocalXZ;
  varying float vFogDepth;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float rainRing(vec2 uv) {
    vec2 cell = floor(uv);
    float seed = hash(cell);
    float age = fract(uTime * 1.9 + seed);
    vec2 off = 0.22 + 0.56 * vec2(hash(cell + 7.4), hash(cell - 3.1));
    float r = length(fract(uv) - off);
    float w = max(0.015, fwidth(r));
    return (1.0 - smoothstep(0.0, w, abs(r - age * 0.26))) * (1.0 - age) * (1.0 - smoothstep(0.05, 0.18, w));
  }

  void main() {
    float absX = abs(vLocalXZ.x);
    float isSidewalk = smoothstep(6.7, 7.1, absX);

    // Multi-scale wet puddle map: crisp puddles (0.06..0.12 roughness) vs damp rough asphalt/concrete
    float p1 = noise(vLocalXZ * 0.22);
    float p2 = noise(vLocalXZ * 0.85 + 4.3);
    float micro = noise(vLocalXZ * 5.8);
    float puddle = smoothstep(0.30, 0.66, p1 * 0.65 + p2 * 0.35);

    // Base dark wet asphalt vs damp concrete sidewalk slabs
    vec3 asphalt = vec3(0.018, 0.023, 0.030) * (0.78 + 0.44 * micro);
    vec2 tileUv = fract(vLocalXZ * 0.45);
    float tileSeam = 1.0 - smoothstep(0.0, 0.04, min(min(tileUv.x, 1.0 - tileUv.x), min(tileUv.y, 1.0 - tileUv.y)));
    vec3 sidewalk = vec3(0.040, 0.048, 0.056) * (0.85 + 0.28 * micro) * (1.0 - tileSeam * 0.42);
    vec3 col = mix(asphalt, sidewalk, isSidewalk);

    // Road curb stripe & weathered center dashed lane markings
    float centerDash = (1.0 - smoothstep(0.08, 0.15, absX)) * step(0.42, fract(vLocalXZ.y * 0.14));
    float edgeLine = 1.0 - smoothstep(0.08, 0.16, abs(absX - 6.2));
    col = mix(col, vec3(0.24, 0.22, 0.14), centerDash * 0.55);
    col = mix(col, vec3(0.26, 0.28, 0.30), edgeLine * 0.45);

    // Storm drain grates periodically along curbs (like 7-2.webp foreground!)
    float grateZ = abs(fract((vLocalXZ.y + 6.0) / 24.0) - 0.5) * 24.0;
    float inGrate = step(abs(absX - 5.4), 0.72) * step(grateZ, 1.15);
    if (inGrate > 0.5) {
      float bars = step(0.45, fract(vLocalXZ.x * 7.5));
      col = mix(vec3(0.008, 0.010, 0.014), vec3(0.07, 0.08, 0.095), bars);
    }

    // Grazing Fresnel & Real-Time Planar Reflection from WaterReflection!
    vec3 V = normalize(cameraPosition - vWorldPos);
    float NdotV = max(V.y, 0.0);
    float fresnel = 0.08 + 0.88 * pow(1.0 - NdotV, 3.2);

    float rings = rainRing(vLocalXZ * 0.72) + rainRing(vLocalXZ.yx * 0.48 + 3.7);
    float levelMatch = 1.0 - smoothstep(0.8, 2.5, abs(vWorldPos.y - uMirrorLevel));
    vec3 refl = vec3(0.03, 0.05, 0.07);
    if (levelMatch > 0.01) {
      vec4 m = uMirrorMatrix * vec4(vWorldPos, 1.0);
      vec2 uv = m.xy / max(0.01, m.w) * 0.5 + 0.5;
      vec2 edge = min(uv, 1.0 - uv);
      float mask = smoothstep(0.0, 0.025, min(edge.x, edge.y));
      // Subtle puddle ripple + rough asphalt blur jitter
      vec2 jitter = (vec2(micro - 0.5, p2 - 0.5) * (0.006 * (1.0 - puddle * 0.78)) + vec2(rings * 0.004));
      vec2 blur = vec2(0.0014, 0.0055) * (1.35 - puddle * 0.85);
      vec3 r0 = texture2D(uMirror, uv + jitter).rgb;
      vec3 r1 = texture2D(uMirror, uv + jitter + blur).rgb;
      vec3 r2 = texture2D(uMirror, uv + jitter - blur).rgb;
      vec3 rSample = r0 * 0.5 + (r1 + r2) * 0.25;
      // Vivid neon specular pop in puddles
      rSample += max(rSample - 0.45, vec3(0.0)) * 0.65;
      refl = mix(refl, rSample, mask * levelMatch);
    }

    // Extra glowing puddle neon pools right beneath shopfronts, streetlamps & hovering AV
    float shopProximity = smoothstep(2.5, 9.5, absX);
    float nHue = noise(vec2(vLocalXZ.y * 0.09, vLocalXZ.x * 0.14));
    vec3 poolNeon = mix(vec3(1.15, 0.14, 0.62), vec3(0.06, 0.95, 1.15), smoothstep(0.32, 0.68, nHue));
    poolNeon = mix(poolNeon, vec3(1.20, 0.66, 0.16), smoothstep(0.68, 0.90, noise(vLocalXZ * 0.12 + 9.2)) * 0.6);
    float avSpot = exp(-dot(vLocalXZ - vec2(0.4, -12.0), vLocalXZ - vec2(0.4, -12.0)) / 92.0);
    vec3 avLightPool = vec3(0.55, 0.95, 1.15) * avSpot * (0.55 + 0.65 * puddle);

    float reflAmt = clamp(fresnel * mix(0.28, 0.92, puddle) * (1.0 - isSidewalk * 0.22) * (1.0 - inGrate * 0.7), 0.0, 0.94);
    col = mix(col, refl, reflAmt);
    col += poolNeon * (0.10 + 0.34 * puddle) * shopProximity * (0.35 + 0.65 * fresnel);
    col += avLightPool * 0.45;
    col += vec3(0.45, 0.75, 0.95) * rings * puddle * 0.22;

    // Height fog consistent with SurfaceWeather
    float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
    float fogFactor = 1.0 - exp(-pow(uFogDensity * mix(0.56, 1.82, lowAlt) * vFogDepth, 2.0));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const ALLEY_SIGN_VERT = /* glsl */ `
  attribute vec4 aAtlasRect;
  attribute vec2 aPhase;
  varying vec2 vUv;
  varying vec2 vLocalUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vFogDepth;
  varying vec2 vPhase;

  void main() {
    vLocalUv = uv;
    vUv = aAtlasRect.xy + uv * aAtlasRect.zw;
    vPhase = aPhase;
    #ifdef USE_INSTANCING
      mat4 wm = modelMatrix * instanceMatrix;
    #else
      mat4 wm = modelMatrix;
    #endif
    vec4 wp = wm * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(wm) * normal);
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ALLEY_SIGN_FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying vec2 vLocalUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vFogDepth;
  varying vec2 vPhase;

  void main() {
    vec4 tex = texture2D(uAtlas, vUv);
    float scan = 0.86 + 0.14 * sin(vLocalUv.y * 65.0 - uTime * 6.5 + vPhase.x * 11.0);
    float flickBase = sin(uTime * 21.0 + vPhase.x * 37.0) * sin(uTime * 6.7 + vPhase.x * 13.0);
    float flicker = mix(1.0, step(-0.80, flickBase) * 0.72 + 0.28, step(0.76, fract(vPhase.x * 19.3)));
    vec2 edgeD = min(vLocalUv, 1.0 - vLocalUv);
    float rim = 1.0 - smoothstep(0.0, 0.04, min(edgeD.x, edgeD.y));
    vec3 col = tex.rgb * (1.28 + rim * 0.65) * scan * flicker * vPhase.y;

    float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
    float fogFactor = 1.0 - exp(-pow(uFogDensity * mix(0.56, 1.82, lowAlt) * vFogDepth, 2.0));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.92));
    gl_FragColor = vec4(col, 0.96);
  }
`;

const AV_BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const AV_BEAM_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vWorldNormal), V));
    float edgeFade = pow(ndv, 1.65);
    float lenFade = smoothstep(0.0, 0.72, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
    float rainRibbons = 0.80 + 0.20 * sin(vUv.y * 24.0 + uTime * 7.5 + vUv.x * 9.0);
    float alpha = edgeFade * lenFade * rainRibbons * 0.34;
    if (alpha <= 0.002) discard;
    vec3 col = vec3(0.82, 1.25, 1.55) * (0.75 + 0.55 * vUv.y);
    gl_FragColor = vec4(col, alpha);
  }
`;

const STALL_STEAM_VERT = /* glsl */ `
  attribute vec4 aParams; // x: seed, y: speed, z: scale, w: hue
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAge;
  varying float vHue;
  varying float vAlpha;

  void main() {
    float age = fract(uTime * aParams.y + aParams.x);
    vAge = age;
    vHue = aParams.w;
    vec3 drift = vec3(
      sin(uTime * 1.4 + aParams.x * 29.0 + age * 4.0) * (0.3 + age * 1.1) + age * 1.4,
      age * (6.5 + aParams.z * 0.8),
      cos(uTime * 1.1 + aParams.x * 19.0) * (0.3 + age * 0.9)
    );
    vec4 mvPos = modelViewMatrix * vec4(position + drift, 1.0);
    float dist = max(-mvPos.z, 1.0);
    float fade = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.45, 1.0, age)) * (1.0 - smoothstep(140.0, 320.0, dist));
    vAlpha = fade * 0.42;
    gl_PointSize = clamp((aParams.z * (0.8 + age * 2.6) * 280.0) / dist, 2.0, 74.0) * uPixelRatio;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STALL_STEAM_FRAG = /* glsl */ `
  varying float vAge;
  varying float vHue;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float puff = pow(max(0.0, 1.0 - r), 1.8);
    vec3 tint = vHue < 0.35 ? vec3(0.85, 0.65, 0.38) : vHue < 0.7 ? vec3(0.82, 0.34, 0.62) : vec3(0.36, 0.78, 0.92);
    gl_FragColor = vec4(tint, puff * vAlpha);
  }
`;

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Procedural Kowloon/Night-City wet tenement wall texture with recessed warm/magenta/cyan windows. */
function createTenementFacadeTexture(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const S = 1024;
  const cCol = document.createElement('canvas');
  cCol.width = cCol.height = S;
  const ctx = cCol.getContext('2d')!;
  const cEm = document.createElement('canvas');
  cEm.width = cEm.height = S;
  const ctxE = cEm.getContext('2d')!;

  ctx.fillStyle = '#202930';
  ctx.fillRect(0, 0, S, S);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, S, S);

  // Grimy concrete weather streaks & teal/brown damp patina (matching 7-2.webp right & left walls!)
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 3.7) * S;
    const y = hash01(i * 7.1) * S;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(18,52,60,0.16)' : i % 3 === 1 ? 'rgba(42,26,18,0.16)' : 'rgba(6,10,14,0.22)';
    ctx.fillRect(x, y, 6 + hash01(i * 11.3) * 28, 16 + hash01(i * 13.9) * 75);
  }

  const cols = 8;
  const rows = 8;
  const cw = S / cols;
  const ch = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Heavy damp concrete floor slab overhang
    ctx.fillStyle = '#13191f';
    ctx.fillRect(0, y0, S, ch * 0.20);
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const wx = x0 + cw * 0.12;
      const wy = y0 + ch * 0.24;
      const ww = cw * 0.76;
      const wh = ch * 0.64;

      ctx.fillStyle = '#090e13';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctx.fillStyle = '#15222b';
      ctx.fillRect(wx, wy, ww, wh);

      // Multi-pane iron security window grid
      ctx.fillStyle = '#0e141a';
      ctx.fillRect(wx + ww * 0.33, wy, 3, wh);
      ctx.fillRect(wx + ww * 0.66, wy, 3, wh);
      ctx.fillRect(wx, wy + wh * 0.5, ww, 3);

      const h = hash01(r * 19.3 + c * 7.7 + 1.4);
      if (h < 0.56) {
        const hue = hash01(r * 31.1 + c * 11.9);
        const col = hue < 0.45 ? '#ffd278' : hue < 0.72 ? '#ff44a8' : hue < 0.90 ? '#46efff' : '#ffe8b8';
        ctxE.globalAlpha = 0.52 + hash01(r * 5.1 + c * 23.7) * 0.48;
        ctxE.fillStyle = col;
        ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        // Dark window mullion shadow across emissive pane
        ctxE.fillStyle = '#000000';
        ctxE.fillRect(wx + ww * 0.33, wy, 3, wh);
        ctxE.fillRect(wx + ww * 0.66, wy, 3, wh);
        ctxE.fillRect(wx, wy + wh * 0.5, ww, 3);
        ctxE.globalAlpha = 1.0;
      }
    }
  }

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const emissiveMap = new THREE.CanvasTexture(cEm);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 8;
  return { map, emissiveMap };
}

interface WalkingPed {
  x: number;
  z0: number;
  speed: number;
  dir: 1 | -1;
  hasUmbrella: boolean;
  phase: number;
}

interface MovingAlleyCar {
  x: number;
  y: number;
  z0: number;
  speed: number;
  dir: 1 | -1;
  onOverpass: boolean;
}

export class CyberpunkJianghanStreet {
  public readonly root = new THREE.Group();
  public readonly streetMirrorMat: THREE.ShaderMaterial;

  private readonly staticGroup = new THREE.Group();
  private readonly signInst: THREE.InstancedMesh;
  private readonly signMat: THREE.ShaderMaterial;
  private readonly avGroup = new THREE.Group();
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly steamPoints: THREE.Points;
  private readonly steamMat: THREE.ShaderMaterial;

  private readonly pedInst: THREE.InstancedMesh;
  private readonly umbrellaInst: THREE.InstancedMesh;
  private readonly peds: WalkingPed[] = [];

  private readonly overpassCarInst: THREE.InstancedMesh;
  private readonly overpassCars: MovingAlleyCar[] = [];

  private readonly tenementTex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  private readonly dummy = new THREE.Object3D();
  private active = false;

  constructor(neonAtlas: THREE.CanvasTexture, surfaces: SurfaceWeather) {
    this.root.name = 'CyberpunkJianghanStreet';
    this.root.position.set(BASE_X, BASE_Y, BASE_Z);
    this.root.visible = false;

    this.tenementTex = createTenementFacadeTexture();

    // 1) Wet Planar-Reflection Street Deck (1 Draw Call, directly consumes WaterReflection!)
    this.streetMirrorMat = new THREE.ShaderMaterial({
      vertexShader: WET_STREET_VERT,
      fragmentShader: WET_STREET_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uMirror: { value: null },
        uMirrorMatrix: { value: new THREE.Matrix4() },
        uMirrorLevel: { value: -100 },
        uFogColor: { value: new THREE.Color('#111a24') },
        uFogDensity: { value: 0.000255 },
      },
    });
    const streetGeo = new THREE.PlaneGeometry(24, 210);
    streetGeo.rotateX(-Math.PI * 0.5);
    const streetMesh = new THREE.Mesh(streetGeo, this.streetMirrorMat);
    streetMesh.position.set(0, 0.02, 0);
    streetMesh.renderOrder = 2;
    this.root.add(streetMesh);

    // Materials for merged static canyon architecture (tight set of 6 materials -> ~6 Draw Calls!)
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.tenementTex.map,
      emissiveMap: this.tenementTex.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 2.1,
      roughness: 0.58,
      metalness: 0.22,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: '#1b242c',
      roughness: 0.48,
      metalness: 0.72,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#222b33',
      roughness: 0.68,
      metalness: 0.18,
    });
    const skyGlassMat = new THREE.MeshStandardMaterial({
      color: '#1e3c4c',
      emissive: new THREE.Color('#32c4ea'),
      emissiveIntensity: 1.05,
      roughness: 0.20,
      metalness: 0.75,
    });
    const warmGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.92, 1.42, 0.72) });
    const neonAccentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.45, 0.28, 1.32) });
    const redTailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 0.14, 0.08) });

    // Deep concrete foundation skirt plunging -15.5m down so hillside DEM never shows gaps
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(58, 15.5, 214), concreteMat);
    skirt.position.set(0, -7.8, 0);
    this.staticGroup.add(skirt);

    // 2) Dense 5-8 story Kowloon/Kabuki tenement walls + balconies + AC units + vertical pipes + awnings
    this.buildCanyonBuildings(wallMat, darkMetalMat, concreteMat, warmGlowMat, neonAccentMat);

    // 3) Multi-level Elevated Glazed Skybridges & Massive Towering Highway Overpass + overhead cables
    this.buildSkybridgesAndOverpass(concreteMat, darkMetalMat, skyGlassMat, warmGlowMat);

    // 4) Street-level retro-futuristic wedge cars, motorcycles, streetlamps & steaming food stalls
    this.buildStreetPropsAndCars(darkMetalMat, concreteMat, warmGlowMat, neonAccentMat, redTailMat);

    optimizeStaticGroup(this.staticGroup);
    surfaces.applyToStructures(this.staticGroup);
    this.root.add(this.staticGroup);

    // 5) 72 Dense Glowing Neon Shopfront & Facade Signs (1 InstancedMesh sharing neonAtlas!)
    this.signMat = new THREE.ShaderMaterial({
      vertexShader: ALLEY_SIGN_VERT,
      fragmentShader: ALLEY_SIGN_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uAtlas: { value: neonAtlas },
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color('#111a24') },
        uFogDensity: { value: 0.000255 },
      },
    });
    this.signInst = this.buildAlleyNeonSigns(this.signMat);
    this.root.add(this.signInst);

    // 6) Hero Hovering Patrol AV with Dual Volumetric Downward Searchlight Cones (7-2.webp centerpiece!)
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: AV_BEAM_VERT,
      fragmentShader: AV_BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
    });
    this.buildHeroHoverAV(darkMetalMat, warmGlowMat, redTailMat);
    this.root.add(this.avGroup);

    // 7) Rain-walking Pedestrians & Translucent Rain Umbrellas (2 InstancedMeshes)
    const { pedInst, umbrellaInst } = this.buildPedestrians();
    this.pedInst = pedInst;
    this.umbrellaInst = umbrellaInst;
    this.root.add(this.pedInst, this.umbrellaInst);

    // 8) Animated Traffic Light Bars gliding across overhead Highway Overpass & down the alley
    this.overpassCarInst = this.buildOverpassTraffic();
    this.root.add(this.overpassCarInst);

    // 9) Localized Street Food Stall & Vent Steam Plumes (1 GPU Points mesh)
    this.steamMat = new THREE.ShaderMaterial({
      vertexShader: STALL_STEAM_VERT,
      fragmentShader: STALL_STEAM_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
      },
    });
    this.steamPoints = this.buildStallSteam(this.steamMat);
    this.root.add(this.steamPoints);
  }

  private buildCanyonBuildings(
    wallMat: THREE.Material,
    metalMat: THREE.Material,
    concreteMat: THREE.Material,
    warmGlowMat: THREE.Material,
    neonMat: THREE.Material
  ): void {
    // 7 stepped blocks on each side of the 200m Jianghan canyon (x = -11..-27 and x = +11..+27)
    const blockLengths = [26, 28, 24, 30, 26, 28, 26];
    let zCursor = -94;
    for (let bi = 0; bi < blockLengths.length; bi++) {
      const len = blockLengths[bi];
      const zMid = zCursor + len * 0.5;
      zCursor += len + 1.2;

      for (const side of [-1, 1]) {
        const seed = bi * 13.7 + (side > 0 ? 5.3 : 1.1);
        const h = 21 + hash01(seed) * 18;
        const depth = 15 + hash01(seed + 2.1) * 7;
        const faceX = side * (11.2 + hash01(seed + 4.3) * 0.8);
        const cx = faceX + side * depth * 0.5;

        // Main tenement block with illuminated multi-pane windows
        const body = new THREE.Mesh(new THREE.BoxGeometry(depth, h, len), wallMat);
        body.position.set(cx, h * 0.5, zMid);
        this.staticGroup.add(body);

        // Ground-floor corrugated rain awning over sidewalk
        const awning = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, len * 0.92), metalMat);
        awning.position.set(faceX - side * 1.25, 4.1, zMid);
        awning.rotation.z = side * 0.22;
        this.staticGroup.add(awning);

        // Glowing shopfront light bar tucked under awning
        const shopBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, len * 0.72), bi % 2 === 0 ? neonMat : warmGlowMat);
        shopBar.position.set(faceX - side * 0.15, 3.6, zMid);
        this.staticGroup.add(shopBar);

        // Stepped concrete balconies + steel railings every 3.4m floor
        const floors = Math.floor((h - 5) / 3.4);
        for (let f = 1; f <= Math.min(floors, 6); f++) {
          const fy = 4.2 + f * 3.4;
          const slab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, len * 0.88), concreteMat);
          slab.position.set(faceX - side * 0.55, fy, zMid);
          this.staticGroup.add(slab);

          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.95, len * 0.86), metalMat);
          rail.position.set(faceX - side * 1.06, fy + 0.52, zMid);
          this.staticGroup.add(rail);

          // Exterior AC compressor boxes bolted onto walls (iconic 7-2.webp detail!)
          for (let a = 0; a < 3; a++) {
            const az = zMid - len * 0.36 + a * (len * 0.36) + (hash01(seed + f * 3 + a) - 0.5) * 2.2;
            const ac = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.62, 1.05), concreteMat);
            ac.position.set(faceX - side * 0.38, fy + 1.45, az);
            this.staticGroup.add(ac);
          }
        }

        // Heavy vertical drainage pipes & conduits running full height
        for (let p = 0; p < 2; p++) {
          const pz = zMid + (p === 0 ? -len * 0.44 : len * 0.44);
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, h, 7), metalMat);
          pipe.position.set(faceX - side * 0.28, h * 0.5, pz);
          this.staticGroup.add(pipe);
        }

        // Massive backdrop megablocks behind street canyon so skyline looms into storm mist
        if (bi % 2 === 0) {
          const tallH = 56 + hash01(seed + 9.1) * 48;
          const tower = new THREE.Mesh(new THREE.BoxGeometry(22, tallH, 24), wallMat);
          tower.position.set(cx + side * 20, tallH * 0.5, zMid);
          this.staticGroup.add(tower);
        }
      }
    }

    // Towering distant focal megastructure closing the far end of Jianghan canyon (z = -112m)
    const farTower = new THREE.Mesh(new THREE.BoxGeometry(28, 96, 22), wallMat);
    farTower.position.set(-4, 48, -118);
    this.staticGroup.add(farTower);
  }

  private buildSkybridgesAndOverpass(
    concreteMat: THREE.Material,
    metalMat: THREE.Material,
    skyGlassMat: THREE.Material,
    warmGlowMat: THREE.Material
  ): void {
    // 1) Three elevated enclosed glazed skybridges spanning across the canyon (matching 7-2.webp!)
    const bridges: { z: number; y: number; w: number; h: number }[] = [
      { z: -16, y: 15.6, w: 4.2, h: 3.4 },
      { z: -56, y: 19.2, w: 3.8, h: 3.2 },
      { z: 34, y: 14.5, w: 3.8, h: 3.0 },
    ];
    for (const br of bridges) {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(24.5, 0.55, br.w), concreteMat);
      floor.position.set(0, br.y, br.z);
      this.staticGroup.add(floor);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(24.5, 0.45, br.w + 0.3), metalMat);
      roof.position.set(0, br.y + br.h, br.z);
      this.staticGroup.add(roof);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(23.2, br.h - 0.6, br.w - 0.5), skyGlassMat);
      glass.position.set(0, br.y + br.h * 0.5, br.z);
      this.staticGroup.add(glass);
      // Structural steel ribs along glazed skybridge
      for (let rx = -10; rx <= 10; rx += 2.5) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, br.h + 0.2, br.w + 0.15), metalMat);
        rib.position.set(rx, br.y + br.h * 0.5, br.z);
        this.staticGroup.add(rib);
      }
    }

    // 2) Massive High Highway Overpass cutting diagonally above the alley in the mist (7-2.webp upper skyline!)
    const overGroup = new THREE.Group();
    overGroup.position.set(0, 29.5, -36);
    overGroup.rotation.y = 0.26;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(92, 2.2, 13.5), concreteMat);
    overGroup.add(deck);
    for (const sz of [-6.4, 6.4]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(92, 1.2, 0.6), concreteMat);
      rail.position.set(0, 1.5, sz);
      overGroup.add(rail);
    }
    // High overpass amber streetlamps
    for (let lx = -34; lx <= 34; lx += 17) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 6.0, 0.26), metalMat);
      pole.position.set(lx, 4.2, -5.8);
      overGroup.add(pole);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.45), warmGlowMat);
      lamp.position.set(lx, 7.1, -5.2);
      overGroup.add(lamp);
    }
    // Massive concrete piers plunging behind canyon blocks
    for (const px of [-24, 24]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.6, 36, 4.2), concreteMat);
      pier.position.set(px, -17.5, 0);
      overGroup.add(pier);
    }
    overGroup.updateMatrixWorld(true);
    this.staticGroup.add(overGroup);

    // 3) Sagging dark utility cables crossing overhead between opposite canyon walls
    for (let c = 0; c < 14; c++) {
      const cz = -78 + c * 11.5;
      const cy = 9.5 + (c % 4) * 2.4;
      const sag = 1.1 + (c % 3) * 0.55;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-11.2, cy, cz),
        new THREE.Vector3(0, cy - sag, cz + (c % 2 === 0 ? 1.4 : -1.2)),
        new THREE.Vector3(11.2, cy + 0.3, cz + (c % 2 === 0 ? 2.2 : -1.8)),
      ]);
      const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.055, 5, false), metalMat);
      this.staticGroup.add(wire);
    }
  }

  private buildStreetPropsAndCars(
    metalMat: THREE.Material,
    concreteMat: THREE.Material,
    warmGlowMat: THREE.Material,
    neonMat: THREE.Material,
    redTailMat: THREE.Material
  ): void {
    // 1) Iconic overhead amber-bar streetlamps lining both curbs (like 7-2.webp left-center lamp!)
    for (let lz = -75; lz <= 65; lz += 22) {
      for (const side of [-1, 1]) {
        const px = side * 6.8;
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 8.6, 0.24), metalMat);
        pole.position.set(px, 4.3, lz);
        this.staticGroup.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 0.18), metalMat);
        arm.position.set(px - side * 1.6, 8.5, lz);
        this.staticGroup.add(arm);
        const lightBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.36), warmGlowMat);
        lightBar.position.set(px - side * 1.9, 8.38, lz);
        this.staticGroup.add(lightBar);
      }
    }

    // 2) Steaming Street Food Stalls with glowing lanterns on sidewalks (7-2.webp left foreground!)
    const stallSpots: [number, number][] = [[-8.6, 14], [8.8, -6], [-8.6, -28], [8.8, -50]];
    for (const [sx, sz] of stallSpots) {
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.05, 5.2), metalMat);
      counter.position.set(sx, 0.55, sz);
      this.staticGroup.add(counter);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.18, 5.8), concreteMat);
      canopy.position.set(sx, 2.95, sz);
      this.staticGroup.add(canopy);
      for (const dz of [-2.4, 2.4]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.9, 0.12), metalMat);
        post.position.set(sx, 1.45, sz + dz);
        this.staticGroup.add(post);
      }
      // 3 warm hanging paper lanterns
      for (let l = -1; l <= 1; l++) {
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.36), warmGlowMat);
        lantern.position.set(sx - Math.sign(sx) * 0.9, 2.55, sz + l * 1.4);
        this.staticGroup.add(lantern);
      }
    }

    // 3) Sculpted Retro-Futuristic Cyberpunk Wedge Sports Cars & Motorcycles along wet asphalt (7-2.webp foreground!)
    const wedgeShape = new THREE.Shape();
    // Side silhouette (+X -> forward +Z after rotation, +Y -> up)
    wedgeShape.moveTo(-2.35, 0.32);
    wedgeShape.lineTo(2.40, 0.28);
    wedgeShape.lineTo(2.45, 0.62);
    wedgeShape.lineTo(1.15, 0.88);
    wedgeShape.lineTo(0.35, 1.24);
    wedgeShape.lineTo(-1.15, 1.22);
    wedgeShape.lineTo(-2.15, 0.94);
    wedgeShape.lineTo(-2.40, 0.86);
    wedgeShape.closePath();
    const wedgeBodyGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 1.98, bevelEnabled: false });
    wedgeBodyGeo.translate(0, 0, -0.99);
    wedgeBodyGeo.rotateY(-Math.PI * 0.5); // align nose along +Z

    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
    wheelGeo.rotateZ(Math.PI * 0.5);

    const addCyberCar = (x: number, z: number, yaw: number, wedge: boolean) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = yaw;
      if (wedge) {
        const body = new THREE.Mesh(wedgeBodyGeo, metalMat);
        g.add(body);
        const rearLouver = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.18, 1.15), concreteMat);
        rearLouver.position.set(0, 1.16, -1.22);
        rearLouver.rotation.x = 0.22;
        g.add(rearLouver);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.08, 0.36), metalMat);
        wing.position.set(0, 1.06, -2.24);
        g.add(wing);
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.84, 4.6), metalMat);
        body.position.y = 0.68;
        g.add(body);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.56, 2.35), concreteMat);
        cabin.position.set(0, 1.32, -0.15);
        g.add(cabin);
      }
      // 4 dark wheels grounded on street deck
      for (const wx of [-0.94, 0.94]) {
        for (const wz of [-1.42, 1.48]) {
          const w = new THREE.Mesh(wheelGeo, concreteMat);
          w.position.set(wx, 0.36, wz);
          g.add(w);
        }
      }
      // Glowing headlights (+Z) & full-width neon crimson taillight bar (-Z)
      for (const hx of [-0.68, 0.68]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.15, 0.12), warmGlowMat);
        hl.position.set(hx, wedge ? 0.56 : 0.68, wedge ? 2.42 : 2.32);
        g.add(hl);
      }
      const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.14, 0.12), redTailMat);
      tailBar.position.set(0, wedge ? 0.78 : 0.74, wedge ? -2.38 : -2.32);
      g.add(tailBar);
      g.updateMatrixWorld(true);
      this.staticGroup.add(g);
    };

    // Hero foreground wedge sports car angled on right side (exact 7-2.webp placement!)
    addCyberCar(4.2, 16.5, -2.55, true);
    // Center oncoming retro cyberpunk sedan
    addCyberCar(-1.6, 5.5, 0.08, false);
    // Mid-alley parked & rolling vehicles
    addCyberCar(2.8, -5.5, -0.12, true);
    addCyberCar(-3.6, -24.0, 3.05, false);
    addCyberCar(3.1, -38.0, 0.06, true);
    addCyberCar(-2.4, -58.0, 3.12, false);

    // 2 Glowing Cyberpunk Motorcycles (Akira/2077 red-rim accent!)
    for (const [mx, mz, myaw] of [[1.4, 8.2, 0.28], [-0.4, -4.5, 0.15]] as [number, number, number][]) {
      const mg = new THREE.Group();
      mg.position.set(mx, 0, mz);
      mg.rotation.y = myaw;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.78, 2.35), metalMat);
      frame.position.y = 0.68;
      mg.add(frame);
      const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.18, 1.4), neonMat);
      glowStrip.position.y = 0.56;
      mg.add(glowStrip);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.18), warmGlowMat);
      head.position.set(0, 0.88, 1.22);
      mg.add(head);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.14), redTailMat);
      tail.position.set(0, 0.84, -1.2);
      mg.add(tail);
      mg.updateMatrixWorld(true);
      this.staticGroup.add(mg);
    }
  }

  private buildAlleyNeonSigns(mat: THREE.ShaderMaterial): THREE.InstancedMesh {
    interface AlleySign {
      x: number; y: number; z: number; w: number; h: number; yaw: number; tile: number; phase: number; boost: number;
    }
    const list: AlleySign[] = [];
    for (let i = 0; i < 74; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -86 + (i / 74) * 168 + (hash01(i * 4.3) - 0.5) * 4.5;
      const isShopfront = i % 3 !== 0;
      const y = isShopfront ? 3.8 + hash01(i * 7.1) * 2.8 : 7.8 + hash01(i * 9.7) * 14.5;
      const protruding = hash01(i * 11.3) < 0.72;
      const w = protruding ? 2.4 + hash01(i * 5.9) * 2.2 : 4.2 + hash01(i * 5.9) * 3.2;
      const h = protruding ? (isShopfront ? 1.5 + hash01(i * 13.1) * 1.4 : 4.2 + hash01(i * 13.1) * 5.2) : 1.6 + hash01(i * 13.1) * 1.4;
      const x = side * (protruding ? 9.4 + hash01(i * 3.1) * 0.9 : 10.75);
      // Always orient protruding signs facing +Z (toward the viewer!) so Chinese text reads left-to-right never mirrored
      const yaw = protruding ? 0 : side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      list.push({
        x, y, z, w, h, yaw,
        tile: i % 16,
        phase: hash01(i * 23.3),
        boost: isShopfront ? 1.16 : 1.04,
      });
    }

    const geo = new THREE.PlaneGeometry(1, 1);
    const rects = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
    const phases = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2);
    geo.setAttribute('aAtlasRect', rects);
    geo.setAttribute('aPhase', phases);

    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    const dummy = this.dummy;
    list.forEach((s, idx) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.w, s.h, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      const col = s.tile % 4;
      const row = Math.floor(s.tile / 4);
      rects.setXYZW(idx, col * 0.25, 1.0 - (row + 1) * 0.25, 0.25, 0.25);
      phases.setXY(idx, s.phase, s.boost);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    inst.renderOrder = 4;
    return inst;
  }

  private buildHeroHoverAV(metalMat: THREE.Material, cyanGlowMat: THREE.Material, redMat: THREE.Material): void {
    this.avGroup.position.set(0.4, 11.4, -12.0);
    this.avGroup.rotation.y = 0.22;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.45, 5.8), metalMat);
    this.avGroup.add(hull);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.65, 3.6), metalMat);
    roof.position.set(0, 0.9, -0.2);
    this.avGroup.add(roof);

    // 4 armored VTOL thruster nacelles + glowing cyan/red thrusters
    for (const sx of [-1.85, 1.85]) {
      for (const sz of [-1.7, 1.6]) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 1.45), metalMat);
        pod.position.set(sx, -0.2, sz);
        this.avGroup.add(pod);
        const jet = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.62), sz < 0 ? redMat : cyanGlowMat);
        jet.position.set(sx, -0.72, sz);
        this.avGroup.add(jet);
      }
    }
    // Red patrol beacon bar on rear
    const tail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 0.16), redMat);
    tail.position.set(0, 0.25, 2.95);
    this.avGroup.add(tail);

    // Dual downward volumetric searchlight cones cutting dramatically through the rain (7-2.webp!)
    const coneGeo = new THREE.CylinderGeometry(0.24, 3.8, 12.6, 20, 1, true);
    coneGeo.translate(0, -6.3, 0);
    for (const [bx, tiltZ] of [[-1.15, -0.26], [1.15, 0.26]] as [number, number][]) {
      const cone = new THREE.Mesh(coneGeo, this.beamMat);
      cone.position.set(bx, -0.55, 0.2);
      cone.rotation.z = tiltZ;
      cone.rotation.x = 0.12;
      cone.renderOrder = 7;
      this.avGroup.add(cone);
    }
  }

  private buildPedestrians(): { pedInst: THREE.InstancedMesh; umbrellaInst: THREE.InstancedMesh } {
    const count = 34;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.peds.push({
        x: side * (7.3 + hash01(i * 6.7) * 2.4),
        z0: -78 + (i / count) * 156,
        speed: 0.9 + hash01(i * 9.3) * 0.65,
        dir: i % 3 === 0 ? 1 : -1,
        hasUmbrella: hash01(i * 15.1) < 0.62,
        phase: hash01(i * 21.7) * Math.PI * 2,
      });
    }

    // Stylized multi-part cyberpunk rain-walker silhouette (head + jacketed torso + legs) merged into 1 BufferGeometry
    const pedParts: THREE.BufferGeometry[] = [
      new THREE.SphereGeometry(0.14, 7, 6).translate(0, 1.62, 0),
      new THREE.BoxGeometry(0.42, 0.68, 0.24).translate(0, 1.14, 0),
      new THREE.CylinderGeometry(0.08, 0.07, 0.82, 6).translate(-0.10, 0.41, 0),
      new THREE.CylinderGeometry(0.08, 0.07, 0.82, 6).translate(0.10, 0.41, 0),
    ];
    let pTotal = 0;
    const pNonIdx = pedParts.map((g) => {
      const ni = g.index ? g.toNonIndexed() : g;
      pTotal += ni.attributes.position.count;
      return ni;
    });
    const pPos = new Float32Array(pTotal * 3);
    const pNorm = new Float32Array(pTotal * 3);
    let pOff = 0;
    for (const g of pNonIdx) {
      if (!g.attributes.normal) g.computeVertexNormals();
      pPos.set(g.attributes.position.array as Float32Array, pOff * 3);
      pNorm.set(g.attributes.normal.array as Float32Array, pOff * 3);
      pOff += g.attributes.position.count;
      g.dispose();
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('normal', new THREE.BufferAttribute(pNorm, 3));
    const pMat = new THREE.MeshStandardMaterial({ color: '#141c24', roughness: 0.45, metalness: 0.30 });
    const pedInst = new THREE.InstancedMesh(pGeo, pMat, count);
    pedInst.frustumCulled = false;

    // Translucent glistening clear rain umbrella canopy + shaft (7-2.webp foreground detail!)
    const uCanopy = new THREE.ConeGeometry(0.76, 0.28, 12, 1, true).translate(0, 2.02, 0).toNonIndexed();
    const uStem = new THREE.CylinderGeometry(0.015, 0.015, 0.82, 5).translate(0, 1.62, 0).toNonIndexed();
    const uTotal = uCanopy.attributes.position.count + uStem.attributes.position.count;
    const uPos = new Float32Array(uTotal * 3);
    const uNorm = new Float32Array(uTotal * 3);
    uPos.set(uCanopy.attributes.position.array as Float32Array, 0);
    uNorm.set(uCanopy.attributes.normal.array as Float32Array, 0);
    uPos.set(uStem.attributes.position.array as Float32Array, uCanopy.attributes.position.count * 3);
    uNorm.set(uStem.attributes.normal.array as Float32Array, uCanopy.attributes.position.count * 3);
    uCanopy.dispose();
    uStem.dispose();
    const uGeo = new THREE.BufferGeometry();
    uGeo.setAttribute('position', new THREE.BufferAttribute(uPos, 3));
    uGeo.setAttribute('normal', new THREE.BufferAttribute(uNorm, 3));
    const uMat = new THREE.MeshStandardMaterial({
      color: '#a8d6eb',
      emissive: new THREE.Color('#305872'),
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.46,
      roughness: 0.12,
      metalness: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const umbrellaInst = new THREE.InstancedMesh(uGeo, uMat, count);
    umbrellaInst.frustumCulled = false;
    umbrellaInst.renderOrder = 6;
    return { pedInst, umbrellaInst };
  }

  private buildOverpassTraffic(): THREE.InstancedMesh {
    for (let i = 0; i < 14; i++) {
      this.overpassCars.push({
        x: -40 + (i / 14) * 80,
        y: 31.4,
        z0: -36 + (i % 2 === 0 ? -3.0 : 3.0),
        speed: 14 + (i % 4) * 4.5,
        dir: i % 2 === 0 ? 1 : -1,
        onOverpass: true,
      });
    }
    const geo = new THREE.BoxGeometry(3.4, 0.55, 1.55);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.9, 1.9, 0.95) });
    const inst = new THREE.InstancedMesh(geo, mat, this.overpassCars.length);
    const cWarm = new THREE.Color(2.9, 2.1, 1.2);
    const cRed = new THREE.Color(3.6, 0.18, 0.10);
    for (let i = 0; i < this.overpassCars.length; i++) {
      inst.setColorAt(i, this.overpassCars[i].dir > 0 ? cWarm : cRed);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    return inst;
  }

  private buildStallSteam(mat: THREE.ShaderMaterial): THREE.Points {
    const vents: [number, number, number, number][] = [
      [-8.1, 1.3, 14.0, 0.15],
      [8.2, 1.3, -6.0, 0.52],
      [-8.1, 1.3, -28.0, 0.85],
      [8.2, 1.3, -50.0, 0.22],
      [-5.4, 0.3, 4.0, 0.78],
      [5.4, 0.3, -18.0, 0.48],
    ];
    const perVent = 14;
    const total = vents.length * perVent;
    const pos = new Float32Array(total * 3);
    const par = new Float32Array(total * 4);
    let idx = 0;
    for (let v = 0; v < vents.length; v++) {
      const [vx, vy, vz, hue] = vents[v];
      for (let k = 0; k < perVent; k++) {
        pos[idx * 3] = vx;
        pos[idx * 3 + 1] = vy;
        pos[idx * 3 + 2] = vz;
        par[idx * 4] = (k / perVent + hash01(v * 11 + k * 7) * 0.12) % 1.0;
        par[idx * 4 + 1] = 0.14 + hash01(v * 17 + k * 3) * 0.08;
        par[idx * 4 + 2] = 1.6 + hash01(v * 5 + k * 13) * 1.1;
        par[idx * 4 + 3] = hue;
        idx++;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aParams', new THREE.BufferAttribute(par, 4));
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    return pts;
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) this.root.visible = false;
  }

  /** Returns true when camera is close enough to Jianghan Street to redirect planar reflection onto the wet road. */
  public isCameraInsideStreet(camPos: THREE.Vector3): boolean {
    if (!this.active) return false;
    const d = Math.hypot(camPos.x - BASE_X, camPos.z - BASE_Z);
    return d < 280 && camPos.y < BASE_Y + 65;
  }

  public update(elapsed: number, camPos: THREE.Vector3, atmo: AtmosphereSystem, climate: Climate, pixelRatio: number): void {
    const cyberF = climate.uniforms.uCyberpunkFactor.value;
    if (!this.active && cyberF <= 0.002) {
      this.root.visible = false;
      return;
    }
    // Distance cull when flying elsewhere in Wuhan (0 Draw Calls when far from Jianghan Road!)
    const dist = Math.hypot(camPos.x - BASE_X, camPos.z - BASE_Z);
    if (dist > 1450) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    this.streetMirrorMat.uniforms.uTime.value = elapsed;
    this.streetMirrorMat.uniforms.uFogColor.value.copy(atmo.fog.color);
    this.streetMirrorMat.uniforms.uFogDensity.value = atmo.fog.density;

    this.signMat.uniforms.uTime.value = elapsed;
    this.signMat.uniforms.uFogColor.value.copy(atmo.fog.color);
    this.signMat.uniforms.uFogDensity.value = atmo.fog.density;

    this.beamMat.uniforms.uTime.value = elapsed;
    this.steamMat.uniforms.uTime.value = elapsed;
    this.steamMat.uniforms.uPixelRatio.value = pixelRatio;

    // Gentle hovering bob + slow patrol yaw sway on central AV
    this.avGroup.position.y = 11.4 + Math.sin(elapsed * 1.65) * 0.42;
    this.avGroup.rotation.y = 0.22 + Math.sin(elapsed * 0.55) * 0.14;
    this.avGroup.rotation.z = Math.cos(elapsed * 0.85) * 0.04;

    // Strolling pedestrians & glistening translucent umbrellas
    const dummy = this.dummy;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      let z = ((p.z0 + elapsed * p.speed * p.dir + 88) % 176 + 176) % 176 - 88;
      const bob = Math.abs(Math.sin(elapsed * 5.2 + p.phase)) * 0.07;
      dummy.position.set(p.x, bob, z);
      dummy.rotation.set(0, p.dir > 0 ? 0 : Math.PI, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.pedInst.setMatrixAt(i, dummy.matrix);

      if (p.hasUmbrella) {
        dummy.position.set(p.x, bob, z);
        dummy.rotation.set(0.08 * p.dir, 0, Math.sin(elapsed * 1.8 + p.phase) * 0.05);
        dummy.scale.set(1, 1, 1);
      } else {
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      this.umbrellaInst.setMatrixAt(i, dummy.matrix);
    }
    this.pedInst.instanceMatrix.needsUpdate = true;
    this.umbrellaInst.instanceMatrix.needsUpdate = true;

    // Animated traffic gliding across overhead diagonal highway overpass (yaw = 0.26)
    const cosY = Math.cos(0.26);
    const sinY = Math.sin(0.26);
    for (let i = 0; i < this.overpassCars.length; i++) {
      const c = this.overpassCars[i];
      const lx = ((c.x + elapsed * c.speed * c.dir + 44) % 88 + 88) % 88 - 44;
      const lz = c.dir > 0 ? -3.0 : 3.0;
      const wx = lx * cosY + lz * sinY;
      const wz = -36 - lx * sinY + lz * cosY;
      dummy.position.set(wx, c.y, wz);
      dummy.rotation.set(0, 0.26, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.overpassCarInst.setMatrixAt(i, dummy.matrix);
    }
    this.overpassCarInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.tenementTex.map.dispose();
    this.tenementTex.emissiveMap.dispose();
    this.streetMirrorMat.dispose();
    this.staticGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o.material instanceof THREE.Material) o.material.dispose();
      }
    });
    this.signInst.geometry.dispose();
    this.signMat.dispose();
    this.avGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.beamMat.dispose();
    this.pedInst.geometry.dispose();
    (this.pedInst.material as THREE.Material).dispose();
    this.umbrellaInst.geometry.dispose();
    (this.umbrellaInst.material as THREE.Material).dispose();
    this.overpassCarInst.geometry.dispose();
    (this.overpassCarInst.material as THREE.Material).dispose();
    this.steamPoints.geometry.dispose();
    this.steamMat.dispose();
  }
}
