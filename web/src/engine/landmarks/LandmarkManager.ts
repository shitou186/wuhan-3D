import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HeroLandmarkMeta, VisualStyle } from '../../types/wuhan';
import { optimizeStaticGroup } from '../GeometryOptimizer';
import { MaterialLibrary } from '../MaterialLibrary';
import {
  buildBagongHouse,
  buildGuishanTVTower,
  buildJianghanCustoms,
  buildQingchuanPavilion,
  buildWuchangRedBuilding,
} from './CoreLandmarksA';
import {
  buildChutiantai,
  buildHubeiProvincialMuseum,
  buildLingbomenPier,
  buildOpticsValleyGalaxy,
  buildQintaiGrandTheater,
  buildWuhanGreenlandCenter,
  buildWuhanUniversityComplex,
} from './CoreLandmarksB';
import { YellowCraneTowerAxis } from './YellowCraneTowerAxis';

/**
 * Tier 0 Hero Landmark Manager.
 * Instantiates all handcrafted parametric Wuhan icons AND transparently checks
 * `web/public/models/<id>.glb` for drop-in custom artist GLB replacements.
 */
export class LandmarkManager {
  public readonly root = new THREE.Group();
  private readonly nightUpdaters: ((f: number) => void)[] = [];
  private readonly styleUpdaters: ((style: VisualStyle) => void)[] = [];
  private readonly localEmissiveSnapshots: {
    mat: THREE.MeshStandardMaterial;
    origEmissive: THREE.Color;
    origColor: THREE.Color;
    origEmissiveIntensity: number;
  }[] = [];
  private readonly trackedGroups: { group: THREE.Group; x: number; z: number; castNow: boolean }[] = [];
  private readonly gltfLoader = new GLTFLoader();

  constructor(heroes: HeroLandmarkMeta[], private readonly mats: MaterialLibrary) {
    this.root.name = 'WuhanHeroLandmarks';

    for (const h of heroes) {
      if (h.category === 'hero_bridge') continue; // Built by BridgeAndLakeStructureBuilder

      let builtGroup: THREE.Group | null = null;

      if (h.id === 'yellow_crane_tower') {
        const yct = new YellowCraneTowerAxis(h, mats);
        builtGroup = yct.group;
        this.nightUpdaters.push((f) => yct.setNightFactor(f));
        this.styleUpdaters.push((st) => yct.setStyle(st));
      } else {
        const builderMap: Record<string, (m: HeroLandmarkMeta, l: MaterialLibrary) => { group: THREE.Group; setNightFactor: (f: number) => void }> = {
          guishan_tv_tower: buildGuishanTVTower,
          qingchuan_pavilion: buildQingchuanPavilion,
          jianghan_customs: buildJianghanCustoms,
          bagong_house: buildBagongHouse,
          wuchang_red_building: buildWuchangRedBuilding,
          wuhan_greenland_center: buildWuhanGreenlandCenter,
          qintai_grand_theater: buildQintaiGrandTheater,
          chutiantai: buildChutiantai,
          whu_old_dormitory: buildWuhanUniversityComplex,
          hubei_provincial_museum: buildHubeiProvincialMuseum,
          optics_valley_galaxy: buildOpticsValleyGalaxy,
          lingbomen_pier: buildLingbomenPier,
        };
        const fn = builderMap[h.id];
        if (fn) {
          const res = fn(h, mats);
          builtGroup = res.group;
          this.nightUpdaters.push(res.setNightFactor);
        }
      }

      if (builtGroup) {
        optimizeStaticGroup(builtGroup);
        mats.surfaces.applyToStructures(builtGroup);
        this.snapshotLocalEmissives(builtGroup);
        this.root.add(builtGroup);
        this.trackedGroups.push({ group: builtGroup, x: h.x, z: h.z, castNow: true });
        if (h.glb_override) {
          this.tryLoadGlbOverride(h, builtGroup);
        }
      }
    }
  }

