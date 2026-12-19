import * as THREE from 'three';
import { AtmosphereSystem } from './AtmosphereSystem';
import { Climate } from './Climate';

/**
 * Lightweight Volumetric Golden Light Shafts (Tyndall God Rays) in 1 Draw Call.
 * Replaces unavailable GodRaysPass with soft Fresnel-faded sunlit beam cones streaming
 * between Wuhan's modern skylines, aligned dynamically to atmosphere.currentState.sunDir.
 * Automatically fades out at night, during rain/snow, and in realistic mode (0 Draw Calls).
 */

const SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vSeed;

  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING
      mat4 worldMat = modelMatrix * instanceMatrix;
      vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    #else
      mat4 worldMat = modelMatrix;
      vSeed = 0.5;
    #endif
    vec4 wp = worldMat * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(worldMat) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uSunColor;
  uniform vec3 uCamPos;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vSeed;

  void main() {
    if (uOpacity <= 0.002) discard;

    vec3 V = normalize(uCamPos - vWorldPos);
    // Soft cylinder edge falloff so rays never reveal hard silhouette lines
    float ndv = abs(dot(normalize(vWorldNormal), V));
    float edgeFade = pow(ndv, 1.85);

    // Smooth longitudinal beam fade (brightest mid-upper shaft, feathered at top & ground)
    float vertFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.18, vUv.y);

    // Subtle shimmering golden dust rays
    float rays = 0.68 + 0.32 * sin(vUv.x * 18.8495 + vSeed * 6.2831 + uTime * 0.22);
    float dust = 0.85 + 0.15 * sin(vUv.y * 12.0 - uTime * 0.45 + vSeed * 19.0);

    // Distance fade so shafts never blind close camera or clutter distant fog
    float dist = distance(uCamPos, vWorldPos);
    float distFade = smoothstep(140.0, 420.0, dist) * (1.0 - smoothstep(2600.0, 5600.0, dist));

    float alpha = edgeFade * vertFade * rays * dust * distFade * uOpacity * 0.145;
    if (alpha <= 0.001) discard;

    vec3 glowCol = mix(uSunColor, vec3(1.0, 0.93, 0.74), 0.35);
    gl_FragColor = vec4(glowCol, alpha);
  }
`;

interface ShaftAnchor {
  x: number;
  y: number;
  z: number;
  radius: number;
  length: number;
}

/** Curated skyline & riverfront light-shaft anchors across Wuhan's modern corridors. */
const SHAFT_ANCHORS: ShaftAnchor[] = [
  // Wuchang Greenland Center & Binjiang CBD
  { x: 1560, y: 210, z: -3860, radius: 1.15, length: 1.25 },
  { x: 1810, y: 230, z: -4090, radius: 1.05, length: 1.30 },
  { x: 1380, y: 170, z: -3620, radius: 0.95, length: 1.05 },
  { x: 1980, y: 190, z: -4320, radius: 1.10, length: 1.15 },
  // Hankou Riverfront & Wuhan Tiandi / Yongqing CBD
  { x: -120, y: 180, z: -5920, radius: 1.05, length: 1.15 },
  { x: 180, y: 195, z: -6160, radius: 1.15, length: 1.20 },
  { x: -640, y: 155, z: -3550, radius: 0.90, length: 1.00 },
  { x: -1450, y: 165, z: -3920, radius: 0.95, length: 1.05 },
  { x: -2920, y: 175, z: -4150, radius: 1.00, length: 1.05 },
  // Liangjiang Confluence golden beams over Two Rivers
  { x: -920, y: 160, z: -1350, radius: 1.35, length: 1.25 },
  { x: -1680, y: 165, z: -620, radius: 1.25, length: 1.15 },
  { x: -450, y: 150, z: -2100, radius: 1.20, length: 1.15 },
  // East Lake sunlit emerald horizon shafts
  { x: 8550, y: 140, z: -2020, radius: 1.25, length: 1.05 },
  { x: 7450, y: 135, z: -1280, radius: 1.15, length: 1.00 },
  { x: 9650, y: 145, z: -980, radius: 1.10, length: 1.05 },
  // Optics Valley Tech Skyline & Solarpunk Hero Showcase Corridor
  { x: 8860, y: 175, z: 4480, radius: 1.00, length: 1.10 },
  { x: 9160, y: 185, z: 4720, radius: 1.05, length: 1.15 },
  { x: 8650, y: 165, z: 4820, radius: 0.90, length: 1.00 },
  { x: 9970, y: 145, z: 5460, radius: 0.95, length: 1.05 },
  { x: 10055, y: 160, z: 5420, radius: 1.05, length: 1.12 },
  { x: 10130, y: 135, z: 5510, radius: 0.90, length: 1.00 },
];

export class VolumetricLightShafts {
  public readonly root = new THREE.Group();
  private readonly inst: THREE.InstancedMesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly lastSunDir = new THREE.Vector3();

  constructor() {
    this.root.name = 'SolarpunkLightShafts';
    this.root.visible = false;

    const geo = new THREE.CylinderGeometry(24, 68, 460, 12, 1, true);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uSunColor: { value: new THREE.Color('#fff2d1') },
        uCamPos: { value: new THREE.Vector3() },
      },
    });

    this.inst = new THREE.InstancedMesh(geo, this.mat, SHAFT_ANCHORS.length);
    this.inst.frustumCulled = false;
    this.inst.renderOrder = 6;
    this.root.add(this.inst);
  }

  public update(elapsed: number, cameraPos: THREE.Vector3, atmo: AtmosphereSystem, climate: Climate): void {
    const s = atmo.currentState;
    const styleF = climate.uniforms.uStyleFactor.value;
    const weatherClear = 1.0 - Math.min(1.0, Math.max(climate.uniforms.uRain.value, climate.uniforms.uSnow.value));
    const dayVisibility = THREE.MathUtils.clamp(1.0 - s.nightFactor * 1.15, 0.0, 1.0);
    const opacity = styleF * weatherClear * dayVisibility;

    if (opacity <= 0.004) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    this.mat.uniforms.uTime.value = elapsed;
    this.mat.uniforms.uOpacity.value = opacity;
    this.mat.uniforms.uSunColor.value.copy(s.sunColor);
    this.mat.uniforms.uCamPos.value.copy(cameraPos);

    // Re-orient all beam cones whenever sun direction changes noticeably
    if (this.lastSunDir.distanceToSquared(s.sunDir) > 1e-5) {
      this.lastSunDir.copy(s.sunDir);
      const q = new THREE.Quaternion().setFromUnitVectors(this.upVec, s.sunDir);
      for (let i = 0; i < SHAFT_ANCHORS.length; i++) {
        const a = SHAFT_ANCHORS[i];
        this.dummy.position.set(a.x, a.y, a.z);
        this.dummy.quaternion.copy(q);
        this.dummy.scale.set(a.radius, a.length, a.radius);
        this.dummy.updateMatrix();
        this.inst.setMatrixAt(i, this.dummy.matrix);
      }
      this.inst.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.inst.geometry.dispose();
    this.mat.dispose();
  }
}
