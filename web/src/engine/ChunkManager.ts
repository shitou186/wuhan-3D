import { cityBase } from '../city';
import * as THREE from 'three';
import { ChunkData, ChunkMeta, VisualStyle, WuhanManifest } from '../types/wuhan';
import { buildChunkBuildings } from './BuildingMeshBuilder';
import {
  CyberpunkHoloSystem,
  JIANGHAN_SHOWCASE_CENTER,
  JIANGHAN_SHOWCASE_RADIUS,
} from './CyberpunkHoloSystem';
import { IndustrialInfraSystem } from './IndustrialInfraSystem';
import { MaterialLibrary } from './MaterialLibrary';
import { StylizedFoliageSystem } from './StylizedFoliageSystem';
import { SurfaceWeather } from './SurfaceWeather';
import { VegetationLibrary } from './VegetationBuilder';
import {
  OPTICS_VALLEY_SHOWCASE_CENTER,
  OPTICS_VALLEY_SHOWCASE_RADIUS,
  VerticalForestSystem,
} from './VerticalForestSystem';
import { WaterMaterialController } from './WaterShader';
import { WindTurbineSystem } from './WindTurbineSystem';

interface LoadedChunk {
  key: string;
  meta: ChunkMeta;
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh | null;
  bldgLod0: THREE.Group | null;
  bldgLod0Solarpunk: THREE.Group | null;
  bldgLod0Cyberpunk: THREE.Group | null;
  bldgLod1: THREE.Group | null;
  overlapsShowcase: boolean;
  overlapsCyberShowcase: boolean;
  data: ChunkData;
  bbox: THREE.Box3;
  center: THREE.Vector3;
  activeLod: 'none' | 'lod0' | 'lod1' | 'far';
  texture: THREE.Texture | null;
  roadMask: THREE.IUniform<THREE.Texture>;
  roadMaskAttached: boolean;
}

/**
 * Spatial 1000m x 1000m Streaming Chunk Manager with Frustum Culling, Multi-LOD Switching,
 * Global EZ-Tree Instanced Forest syncing, and Global WeedsJS/three-stylized Grass & Hedges syncing.
 * Keeps desktop WebGL2 smooth at 60 FPS with visible scene Draw Calls strictly under 250.
 */
export class ChunkManager {
  public readonly root = new THREE.Group();
  private readonly manifest: WuhanManifest;
  private readonly mats: MaterialLibrary;
  private readonly vegLib: VegetationLibrary;
  private readonly foliage: StylizedFoliageSystem;
  private readonly verticalForest: VerticalForestSystem;
  private readonly windTurbines: WindTurbineSystem;
  private readonly industrialInfra: IndustrialInfraSystem;
  private readonly cyberpunkHolo: CyberpunkHoloSystem;
  private readonly waterCtrl: WaterMaterialController;
  private readonly surfaces: SurfaceWeather;
  private readonly skirtMat: THREE.MeshStandardMaterial;
  private readonly skirtRealisticColor = new THREE.Color('#4c685e');
  private readonly skirtSolarpunkColor = new THREE.Color('#6a7d5c');
  private readonly skirtIndustrialColor = new THREE.Color('#1b232c');
  private readonly skirtCyberpunkColor = new THREE.Color('#121e29');
  private readonly fallbackRoadMask: THREE.DataTexture;
  private roadMasksPromise: Promise<Record<string, string> | null> | null = null;
  private roadMasksData: Record<string, string> | null = null;
  private readonly texLoader = new THREE.TextureLoader();

  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly loading = new Set<string>();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly maxConcurrentLoads = 10;
  private readonly loadRadiusM = 5200;
  private readonly unloadRadiusM = 5800;
  private readonly lod0RadiusM = 950;
  private readonly lod1RadiusM = 3800;

  private lastForestSig = '';
  private solarpunkActive = false;
  private cyberpunkActive = false;

