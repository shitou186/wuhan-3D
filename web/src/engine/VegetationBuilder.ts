import * as THREE from 'three';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';
import { ChunkData } from '../types/wuhan';
import { AtmosphereSystem } from './AtmosphereSystem';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * EZ-Tree 15-Preset Global Instanced Forest Engine for Wuhan 3D — Full 4-Season & Weather Adapted.
 *
 * Uses all 15 built-in `@dgreenheck/ez-tree` species presets mapped across Wuhan's 4 ecological zones:
 *   - eco=0 山体复层密林 (Sheshan/Guishan/Luojia/Moshan/Hongshan):
 *       Pine Large/Medium/Small (evergreen), Oak Large (autumn crimson), Oak Medium (autumn gold), Bush 1 (evergreen)
 *   - eco=1 湖堤与滨江林带 (East Lake causeways, islands, Jiangtan riverfront):
 *       Aspen Large/Medium (autumn metasequoia copper), Ash Medium (autumn gold), Bush 2 (autumn crimson)
 *   - eco=2 武汉特色樱花林 (WHU Cherry Blossom Ave, Moshan Cherry Garden, Qingchuan):
 *       Oak Small (spring pink Sakura -> summer jade -> autumn apricot -> winter bare), Bush 3 (Sakura shrub)
 *   - eco=3 城市公园与法桐行道树 (Boulevards, Zhongshan Park, Jiefang Park):
 *       Oak Medium, Ash Large/Small (ginkgo/plane gold), Aspen Small (copper-amber)
 *
 * Climate adaptation:
 *   - Spring: fresh Qinglv greens + luminous Wuhan pink cherry blossoms
 *   - Summer: deep lush dense emerald canopies (Sakura turns full summer green)
 *   - Autumn: vivid crimson maples + radiant ginkgo/plane gold + metasequoia copper + evergreen pines
 *   - Winter: deciduous EZ-Trees drop leaves exposing bare wintry branches; evergreen pines stay dark green
 *   - Rain:   rain-soaked wet foliage darkening + stronger wind-driven rain gusts
 *   - Snow:   upper-canopy patchy snow caps (works on EZ-Tree crossed leaf billboards, hero pines & LOD1!)
 */

export type EzPresetName = keyof typeof TreePreset;

type ClimateGuild = 'evergreen' | 'crimson' | 'gold' | 'copper' | 'sakura';

const GUILD_CODE: Record<ClimateGuild, number> = {
  evergreen: 0,
  crimson: 1,
  gold: 2,
  copper: 3,
  sakura: 4,
};

interface SpeciesSpec {
  id: string;
  preset: EzPresetName;
  leafTintHex: string;
  barkTintHex: string;
  leafScaleBoost: number;
  maxInstances: number;
  widthBias: number;
  guild: ClimateGuild;
}

/** 15 Wuhan-adapted species entries covering all 15 EZ-Tree built-in tree & bush presets! */
const SPECIES_SPECS: SpeciesSpec[] = [
  // Mountain evergreen conifers & broadleaf forest (eco 0)
  { id: 'pine_large',   preset: 'Pine Large',   leafTintHex: '#b4dbb0', barkTintHex: '#a89280', leafScaleBoost: 2.35, maxInstances: 4200, widthBias: 1.15, guild: 'evergreen' },
  { id: 'pine_medium',  preset: 'Pine Medium',  leafTintHex: '#c2e4bc', barkTintHex: '#ad9886', leafScaleBoost: 2.35, maxInstances: 4200, widthBias: 1.15, guild: 'evergreen' },
  { id: 'pine_small',   preset: 'Pine Small',   leafTintHex: '#cdeac6', barkTintHex: '#b29c8a', leafScaleBoost: 2.30, maxInstances: 2800, widthBias: 1.15, guild: 'evergreen' },
  { id: 'oak_large',    preset: 'Oak Large',    leafTintHex: '#b8dfa8', barkTintHex: '#9e8c7e', leafScaleBoost: 2.25, maxInstances: 3600, widthBias: 1.25, guild: 'crimson' },
  { id: 'oak_medium',   preset: 'Oak Medium',   leafTintHex: '#cce9b8', barkTintHex: '#a49284', leafScaleBoost: 2.25, maxInstances: 4500, widthBias: 1.25, guild: 'gold' },
  { id: 'bush_1',       preset: 'Bush 1',       leafTintHex: '#bfe3b4', barkTintHex: '#9c8a7c', leafScaleBoost: 2.35, maxInstances: 2200, widthBias: 1.35, guild: 'evergreen' },
  // Lakeside riparian metasequoia, willows & shoreline shrubs (eco 1)
  { id: 'aspen_large',  preset: 'Aspen Large',  leafTintHex: '#c4ebb6', barkTintHex: '#c8bfb2', leafScaleBoost: 2.95, maxInstances: 3200, widthBias: 0.92, guild: 'copper' },
  { id: 'aspen_medium', preset: 'Aspen Medium', leafTintHex: '#d2f0c0', barkTintHex: '#cdc4b7', leafScaleBoost: 2.95, maxInstances: 3200, widthBias: 0.92, guild: 'copper' },
  { id: 'ash_medium',   preset: 'Ash Medium',   leafTintHex: '#c8e8b8', barkTintHex: '#aa9a8c', leafScaleBoost: 2.45, maxInstances: 3200, widthBias: 1.22, guild: 'gold' },
  { id: 'bush_2',       preset: 'Bush 2',       leafTintHex: '#d0eebc', barkTintHex: '#a59587', leafScaleBoost: 2.50, maxInstances: 2600, widthBias: 1.32, guild: 'crimson' },
  // Urban boulevard plane trees & park trees (eco 3)
  { id: 'ash_large',    preset: 'Ash Large',    leafTintHex: '#c2e4b2', barkTintHex: '#ab9b8d', leafScaleBoost: 2.40, maxInstances: 3200, widthBias: 1.25, guild: 'gold' },
  { id: 'ash_small',    preset: 'Ash Small',    leafTintHex: '#d2ecb8', barkTintHex: '#b0a092', leafScaleBoost: 2.45, maxInstances: 2800, widthBias: 1.20, guild: 'gold' },
  { id: 'aspen_small',  preset: 'Aspen Small',  leafTintHex: '#d6f0be', barkTintHex: '#cabfb2', leafScaleBoost: 2.85, maxInstances: 2400, widthBias: 0.98, guild: 'copper' },
  // Wuhan signature cherry blossom sakura (eco 2) — built from EZ-Tree Oak Small & Bush 3!
  { id: 'sakura_oak',   preset: 'Oak Small',    leafTintHex: '#ffffff', barkTintHex: '#8d756b', leafScaleBoost: 2.45, maxInstances: 1600, widthBias: 1.28, guild: 'sakura' },
  { id: 'sakura_bush',  preset: 'Bush 3',       leafTintHex: '#ffffff', barkTintHex: '#947c72', leafScaleBoost: 2.50, maxInstances: 1200, widthBias: 1.35, guild: 'sakura' },
];

