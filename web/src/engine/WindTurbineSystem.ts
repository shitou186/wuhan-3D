import * as THREE from 'three';
import { ChunkData } from '../types/wuhan';
import { SurfaceWeather } from './SurfaceWeather';
import { OPTICS_VALLEY_SHOWCASE_CENTER, OPTICS_VALLEY_SHOWCASE_RADIUS } from './VerticalForestSystem';

/**
 * Solarpunk V2 Rooftop 3-Blade Horizontal-Axis Wind Turbine System (2 Draw Calls total when active).
 * Matches Reference Image 1's iconic slender white 3-blade turbines perched atop eco-towers.
 *
 * Uses GPU vertex-shader rotation around the horizontal hub (0, 1.0, 0) keyed by world instance
 * coordinates so spinning hundreds of turbines costs O(1) CPU per frame.
 */

interface TurbineRec {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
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

/** Stationary sleek tapered mast + horizontal aero nacelle (hub at y = 1.0, nose facing +Z). */
export function createHorizontalMastGeometry(): THREE.BufferGeometry {
  const base = new THREE.CylinderGeometry(0.08, 0.12, 0.08, 6);
  base.translate(0, 0.04, 0);
  const pole = new THREE.CylinderGeometry(0.028, 0.056, 0.96, 6);
  pole.translate(0, 0.50, 0);
  const nacelle = new THREE.BoxGeometry(0.08, 0.08, 0.20);
  nacelle.translate(0, 1.0, -0.02);
  const nose = new THREE.ConeGeometry(0.045, 0.10, 6);
  nose.rotateX(Math.PI * 0.5);
  nose.translate(0, 1.0, 0.12);
  return mergeSimpleGeos([base, pole, nacelle, nose]);
}

/** Sleek 3-blade horizontal-axis wind rotor centered at hub (0, 1.0, 0.10) spinning in local XY plane. */
export function createHorizontalRotorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI * 2;
    const blade = new THREE.ConeGeometry(0.042, 0.62, 4);
    blade.scale(1.0, 1.0, 0.28);
    blade.translate(0, 0.31, 0);
    blade.rotateZ(ang);
    blade.translate(0, 1.0, 0.10);
    parts.push(blade);
  }
  return mergeSimpleGeos(parts);
}

export class WindTurbineSystem {
  public readonly root = new THREE.Group();
  public readonly spinUniform = { value: 0 };
  public readonly mastMat: THREE.MeshStandardMaterial;
  public readonly rotorMat: THREE.MeshStandardMaterial;

  private readonly mastInst: THREE.InstancedMesh;
  private readonly rotorInst: THREE.InstancedMesh;
  private readonly maxInstances = 1100;

  private readonly chunkCache = new Map<string, TurbineRec[]>();
  private readonly dummy = new THREE.Object3D();
  private lastKeys: string[] = [];
  private active = false;
  private dirty = false;
  private spinPhase = 0;

