import * as THREE from 'three';
import { ChunkData, WuhanManifest } from '../types/wuhan';
import { AtmosphereSystem } from './AtmosphereSystem';
import { Climate } from './Climate';

/**
 * Cyberpunk 2077 Hologram, Neon Signage, Megastructure Spires & Urban Steam System
 * (~5 Draw Calls total when active, 0 Draw Calls when style !== 'cyberpunk').
 *
 *  1) Procedural 2048x1024 Cyberpunk Neon Billboard & Ad Atlas (16 distinct Chinese/cyber megacorp motifs).
 *  2) Streaming city-wide giant vertical facade screens + projecting neon blade signs (2 InstancedMeshes,
 *     AdditiveBlending ShaderMaterial with Fresnel edge glow, scrolling scanlines, flicker & height fog).
 *  3) Megastructure glowing neon crown spires on tall towers (1 InstancedMesh).
 *  4) Floating 3D Holographic Koi / Giant Hologram Projections cruising around Wuhan Two Rivers CBD (1 InstancedMesh).
 *  5) Rising street-level & vent neon-tinted steam plumes (1 GPU Points mesh, zero Sprites).
 */

export const JIANGHAN_SHOWCASE_CENTER: [number, number] = [-1610, -3650];
export const JIANGHAN_SHOWCASE_RADIUS = 118;

interface SignPlacement {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw: number;
  tileIdx: number;
  phase: number;
  hueBoost: number;
}

interface SpirePlacement {
  x: number;
  y: number;
  z: number;
  h: number;
  r: number;
  colorHex: number;
}

interface SteamVent {
  x: number;
  y: number;
  z: number;
  hue: number;
  scale: number;
}

interface ChunkCyberCache {
  giantScreens: SignPlacement[];
  bladeSigns: SignPlacement[];
  spires: SpirePlacement[];
  vents: SteamVent[];
}