// Ecological Zone -> indices in SPECIES_SPECS
// Balanced seasonal mix: evergreen pines (~33%) + crimson/gold/copper broadleafs (~45%)
// + Wuhan spring cherry/peach blossom trees (~22%) so Spring blooms across Snake Hill,
// East Lake, Jiangtan & WHU, then turns 100% lush deep emerald in Summer!
const ECO_SPECIES_MAP: number[][] = [
  [0, 1, 3, 3, 4, 4, 5, 10, 13],     // eco=0 Mountain Forest (Pine/Bush 1 evergreens + Oak/Ash broadleafs + spring blossom accents)
  [6, 7, 8, 9, 14],                  // eco=1 Lakeside Riparian (Aspen/Ash willows & metasequoias + lakeside spring peach/cherry blossoms)
  [13, 14],                          // eco=2 Wuhan Cherry Blossom (100% Sakura Oak Small + Sakura Bush 3)
  [4, 10, 11, 12, 3, 13],            // eco=3 Urban Park & Boulevards (Gold Ash/Oak/Aspen + spring flowering park trees)
];

export interface BuiltSpeciesPrototype {
  spec: SpeciesSpec;
  normRadius: number;
  branchGeo: THREE.BufferGeometry;
  leafGeo: THREE.BufferGeometry;
  branchMat: THREE.MeshStandardMaterial;
  leafMat: THREE.MeshStandardMaterial;
  branchInst: THREE.InstancedMesh;
  leafInst: THREE.InstancedMesh;
}

interface TreeRecord {
  x: number;
  y: number;
  z: number;
  h: number;
  r: number;
  eco: number;
  speciesIdx: number;
  seed: number;
}

function normalizeUnitHeight(
  branchGeo: THREE.BufferGeometry,
  leafGeo: THREE.BufferGeometry
): number {
  branchGeo.computeBoundingBox();
  leafGeo.computeBoundingBox();
  const box = new THREE.Box3();
  if (branchGeo.boundingBox) box.union(branchGeo.boundingBox);
  if (leafGeo.boundingBox) box.union(leafGeo.boundingBox);

  const minY = box.min.y;
  const spanY = Math.max(1.0, box.max.y - minY);
  const scale = 1.0 / spanY;

  const mat = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(
    new THREE.Matrix4().makeTranslation(0, -minY, 0)
  );
  branchGeo.applyMatrix4(mat);
  leafGeo.applyMatrix4(mat);

  const spanX = (box.max.x - box.min.x) * scale * 0.5;
  const spanZ = (box.max.z - box.min.z) * scale * 0.5;
  return Math.max(0.24, (spanX + spanZ) * 0.5);
}