  constructor(
    manifest: WuhanManifest,
    mats: MaterialLibrary,
    vegLib: VegetationLibrary,
    foliage: StylizedFoliageSystem,
    verticalForest: VerticalForestSystem,
    windTurbines: WindTurbineSystem,
    industrialInfra: IndustrialInfraSystem,
    cyberpunkHolo: CyberpunkHoloSystem,
    waterCtrl: WaterMaterialController,
    surfaces: SurfaceWeather
  ) {
    this.manifest = manifest;
    this.mats = mats;
    this.vegLib = vegLib;
    this.foliage = foliage;
    this.verticalForest = verticalForest;
    this.windTurbines = windTurbines;
    this.industrialInfra = industrialInfra;
    this.cyberpunkHolo = cyberpunkHolo;
    this.waterCtrl = waterCtrl;
    this.surfaces = surfaces;
    this.fallbackRoadMask = new THREE.DataTexture(new Uint8Array([32, 32, 32, 255]), 1, 1);
    this.fallbackRoadMask.needsUpdate = true;
    this.root.name = 'WuhanChunkStream';

    // Distant horizon backdrop apron so edges fade seamlessly into atmospheric perspective fog
    const [minX, minZ, maxX, maxZ] = manifest.enu.bbox_xz;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    this.skirtMat = new THREE.MeshStandardMaterial({
      color: this.skirtRealisticColor.clone(),
      roughness: 0.96,
      metalness: 0.0,
    });
    const skirt = new THREE.Mesh(
      new THREE.PlaneGeometry(65000, 65000),
      this.skirtMat
    );
    skirt.rotation.x = -Math.PI * 0.5;
    skirt.position.set(cx, 13.5, cz);
    skirt.receiveShadow = false;
    this.root.add(skirt);
  }

  public syncStyle(solarpunkFactor: number, industrialFactor = 0, cyberpunkFactor = 0): void {
    this.skirtMat.color.lerpColors(this.skirtRealisticColor, this.skirtSolarpunkColor, solarpunkFactor);
    if (industrialFactor > 0.0001) {
      this.skirtMat.color.lerp(this.skirtIndustrialColor, industrialFactor);
    }
    if (cyberpunkFactor > 0.0001) {
      this.skirtMat.color.lerp(this.skirtCyberpunkColor, cyberpunkFactor);
    }
  }

  private chunkKey(cx: number, cz: number): string {
    return `${cx}_${cz}`;
  }

  private chunkCenter(meta: ChunkMeta): THREE.Vector3 {
    const cs = this.manifest.chunk_size_m;
    return new THREE.Vector3((meta.cx + 0.5) * cs, (meta.min_elev + meta.max_elev) * 0.5, (meta.cz + 0.5) * cs);
  }

  public getLoadedCount(): number {
    return this.loaded.size;
  }

  public getPendingCount(): number {
    return this.loading.size;
  }

  public isAreaReady(target: THREE.Vector3, radiusM = 2400): boolean {
    for (const meta of this.manifest.chunks) {
      const c = this.chunkCenter(meta);
      const d = Math.hypot(c.x - target.x, c.z - target.z);
      if (d <= radiusM && !this.loaded.has(this.chunkKey(meta.cx, meta.cz))) {
        return false;
      }
    }
    return this.loading.size === 0;
  }