interface FloatingKoi {
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
  scale: number;
  bobAmp: number;
  color: THREE.Color;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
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

/**
 * Shared procedural 2048x1024 Cyberpunk Neon & Hologram Sign Atlas (4 cols x 4 rows = 16 panels).
 * Also exported for CyberpunkJianghanStreet to reuse with zero duplicate texture memory.
 */
export function createCyberpunkNeonAtlas(): THREE.CanvasTexture {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#04080e';
  ctx.fillRect(0, 0, W, H);

  const cols = 4;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;

  const ads: {
    bgA: string;
    bgB: string;
    border: string;
    accent: string;
    title: string;
    sub: string;
    motif: 'portrait' | 'bars' | 'koi' | 'circuit' | 'vertical' | 'ring' | 'matrix' | 'chevron';
  }[] = [
    { bgA: '#041d2e', bgB: '#083a4f', border: '#00f2ff', accent: '#ff2b8c', title: '康陶重工', sub: 'KANG TAO · 2077', motif: 'circuit' },
    { bgA: '#29051a', bgB: '#540a34', border: '#ff268c', accent: '#00f0ff', title: '江城义体', sub: 'NEURAL CYBERWARE', motif: 'portrait' },
    { bgA: '#2b0d04', bgB: '#5c1f08', border: '#ff8a1e', accent: '#ffe14d', title: '荒坂安保', sub: 'ARASAKA TOWER', motif: 'chevron' },
    { bgA: '#05222a', bgB: '#0c4e56', border: '#38ffd6', accent: '#ff48a0', title: '龟蛇网络', sub: 'NETWATCH HUB', motif: 'matrix' },
    { bgA: '#2c0412', bgB: '#5c0824', border: '#ff244e', accent: '#ffba26', title: '夜之江城', sub: 'NIGHT WUHAN', motif: 'vertical' },
    { bgA: '#0c1030', bgB: '#1d1c5a', border: '#54d4ff', accent: '#ff34a8', title: '汉口超梦', sub: 'BRAIN DANCE 99%', motif: 'ring' },
    { bgA: '#261404', bgB: '#4f2c08', border: '#ffc82b', accent: '#00eeff', title: '楚天能源', sub: 'CHOOH2 FUEL', motif: 'bars' },
    { bgA: '#041f29', bgB: '#0a3e4d', border: '#00e6ff', accent: '#ff7024', title: '东湖生物', sub: 'BIOTECHNICA', motif: 'koi' },
    { bgA: '#240524', bgB: '#4b0a48', border: '#ff3ce0', accent: '#48f8ff', title: '光谷神经', sub: 'OPTICS NEURO', motif: 'circuit' },
    { bgA: '#280707', bgB: '#540e12', border: '#ff3838', accent: '#ffda48', title: '热干面馆', sub: '24H SYNTH NOODLE', motif: 'vertical' },
    { bgA: '#061c2e', bgB: '#0f3856', border: '#3ad8ff', accent: '#ff2c7a', title: '长江货运', sub: 'ORBITAL AIR AV', motif: 'chevron' },
    { bgA: '#1d082b', bgB: '#3b1256', border: '#c454ff', accent: '#28ffe8', title: '武昌诊所', sub: 'RIPPERDOC 24/7', motif: 'portrait' },
    { bgA: '#05241b', bgB: '#0c4e38', border: '#24ff9c', accent: '#ffcf2b', title: '创伤小组', sub: 'TRAUMA TEAM', motif: 'bars' },
    { bgA: '#2a0918', bgB: '#581430', border: '#ff3076', accent: '#ffbb30', title: '江汉夜市', sub: 'KABUKI MARKET', motif: 'koi' },
    { bgA: '#0a1426', bgB: '#162c52', border: '#00d8ff', accent: '#ff5224', title: '两江数据', sub: 'DATA FORTRESS', motif: 'matrix' },
    { bgA: '#261905', bgB: '#4c340b', border: '#ffe038', accent: '#ff2878', title: '晴川酒廊', sub: 'AFTERLIFE CLUB', motif: 'ring' },
  ];

  ads.forEach((ad, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cw;
    const y = row * ch;
    const pad = 10;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, cw - 4, ch - 4);
    ctx.clip();

    const grad = ctx.createLinearGradient(x, y, x + cw, y + ch);
    grad.addColorStop(0, ad.bgA);
    grad.addColorStop(0.55, ad.bgB);
    grad.addColorStop(1, ad.bgA);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, cw, ch);

    // Subtle graphic motif behind typography
    ctx.globalAlpha = 0.34;
    ctx.strokeStyle = ad.accent;
    ctx.fillStyle = ad.accent;
    if (ad.motif === 'portrait') {
      ctx.beginPath();
      ctx.arc(x + cw * 0.74, y + ch * 0.44, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ad.border;
      ctx.fillRect(x + cw * 0.62, y + ch * 0.38, 120, 14);
      ctx.beginPath();
      ctx.ellipse(x + cw * 0.74, y + ch * 0.92, 95, 62, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    } else if (ad.motif === 'ring') {
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(x + cw * 0.75, y + ch * 0.5, 72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = ad.border;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x + cw * 0.75, y + ch * 0.5, 48, 0.4, Math.PI * 1.7);
      ctx.stroke();
    } else if (ad.motif === 'koi') {
      ctx.beginPath();
      ctx.ellipse(x + cw * 0.72, y + ch * 0.52, 92, 34, -0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + cw * 0.88, y + ch * 0.45);
      ctx.lineTo(x + cw * 0.96, y + ch * 0.22);
      ctx.lineTo(x + cw * 0.96, y + ch * 0.72);
      ctx.closePath();
      ctx.fill();
    } else if (ad.motif === 'chevron') {
      ctx.lineWidth = 10;
      for (let k = 0; k < 4; k++) {
        const cx0 = x + cw * 0.58 + k * 42;
        ctx.beginPath();
        ctx.moveTo(cx0, y + 32);
        ctx.lineTo(cx0 + 26, y + ch * 0.5);
        ctx.lineTo(cx0, y + ch - 32);
        ctx.stroke();
      }
    } else if (ad.motif === 'bars') {
      for (let b = 0; b < 12; b++) {
        const bh = 35 + ((b * 43 + i * 19) % 130);
        ctx.fillRect(x + cw * 0.54 + b * 17, y + ch - 26 - bh, 11, bh);
      }
    } else if (ad.motif === 'matrix') {
      ctx.font = 'bold 18px monospace';
      for (let gx = 0; gx < 6; gx++) {
        for (let gy = 0; gy < 7; gy++) {
          ctx.fillText(((gx * 7 + gy * 13 + i) % 16).toString(16).toUpperCase(), x + cw * 0.62 + gx * 28, y + 40 + gy * 28);
        }
      }
    } else {
      ctx.lineWidth = 4;
      for (let s = 0; s < 5; s++) {
        ctx.beginPath();
        ctx.moveTo(x + 24, y + 36 + s * 44);
        ctx.lineTo(x + cw - 24, y + 36 + s * 44);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1.0;

    // Glowing neon border frame + corner brackets
    ctx.strokeStyle = ad.border;
    ctx.lineWidth = 7;
    ctx.strokeRect(x + pad, y + pad, cw - pad * 2, ch - pad * 2);

    ctx.fillStyle = ad.accent;
    ctx.fillRect(x + pad, y + pad, 64, 10);
    ctx.fillRect(x + cw - pad - 64, y + ch - pad - 10, 64, 10);

    // Bold high-contrast typography
    ctx.shadowColor = ad.border;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 78px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(ad.title, x + 32, y + ch * 0.44);

    ctx.shadowColor = ad.accent;
    ctx.shadowBlur = 12;
    ctx.fillStyle = ad.border;
    ctx.font = '700 28px monospace';
    ctx.fillText(ad.sub, x + 34, y + ch * 0.74);

    // Barcode detail strip
    ctx.shadowBlur = 0;
    ctx.fillStyle = ad.accent;
    for (let k = 0; k < 18; k++) {
      const bw = k % 3 === 0 ? 5 : 2;
      ctx.fillRect(x + 34 + k * 9, y + ch - 38, bw, 14);
    }

    // Crisp horizontal scanlines baked into atlas
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let sy = y; sy < y + ch; sy += 6) {
      ctx.fillRect(x, sy, cw, 2);
    }
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

const HOLO_SIGN_VERT = /* glsl */ `
  attribute vec4 aAtlasRect; // u0, v0, du, dv
  attribute vec2 aPhase;     // x: flicker phase, y: brightness multiplier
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

const HOLO_SIGN_FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vUv;
  varying vec2 vLocalUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vFogDepth;
  varying vec2 vPhase;

  void main() {
    if (uOpacity <= 0.005) discard;
    vec4 tex = texture2D(uAtlas, vUv);

    // Fresnel hologram edge highlight
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vWorldNormal), V));
    float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.1);

    // Vertical scrolling scanlines + subtle electrical flicker
    float scan = 0.84 + 0.16 * sin(vLocalUv.y * 85.0 - uTime * 7.5 + vPhase.x * 12.0);
    float sweep = smoothstep(0.92, 1.0, sin(vLocalUv.y * 6.283 - uTime * 1.4 + vPhase.x * 9.0)) * 0.45;
    float flickBase = sin(uTime * 23.0 + vPhase.x * 41.0) * sin(uTime * 7.3 + vPhase.x * 17.0);
    float flicker = mix(1.0, step(-0.78, flickBase) * 0.72 + 0.28, step(0.72, fract(vPhase.x * 13.7)));

    // Crisp luminous outer border frame
    vec2 edgeD = min(vLocalUv, 1.0 - vLocalUv);
    float rim = 1.0 - smoothstep(0.0, 0.04, min(edgeD.x, edgeD.y));

    vec3 col = tex.rgb * (1.55 + sweep + fresnel * 0.85 + rim * 0.7) * scan * flicker * vPhase.y;

    // Height-attenuated fog matching SurfaceWeather
    float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
    float densScale = mix(0.56, 1.82, lowAlt);
    float fogFactor = 1.0 - exp(-pow(uFogDensity * densScale * vFogDepth, 2.0));
    float distFade = 1.0 - smoothstep(3200.0, 6200.0, vFogDepth);
    col *= (1.0 - clamp(fogFactor, 0.0, 0.92)) * distFade;

    float alpha = clamp((0.76 + fresnel * 0.24) * uOpacity * distFade, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

const KOI_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vInstCol;
  varying float vFogDepth;

  void main() {
    vUv = uv;
    vec3 p = position;
    // Graceful sinusoidal holographic koi swimming wave along body axis (z)
    float swimPhase = uTime * 3.4;
    #ifdef USE_INSTANCING
      swimPhase += instanceMatrix[3].x * 0.03 + instanceMatrix[3].z * 0.03;
      vInstCol = instanceColor;
    #else
      vInstCol = vec3(0.0, 0.92, 1.0);
    #endif
    float bodyFlex = smoothstep(-0.2, 0.8, -p.z);
    p.x += sin(swimPhase + p.z * 3.2) * 0.22 * (0.35 + bodyFlex);

    #ifdef USE_INSTANCING
      mat4 wm = modelMatrix * instanceMatrix;
    #else
      mat4 wm = modelMatrix;
    #endif
    vec4 wp = wm * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(wm) * normal);
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const KOI_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFogDensity;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vInstCol;
  varying float vFogDepth;

  void main() {
    if (uOpacity <= 0.005) discard;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vWorldNormal), V));
    float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.6);
    float scan = 0.72 + 0.28 * sin(vWorldPos.y * 2.4 - uTime * 6.5);
    float scaleGrid = 0.82 + 0.18 * sin(vUv.x * 42.0) * cos(vUv.y * 28.0);
    vec3 col = vInstCol * (1.25 + fresnel * 2.4) * scan * scaleGrid;

    float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
    float fogFactor = 1.0 - exp(-pow(uFogDensity * mix(0.56, 1.82, lowAlt) * vFogDepth, 2.0));
    float distFade = 1.0 - smoothstep(2600.0, 5600.0, vFogDepth);
    col *= (1.0 - clamp(fogFactor, 0.0, 0.88)) * distFade;

    float alpha = clamp((0.36 + fresnel * 0.64) * uOpacity * distFade, 0.0, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

const CYBER_STEAM_VERT = /* glsl */ `
  attribute vec4 aParams; // x: seed, y: speed, z: scale, w: neon hue index
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  varying float vAge;
  varying float vSeed;
  varying float vHue;
  varying float vFogDepth;
  varying float vWorldY;
  varying float vAlpha;

  void main() {
    float age = fract(uTime * aParams.y + aParams.x);
    vAge = age;
    vSeed = aParams.x;
    vHue = aParams.w;

    float swirl = sin(uTime * 1.15 + aParams.x * 39.0 + age * 4.5) * (0.8 + age * 2.2);
    vec3 drift = vec3(
      age * 6.5 + swirl,
      age * (16.0 + aParams.z * 0.85),
      age * 2.4 + cos(uTime * 0.9 + aParams.x * 27.0) * (0.7 + age * 1.8)
    );
    vec3 wp = position + drift;
    vWorldY = wp.y;
    vec4 mvPos = modelViewMatrix * vec4(wp, 1.0);
    float dist = max(-mvPos.z, 1.0);
    vFogDepth = dist;

    float fadeIn = smoothstep(0.0, 0.16, age);
    float fadeOut = 1.0 - smoothstep(0.42, 1.0, age);
    float distFade = (1.0 - smoothstep(1800.0, 4400.0, dist)) * smoothstep(4.0, 16.0, dist);
    vAlpha = fadeIn * fadeOut * distFade * uOpacity * 0.44;

    float worldRad = aParams.z * (0.95 + age * 3.8);
    gl_PointSize = clamp((worldRad * 340.0) / dist, 2.0, 96.0) * uPixelRatio;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CYBER_STEAM_FRAG = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying float vAge;
  varying float vSeed;
  varying float vHue;
  varying float vFogDepth;
  varying float vWorldY;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float puff = pow(max(0.0, 1.0 - r), 1.9);
    float billow = 0.76 + 0.24 * sin(p.x * 11.0 + vSeed * 21.0) * cos(p.y * 11.0 - vAge * 4.0);
    float alpha = puff * billow * vAlpha;
    if (alpha <= 0.002) discard;

    // Subtle neon scatter inside urban rain steam (cyan / magenta / amber street glow)
    vec3 baseMist = vec3(0.26, 0.36, 0.44);
    vec3 tint = vHue < 0.34 ? vec3(0.18, 0.62, 0.78) : vHue < 0.67 ? vec3(0.72, 0.20, 0.50) : vec3(0.76, 0.48, 0.22);
    vec3 steamCol = mix(baseMist, tint, (1.0 - vAge * 0.65) * 0.52);

    float lowAlt = exp(-max(0.0, vWorldY - 16.0) / 72.0);
    float fogFactor = 1.0 - exp(-pow(uFogDensity * mix(0.56, 1.82, lowAlt) * vFogDepth, 2.0));
    steamCol = mix(steamCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(steamCol, alpha);
  }
`;

/** Stylized 3D holographic Koi fish geometry oriented along +Z forward. */
function createHolographicKoiGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Tapered main body
  const body = new THREE.SphereGeometry(0.42, 12, 8);
  body.scale(0.65, 0.85, 2.4);
  parts.push(body);
  // Flowing forked tail fin
  const tailGeo = new THREE.BufferGeometry();
  const tailPos = new Float32Array([
    0, 0.14, -0.88,   0, 0.78, -2.05,   0, 0.0, -1.55,
    0, 0.0, -1.55,    0, -0.76, -2.05,  0, -0.14, -0.88,
    0, 0.14, -0.88,   0, 0.0, -1.55,    0, -0.14, -0.88,
  ]);
  tailGeo.setAttribute('position', new THREE.BufferAttribute(tailPos, 3));
  tailGeo.computeVertexNormals();
  tailGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(18).fill(0.5), 2));
  parts.push(tailGeo);
  // Swept pectoral fins + dorsal fin
  const finGeo = new THREE.BufferGeometry();
  const finPos = new Float32Array([
    // Left pectoral
    -0.22, -0.05, 0.35,  -1.15, -0.25, -0.35,  -0.22, -0.12, -0.28,
    // Right pectoral
    0.22, -0.05, 0.35,   0.22, -0.12, -0.28,   1.15, -0.25, -0.35,
    // Dorsal crest
    0, 0.32, 0.38,       0, 0.84, -0.35,       0, 0.24, -0.68,
  ]);
  finGeo.setAttribute('position', new THREE.BufferAttribute(finPos, 3));
  finGeo.computeVertexNormals();
  finGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(18).fill(0.5), 2));
  parts.push(finGeo);

  // Merge non-indexed
  let totalV = 0;
  const nonIdx = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    totalV += ni.attributes.position.count;
    return ni;
  });
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const uv = new Float32Array(totalV * 2);
  let vOff = 0;
  for (const g of nonIdx) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, vOff * 3);
    norm.set(g.attributes.normal.array as Float32Array, vOff * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, vOff * 2);
    vOff += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

export class CyberpunkHoloSystem {
  public readonly root = new THREE.Group();
  public readonly neonAtlas: THREE.CanvasTexture;

  private readonly giantInst: THREE.InstancedMesh;
  private readonly giantRects: THREE.InstancedBufferAttribute;
  private readonly giantPhases: THREE.InstancedBufferAttribute;
  private readonly maxGiant = 1400;

  private readonly bladeInst: THREE.InstancedMesh;
  private readonly bladeRects: THREE.InstancedBufferAttribute;
  private readonly bladePhases: THREE.InstancedBufferAttribute;
  private readonly maxBlade = 3600;

  private readonly signMat: THREE.ShaderMaterial;

  private readonly spireInst: THREE.InstancedMesh;
  private readonly spireMat: THREE.MeshBasicMaterial;
  private readonly maxSpires = 520;

  private readonly koiInst: THREE.InstancedMesh;
  private readonly koiMat: THREE.ShaderMaterial;
  private readonly kois: FloatingKoi[] = [];

  private readonly steamPoints: THREE.Points;
  private readonly steamMat: THREE.ShaderMaterial;
  private readonly puffsPerVent = 9;
  private readonly maxVents = 280;

  private readonly chunkCache = new Map<string, ChunkCyberCache>();
  private readonly staticGiant: SignPlacement[] = [];
  private readonly staticVents: SteamVent[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();
  private active = false;

  constructor(manifest: WuhanManifest) {
    this.root.name = 'CyberpunkHoloSystem';
    this.root.visible = false;

    this.neonAtlas = createCyberpunkNeonAtlas();
    this.seedHeroCyberLandmarks(manifest);

    // 1) Shared Holographic Sign ShaderMaterial (Fresnel + Scanlines + Flicker + Additive HDR)
    this.signMat = new THREE.ShaderMaterial({
      vertexShader: HOLO_SIGN_VERT,
      fragmentShader: HOLO_SIGN_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uAtlas: { value: this.neonAtlas },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uFogColor: { value: new THREE.Color('#111a24') },
        uFogDensity: { value: 0.000255 },
      },
    });

    // Giant facade billboard InstancedMesh (1 Draw Call)
    const giantGeo = new THREE.PlaneGeometry(1, 1);
    this.giantRects = new THREE.InstancedBufferAttribute(new Float32Array(this.maxGiant * 4), 4);
    this.giantPhases = new THREE.InstancedBufferAttribute(new Float32Array(this.maxGiant * 2), 2);
    giantGeo.setAttribute('aAtlasRect', this.giantRects);
    giantGeo.setAttribute('aPhase', this.giantPhases);
    this.giantInst = new THREE.InstancedMesh(giantGeo, this.signMat, this.maxGiant);
    this.giantInst.count = 0;
    this.giantInst.frustumCulled = false;
    this.giantInst.renderOrder = 6;
    this.root.add(this.giantInst);

    // Projecting neon blade sign InstancedMesh (1 Draw Call)
    const bladeGeo = new THREE.PlaneGeometry(1, 1);
    this.bladeRects = new THREE.InstancedBufferAttribute(new Float32Array(this.maxBlade * 4), 4);
    this.bladePhases = new THREE.InstancedBufferAttribute(new Float32Array(this.maxBlade * 2), 2);
    bladeGeo.setAttribute('aAtlasRect', this.bladeRects);
    bladeGeo.setAttribute('aPhase', this.bladePhases);
    this.bladeInst = new THREE.InstancedMesh(bladeGeo, this.signMat, this.maxBlade);
    this.bladeInst.count = 0;
    this.bladeInst.frustumCulled = false;
    this.bladeInst.renderOrder = 6;
    this.root.add(this.bladeInst);

    // 2) Megastructure HDR Neon Roof Spires (1 Draw Call)
    const spireGeo = new THREE.CylinderGeometry(0.18, 0.72, 1.0, 6);
    spireGeo.translate(0, 0.5, 0);
    this.spireMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.4, 2.4) });
    this.spireInst = new THREE.InstancedMesh(spireGeo, this.spireMat, this.maxSpires);
    this.spireInst.count = 0;
    this.spireInst.frustumCulled = false;
    this.root.add(this.spireInst);

    // 3) Floating 3D Holographic Koi around Two Rivers CBD & Greenland Center (1 Draw Call)
    this.seedFloatingKoi(manifest);
    this.koiMat = new THREE.ShaderMaterial({
      vertexShader: KOI_VERT,
      fragmentShader: KOI_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uFogDensity: { value: 0.000255 },
      },
    });
    this.koiInst = new THREE.InstancedMesh(createHolographicKoiGeometry(), this.koiMat, Math.max(1, this.kois.length));
    this.koiInst.count = this.kois.length;
    this.koiInst.frustumCulled = false;
    this.koiInst.renderOrder = 7;
    for (let i = 0; i < this.kois.length; i++) {
      this.koiInst.setColorAt(i, this.kois[i].color);
    }
    if (this.koiInst.instanceColor) this.koiInst.instanceColor.needsUpdate = true;
    this.root.add(this.koiInst);

    // 4) Rising Urban Street-Alley & Vent Steam Plumes (1 Draw Call GPU Points)
    const maxSteam = this.maxVents * this.puffsPerVent;
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxSteam * 3), 3));
    sGeo.setAttribute('aParams', new THREE.BufferAttribute(new Float32Array(maxSteam * 4), 4));
    sGeo.setDrawRange(0, 0);
    this.steamMat = new THREE.ShaderMaterial({
      vertexShader: CYBER_STEAM_VERT,
      fragmentShader: CYBER_STEAM_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uOpacity: { value: 0 },
        uFogColor: { value: new THREE.Color('#111a24') },
        uFogDensity: { value: 0.000255 },
      },
    });
    this.steamPoints = new THREE.Points(sGeo, this.steamMat);
    this.steamPoints.frustumCulled = false;
    this.steamPoints.renderOrder = 5;
    this.root.add(this.steamPoints);
  }

  private seedHeroCyberLandmarks(manifest: WuhanManifest): void {
    // Wrap Wuhan Greenland Center & core CBD skyline with iconic giant Cyberpunk holographic mega-screens (like 7-1.webp!)
    for (const h of manifest.hero_landmarks) {
      if (h.category === 'hero_bridge') continue;
      if (h.id === 'wuhan_greenland_center') {
        const tiers = [
          { y: 120, w: 46, h: 98, r: 42 },
          { y: 235, w: 38, h: 112, r: 35 },
          { y: 355, w: 28, h: 95, r: 26 },
        ];
        tiers.forEach((tr, tIdx) => {
          for (let s = 0; s < 3; s++) {
            const ang = (s / 3) * Math.PI * 2 + tIdx * 0.55;
            this.staticGiant.push({
              x: h.x + Math.cos(ang) * tr.r,
              y: h.ground_y + tr.y,
              z: h.z + Math.sin(ang) * tr.r,
              w: tr.w,
              h: tr.h,
              yaw: Math.atan2(Math.cos(ang), Math.sin(ang)),
              tileIdx: (tIdx * 3 + s) % 16,
              phase: (tIdx * 3 + s) * 0.27,
              hueBoost: 1.55,
            });
          }
        });
        // Ground vents around Greenland megastructure base
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          this.staticVents.push({
            x: h.x + Math.cos(ang) * 78,
            y: h.ground_y + 2,
            z: h.z + Math.sin(ang) * 78,
            hue: (k % 3) / 3,
            scale: 9.5,
          });
        }
      } else if (h.id === 'guishan_tv_tower') {
        // Giant mid-tower floating holographic ad ring panels
        for (let s = 0; s < 4; s++) {
          const ang = (s / 4) * Math.PI * 2 + 0.35;
          this.staticGiant.push({
            x: h.x + Math.cos(ang) * 28,
            y: h.ground_y + 135,
            z: h.z + Math.sin(ang) * 28,
            w: 32,
            h: 58,
            yaw: Math.atan2(Math.cos(ang), Math.sin(ang)),
            tileIdx: (s * 4 + 1) % 16,
            phase: s * 0.41,
            hueBoost: 1.5,
          });
        }
      } else if (h.id === 'yellow_crane_tower' || h.id === 'jianghan_customs' || h.id === 'optics_valley_galaxy') {
        const isYct = h.id === 'yellow_crane_tower';
        const rad = isYct ? 44 : 26;
        const baseH = isYct ? 24 : 26;
        for (let s = 0; s < 2; s++) {
          const ang = s * Math.PI + (isYct ? 1.52 : 0.5);
          this.staticGiant.push({
            x: h.x + Math.cos(ang) * rad,
            y: h.ground_y + baseH,
            z: h.z + Math.sin(ang) * rad,
            w: isYct ? 16 : 20,
            h: isYct ? 26 : 32,
            yaw: Math.atan2(Math.cos(ang), Math.sin(ang)),
            tileIdx: (s * 5 + 4) % 16,
            phase: s * 0.63,
            hueBoost: 1.22,
          });
        }
        this.staticVents.push({ x: h.x + 22, y: h.ground_y + 2, z: h.z - 18, hue: 0.15, scale: 8.0 });
      }
    }

    // Extra waterfront urban steam vents along Two Rivers panoramic corridor
    const extraVents: [number, number, number][] = [
      [-820, 24, -3120], [-650, 25, -3450], [-1180, 26, -2450], [-1420, 25, -1850],
      [1420, 24, -3720], [1560, 24, -4180], [1220, 24, -3150], [-450, 25, -2150],
      [-1560, 28, -3280], [-940, 26, -3820], [920, 24, -2760], [-1780, 24, -1250],
    ];
    extraVents.forEach(([vx, vy, vz], idx) => {
      this.staticVents.push({ x: vx, y: vy, z: vz, hue: (idx % 3) * 0.35, scale: 7.5 + (idx % 3) * 2.5 });
    });
  }

  private seedFloatingKoi(manifest: WuhanManifest): void {
    const gl = manifest.hero_landmarks.find((h) => h.id === 'wuhan_greenland_center');
    const jh = manifest.hero_landmarks.find((h) => h.id === 'jianghan_customs');
    const yct = manifest.hero_landmarks.find((h) => h.id === 'yellow_crane_tower');

    const clusters: { x: number; y: number; z: number; count: number; rad: number; scale: number }[] = [
      // Hero cluster swimming between Greenland Center megastructures & riverfront (7-1.webp signature!)
      { x: gl ? gl.x - 160 : 1510, y: 185, z: gl ? gl.z + 180 : -3790, count: 6, rad: 195, scale: 26 },
      { x: gl ? gl.x - 360 : 1310, y: 135, z: gl ? gl.z - 120 : -4090, count: 4, rad: 155, scale: 20 },
      // Hankou Riverfront / Jianghan Customs holographic fish school
      { x: jh ? jh.x + 120 : -645, y: 128, z: jh ? jh.z - 140 : -3310, count: 5, rad: 165, scale: 19 },
      // Two Rivers Confluence mid-air holo koi
      { x: -1280, y: 145, z: -1380, count: 4, rad: 210, scale: 22 },
      // Yellow Crane Tower / Snake Hill night megastructure airspace
      { x: yct ? yct.x - 120 : -400, y: 155, z: yct ? yct.z - 90 : 230, count: 3, rad: 130, scale: 17 },
    ];

    const palette = [
      new THREE.Color(0.05, 0.95, 1.35), // Electric Cyan
      new THREE.Color(1.45, 0.42, 0.08), // Holographic Koi Gold-Orange
      new THREE.Color(1.35, 0.14, 0.68), // Neon Magenta
      new THREE.Color(0.22, 1.25, 0.95), // Mint Aqua
    ];

    let idx = 0;
    for (const c of clusters) {
      for (let k = 0; k < c.count; k++) {
        this.kois.push({
          centerX: c.x + (hash01(idx * 7.1) - 0.5) * 90,
          centerY: c.y + (hash01(idx * 11.3) - 0.5) * 75,
          centerZ: c.z + (hash01(idx * 17.7) - 0.5) * 90,
          radius: c.rad * (0.65 + hash01(idx * 5.9) * 0.6),
          speed: (0.09 + hash01(idx * 13.3) * 0.09) * (k % 2 === 0 ? 1 : -1),
          phase: (k / c.count) * Math.PI * 2 + hash01(idx * 3.7),
          scale: c.scale * (0.72 + hash01(idx * 23.1) * 0.55),
          bobAmp: 8 + hash01(idx * 19.1) * 12,
          color: palette[idx % palette.length].clone(),
        });
        idx++;
      }
    }
  }

  public registerChunk(key: string, chunk: ChunkData): void {
    if (this.chunkCache.has(key)) return;
    const [x0, z0] = chunk.bounds;
    const [jhX, jhZ] = JIANGHAN_SHOWCASE_CENTER;
    const jhR2 = (JIANGHAN_SHOWCASE_RADIUS + 8) ** 2;

    const giantScreens: SignPlacement[] = [];
    const bladeSigns: SignPlacement[] = [];
    const spires: SpirePlacement[] = [];
    const vents: SteamVent[] = [];

    const spireColors = [0x00eeff, 0xff2488, 0xff9224, 0x38ffd6];

    for (let bi = 0; bi < chunk.buildings.length; bi++) {
      const [cxRel, czRel, baseY, , height, , matIdx, , colorSeed, litSeed, flatRing] = chunk.buildings[bi];
      if (flatRing.length < 6 || height < 10) continue;

      const wxC = x0 + cxRel;
      const wzC = z0 + czRel;
      // Skip buildings inside Jianghan Road Hero Street Showcase footprint
      const dxJ = wxC - jhX;
      const dzJ = wzC - jhZ;
      if (dxJ * dxJ + dzJ * dzJ < jhR2) continue;

      const seed = (colorSeed * 31 + litSeed * 17 + bi * 13) * 0.0137;
      const pts = ensureCCW(flatRing);
      const n = pts.length;

      // 1) Megastructure neon crown spire on tall towers
      if (height >= 58 && hash01(seed + 1.9) < 0.58) {
        spires.push({
          x: wxC,
          y: baseY + height,
          z: wzC,
          h: 16 + Math.min(48, height * 0.24) * (0.65 + hash01(seed + 3.1) * 0.7),
          r: 0.75 + Math.min(1.6, height * 0.008),
          colorHex: spireColors[(bi + matIdx) % spireColors.length],
        });
      }

      // 2) Street-level steam vents near building alleys
      if (bi % 11 === 0 && vents.length < 18) {
        const [px, pz] = pts[0];
        vents.push({
          x: x0 + px,
          y: baseY + 1.0,
          z: z0 + pz,
          hue: hash01(seed + 9.4),
          scale: 4.5 + hash01(seed + 4.2) * 3.8,
        });
      }

      // 3) Facade giant holographic billboards & projecting vertical neon blade signs
      let giantAdded = 0;
      let bladeAdded = 0;
      for (let i = 0; i < n; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % n];
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 8.5) continue;

        const nx = -dz / segLen;
        const nz = dx / segLen;
        const wallYaw = Math.atan2(nx, nz);
        const mx = x0 + (ax + bx) * 0.5;
        const mz = z0 + (az + bz) * 0.5;
        const edgeSeed = seed + i * 2.71;

        // Giant vertical facade billboard on mid-to-tall towers (like 7-1.webp!)
        if (height >= 34 && segLen >= 13 && giantAdded < 2 && hash01(edgeSeed + 5.1) < (height > 75 ? 0.52 : 0.26)) {
          const sw = Math.min(segLen * 0.72, 26);
          const sh = Math.min(height * 0.52, 54);
          giantScreens.push({
            x: mx + nx * 0.72,
            y: baseY + height * (0.50 + hash01(edgeSeed + 2.3) * 0.16),
            z: mz + nz * 0.72,
            w: sw,
            h: sh,
            yaw: wallYaw,
            tileIdx: Math.floor(hash01(edgeSeed + 7.9) * 16) % 16,
            phase: hash01(edgeSeed + 11.3),
            hueBoost: 1.35,
          });
          giantAdded++;
        }

        // Projecting perpendicular neon blade signs along street & lower/mid stories
        if (bladeAdded < 3 && hash01(edgeSeed + 8.7) < 0.34) {
          const frac = 0.25 + hash01(edgeSeed + 14.1) * 0.5;
          const bxW = x0 + ax + dx * frac;
          const bzW = z0 + az + dz * frac;
          const projDist = 2.4 + hash01(edgeSeed + 6.3) * 1.4;
          const isVertical = hash01(edgeSeed + 19.3) < 0.65;
          const bw = isVertical ? 2.4 + hash01(edgeSeed + 1.1) * 1.6 : 5.2 + hash01(edgeSeed + 1.1) * 3.8;
          const bh = isVertical ? 7.5 + hash01(edgeSeed + 3.9) * 9.5 : 2.6 + hash01(edgeSeed + 3.9) * 1.8;
          const sy = baseY + Math.min(height - bh * 0.55, 7.5 + hash01(edgeSeed + 15.7) * Math.max(4, height * 0.52));
          if (sy > baseY + 3.5) {
            bladeSigns.push({
              x: bxW + nx * projDist,
              y: sy,
              z: bzW + nz * projDist,
              w: bw,
              h: bh,
              // Perpendicular to facade wall so signs jut out into the canyon street!
              yaw: wallYaw + Math.PI * 0.5,
              tileIdx: Math.floor(hash01(edgeSeed + 17.1) * 16) % 16,
              phase: hash01(edgeSeed + 22.9),
              hueBoost: 1.45,
            });
            bladeAdded++;
          }
        }
      }
    }

    this.chunkCache.set(key, { giantScreens, bladeSigns, spires, vents });
  }

  public unregisterChunk(key: string): void {
    this.chunkCache.delete(key);
  }

  public rebuildFromVisibleChunks(nearKeys: string[], midKeys: string[]): void {
    const dummy = this.dummy;
    const putRect = (arr: THREE.InstancedBufferAttribute, idx: number, tileIdx: number) => {
      const col = tileIdx % 4;
      const row = Math.floor(tileIdx / 4);
      // CanvasTexture flips Y by default: row 0 is top -> v in [0.75, 1.0]
      arr.setXYZW(idx, col * 0.25, 1.0 - (row + 1) * 0.25, 0.25, 0.25);
    };

    let gCount = 0;
    const pushGiant = (s: SignPlacement) => {
      if (gCount >= this.maxGiant) return;
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(s.w, s.h, 1);
      dummy.updateMatrix();
      this.giantInst.setMatrixAt(gCount, dummy.matrix);
      putRect(this.giantRects, gCount, s.tileIdx);
      this.giantPhases.setXY(gCount, s.phase, s.hueBoost);
      gCount++;
    };

    for (const s of this.staticGiant) pushGiant(s);

    let bCount = 0;
    let spCount = 0;
    const activeVents: SteamVent[] = [...this.staticVents];

    const allSignKeys = [...nearKeys, ...midKeys];
    for (const key of allSignKeys) {
      const cache = this.chunkCache.get(key);
      if (!cache) continue;
      for (const s of cache.giantScreens) pushGiant(s);
      for (const sp of cache.spires) {
        if (spCount >= this.maxSpires) break;
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(sp.r, sp.h, sp.r);
        dummy.updateMatrix();
        this.spireInst.setMatrixAt(spCount, dummy.matrix);
        this.spireInst.setColorAt(spCount, this.tmpCol.setHex(sp.colorHex));
        spCount++;
      }
    }

    for (const key of nearKeys) {
      const cache = this.chunkCache.get(key);
      if (!cache) continue;
      for (const b of cache.bladeSigns) {
        if (bCount >= this.maxBlade) break;
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w, b.h, 1);
        dummy.updateMatrix();
        this.bladeInst.setMatrixAt(bCount, dummy.matrix);
        putRect(this.bladeRects, bCount, b.tileIdx);
        this.bladePhases.setXY(bCount, b.phase, b.hueBoost);
        bCount++;
      }
      for (const v of cache.vents) {
        if (activeVents.length >= this.maxVents) break;
        activeVents.push(v);
      }
    }

    this.giantInst.count = gCount;
    this.giantInst.instanceMatrix.needsUpdate = true;
    this.giantRects.needsUpdate = true;
    this.giantPhases.needsUpdate = true;

    this.bladeInst.count = bCount;
    this.bladeInst.instanceMatrix.needsUpdate = true;
    this.bladeRects.needsUpdate = true;
    this.bladePhases.needsUpdate = true;

    this.spireInst.count = spCount;
    this.spireInst.instanceMatrix.needsUpdate = true;
    if (this.spireInst.instanceColor) this.spireInst.instanceColor.needsUpdate = true;

    // Upload urban steam vents into GPU Points buffer
    const sGeo = this.steamPoints.geometry;
    const sPos = sGeo.attributes.position as THREE.BufferAttribute;
    const sPar = sGeo.attributes.aParams as THREE.BufferAttribute;
    let pIdx = 0;
    const maxV = Math.min(this.maxVents, activeVents.length);
    for (let i = 0; i < maxV; i++) {
      const v = activeVents[i];
      for (let k = 0; k < this.puffsPerVent; k++) {
        sPos.setXYZ(pIdx, v.x, v.y, v.z);
        const seed = (k / this.puffsPerVent + hash01(i * 19.3 + k * 7.1) * 0.14) % 1.0;
        const speed = 0.085 + hash01(i * 5.3 + k * 13.7) * 0.055;
        sPar.setXYZW(pIdx, seed, speed, v.scale, v.hue);
        pIdx++;
      }
    }
    sPos.needsUpdate = true;
    sPar.needsUpdate = true;
    sGeo.setDrawRange(0, pIdx);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (active) this.root.visible = true;
  }

  public update(elapsed: number, atmo: AtmosphereSystem, climate: Climate, pixelRatio: number): void {
    const cyberF = climate.uniforms.uCyberpunkFactor.value;
    if (!this.active && cyberF <= 0.002) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    this.signMat.uniforms.uTime.value = elapsed;
    this.signMat.uniforms.uOpacity.value = cyberF;
    this.signMat.uniforms.uFogColor.value.copy(atmo.fog.color);
    this.signMat.uniforms.uFogDensity.value = atmo.fog.density;

    this.koiMat.uniforms.uTime.value = elapsed;
    this.koiMat.uniforms.uOpacity.value = cyberF;
    this.koiMat.uniforms.uFogDensity.value = atmo.fog.density;

    this.steamMat.uniforms.uTime.value = elapsed;
    this.steamMat.uniforms.uOpacity.value = cyberF;
    this.steamMat.uniforms.uPixelRatio.value = pixelRatio;
    this.steamMat.uniforms.uFogColor.value.copy(atmo.fog.color);
    this.steamMat.uniforms.uFogDensity.value = atmo.fog.density;

    // Orbit floating holographic Koi gracefully around CBD towers
    const dummy = this.dummy;
    for (let i = 0; i < this.kois.length; i++) {
      const k = this.kois[i];
      const ang = k.phase + elapsed * k.speed;
      const x = k.centerX + Math.cos(ang) * k.radius;
      const z = k.centerZ + Math.sin(ang) * k.radius;
      const y = k.centerY + Math.sin(elapsed * 0.65 + k.phase * 2.0) * k.bobAmp;
      const tx = -Math.sin(ang) * k.speed;
      const tz = Math.cos(ang) * k.speed;
      dummy.position.set(x, y, z);
      dummy.rotation.set(Math.sin(elapsed * 0.8 + k.phase) * 0.12, Math.atan2(tx, tz), Math.sin(ang) * 0.14);
      dummy.scale.setScalar(k.scale);
      dummy.updateMatrix();
      this.koiInst.setMatrixAt(i, dummy.matrix);
    }
    this.koiInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.neonAtlas.dispose();
    this.giantInst.geometry.dispose();
    this.bladeInst.geometry.dispose();
    this.signMat.dispose();
    this.spireInst.geometry.dispose();
    this.spireMat.dispose();
    this.koiInst.geometry.dispose();
    this.koiMat.dispose();
    this.steamPoints.geometry.dispose();
    this.steamMat.dispose();
  }
}