/** Build gamma-aware linear-space 4-season GLSL color shader snippet for an EZ-Tree climate guild. */
function buildGuildSeasonGlsl(guild: ClimateGuild): string {
  const indMute = /* glsl */ `
    if (uIndustrialFactor > 0.001) {
      float iLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 frostTint = vec3(iLum * 0.62) * vec3(0.76, 0.84, 0.92);
      float capFrost = smoothstep(0.45, 0.92, vLocalY) * 0.12;
      frostTint = mix(frostTint, vec3(0.56, 0.65, 0.74), capFrost);
      diffuseColor.rgb = mix(diffuseColor.rgb, frostTint, uIndustrialFactor * 0.88);
    }
    if (uCyberpunkFactor > 0.001) {
      float cLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 wetDark = vec3(cLum * 0.28) * vec3(0.44, 0.72, 0.74);
      diffuseColor.rgb = mix(diffuseColor.rgb, wetDark, uCyberpunkFactor * 0.92);
    }
  `;
  if (guild === 'evergreen') {
    return /* glsl */ `
      vec3 spCol = diffuseColor.rgb * vec3(1.10, 1.24, 0.80);
      vec3 suCol = diffuseColor.rgb * vec3(0.50, 0.86, 0.66);
      vec3 auCol = diffuseColor.rgb * vec3(0.74, 0.86, 0.72);
      vec3 wiCol = diffuseColor.rgb * vec3(0.62, 0.78, 0.74);
      diffuseColor.rgb = spCol * uSeason.x + suCol * uSeason.y + auCol * uSeason.z + wiCol * uSeason.w;
      ${indMute}
    `;
  }
  if (guild === 'sakura') {
    return /* glsl */ `
      float gLum = pow(clamp(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.0, 1.0), 0.45);
      float tL = smoothstep(0.12, 0.74, gLum);
      vec3 spCol = mix(vec3(0.90, 0.44, 0.62), vec3(1.00, 0.86, 0.94), tL);
      vec3 suCol = diffuseColor.rgb * vec3(0.46, 0.88, 0.56);
      vec3 auCol = mix(vec3(0.42, 0.07, 0.02), vec3(0.98, 0.34, 0.07), tL);
      vec3 wiCol = vec3(0.36, 0.28, 0.22);
      diffuseColor.rgb = spCol * uSeason.x + suCol * uSeason.y + auCol * uSeason.z + wiCol * uSeason.w;
      ${indMute}
    `;
  }
  const autumnMap =
    guild === 'crimson'
      ? `mix(vec3(0.34, 0.03, 0.015), vec3(0.96, 0.15, 0.035), tL)`
      : guild === 'gold'
      ? `mix(vec3(0.46, 0.22, 0.015), vec3(1.00, 0.72, 0.06), tL)`
      : `mix(vec3(0.40, 0.09, 0.02), vec3(0.96, 0.38, 0.05), tL)`;
  return /* glsl */ `
    float gLum = pow(clamp(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.0, 1.0), 0.45);
    float tL = smoothstep(0.12, 0.74, gLum);
    // Spring: luminous tender yellow-green new buds ("嫩绿鹅黄") vs Summer: deep saturated forest-viridian shade ("浓荫苍翠")!
    vec3 spCol = diffuseColor.rgb * vec3(1.22, 1.44, 0.54);
    vec3 suCol = diffuseColor.rgb * vec3(0.42, 0.86, 0.58);
    vec3 auCol = ${autumnMap};
    vec3 wiCol = vec3(0.38, 0.30, 0.22);
    diffuseColor.rgb = spCol * uSeason.x + suCol * uSeason.y + auCol * uSeason.z + wiCol * uSeason.w;
    ${indMute}
  `;
}

/** Upper-canopy snow accumulation snippet designed specifically for EZ-Tree crossed leaf cards. */
const EZ_LEAF_SNOW_GLSL = /* glsl */ `
  if (uSnow > 0.001) {
    float snPatch = 0.6 * weatherNoise(vLeafWorldPos.xz * 0.24) + 0.4 * weatherNoise(vLeafWorldPos.xz * 1.65);
    float crownTop = smoothstep(0.24, 0.82, vLocalY + (snPatch - 0.5) * 0.34);
    float snowAmt = uSnow * crownTop * (0.76 + 0.24 * snPatch);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.95), snowAmt);
    roughnessFactor = mix(roughnessFactor, 0.92, snowAmt);
    metalnessFactor *= 1.0 - snowAmt;
  }
`;