  private snapshotLocalEmissives(group: THREE.Group): void {
    const sharedMats = new Set<THREE.Material>([
      ...this.mats.facades,
      this.mats.roofFlatMat, this.mats.roofGreyTileMat, this.mats.roofRedTileMat,
      this.mats.roofGreenTileMat, this.mats.roofGoldTileMat,
      this.mats.roofGreyTileHeroMat, this.mats.roofRedTileHeroMat, this.mats.roofGreenTileHeroMat,
      this.mats.stonePlinthMat, this.mats.stonePlinthHeroMat, this.mats.marblePlinthMat,
      this.mats.vermilionWoodMat, this.mats.darkEaveMat, this.mats.goldAccentMat,
      this.mats.facadeGlassHeroMat, this.mats.crownGlowMat, this.mats.nightWarmGlowMat,
      this.mats.aviationRedMat,
    ]);
    const seen = new Set<THREE.Material>();
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (m instanceof THREE.MeshStandardMaterial && !sharedMats.has(m) && !seen.has(m)) {
          seen.add(m);
          if (m.emissive.getHex() !== 0) {
            this.localEmissiveSnapshots.push({
              mat: m,
              origEmissive: m.emissive.clone(),
              origColor: m.color.clone(),
              origEmissiveIntensity: m.emissiveIntensity,
            });
          }
        }
      }
    });
  }

  private async tryLoadGlbOverride(h: HeroLandmarkMeta, fallbackGroup: THREE.Group): Promise<void> {
    if (!h.glb_override) return;
    try {
      const head = await fetch(`./${h.glb_override}`, { method: 'HEAD' });
      const ct = head.headers.get('content-type') || '';
      if (!head.ok || ct.includes('text/html')) return;
      this.gltfLoader.load(`./${h.glb_override}`, (gltf) => {
        const model = gltf.scene;
        model.position.set(h.x, h.ground_y, h.z);
        model.rotation.y = THREE.MathUtils.degToRad(h.rotation_deg ?? 0);
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        fallbackGroup.visible = false;
        this.mats.surfaces.applyToStructures(model);
        this.root.add(model);
      });
    } catch {
      // No custom GLB override present — keep handcrafted parametric hero landmark
    }
  }

  public updateShadows(focusPos: THREE.Vector3): void {
    for (const item of this.trackedGroups) {
      const castNow = Math.hypot(item.x - focusPos.x, item.z - focusPos.z) < 1450;
      if (item.castNow !== castNow) {
        item.castNow = castNow;
        item.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.castShadow = castNow;
        });
      }
    }
  }

  public setStyle(style: VisualStyle): void {
    const ind = style === 'industrial';
    const cp = style === 'cyberpunk';
    this.localEmissiveSnapshots.forEach((snap, idx) => {
      if (ind) {
        snap.mat.emissive.set('#a8d4f8');
        if (snap.mat.emissiveMap) {
          snap.mat.color.set('#404e5c');
          snap.mat.emissiveIntensity = Math.min(snap.origEmissiveIntensity, 0.14);
        }
      } else if (cp) {
        const cyberHex = idx % 3 === 0 ? '#18b8d6' : idx % 3 === 1 ? '#e0247a' : '#e68c24';
        snap.mat.emissive.set(cyberHex);
        if (snap.mat.emissiveMap) {
          snap.mat.color.set('#16202a');
          snap.mat.emissiveIntensity = Math.min(1.45, Math.max(0.85, snap.origEmissiveIntensity));
        }
      } else {
        snap.mat.emissive.copy(snap.origEmissive);
        snap.mat.color.copy(snap.origColor);
        if (snap.mat.emissiveMap) {
          snap.mat.emissiveIntensity = snap.origEmissiveIntensity;
        }
      }
    });
    for (const fn of this.styleUpdaters) fn(style);
  }

  public setNightFactor(f: number): void {
    for (const fn of this.nightUpdaters) fn(f);
  }
}