  /** Estimate visible area by projecting a sparse grid of wet terrain samples. */
  public reflectionLevel(camera: THREE.PerspectiveCamera): number | null {
    const weights = new Map<number, number>();
    const p = new THREE.Vector3();
    let level: number | null = null, best = 0;
    for (const ch of this.loaded.values()) {
      if (!ch.group.visible || !ch.waterMesh) continue;
      const { bounds: [x,z,x1,z1], grid_n:n, wmask } = ch.data;
      const step = Math.max(1, Math.floor(n/12));
      for (let j=0;j<n;j+=step) for (let i=0;i<n;i+=step) {
        const id = wmask[j*n+i];
        if (!id) continue;
        const h = this.manifest.water_levels[id] ?? 18;
        p.set(x+(x1-x)*i/(n-1),h,z+(z1-z)*j/(n-1)).applyMatrix4(camera.matrixWorldInverse);
        const depth = -p.z;
        if (depth < 2 || depth > 3600) continue;
        p.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(p.x)>1.05 || Math.abs(p.y)>1.05) continue;
        const weight = (weights.get(h) ?? 0) + 1/(depth*depth);
        weights.set(h,weight);
        if (weight>best) { best=weight; level=h; }
      }
    }
    return level;
  }

  public update(camera: THREE.PerspectiveCamera, focusPoint: THREE.Vector3): void {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

    const refX = (camera.position.x + focusPoint.x) * 0.5;
    const refZ = (camera.position.z + focusPoint.z) * 0.5;

    // 1) Stream closest chunks around camera & focus first
    const candidates: { meta: ChunkMeta; dist: number }[] = [];
    for (const meta of this.manifest.chunks) {
      const key = this.chunkKey(meta.cx, meta.cz);
      const c = this.chunkCenter(meta);
      const dist = Math.hypot(c.x - refX, c.z - refZ);

      if (!this.loaded.has(key) && !this.loading.has(key) && dist < this.loadRadiusM) {
        candidates.push({ meta, dist });
      }
    }

    if (candidates.length > 0 && this.loading.size < this.maxConcurrentLoads) {
      candidates.sort((a, b) => a.dist - b.dist);
      // Limit the first batch until the loading veil can lift. Keep the full LOD range.
      const firstBatch = this.loaded.size < 4;
      const limit = firstBatch ? 6 : this.maxConcurrentLoads;
      const slots = limit - this.loading.size;
      for (let i = 0; i < Math.min(slots, candidates.length); i++) {
        this.loadChunk(candidates[i].meta);
      }
    }

    // 2) Frustum Culling, LOD switching, Unload distant chunks & collect Global Foliage keys
    const toUnload: string[] = [];
    const visibleFoliageCandidates: { key: string; camScore: number }[] = [];

    for (const [key, ch] of this.loaded) {
      const dFocus = Math.hypot(ch.center.x - focusPoint.x, ch.center.z - focusPoint.z);
      const dCam = Math.hypot(ch.center.x - camera.position.x, ch.center.z - camera.position.z);
      const dRef = Math.hypot(ch.center.x - refX, ch.center.z - refZ);
      const d = Math.min(dFocus, dCam);

      if (dRef > this.unloadRadiusM) {
        toUnload.push(key);
        continue;
      }

      const visible = this.frustum.intersectsBox(ch.bbox);
      ch.group.visible = visible;
      if (!visible) continue;

      const targetLod: 'lod0' | 'lod1' | 'far' =
        d < this.lod0RadiusM ? 'lod0' : d < this.lod1RadiusM ? 'lod1' : 'far';

      if (ch.activeLod !== targetLod) {
        this.applyLod(ch, targetLod);
      }

      const { uRain, uSnow, uCyberpunkFactor } = this.surfaces.climate.uniforms;
      const needRoadMasks = uRain.value + uSnow.value + uCyberpunkFactor.value > 0.01;
      if (needRoadMasks && targetLod !== 'far' && !ch.roadMaskAttached) {
        this.ensureRoadMask(ch);
      }

      if (targetLod !== 'far') {
        // Prioritize foreground camera chunks slightly over far target chunks so foreground riverbanks always show crisp EZ-Trees!
        visibleFoliageCandidates.push({ key, camScore: Math.min(dCam, dFocus * 1.18) });
      }

      // Restrict shadow casting strictly inside directional light's shadow frustum (~900m)
      const activeLod0 =
        this.solarpunkActive && ch.overlapsShowcase
          ? ch.bldgLod0Solarpunk
          : this.cyberpunkActive && ch.overlapsCyberShowcase
          ? ch.bldgLod0Cyberpunk
          : ch.bldgLod0;
      if (activeLod0) {
        const castNow = d < 900;
        if (activeLod0.userData.castNow !== castNow) {
          activeLod0.userData.castNow = castNow;
          activeLod0.traverse((o) => {
            if (o instanceof THREE.Mesh && o.userData.allowShadow) o.castShadow = castNow;
          });
        }
      }
    }

    for (const key of toUnload) {
      this.unloadChunk(key);
    }

    // 3) Sync Global EZ-Tree Forest Pool & Global Stylized Grass/Hedges ONLY when visible chunk set changes!
    visibleFoliageCandidates.sort((a, b) => a.camScore - b.camScore);
    const ezKeys = visibleFoliageCandidates
      .filter((item, idx) => idx < 8 && item.camScore < 2200)
      .map((item) => item.key);
    const ezSet = new Set(ezKeys);
    const farTreeKeys = visibleFoliageCandidates
      .filter((item) => !ezSet.has(item.key))
      .map((item) => item.key);
    const grassKeys = ezKeys.slice(0, 6);

    const sig = [...ezKeys].sort().join(',') + '|' + [...farTreeKeys].sort().join(',');
    if (sig !== this.lastForestSig) {
      this.lastForestSig = sig;
      this.vegLib.rebuildFromVisibleChunks(ezKeys, farTreeKeys);
      this.foliage.rebuildFromVisibleChunks(grassKeys, focusPoint);
      const nearEcoKeys = ezKeys.slice(0, 6);
      this.verticalForest.rebuildFromVisibleChunks(nearEcoKeys);
      this.windTurbines.rebuildFromVisibleChunks(nearEcoKeys);
      this.industrialInfra.rebuildFromVisibleChunks(grassKeys);
      this.cyberpunkHolo.rebuildFromVisibleChunks(grassKeys, ezKeys.slice(6));
    }
  }

  public setStyle(style: VisualStyle): void {
    const nextEco = style === 'solarpunk';
    const nextCyber = style === 'cyberpunk';
    if (this.solarpunkActive === nextEco && this.cyberpunkActive === nextCyber) return;
    this.solarpunkActive = nextEco;
    this.cyberpunkActive = nextCyber;
    for (const ch of this.loaded.values()) {
      if ((ch.overlapsShowcase || ch.overlapsCyberShowcase) && ch.activeLod !== 'none') {
        this.applyLod(ch, ch.activeLod);
      }
    }
  }

  private applyLod(ch: LoadedChunk, lod: 'lod0' | 'lod1' | 'far'): void {
    const useShowcaseExcluded = this.solarpunkActive && ch.overlapsShowcase;
    const useCyberExcluded = this.cyberpunkActive && ch.overlapsCyberShowcase;
    if (lod === 'lod0') {
      if (useShowcaseExcluded) {
        if (!ch.bldgLod0Solarpunk && ch.data.buildings.length > 0) {
          ch.bldgLod0Solarpunk = buildChunkBuildings(ch.data, this.mats, 'lod0', [
            OPTICS_VALLEY_SHOWCASE_CENTER[0],
            OPTICS_VALLEY_SHOWCASE_CENTER[1],
            OPTICS_VALLEY_SHOWCASE_RADIUS,
          ]);
          ch.group.add(ch.bldgLod0Solarpunk);
        }
      } else if (useCyberExcluded) {
        if (!ch.bldgLod0Cyberpunk && ch.data.buildings.length > 0) {
          ch.bldgLod0Cyberpunk = buildChunkBuildings(ch.data, this.mats, 'lod0', [
            JIANGHAN_SHOWCASE_CENTER[0],
            JIANGHAN_SHOWCASE_CENTER[1],
            JIANGHAN_SHOWCASE_RADIUS,
          ]);
          ch.group.add(ch.bldgLod0Cyberpunk);
        }
      } else if (!ch.bldgLod0 && ch.data.buildings.length > 0) {
        ch.bldgLod0 = buildChunkBuildings(ch.data, this.mats, 'lod0');
        ch.group.add(ch.bldgLod0);
      }
    } else if (lod === 'lod1') {
      if (!ch.bldgLod1 && ch.data.buildings.length > 0) {
        ch.bldgLod1 = buildChunkBuildings(ch.data, this.mats, 'lod1');
        ch.group.add(ch.bldgLod1);
      }
    }

    if (ch.bldgLod0) ch.bldgLod0.visible = lod === 'lod0' && !useShowcaseExcluded && !useCyberExcluded;
    if (ch.bldgLod0Solarpunk) ch.bldgLod0Solarpunk.visible = lod === 'lod0' && useShowcaseExcluded;
    if (ch.bldgLod0Cyberpunk) ch.bldgLod0Cyberpunk.visible = lod === 'lod0' && useCyberExcluded;
    if (ch.bldgLod1) ch.bldgLod1.visible = lod === 'lod1';
    ch.activeLod = lod;
  }

  private async loadChunk(meta: ChunkMeta): Promise<void> {
    const key = this.chunkKey(meta.cx, meta.cz);
    this.loading.add(key);
    try {
      const resp = await fetch(`${cityBase}${meta.file}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data: ChunkData = await resp.json();

      const group = new THREE.Group();
      group.name = `chunk_${key}`;

      const tex = this.texLoader.load(`${cityBase}${data.texture}`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;

      const maskUniform: THREE.IUniform<THREE.Texture> = { value: this.fallbackRoadMask };
      const terrainMesh = this.buildTerrainMesh(data, tex, maskUniform);
      group.add(terrainMesh);

      const waterMesh = this.buildWaterMesh(data);
      if (waterMesh) group.add(waterMesh);

      // Register trees, meadows, vertical forest & rooftop turbines with global instanced pools
      this.vegLib.registerChunk(key, data);
      this.foliage.registerChunk(key, data);
      this.verticalForest.registerChunk(key, data);
      this.windTurbines.registerChunk(key, data);
      this.industrialInfra.registerChunk(key, data);
      this.cyberpunkHolo.registerChunk(key, data);

      const [x0, z0, x1, z1] = data.bounds;
      const [sx, sz] = OPTICS_VALLEY_SHOWCASE_CENTER;
      const sr = OPTICS_VALLEY_SHOWCASE_RADIUS + 10;
      const overlapsShowcase = sx + sr >= x0 && sx - sr <= x1 && sz + sr >= z0 && sz - sr <= z1;
      const [cxJ, czJ] = JIANGHAN_SHOWCASE_CENTER;
      const crJ = JIANGHAN_SHOWCASE_RADIUS + 10;
      const overlapsCyberShowcase = cxJ + crJ >= x0 && cxJ - crJ <= x1 && czJ + crJ >= z0 && czJ - crJ <= z1;
      const bbox = new THREE.Box3(
        new THREE.Vector3(x0 - 20, meta.min_elev - 20, z0 - 20),
        new THREE.Vector3(x1 + 20, meta.max_elev + 360, z1 + 20)
      );
      const center = this.chunkCenter(meta);

      const loadedChunk: LoadedChunk = {
        key,
        meta,
        group,
        terrainMesh,
        waterMesh,
        bldgLod0: null,
        bldgLod0Solarpunk: null,
        bldgLod0Cyberpunk: null,
        bldgLod1: null,
        overlapsShowcase,
        overlapsCyberShowcase,
        data,
        bbox,
        center,
        activeLod: 'none',
        texture: tex,
        roadMask: maskUniform,
        roadMaskAttached: false,
      };

      this.root.add(group);
      this.loaded.set(key, loadedChunk);
      this.lastForestSig = ''; // Trigger forest pool sync on next frame
    } catch (err) {
      console.warn(`[ChunkManager] Failed loading chunk ${key}:`, err);
    } finally {
      this.loading.delete(key);
    }
  }

  private buildTerrainMesh(
    data: ChunkData,
    tex: THREE.Texture,
    maskUniform: THREE.IUniform<THREE.Texture>
  ): THREE.Mesh {
    const n = data.grid_n;
    const [x0, z0, x1, z1] = data.bounds;
    const w = x1 - x0;
    const d = z1 - z0;

    const pos = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    const elev = data.elev;

    for (let r = 0; r < n; r++) {
      const v = r / (n - 1);
      const z = z0 + v * d;
      for (let c = 0; c < n; c++) {
        const u = c / (n - 1);
        const x = x0 + u * w;
        const idx = r * n + c;
        pos[idx * 3] = x;
        pos[idx * 3 + 1] = elev[idx];
        pos[idx * 3 + 2] = z;
        uv[idx * 2] = u;
        uv[idx * 2 + 1] = 1.0 - v;
      }
    }

    const cells = (n - 1) * (n - 1);
    const indices = new Uint32Array(cells * 6);
    let ptr = 0;
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const a = r * n + c;
        const b = a + 1;
        const cIdx = a + n;
        const dIdx = cIdx + 1;
        indices[ptr++] = a;
        indices[ptr++] = cIdx;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = cIdx;
        indices[ptr++] = dIdx;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });
    this.surfaces.apply(mat, 'terrain', maskUniform);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  }

  private ensureRoadMask(ch: LoadedChunk): void {
    ch.roadMaskAttached = true;
    if (ch.meta.roadMask) {
      this.texLoader.load(cityBase + ch.meta.roadMask, (texture) => {
        if (this.loaded.get(ch.key) !== ch) {
          texture.dispose();
          return;
        }
        ch.roadMask.value = texture;
      });
      return;
    }
    // Only the development server serves the pipeline's combined mask file.
    if (cityBase !== './data/') return;
    const apply = (map: Record<string, string> | null) => {
      if (this.loaded.get(ch.key) !== ch) return;
      const b64 = map?.[ch.key];
      if (!b64) return;
      const t = this.texLoader.load(`data:image/png;base64,${b64}`);
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      ch.roadMask.value = t;
    };
    if (this.roadMasksData) {
      apply(this.roadMasksData);
      return;
    }
    if (!this.roadMasksPromise) {
      this.roadMasksPromise = fetch('./data/road_masks.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          this.roadMasksData = json;
          return json;
        })
        .catch(() => null);
    }
    this.roadMasksPromise.then(apply);
  }

  private buildWaterMesh(data: ChunkData): THREE.Mesh | null {
    if (!data.water_bodies || data.water_bodies.length === 0) return null;
    const n = data.grid_n;
    const [x0, z0, x1, z1] = data.bounds;
    const w = x1 - x0;
    const d = z1 - z0;
    const wmask = data.wmask;
    const shoreD = data.shore_d;
    const levels = this.manifest.water_levels;

    const pos: number[] = [];
    const shoreAttr: number[] = [];
    const typeAttr: number[] = [];
    const indices: number[] = [];

    const addCell = (r: number, c: number, wbId: number) => {
      const wl = levels[String(wbId)] ?? 18.0;
      const baseV = pos.length / 3;
      const corners = [
        [r, c],
        [r + 1, c],
        [r, c + 1],
        [r + 1, c + 1],
      ];
      for (const [rr, cc] of corners) {
        const idx = rr * n + cc;
        const wx = x0 + (cc / (n - 1)) * w;
        const wz = z0 + (rr / (n - 1)) * d;
        pos.push(wx, wl, wz);
        shoreAttr.push(shoreD[idx] ?? 0);
        typeAttr.push(wbId);
      }
      indices.push(baseV, baseV + 1, baseV + 2, baseV + 2, baseV + 1, baseV + 3);
    };

    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const w00 = wmask[r * n + c];
        const w01 = wmask[r * n + c + 1];
        const w10 = wmask[(r + 1) * n + c];
        const w11 = wmask[(r + 1) * n + c + 1];
        const wb = w00 || w01 || w10 || w11;
        if (wb > 0) addCell(r, c, wb);
      }
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aShoreDist', new THREE.Float32BufferAttribute(shoreAttr, 1));
    geo.setAttribute('aWaterType', new THREE.Float32BufferAttribute(typeAttr, 1));
    geo.setIndex(indices);

    const mesh = new THREE.Mesh(geo, this.waterCtrl.material);
    mesh.renderOrder = 2;
    return mesh;
  }

  private unloadChunk(key: string): void {
    const ch = this.loaded.get(key);
    if (!ch) return;
    this.root.remove(ch.group);
    ch.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj === ch.terrainMesh && obj.material instanceof THREE.Material) {
          obj.material.dispose();
        }
      }
    });
    if (ch.texture) ch.texture.dispose();
    if (ch.roadMask.value && ch.roadMask.value !== this.fallbackRoadMask) {
      ch.roadMask.value.dispose();
    }
    this.vegLib.unregisterChunk(key);
    this.foliage.unregisterChunk(key);
    this.verticalForest.unregisterChunk(key);
    this.windTurbines.unregisterChunk(key);
    this.industrialInfra.unregisterChunk(key);
    this.cyberpunkHolo.unregisterChunk(key);
    this.loaded.delete(key);
    this.lastForestSig = '';
  }
}