/** Build an Instancing-safe EZ-Tree prototype from an official TreePreset with full 4-season & weather support. */
function buildEzTreePrototype(
  spec: SpeciesSpec,
  windUniform: { value: number },
  surfaces: SurfaceWeather,
  seedOffset: number
): {
  normRadius: number;
  branchGeo: THREE.BufferGeometry;
  leafGeo: THREE.BufferGeometry;
  branchMat: THREE.MeshStandardMaterial;
  leafMat: THREE.MeshStandardMaterial;
} {
  const tree = new Tree();
  const presetJson = structuredClone(TreePreset[spec.preset]) as any;

  presetJson.seed = (presetJson.seed || 12345) + seedOffset;
  const isEvergreen = presetJson.type === 'evergreen';
  const isAspen = spec.preset.startsWith('Aspen');
  if (presetJson.branch) {
    presetJson.branch.levels = 1;
    if (presetJson.branch.sections) {
      presetJson.branch.sections[0] = 4;
      presetJson.branch.sections[1] = 3;
      presetJson.branch.sections[2] = 2;
    }
    if (presetJson.branch.segments) {
      presetJson.branch.segments[0] = 4;
      presetJson.branch.segments[1] = 3;
      presetJson.branch.segments[2] = 3;
    }
    if (presetJson.branch.children) {
      // Rich lush EZ-Tree canopy architecture balanced cleanly for low-altitude fill-rate & 60 FPS!
      presetJson.branch.children[0] = isEvergreen
        ? 9
        : isAspen
        ? 7
        : Math.max(4, Math.min(presetJson.branch.children[0] ?? 6, 5));
      presetJson.branch.children[1] = 0;
    }
    if (isAspen && presetJson.branch.start && presetJson.branch.start[1]) {
      presetJson.branch.start[1] = Math.min(presetJson.branch.start[1], 0.30);
    }
    if (!isEvergreen && presetJson.branch.length && presetJson.branch.length[1]) {
      presetJson.branch.length[1] *= isAspen ? 2.10 : 1.45;
    }
  }
  if (presetJson.leaves) {
    presetJson.leaves.count = isEvergreen ? 4 : isAspen ? 6 : 5;
    presetJson.leaves.size = (presetJson.leaves.size ?? 4.5) * spec.leafScaleBoost * (isAspen ? 1.32 : 1.12);
  }

  tree.loadFromJson(presetJson);

  const branchGeo = tree.branchesMesh.geometry.clone();
  const leafGeo = tree.leavesMesh.geometry.clone();
  const normRadius = normalizeUnitHeight(branchGeo, leafGeo);

  const origBranchMat = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  const origLeafMat = tree.leavesMesh.material as THREE.MeshPhongMaterial;

  const branchMat = new THREE.MeshStandardMaterial({
    map: origBranchMat.map || null,
    normalMap: origBranchMat.normalMap || null,
    color: new THREE.Color(spec.barkTintHex),
    roughness: 0.90,
    metalness: 0.02,
  });

  // Instancing-safe botanical leaf material (never breaks USE_INSTANCING!)
  const leafMat = new THREE.MeshStandardMaterial({
    map: origLeafMat.map || null,
    color: new THREE.Color(spec.leafTintHex),
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.02,
  });

  const isDeciduous = spec.guild !== 'evergreen';
  const seasonColorGlsl = buildGuildSeasonGlsl(spec.guild);

  leafMat.customProgramCacheKey = () => `ezleaf_clim_${spec.id}`;
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    Object.assign(shader.uniforms, surfaces.climate.uniforms);

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
       uniform float uWindTime, uRain, uSnow;
       uniform vec4 uSeason;
       varying float vLocalY;
       varying float vLeafKeep;
       varying vec3 vLeafWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vLocalY = clamp(position.y, 0.0, 1.0);
       ${
         isDeciduous
           ? `float dropFrac = smoothstep(0.14, 0.90, uSeason.w);
              vLeafKeep = 1.0 - dropFrac * 0.96;
              // Lighter airy spring shoots -> lush fuller billowing summer foliage!
              float seasonalVigor = 0.93 * uSeason.x + 1.13 * uSeason.y + 1.00 * uSeason.z + 1.00 * uSeason.w;
              transformed.xz *= seasonalVigor;
              if (uSeason.w > 0.92) {
                transformed = vec3(0.0);
              }`
           : `vLeafKeep = 1.0;`
       }
       #ifdef USE_INSTANCING
         vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
         vLeafWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
         float swayMask = smoothstep(0.20, 1.0, position.y);
         float gust = 1.0 + uRain * 0.95 - uSnow * 0.45;
         float ph = uWindTime * (1.6 + uRain * 1.1) + instPos.x * 0.048 + instPos.z * 0.039 + position.x * 3.2;
         transformed.x += sin(ph) * 0.038 * gust * swayMask;
         transformed.z += cos(ph * 0.85) * 0.030 * gust * swayMask;
       #else
         vLeafWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
       #endif`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
       varying float vLocalY;
       varying float vLeafKeep;
       varying vec3 vLeafWorldPos;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       diffuseColor.a *= vLeafKeep;
       ${seasonColorGlsl}`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `${EZ_LEAF_SNOW_GLSL}
       #include <lights_physical_fragment>`
    );
  };

  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();

  return { normRadius, branchGeo, leafGeo, branchMat, leafMat };
}

/** Shared hero EZ-Tree materials so optimizeStaticGroup batches all Yellow Crane Tower pines into 2 Draw Calls! */
const heroEzMatCache = new Map<string, { bMat: THREE.MeshStandardMaterial; lMat: THREE.MeshStandardMaterial }>();

