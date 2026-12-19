import * as THREE from 'three';
import { ChunkData, WuhanManifest } from '../types/wuhan';
import { AtmosphereSystem } from './AtmosphereSystem';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Stylized Grassland & Botanical Hedge System inspired by:
 *  - Steve245270533/three-stylized (GPU-instanced curved grass blades, rolling wind waves,
 *    root-to-tip sunlit color gradient, subsurface glow & meadow wildflowers)
 *  - maxliebscher/WeedsJS (clumped multi-biome tuft distribution & structured hedge/border rows)
 *
 * Renders up to 32,000 clumped grass tufts in 1 Draw Call and up to 4,500 sculpted botanical
 * hedges (绿篱) in 1 Draw Call — keeping total city Draw Calls well under budget!
 */

const GRASS_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  uniform vec4 uSeason;
  uniform float uRain;
  uniform float uSnow;
  uniform float uStyleFactor;
  uniform float uIndustrialFactor;
  uniform float uCyberpunkFactor;

  attribute float aBladeH;
  attribute float aBladeSeed;

  varying float vH;
  varying float vSeed;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  void main() {
    vH = aBladeH;
    vSeed = aBladeSeed;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.28, 0.54, 0.24);
    #endif

    // Extract instance world origin for smooth distance LOD fade & macro wind wave
    vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float dist = distance(instOrigin.xz, uCamPos.xz);
    float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);

    // 4-Season grass growth vigor (tender short spring shoots -> tall lush summer grass -> autumn -> winter dormant)
    float seasonHeight = 0.88 * uSeason.x + 1.28 * uSeason.y + 0.86 * uSeason.z + 0.48 * uSeason.w;
    float snowPress = 1.0 - uSnow * 0.34;
    vec3 localPos = position * distFade;
    localPos.y *= seasonHeight * snowPress;

    // Multi-octave rolling wind waves (intensifies in rainstorms, dampens under snow)
    float windSpeed = 1.0 + uRain * 0.65 - uSnow * 0.45;
    float windAmp = (1.0 + uRain * 1.15 - uSnow * 0.55);
    float bend = pow(aBladeH, 1.85) * distFade * windAmp;
    float gustWave = sin(instOrigin.x * 0.032 + instOrigin.z * 0.025 + uTime * 1.75 * windSpeed) * 0.65
                   + sin(instOrigin.x * 0.075 - instOrigin.z * 0.062 + uTime * 2.45 * windSpeed) * 0.35;
    float microFlutter = cos(instOrigin.x * 0.24 + instOrigin.z * 0.19 + uTime * 3.6 * windSpeed + aBladeSeed * 6.2831) * 0.18;
    float sway = (gustWave * 0.42 + microFlutter + uRain * 0.22) * bend;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
    worldPos.x += sway;
    worldPos.z += sway * 0.65;
    worldPos.y -= abs(sway) * 0.18 * bend;

    vWorldPos = worldPos.xyz;
    vec4 mvPos = viewMatrix * worldPos;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GRASS_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform float uHemiIntensity;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;
  uniform vec4 uSeason;
  uniform float uRain;
  uniform float uSnow;
  uniform float uStyleFactor;
  uniform float uIndustrialFactor;
  uniform float uCyberpunkFactor;

  varying float vH;
  varying float vSeed;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  float grassDriftNoise(vec2 p) {
    return 0.5 + 0.25 * sin(dot(p, vec2(0.93, 0.37)) + sin(p.y * 1.36))
               + 0.25 * cos(dot(p, vec2(-0.54, 1.24)) + cos(p.x * 1.63));
  }

  void main() {
    // 4-Season stylized meadow palette: tender chartreuse spring + wildflowers vs deep cool forest-viridian summer!
    vec3 springCol = vColor * vec3(1.18, 1.44, 0.62);
    vec3 summerCol = vColor * vec3(0.42, 0.86, 0.56);
    float mLum = dot(vColor, vec3(0.30, 0.59, 0.11));
    vec3 autumnCol = vec3(0.56, 0.29, 0.065) * (0.65 + mLum * 1.15);
    vec3 winterCol = mix(vColor * vec3(1.10, 0.68, 0.52), vec3(0.24, 0.19, 0.13), 0.68);
    vec3 seasonalCol = springCol * uSeason.x + summerCol * uSeason.y + autumnCol * uSeason.z + winterCol * uSeason.w;

    // Stylized root-to-tip gradient: grounded AO base -> sunlit blade tip
    vec3 rootCol = seasonalCol * 0.46;
    vec3 tipHighlight = vec3(0.66, 0.88, 0.22) * uSeason.x
                      + vec3(0.16, 0.50, 0.26) * uSeason.y
                      + vec3(0.86, 0.50, 0.10) * uSeason.z
                      + vec3(0.34, 0.28, 0.20) * uSeason.w;
    vec3 tipCol = mix(seasonalCol * 1.12, tipHighlight, 0.34);

    // Abundant spring meadow wildflowers (suppressed in Industrial & Cyberpunk)
    float flowerSeason = clamp(uSeason.x, 0.0, 1.0) * (1.0 - uSnow) * (1.0 - uIndustrialFactor) * (1.0 - uCyberpunkFactor);
    float isFlower = step(0.84, vSeed) * smoothstep(0.66, 0.96, vH) * flowerSeason;
    vec3 flowerCol = mix(vec3(0.98, 0.88, 0.48), vec3(0.98, 0.74, 0.86), fract(vSeed * 37.3));
    vec3 baseCol = mix(rootCol, tipCol, smoothstep(0.0, 1.0, vH));
    baseCol = mix(baseCol, flowerCol, isFlower * 0.82);
    if (uStyleFactor > 0.001) {
      vec3 ecoGrass = baseCol * vec3(0.68, 0.80, 0.56);
      baseCol = mix(baseCol, ecoGrass, uStyleFactor * (1.0 - uSeason.z * 0.7));
    }

    // Rain wetting & Snowdrift accumulation (matches SurfaceWeather snow vec3(0.76, 0.85, 0.94)!)
    float patchiness = 0.6 * grassDriftNoise(vWorldPos.xz * 0.24) + 0.4 * grassDriftNoise(vWorldPos.xz * 1.92);
    if (uIndustrialFactor > 0.001) {
      float gL = dot(baseCol, vec3(0.299, 0.587, 0.114));
      vec3 frostGrass = mix(vec3(gL * 0.54) * vec3(0.78, 0.85, 0.92), vec3(0.48, 0.56, 0.65), smoothstep(0.42, 0.92, patchiness * 0.65 + vH * 0.45) * 0.45);
      baseCol = mix(baseCol, frostGrass, uIndustrialFactor * 0.90);
    }
    if (uCyberpunkFactor > 0.001) {
      float cgL = dot(baseCol, vec3(0.299, 0.587, 0.114));
      vec3 cpGrass = vec3(cgL * 0.26) * vec3(0.42, 0.72, 0.76);
      baseCol = mix(baseCol, cpGrass, uCyberpunkFactor * 0.92);
    }
    float effGrassRain = max(uRain, uCyberpunkFactor * 0.72 * (1.0 - uSnow * 0.75));
    baseCol *= mix(1.0, 0.56, effGrassRain);
    float snowCover = uSnow * clamp(0.55 + 0.35 * patchiness + 0.22 * vH, 0.0, 0.96);
    baseCol = mix(baseCol, vec3(0.76, 0.85, 0.94), snowCover);

    // Physically consistent scene lighting: Direct Sun + Overcast/Snow Hemisphere Sky + Wet Rain Sheen!
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float sunWrap = clamp(L.y * 0.78 + 0.26, 0.15, 1.0);
    vec3 sunContrib = uSunColor * (uSunIntensity * 0.24) * sunWrap;
    float hemiLift = mix(0.56, 0.92, uSnow) * (1.0 - 0.18 * uRain);
    vec3 hemiContrib = mix(uHemiGround, uHemiSky, mix(0.45 + 0.45 * vH, 0.78 + 0.22 * vH, uSnow)) * (uHemiIntensity * hemiLift);

    // Warm sunlit subsurface translucency (fades out in overcast rain/snow)
    float sss = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0) * vH * 0.22 * (1.0 - max(uRain, uSnow));
    // Wet grazing sky sheen on rain-slicked blades
    float grazing = pow(1.0 - max(0.0, V.y), 3.0);
    vec3 rainSheen = uHemiSky * (0.09 + 0.16 * grazing) * uRain * vH;

    vec3 col = baseCol * (sunContrib + hemiContrib) + uSunColor * tipCol * sss + rainSheen;

    // Seamless scene exponential fog (matching Cyberpunk height fog)
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    if (uCyberpunkFactor > 0.001) {
      float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
      float densScale = mix(0.56, 1.82, lowAlt);
      float hFog = 1.0 - exp(-pow(uFogDensity * densScale * vFogDepth, 2.0));
      fogFactor = mix(fogFactor, hFog, uCyberpunkFactor);
    }
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Build a lush 4-blade curved, tapered clumped grass tuft (WeedsJS + three-stylized; 12 tris/tuft!). */
function createClumpedGrassTuftGeometry(): THREE.BufferGeometry {
  const blades = 4;
  const segs = 2;
  const pos: number[] = [];
  const bladeH: number[] = [];
  const bladeSeed: number[] = [];
  const idx: number[] = [];

  let vOffset = 0;
  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * Math.PI * 2 + (b % 2) * 0.37;
    const radOff = 0.24 + (b % 2) * 0.16;
    const bx = Math.cos(ang) * radOff;
    const bz = Math.sin(ang) * radOff;
    const dirX = Math.cos(ang + 0.22);
    const dirZ = Math.sin(ang + 0.22);
    const perpX = -dirZ;
    const perpZ = dirX;

    const hMax = 0.88 + ((b * 73) % 10) * 0.045;
    const baseW = 0.34;
    const lean = 0.48 + (b % 2) * 0.16;
    const seedVal = ((b * 0.237 + 0.09) % 1.0);

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = baseW * (1.0 - t * 0.88);
      const curveOut = t * t * lean;
      const cx = bx + dirX * curveOut;
      const cz = bz + dirZ * curveOut;
      const cy = t * hMax - t * t * 0.12;

      if (s < segs) {
        pos.push(cx - perpX * w, cy, cz - perpZ * w);
        pos.push(cx + perpX * w, cy, cz + perpZ * w);
        bladeH.push(t, t);
        bladeSeed.push(seedVal, seedVal);
      } else {
        // Tapered pointed grass blade tip
        pos.push(cx, cy, cz);
        bladeH.push(1.0);
        bladeSeed.push(seedVal);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const r0 = vOffset + s * 2;
      const r1 = r0 + 2;
      idx.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
    }
    const topBase = vOffset + (segs - 1) * 2;
    const tipV = topBase + 2;
    idx.push(topBase, topBase + 1, tipV);
    vOffset += segs * 2 + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(bladeH, 1));
  geo.setAttribute('aBladeSeed', new THREE.Float32BufferAttribute(bladeSeed, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Build a sculpted, leafy multi-lobed trimmed botanical hedge module (unit length=1, width=1, height=1). */
function createLayeredHedgeGeometry(): THREE.BufferGeometry {
  const parts: { g: THREE.BufferGeometry; shade: number }[] = [];

  // Slightly beveled shrub core (narrower at ground for crisp contact shadow)
  const core = new THREE.BoxGeometry(0.86, 0.82, 0.94, 2, 2, 2);
  const cp = core.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const y = cp.getY(i);
    if (y > 0.2) {
      cp.setX(i, cp.getX(i) * 0.92);
      cp.setZ(i, cp.getZ(i) * 0.94);
    }
  }
  core.translate(0, 0.42, 0);
  core.computeVertexNormals();
  parts.push({ g: core, shade: 0.88 });

  // Overlapping leafy foliage puffs sculpting the trimmed privet/boxwood silhouette
  const puffs: [number, number, number, number, number, number][] = [
    [-0.28, 0.72, -0.32, 0.34, 0.26, 0.34],
    [0.26, 0.75, -0.26, 0.32, 0.25, 0.32],
    [-0.24, 0.74, 0.28, 0.35, 0.26, 0.35],
    [0.28, 0.71, 0.30, 0.33, 0.24, 0.33],
    [0.0, 0.82, 0.0, 0.42, 0.26, 0.44],
    [-0.36, 0.46, 0.0, 0.24, 0.28, 0.38],
    [0.36, 0.48, 0.02, 0.24, 0.28, 0.38],
  ];
  puffs.forEach(([x, y, z, sx, sy, sz], i) => {
    const p = new THREE.DodecahedronGeometry(1.0, 0);
    p.scale(sx, sy, sz);
    p.translate(x, y, z);
    parts.push({ g: p, shade: i % 2 === 0 ? 1.06 : 0.96 });
  });

  // Merge parts with baked vertical AO + dappled leaf vertex colors
  let totalV = 0;
  let totalI = 0;
  for (const pt of parts) {
    totalV += pt.g.attributes.position.count;
    totalI += pt.g.index ? pt.g.index.count : pt.g.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  const idx = new Uint32Array(totalI);
  let vOff = 0;
  let iOff = 0;

  for (const pt of parts) {
    const g = pt.g;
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
      const ao = THREE.MathUtils.clamp(0.56 + py * 0.52, 0.52, 1.12) * pt.shade;
      col[(vOff + i) * 3] = 0.26 * ao;
      col[(vOff + i) * 3 + 1] = 0.52 * ao;
      col[(vOff + i) * 3 + 2] = 0.24 * ao;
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

interface GrassRecord {
  x: number;
  y: number;
  z: number;
  sxz: number;
  sy: number;
  rotY: number;
  r: number;
  g: number;
  b: number;
}

interface HedgeRecord {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  len: number;
  rotY: number;
  r: number;
  g: number;
  b: number;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class StylizedFoliageSystem {
  public readonly root = new THREE.Group();
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly grassMat: THREE.ShaderMaterial;
  private readonly hedgeMesh: THREE.InstancedMesh;
  private readonly hedgeMat: THREE.MeshStandardMaterial;
  private readonly hedgeWindUniform = { value: 0 };

  private readonly maxGrass = 16000;
  private readonly maxHedges = 3600;
  private readonly chunkGrassCache = new Map<string, GrassRecord[]>();
  private readonly chunkHedgeCache = new Map<string, HedgeRecord[]>();
  private readonly staticHeroHedges: HedgeRecord[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor(manifest: WuhanManifest, surfaces: SurfaceWeather) {
    this.root.name = 'WuhanStylizedGrassAndHedges';

    // 1) GPU Stylized Grass Meadow InstancedMesh (1 Draw Call!)
    const grassGeo = createClumpedGrassTuftGeometry();
    this.grassMat = new THREE.ShaderMaterial({
      vertexShader: GRASS_VERT,
      fragmentShader: GRASS_FRAG,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uFadeStart: { value: 1050 },
        uFadeEnd: { value: 1680 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5) },
        uSunColor: { value: new THREE.Color('#fff6e6') },
        uSunIntensity: { value: 2.55 },
        uHemiSky: { value: new THREE.Color('#9ec9f5') },
        uHemiGround: { value: new THREE.Color('#4c6352') },
        uHemiIntensity: { value: 1.05 },
        uFogColor: { value: new THREE.Color('#9fc2df') },
        uFogDensity: { value: 0.000112 },
        uNightFactor: { value: 0 },
        ...surfaces.climate.uniforms,
      },
    });
    this.grassMesh = new THREE.InstancedMesh(grassGeo, this.grassMat, this.maxGrass);
    this.grassMesh.setColorAt(0, this.tmpColor.setRGB(0.32, 0.58, 0.28));
    this.grassMesh.count = 0;
    this.grassMesh.visible = false;
    this.grassMesh.frustumCulled = false;
    this.root.add(this.grassMesh);

    // 2) Sculpted Layered Botanical Hedges InstancedMesh (1 Draw Call!)
    const hedgeGeo = createLayeredHedgeGeometry();
    this.hedgeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.02,
    });
    this.hedgeMat.customProgramCacheKey = () => 'stylized_hedge_climate_v1';
    this.hedgeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.hedgeWindUniform;
      Object.assign(shader.uniforms, surfaces.climate.uniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime, uRain, uSnow;
         varying float vHedgeY;
         varying vec3 vHedgeWorldPos;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vHedgeY = clamp(position.y, 0.0, 1.1);
         #ifdef USE_INSTANCING
           vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
           vHedgeWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
           float m = smoothstep(0.3, 1.0, position.y);
           float gust = 1.0 + uRain * 0.9 - uSnow * 0.5;
           transformed.x += sin(uWindTime * (1.9 + uRain) + ip.x * 0.08 + ip.z * 0.06) * 0.03 * gust * m;
         #else
           vHedgeWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         #endif`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
         varying float vHedgeY;
         varying vec3 vHedgeWorldPos;`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 hSeason = vec3(1.16, 1.40, 0.64) * uSeason.x
                      + vec3(0.46, 0.84, 0.60) * uSeason.y
                      + vec3(1.62, 0.88, 0.34) * uSeason.z
                      + vec3(0.68, 0.74, 0.70) * uSeason.w;
         diffuseColor.rgb *= hSeason;
         if (uIndustrialFactor > 0.001) {
           float hgLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           vec3 hgFrost = mix(vec3(hgLum * 0.56) * vec3(0.76, 0.84, 0.92), vec3(0.50, 0.58, 0.67), smoothstep(0.48, 0.92, vHedgeY) * 0.35);
           diffuseColor.rgb = mix(diffuseColor.rgb, hgFrost, uIndustrialFactor * 0.88);
         }
         if (uCyberpunkFactor > 0.001) {
           float hgcLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(hgcLum * 0.25) * vec3(0.42, 0.72, 0.76), uCyberpunkFactor * 0.92);
         }`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `if (uSnow > 0.001) {
           float snP = 0.6 * weatherNoise(vHedgeWorldPos.xz * 0.30) + 0.4 * weatherNoise(vHedgeWorldPos.xz * 1.9);
           float snPillow = uSnow * smoothstep(0.32, 0.82, vHedgeY + (snP - 0.5) * 0.25);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.95), snPillow);
           roughnessFactor = mix(roughnessFactor, 0.92, snPillow);
         }
         #include <lights_physical_fragment>`
      );
    };
    surfaces.apply(this.hedgeMat, 'vegetation');
    this.hedgeMesh = new THREE.InstancedMesh(hedgeGeo, this.hedgeMat, this.maxHedges);
    this.hedgeMesh.setColorAt(0, this.tmpColor.setRGB(1, 1, 1));
    this.hedgeMesh.count = 0;
    this.hedgeMesh.visible = false;
    this.hedgeMesh.castShadow = false;
    this.hedgeMesh.receiveShadow = true;
    this.hedgeMesh.frustumCulled = false;
    this.root.add(this.hedgeMesh);

    // Seed formal manicured ornamental hedges around key Wuhan landmarks & plazas
    this.seedLandmarkHedges(manifest);
  }

  private seedLandmarkHedges(manifest: WuhanManifest): void {
    const pushHedgeRow = (
      ax: number, az: number, bx: number, bz: number, y: number,
      w = 1.6, h = 1.35, segLen = 6.0
    ) => {
      const dx = bx - ax;
      const dz = bz - az;
      const dist = Math.hypot(dx, dz);
      const count = Math.max(1, Math.floor(dist / segLen));
      const yaw = Math.atan2(dx, dz);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const jitter = (hash01(ax + i * 19.3) - 0.5) * 0.14;
        this.staticHeroHedges.push({
          x: ax + dx * t,
          y: y - 0.15,
          z: az + dz * t,
          w,
          h: h + jitter * 0.4,
          len: dist / count + 0.25,
          rotY: yaw,
          r: 0.92 + jitter,
          g: 1.0 + jitter * 0.7,
          b: 0.9,
        });
      }
    };

    for (const hl of manifest.hero_landmarks) {
      if (hl.id === 'yellow_crane_tower') {
        // Formal garden hedges framing the marble terrace perimeter & axial approach!
        const y = hl.ground_y + 0.2;
        pushHedgeRow(hl.x - 32, hl.z - 31, hl.x - 10, hl.z - 31, y, 2.0, 1.5, 5.5);
        pushHedgeRow(hl.x + 10, hl.z - 31, hl.x + 32, hl.z - 31, y, 2.0, 1.5, 5.5);
        pushHedgeRow(hl.x - 32, hl.z + 31, hl.x - 10, hl.z + 31, y, 2.0, 1.5, 5.5);
        pushHedgeRow(hl.x + 10, hl.z + 31, hl.x + 32, hl.z + 31, y, 2.0, 1.5, 5.5);
      } else if (hl.id === 'wuchang_red_building' || hl.id === 'hubei_provincial_museum' || hl.id === 'qintai_grand_theater') {
        const r = hl.id === 'hubei_provincial_museum' ? 68 : 42;
        const y = hl.ground_y + 0.1;
        pushHedgeRow(hl.x - r, hl.z + r * 0.55, hl.x - 12, hl.z + r * 0.55, y, 2.0, 1.4, 7.0);
        pushHedgeRow(hl.x + 12, hl.z + r * 0.55, hl.x + r, hl.z + r * 0.55, y, 2.0, 1.4, 7.0);
      }
    }
  }

  /** Extract clumped grass meadow tufts & street/lakeside hedges for a newly streamed chunk. */
  public registerChunk(key: string, chunk: ChunkData): void {
    if (this.chunkGrassCache.has(key)) return;
    const [x0, z0, x1, z1] = chunk.bounds;
    const n = chunk.grid_n;
    const cw = x1 - x0;
    const cd = z1 - z0;

    const sampleElevWater = (lx: number, lz: number): { y: number; water: number } => {
      const fx = THREE.MathUtils.clamp((lx / cw) * (n - 1), 0, n - 1.001);
      const fz = THREE.MathUtils.clamp((lz / cd) * (n - 1), 0, n - 1.001);
      const c0 = Math.floor(fx), r0 = Math.floor(fz);
      const dc = fx - c0, dr = fz - r0;
      const e00 = chunk.elev[r0 * n + c0];
      const e01 = chunk.elev[r0 * n + c0 + 1];
      const e10 = chunk.elev[(r0 + 1) * n + c0];
      const e11 = chunk.elev[(r0 + 1) * n + c0 + 1];
      const y = e00 * (1 - dr) * (1 - dc) + e01 * (1 - dr) * dc + e10 * dr * (1 - dc) + e11 * dr * dc;
      const w = chunk.wmask[Math.round(fz) * n + Math.round(fx)] || 0;
      return { y, water: w };
    };

    const grassOut: GrassRecord[] = [];
    const hedgeOut: HedgeRecord[] = [];
    const flat = chunk.trees;
    const tCount = Math.floor(flat.length / 7);

    // Collect street/riparian tree anchors to automatically synthesize continuous trimmed hedges (绿篱)
    const hedgeAnchors: { x: number; y: number; z: number; eco: number; seed: number }[] = [];

    for (let i = 0; i < tCount; i++) {
      const idx = i * 7;
      const lx = flat[idx];
      const ly = flat[idx + 1];
      const lz = flat[idx + 2];
      const eco = flat[idx + 5] | 0;
      const seed = flat[idx + 6];

      // WeedsJS Clumped Grass Distribution: tight roadside greenbelts (never spilling onto asphalt!)
      // and sweeping lush meadows across East Lake / Jiangtan riverbanks & hillside parks!
      const tuftsPerAnchor = eco === 1 ? 5 : eco === 2 ? 4 : eco === 3 ? 2 : 3;
      const clusterRad = eco === 1 ? 9.5 : eco === 0 ? 11.0 : eco === 2 ? 7.5 : 3.4;

      for (let k = 0; k < tuftsPerAnchor; k++) {
        const h1 = hash01(seed * 13.7 + i * 3.1 + k * 7.9);
        const h2 = hash01(seed * 29.1 + i * 5.7 + k * 11.3);
        const h3 = hash01(seed * 41.3 + i * 2.3 + k * 17.1);
        const ang = h1 * Math.PI * 2;
        const rad = (eco === 3 ? 0.6 : 1.4) + Math.sqrt(h2) * clusterRad;
        const gx = lx + Math.cos(ang) * rad;
        const gz = lz + Math.sin(ang) * rad;
        if (gx < 2 || gx > cw - 2 || gz < 2 || gz > cd - 2) continue;
        const sample = sampleElevWater(gx, gz);
        if (sample.water > 0) continue;

        // Harmonized Qinglv meadow palette (deep lush emerald turf & Jiangtan wetland reeds)
        let r = 0.24, g = 0.49, b = 0.22;
        if (eco === 1) {
          r = 0.28 + h3 * 0.11; g = 0.52 + h1 * 0.10; b = 0.22 + h2 * 0.05;
        } else if (eco === 0) {
          r = 0.20 + h3 * 0.07; g = 0.43 + h1 * 0.10; b = 0.19 + h2 * 0.05;
        } else if (eco === 2) {
          r = 0.29 + h3 * 0.10; g = 0.54 + h1 * 0.09; b = 0.25 + h2 * 0.06;
        } else {
          r = 0.25 + h3 * 0.08; g = 0.51 + h1 * 0.09; b = 0.22 + h2 * 0.05;
        }

        // Realistic park lawn & riverside reed height (0.65m - 1.35m, never towering over hedges!)
        const sxz = (eco === 1 ? 2.4 : 1.9) + h3 * 1.4;
        const sy = (eco === 1 ? 0.85 : 0.65) + h2 * 0.48;

        grassOut.push({
          x: x0 + gx,
          y: sample.y - 0.15,
          z: z0 + gz,
          sxz,
          sy,
          rotY: h1 * Math.PI * 2,
          r, g, b,
        });
      }

      if (eco === 1 || eco === 3) {
        hedgeAnchors.push({ x: lx, y: ly, z: lz, eco, seed });
      }
    }

    // Connect nearby aligned lakeside causeway & boulevard trees with sculpted green hedges (绿篱)!
    const used = new Uint8Array(hedgeAnchors.length);
    for (let i = 0; i < hedgeAnchors.length && hedgeOut.length < 180; i++) {
      if (used[i]) continue;
      const a = hedgeAnchors[i];
      let bestJ = -1;
      let bestD = 32.0;
      for (let j = i + 1; j < Math.min(hedgeAnchors.length, i + 24); j++) {
        if (used[j]) continue;
        const b = hedgeAnchors[j];
        if (b.eco !== a.eco) continue;
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d >= 10.0 && d < bestD) {
          bestD = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) {
        used[i] = 1;
        used[bestJ] = 1;
        const b = hedgeAnchors[bestJ];
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const sample = sampleElevWater(mx, mz);
        if (sample.water === 0) {
          const yaw = Math.atan2(b.x - a.x, b.z - a.z);
          const jv = (hash01(a.seed * 7.1 + i) - 0.5) * 0.14;
          hedgeOut.push({
            x: x0 + mx,
            y: sample.y - 0.12,
            z: z0 + mz,
            w: a.eco === 1 ? 1.8 : 2.1,
            h: a.eco === 1 ? 1.35 : 1.55,
            len: Math.max(4.5, bestD - 4.2),
            rotY: yaw,
            r: 0.94 + jv,
            g: 1.0 + jv * 0.6,
            b: 0.92,
          });
        }
      }
    }

    this.chunkGrassCache.set(key, grassOut);
    this.chunkHedgeCache.set(key, hedgeOut);
  }

  public unregisterChunk(key: string): void {
    this.chunkGrassCache.delete(key);
    this.chunkHedgeCache.delete(key);
  }

  /** Rebuild the single global Grass InstancedMesh & single global Hedge InstancedMesh for active nearby chunks. */
  public rebuildFromVisibleChunks(activeKeys: string[], focusPos: THREE.Vector3): void {
    // Prioritize closest chunks around camera focus so foreground meadows & hedges are 100% lush!
    let gCount = 0;
    let hCount = 0;

    // 1) Static hero plaza hedges first
    for (const h of this.staticHeroHedges) {
      if (hCount >= this.maxHedges) break;
      if (Math.hypot(h.x - focusPos.x, h.z - focusPos.z) > 2600) continue;
      this.dummy.position.set(h.x, h.y, h.z);
      this.dummy.rotation.set(0, h.rotY, 0);
      this.dummy.scale.set(h.w, h.h, h.len);
      this.dummy.updateMatrix();
      this.hedgeMesh.setMatrixAt(hCount, this.dummy.matrix);
      this.tmpColor.setRGB(h.r, h.g, h.b);
      this.hedgeMesh.setColorAt(hCount, this.tmpColor);
      hCount++;
    }

    // 2) Active LOD0 chunks grass & hedges
    for (const key of activeKeys) {
      const gList = this.chunkGrassCache.get(key);
      if (gList && gCount < this.maxGrass) {
        for (let i = 0; i < gList.length && gCount < this.maxGrass; i++) {
          const g = gList[i];
          this.dummy.position.set(g.x, g.y, g.z);
          this.dummy.rotation.set(0, g.rotY, 0);
          this.dummy.scale.set(g.sxz, g.sy, g.sxz);
          this.dummy.updateMatrix();
          this.grassMesh.setMatrixAt(gCount, this.dummy.matrix);
          this.tmpColor.setRGB(g.r, g.g, g.b);
          this.grassMesh.setColorAt(gCount, this.tmpColor);
          gCount++;
        }
      }

      const hList = this.chunkHedgeCache.get(key);
      if (hList && hCount < this.maxHedges) {
        for (let i = 0; i < hList.length && hCount < this.maxHedges; i++) {
          const h = hList[i];
          this.dummy.position.set(h.x, h.y, h.z);
          this.dummy.rotation.set(0, h.rotY, 0);
          this.dummy.scale.set(h.w, h.h, h.len);
          this.dummy.updateMatrix();
          this.hedgeMesh.setMatrixAt(hCount, this.dummy.matrix);
          this.tmpColor.setRGB(h.r, h.g, h.b);
          this.hedgeMesh.setColorAt(hCount, this.tmpColor);
          hCount++;
        }
      }
    }

    this.grassMesh.count = gCount;
    this.grassMesh.visible = gCount > 0;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;

    this.hedgeMesh.count = hCount;
    this.hedgeMesh.visible = hCount > 0;
    this.hedgeMesh.instanceMatrix.needsUpdate = true;
    if (this.hedgeMesh.instanceColor) this.hedgeMesh.instanceColor.needsUpdate = true;
  }

  public update(elapsed: number, cameraPos: THREE.Vector3, atmo: AtmosphereSystem): void {
    const u = this.grassMat.uniforms;
    const s = atmo.currentState;
    u.uTime.value = elapsed;
    u.uCamPos.value.copy(cameraPos);
    u.uSunDir.value.copy(s.sunDir);
    u.uSunColor.value.copy(s.sunColor);
    u.uSunIntensity.value = s.sunIntensity;
    u.uHemiSky.value.copy(s.hemiSky);
    u.uHemiGround.value.copy(s.hemiGround);
    u.uHemiIntensity.value = s.hemiIntensity;
    u.uFogColor.value.copy(atmo.fog.color);
    u.uFogDensity.value = atmo.fog.density;
    u.uNightFactor.value = s.nightFactor;

    this.hedgeWindUniform.value = elapsed;
  }

  public dispose(): void {
    this.grassMesh.geometry.dispose();
    this.grassMat.dispose();
    this.hedgeMesh.geometry.dispose();
    this.hedgeMat.dispose();
  }
}