  constructor(surfaces: SurfaceWeather) {
    this.root.name = 'SolarpunkWindTurbines';
    this.root.visible = false;

    this.mastMat = new THREE.MeshStandardMaterial({
      color: '#f2f1ec',
      roughness: 0.36,
      metalness: 0.24,
    });
    surfaces.apply(this.mastMat, 'structure');

    this.rotorMat = new THREE.MeshStandardMaterial({
      color: '#fcfcfa',
      roughness: 0.22,
      metalness: 0.32,
      envMapIntensity: 1.15,
    });
    this.rotorMat.customProgramCacheKey = () => 'sp_hwind_rotor_v2';
    this.rotorMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSpinTime = this.spinUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSpinTime;')
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
           #ifdef USE_INSTANCING
             vec3 spIpN = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float spSeedN = spIpN.x * 0.13 + spIpN.z * 0.17 + spIpN.y * 0.09;
             float spRateN = 2.0 + fract(sin(spSeedN * 12.9898) * 43758.5453) * 1.4;
             float spAngN = uSpinTime * spRateN + spSeedN;
             float spCN = cos(spAngN), spSN = sin(spAngN);
             objectNormal.xy = mat2(spCN, -spSN, spSN, spCN) * objectNormal.xy;
           #endif`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 spIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float spSeed = spIp.x * 0.13 + spIp.z * 0.17 + spIp.y * 0.09;
             float spRate = 2.0 + fract(sin(spSeed * 12.9898) * 43758.5453) * 1.4;
             float spAng = uSpinTime * spRate + spSeed;
             float spC = cos(spAng), spS = sin(spAng);
             vec2 spRel = transformed.xy - vec2(0.0, 1.0);
             transformed.xy = mat2(spC, -spS, spS, spC) * spRel + vec2(0.0, 1.0);
           #endif`
        );
    };
    surfaces.apply(this.rotorMat, 'structure');

    this.mastInst = new THREE.InstancedMesh(createHorizontalMastGeometry(), this.mastMat, this.maxInstances);
    this.rotorInst = new THREE.InstancedMesh(createHorizontalRotorGeometry(), this.rotorMat, this.maxInstances);
    for (const inst of [this.mastInst, this.rotorInst]) {
      inst.count = 0;
      inst.visible = false;
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = true;
    }
    this.root.add(this.mastInst, this.rotorInst);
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
    const list: TurbineRec[] = [];

    for (let bi = 0; bi < chunk.buildings.length; bi++) {
      const rec = chunk.buildings[bi];
      const [cxRel, czRel, baseY, , height, , matIdx, roofStyle, colorSeed, , flatRing] = rec;
      if (matIdx > 4 || (roofStyle !== 0 && roofStyle !== 1) || height < 28.0 || flatRing.length < 6) {
        continue;
      }
      const wxC = x0 + cxRel;
      const wzC = z0 + czRel;
      if (
        Math.hypot(wxC - OPTICS_VALLEY_SHOWCASE_CENTER[0], wzC - OPTICS_VALLEY_SHOWCASE_CENTER[1]) <
        OPTICS_VALLEY_SHOWCASE_RADIUS
      ) {
        continue;
      }

      const n = flatRing.length >> 1;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < n; i++) {
        const px = flatRing[i * 2];
        const pz = flatRing[i * 2 + 1];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;
      if (Math.min(spanX, spanZ) < 12.0) continue;

      const topY = baseY + height;
      const mwHalf = Math.min(spanX * 0.32, 11.0) * 0.62;
      const mdHalf = Math.min(spanZ * 0.32, 11.0) * 0.62;
      const count = height > 75 ? 3 : 2;

      for (let k = 0; k < count; k++) {
        const vi = Math.floor(((k + 0.5) / count) * n) % n;
        const vx = flatRing[vi * 2];
        const vz = flatRing[vi * 2 + 1];
        const txRel = THREE.MathUtils.lerp(vx, cxRel, 0.24);
        const tzRel = THREE.MathUtils.lerp(vz, czRel, 0.24);
        if (Math.abs(txRel - cxRel) < mwHalf && Math.abs(tzRel - czRel) < mdHalf) continue;

        const h = hash01(bi * 31.7 + k * 17.3 + colorSeed);
        list.push({
          x: x0 + txRel,
          y: topY,
          z: z0 + tzRel,
          scale: (height > 80 ? 11.5 : 8.2) + h * 2.8,
          // Face prevailing SE/SW breeze uniformly with gentle natural yaw spread
          yaw: 0.55 + (h - 0.5) * 0.45,
        });
      }
    }

    this.chunkCache.set(key, list);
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
    let count = 0;
    for (const key of this.lastKeys) {
      const list = this.chunkCache.get(key);
      if (!list) continue;
      for (let i = 0; i < list.length && count < this.maxInstances; i++) {
        const t = list[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.setScalar(t.scale);
        this.dummy.updateMatrix();
        this.mastInst.setMatrixAt(count, this.dummy.matrix);
        this.rotorInst.setMatrixAt(count, this.dummy.matrix);
        count++;
      }
    }

    this.mastInst.count = count;
    this.mastInst.visible = count > 0;
    this.mastInst.instanceMatrix.needsUpdate = true;

    this.rotorInst.count = count;
    this.rotorInst.visible = count > 0;
    this.rotorInst.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, rainFactor: number): void {
    if (!this.active) return;
    this.spinPhase += dt * (1.0 + rainFactor * 0.55);
    this.spinUniform.value = this.spinPhase;
  }

  public dispose(): void {
    this.mastInst.geometry.dispose();
    this.mastMat.dispose();
    this.rotorInst.geometry.dispose();
    this.rotorMat.dispose();
    this.chunkCache.clear();
  }
}