/** Helper for Hero Landmarks (e.g., Snake Hill ancient evergreen pines around Yellow Crane Tower). */
export function createHeroEzTree(
  presetName: EzPresetName,
  targetHeightM: number,
  leafTintHex = '#2a5a31',
  seed = 42
): THREE.Group {
  const tree = new Tree();
  const presetJson = structuredClone(TreePreset[presetName]) as any;
  const isEvergreen = presetJson.type === 'evergreen';
  presetJson.seed = seed;
  if (presetJson.branch) {
    presetJson.branch.levels = 1;
    if (presetJson.branch.sections) {
      presetJson.branch.sections[0] = 5;
      presetJson.branch.sections[1] = 3;
    }
    if (presetJson.branch.segments) {
      presetJson.branch.segments[0] = 5;
      presetJson.branch.segments[1] = 4;
    }
    if (presetJson.branch.children) {
      presetJson.branch.children[0] = isEvergreen
        ? 10
        : Math.max(4, Math.min(presetJson.branch.children[0] ?? 6, 5));
      presetJson.branch.children[1] = 0;
    }
  }
  if (presetJson.leaves) {
    presetJson.leaves.count = isEvergreen ? 4 : 5;
    presetJson.leaves.size = (presetJson.leaves.size ?? 4.5) * (isEvergreen ? 2.55 : 2.10);
  }
  tree.loadFromJson(presetJson);

  const bGeo = tree.branchesMesh.geometry.clone();
  const lGeo = tree.leavesMesh.geometry.clone();
  const normR = normalizeUnitHeight(bGeo, lGeo);

  const origB = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  const origL = tree.leavesMesh.material as THREE.MeshPhongMaterial;

  const tintCol = new THREE.Color(leafTintHex);
  const brightTint = new THREE.Color('#c6e6be').lerp(tintCol, 0.28);

  const cacheKey = `${presetName}:${leafTintHex}`;
  let shared = heroEzMatCache.get(cacheKey);
  if (!shared) {
    const bMat = new THREE.MeshStandardMaterial({
      map: origB.map || null,
      color: new THREE.Color('#a48d7b'),
      roughness: 0.90,
    });
    const lMat = new THREE.MeshStandardMaterial({
      map: origL.map || null,
      color: brightTint,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.74,
    });
    lMat.userData.surface = 'vegetation';
    // Hook full 4-season evergreen tint + snow-capping (SurfaceWeather.applyToStructures chains & supplies uniforms!)
    lMat.customProgramCacheKey = () => `hero_ezleaf_${cacheKey}`;
    lMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
         varying vec3 vHeroWorldPos;
         varying float vHeroUp;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vHeroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vHeroUp = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0);`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
         varying vec3 vHeroWorldPos;
         varying float vHeroUp;`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 hSp = diffuseColor.rgb * vec3(1.10, 1.24, 0.80);
         vec3 hSu = diffuseColor.rgb * vec3(0.50, 0.86, 0.66);
         vec3 hAu = diffuseColor.rgb * vec3(0.74, 0.86, 0.72);
         vec3 hWi = diffuseColor.rgb * vec3(0.62, 0.78, 0.74);
         diffuseColor.rgb = hSp * uSeason.x + hSu * uSeason.y + hAu * uSeason.z + hWi * uSeason.w;
         if (uIndustrialFactor > 0.001) {
           float hLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           vec3 hFrost = mix(vec3(hLum * 0.58) * vec3(0.76, 0.84, 0.92), vec3(0.54, 0.62, 0.71), vHeroUp * 0.12);
           diffuseColor.rgb = mix(diffuseColor.rgb, hFrost, uIndustrialFactor * 0.88);
         }
         if (uCyberpunkFactor > 0.001) {
           float hcLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(hcLum * 0.26) * vec3(0.44, 0.72, 0.74), uCyberpunkFactor * 0.92);
         }`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `if (uSnow > 0.001) {
           float snP = 0.6 * weatherNoise(vHeroWorldPos.xz * 0.24) + 0.4 * weatherNoise(vHeroWorldPos.xz * 1.65);
           float snH = smoothstep(0.18, 0.86, fract(vHeroWorldPos.y * 0.085) * 0.45 + vHeroUp * 0.55 + (snP - 0.5) * 0.35);
           float snA = uSnow * snH * (0.80 + 0.20 * snP);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.95), snA);
           roughnessFactor = mix(roughnessFactor, 0.92, snA);
           metalnessFactor *= 1.0 - snA;
         }
         #include <lights_physical_fragment>`
      );
    };
    shared = { bMat, lMat };
    heroEzMatCache.set(cacheKey, shared);
  }

  const g = new THREE.Group();
  const bMesh = new THREE.Mesh(bGeo, shared.bMat);
  bMesh.castShadow = true;
  bMesh.receiveShadow = true;
  const lMesh = new THREE.Mesh(lGeo, shared.lMat);
  lMesh.castShadow = true;
  lMesh.receiveShadow = true;
  g.add(bMesh, lMesh);
  const wScale = (targetHeightM * 0.42) / Math.max(0.28, normR);
  g.scale.set(wScale, targetHeightM, wScale);

  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();
  return g;
}

/** Multi-lobed organic botanical crown geometry for distant LOD1 canopy (1 single Draw Call!). */
function createDistantCanopyGeometry(): THREE.BufferGeometry {
  const lobes: [number, number, number, number, number, number, number][] = [
    [0.0, 0.72, 0.0, 0.56, 0.42, 0.56, 1.06],
    [-0.30, 0.54, 0.16, 0.42, 0.32, 0.42, 0.90],
    [0.28, 0.56, -0.18, 0.40, 0.34, 0.40, 0.94],
    [0.04, 0.46, 0.28, 0.36, 0.28, 0.36, 0.84],
  ];
  const geos: { g: THREE.BufferGeometry; shade: number }[] = [];
  let totalV = 0;
  let totalI = 0;
  for (const [x, y, z, sx, sy, sz, shade] of lobes) {
    const g = new THREE.IcosahedronGeometry(1.0, 0);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    geos.push({ g, shade });
    totalV += g.attributes.position.count;
    totalI += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const norm = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  const idx = new Uint32Array(totalI);
  let vOff = 0;
  let iOff = 0;
  for (const item of geos) {
    const g = item.g;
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
      const ao = THREE.MathUtils.clamp(0.55 + py * 0.55, 0.52, 1.14) * item.shade;
      col[(vOff + i) * 3] = ao;
      col[(vOff + i) * 3 + 1] = ao;
      col[(vOff + i) * 3 + 2] = ao;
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

export class VegetationLibrary {
  public readonly root = new THREE.Group();
  public readonly windUniform = { value: 0 };
  public readonly prototypes: BuiltSpeciesPrototype[] = [];

  private readonly surfaces: SurfaceWeather;
  private readonly lod1CanopyInst: THREE.InstancedMesh;
  private readonly lod1GuildAttr: THREE.InstancedBufferAttribute;
  private readonly maxLod1 = 42000;

  private readonly chunkTrees = new Map<string, TreeRecord[]>();
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  constructor(surfaces: SurfaceWeather) {
    this.surfaces = surfaces;
    this.root.name = 'WuhanEzTreeGlobalForest';

    // Build all 15 EZ-Tree species prototypes + their Global InstancedMesh pairs!
    SPECIES_SPECS.forEach((spec, idx) => {
      const proto = buildEzTreePrototype(spec, this.windUniform, surfaces, idx * 317);
      surfaces.apply(proto.branchMat, 'structure');
      surfaces.apply(proto.leafMat, 'vegetation');

      const branchInst = new THREE.InstancedMesh(proto.branchGeo, proto.branchMat, spec.maxInstances);
      branchInst.count = 0;
      branchInst.castShadow = false;
      branchInst.receiveShadow = true;
      branchInst.frustumCulled = false;

      const leafInst = new THREE.InstancedMesh(proto.leafGeo, proto.leafMat, spec.maxInstances);
      leafInst.setColorAt(0, this.tint.setRGB(1, 1, 1));
      leafInst.count = 0;
      leafInst.visible = false;
      // Enable crisp shadows on the 3 primary tall canopy presets only (saves shadow draw calls!)
      leafInst.castShadow = idx === 0 || idx === 3 || idx === 6;
      leafInst.receiveShadow = true;
      leafInst.frustumCulled = false;

      branchInst.visible = false;
      this.root.add(branchInst, leafInst);
      this.prototypes.push({
        spec,
        ...proto,
        branchInst,
        leafInst,
      });
    });

    // Distant LOD1 canopy InstancedMesh with full 4-season guild & snow shader (1 single Draw Call!)
    const lod1Geo = createDistantCanopyGeometry();
    this.lod1GuildAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxLod1), 1);
    lod1Geo.setAttribute('aGuild', this.lod1GuildAttr);

    const lod1Mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.02,
    });
    lod1Mat.customProgramCacheKey = () => 'ez_lod1_climate_v1';
    lod1Mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, surfaces.climate.uniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
         attribute float aGuild;
         uniform vec4 uSeason;
         varying float vGuild;
         varying float vCrownY;
         varying vec3 vLodWorldPos;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vGuild = aGuild;
         vCrownY = clamp(position.y, 0.0, 1.1);
         // In Summer, lush crowns billow fuller; in Winter, distant deciduous crowns shrink to bare twigs!
         float sumExpand = 0.94 * uSeason.x + 1.12 * uSeason.y + 1.0 * uSeason.z + 1.0 * uSeason.w;
         transformed.xz *= sumExpand;
         if (aGuild > 0.5) {
           float wKeep = mix(1.0, 0.28, smoothstep(0.18, 0.92, uSeason.w));
           transformed.xz *= wKeep;
           transformed.y *= mix(1.0, 0.62, smoothstep(0.18, 0.92, uSeason.w));
         }
         #ifdef USE_INSTANCING
           vLodWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
         #else
           vLodWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         #endif`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
         varying float vGuild;
         varying float vCrownY;
         varying vec3 vLodWorldPos;`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 cSp = vec3(0.24, 0.52, 0.24);
         vec3 cSu = vec3(0.16, 0.42, 0.19);
         vec3 cAu = vec3(0.20, 0.40, 0.22);
         vec3 cWi = vec3(0.14, 0.31, 0.22);
         if (vGuild > 3.5) {
           // Sakura: luminous cherry pink in spring -> deep lush viridian in summer -> bright autumn scarlet-orange
           cSp = vec3(0.98, 0.60, 0.76);
           cSu = vec3(0.09, 0.38, 0.17);
           cAu = vec3(0.92, 0.30, 0.09);
           cWi = vec3(0.34, 0.28, 0.23);
         } else if (vGuild > 2.5) {
           // Copper metasequoia / aspen: tender yellow-green spring -> deep forest emerald summer
           cSp = vec3(0.40, 0.72, 0.18);
           cSu = vec3(0.08, 0.36, 0.18);
           cAu = vec3(0.88, 0.32, 0.08);
           cWi = vec3(0.36, 0.29, 0.24);
         } else if (vGuild > 1.5) {
           // Gold ginkgo / plane tree / oak medium
           cSp = vec3(0.44, 0.74, 0.16);
           cSu = vec3(0.08, 0.35, 0.16);
           cAu = vec3(0.96, 0.64, 0.08);
           cWi = vec3(0.36, 0.29, 0.24);
         } else if (vGuild > 0.5) {
           // Crimson autumn oak / maple
           cSp = vec3(0.36, 0.68, 0.18);
           cSu = vec3(0.07, 0.34, 0.16);
           cAu = vec3(0.88, 0.13, 0.05);
           cWi = vec3(0.34, 0.28, 0.23);
         } else {
           // Evergreen conifers (Pine / Bush 1)
           cSp = vec3(0.24, 0.52, 0.20);
           cSu = vec3(0.07, 0.30, 0.17);
           cAu = vec3(0.14, 0.34, 0.19);
           cWi = vec3(0.12, 0.29, 0.21);
         }
         diffuseColor.rgb *= (cSp * uSeason.x + cSu * uSeason.y + cAu * uSeason.z + cWi * uSeason.w);
         if (uIndustrialFactor > 0.001) {
           float lLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           vec3 lFrost = mix(vec3(lLum * 0.62) * vec3(0.76, 0.84, 0.92), vec3(0.52, 0.60, 0.69), smoothstep(0.45, 0.92, vCrownY) * 0.10);
           diffuseColor.rgb = mix(diffuseColor.rgb, lFrost, uIndustrialFactor * 0.88);
         }
         if (uCyberpunkFactor > 0.001) {
           float lcLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lcLum * 0.28) * vec3(0.44, 0.72, 0.74), uCyberpunkFactor * 0.92);
         }`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `if (uSnow > 0.001) {
           float snP = 0.6 * weatherNoise(vLodWorldPos.xz * 0.18) + 0.4 * weatherNoise(vLodWorldPos.xz * 1.15);
           float snCap = uSnow * smoothstep(0.38, 0.88, vCrownY + (snP - 0.5) * 0.28);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.95), snCap);
           roughnessFactor = mix(roughnessFactor, 0.92, snCap);
         }
         #include <lights_physical_fragment>`
      );
    };
    surfaces.apply(lod1Mat, 'vegetation');
    this.lod1CanopyInst = new THREE.InstancedMesh(lod1Geo, lod1Mat, this.maxLod1);
    this.lod1CanopyInst.setColorAt(0, this.tint.setRGB(1, 1, 1));
    this.lod1CanopyInst.count = 0;
    this.lod1CanopyInst.visible = false;
    this.lod1CanopyInst.castShadow = false;
    this.lod1CanopyInst.receiveShadow = false;
    this.lod1CanopyInst.frustumCulled = false;
    this.root.add(this.lod1CanopyInst);
  }

  public registerChunk(key: string, chunk: ChunkData): void {
    if (this.chunkTrees.has(key)) return;
    const [x0, z0] = chunk.bounds;
    const flat = chunk.trees;
    const total = Math.floor(flat.length / 7);
    const list: TreeRecord[] = new Array(total);

    for (let i = 0; i < total; i++) {
      const idx = i * 7;
      const eco = Math.max(0, Math.min(3, flat[idx + 5] | 0));
      const seed = flat[idx + 6] | 0;
      const pool = ECO_SPECIES_MAP[eco];
      const speciesIdx = pool[(seed + i) % pool.length];

      list[i] = {
        x: x0 + flat[idx],
        y: flat[idx + 1],
        z: z0 + flat[idx + 2],
        h: flat[idx + 3],
        r: flat[idx + 4],
        eco,
        speciesIdx,
        seed,
      };
    }
    this.chunkTrees.set(key, list);
  }

  public unregisterChunk(key: string): void {
    this.chunkTrees.delete(key);
  }

  /**
   * Rebuilds Global EZ-Tree InstancedMesh buffers whenever visible LOD0 / LOD1 chunk sets change.
   * Zero per-frame allocation; renders tens of thousands of multi-species EZ-Tree trees cleanly!
   */
  public rebuildFromVisibleChunks(lod0Keys: string[], lod1Keys: string[]): void {
    const counts = new Int32Array(this.prototypes.length);

    // 1) Populate full 15-species EZ-Tree InstancedMeshes for crisp LOD0 chunks
    for (const key of lod0Keys) {
      const list = this.chunkTrees.get(key);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const pIdx = t.speciesIdx;
        const proto = this.prototypes[pIdx];
        const cur = counts[pIdx];
        if (cur >= proto.spec.maxInstances) continue;

        const sakuraBoost = t.eco === 2 ? 1.18 : 1.0;
        const scaleH = t.h * 1.15 * sakuraBoost;
        const targetRadiusM = Math.max(t.r * 1.32, scaleH * 0.40) * proto.spec.widthBias;
        const scaleW = THREE.MathUtils.clamp(targetRadiusM / proto.normRadius, scaleH * 0.88, scaleH * 2.35);

        this.dummy.position.set(t.x, t.y - 0.15, t.z);
        this.dummy.rotation.set(0, (t.seed / 255) * Math.PI * 2, 0);
        this.dummy.scale.set(scaleW, scaleH, scaleW);
        this.dummy.updateMatrix();

        proto.branchInst.setMatrixAt(cur, this.dummy.matrix);
        proto.leafInst.setMatrixAt(cur, this.dummy.matrix);

        // Subtle per-tree luminance & warmth jitter
        const j1 = ((t.seed & 15) / 15 - 0.5) * 0.18;
        const j2 = (((t.seed >> 4) & 15) / 15 - 0.5) * 0.14;
        this.tint.setRGB(0.96 + j1 * 0.25, 1.0 + j2 * 0.25, 0.96 - j1 * 0.16);
        proto.leafInst.setColorAt(cur, this.tint);
        counts[pIdx] = cur + 1;
      }
    }

    for (let i = 0; i < this.prototypes.length; i++) {
      const proto = this.prototypes[i];
      const isBush = proto.spec.preset.startsWith('Bush');
      proto.branchInst.count = isBush ? 0 : counts[i];
      proto.leafInst.count = counts[i];
      proto.branchInst.visible = !isBush && counts[i] > 0;
      proto.leafInst.visible = counts[i] > 0;
      if (!isBush) proto.branchInst.instanceMatrix.needsUpdate = true;
      proto.leafInst.instanceMatrix.needsUpdate = true;
      if (proto.leafInst.instanceColor) proto.leafInst.instanceColor.needsUpdate = true;
    }

    // 2) Populate 1 single distant LOD1 canopy InstancedMesh with per-tree climate guild!
    let l1Count = 0;
    const guildArr = this.lod1GuildAttr.array as Float32Array;
    for (const key of lod1Keys) {
      const list = this.chunkTrees.get(key);
      if (!list) continue;
      for (let i = 0; i < list.length && l1Count < this.maxLod1; i += 3) {
        const t = list[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, (t.seed / 255) * Math.PI * 2, 0);
        this.dummy.scale.set(t.r * 2.15, t.h * 1.1, t.r * 2.15);
        this.dummy.updateMatrix();
        this.lod1CanopyInst.setMatrixAt(l1Count, this.dummy.matrix);

        const guild = SPECIES_SPECS[t.speciesIdx].guild;
        guildArr[l1Count] = GUILD_CODE[guild];

        const j = ((t.seed & 15) / 15 - 0.5) * 0.20;
        this.tint.setRGB(0.96 + j * 0.30, 1.0 + j * 0.25, 0.96 - j * 0.15);
        this.lod1CanopyInst.setColorAt(l1Count, this.tint);
        l1Count++;
      }
    }
    this.lod1CanopyInst.count = l1Count;
    this.lod1CanopyInst.visible = l1Count > 0;
    this.lod1CanopyInst.instanceMatrix.needsUpdate = true;
    this.lod1GuildAttr.needsUpdate = true;
    if (this.lod1CanopyInst.instanceColor) this.lod1CanopyInst.instanceColor.needsUpdate = true;
  }

  public update(_atmo?: AtmosphereSystem, camY = 180): void {
    const { uClimateTime, uSeason } = this.surfaces.climate.uniforms;
    this.windUniform.value = uClimateTime.value;
    const winterWeight = uSeason.value.w;
    const highAerial = camY > 260;

    for (let i = 0; i < this.prototypes.length; i++) {
      const proto = this.prototypes[i];
      const isBush = proto.spec.preset.startsWith('Bush');
      const isDeciduous = proto.spec.guild !== 'evergreen';
      const hasCount = proto.leafInst.count > 0;

      // In Winter, deciduous trees keep their bare branches visible at ALL altitudes
      // while skipping leaf draw calls completely once leaves have shed!
      const showBranches = !isBush && hasCount && (!highAerial || (isDeciduous && winterWeight > 0.22));
      const showLeaves = hasCount && !(isDeciduous && winterWeight > 0.94);

      proto.branchInst.visible = showBranches;
      proto.leafInst.visible = showLeaves;
    }
  }

  public dispose(): void {
    for (const p of this.prototypes) {
      p.branchGeo.dispose();
      p.leafGeo.dispose();
      p.branchMat.dispose();
      p.leafMat.dispose();
    }
    this.lod1CanopyInst.geometry.dispose();
    (this.lod1CanopyInst.material as THREE.Material).dispose();
  }
}
