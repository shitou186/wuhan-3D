import * as THREE from 'three';
import { HeroLandmarkMeta, VisualStyle } from '../../types/wuhan';
import { buildTerraces, buildTowerFloors, windowScreens } from './TowerArchitecture';
import { MaterialLibrary } from '../MaterialLibrary';
import { createHeroEzTree } from '../VegetationBuilder';

// Secondary pavilion roofs on the Snake Hill axis. The main tower uses
// individually curved tile sectors and galleries in TowerArchitecture.
function createCurvedOctagonalRoof(
  innerR: number,
  outerR: number,
  height: number,
  flareUp: number,
  isPyramidalCap = false
): THREE.BufferGeometry {
  const sides = 8;
  const radialSegs = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let s = 0; s <= sides; s++) {
    const ang = (s / sides) * Math.PI * 2 + Math.PI / 8;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    for (let r = 0; r <= radialSegs; r++) {
      const t = r / radialSegs; // 0 = top/inner, 1 = outer eave tip
      const rad = THREE.MathUtils.lerp(isPyramidalCap ? 0.15 : innerR, outerR, t);
      // Graceful Chinese roof concavity + dramatic corner upward kick at outer 25%
      const drop = height * Math.pow(t, 1.38);
      const kick = Math.pow(Math.max(0, (t - 0.62) / 0.38), 2.1) * flareUp;
      const y = height - drop + kick;
      pos.push(cosA * rad, y, sinA * rad);
      uv.push(s * 1.4, t * 2.2);
    }
  }

  const stride = radialSegs + 1;
  for (let s = 0; s < sides; s++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = s * stride + r;
      const b = (s + 1) * stride + r;
      const c = s * stride + (r + 1);
      const d = (s + 1) * stride + (r + 1);
      // Upper roof surface
      idx.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Build a curved hip-and-gable Baosha projecting porch roof (四出抱厦飞檐小顶). */
function createBaoshaRoof(width: number, depth: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth, 6, 2, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(x) / (width * 0.5);
    const nz = Math.abs(z) / (depth * 0.5);
    if (y > 0) {
      // Taper ridge inward along Z and peak along X
      pos.setX(i, x * 0.25);
      pos.setZ(i, z * 0.72);
      pos.setY(i, height * 0.65);
    } else {
      // Upturn the outer four eave corners gracefully
      const cornerFlare = Math.pow(nx * nz, 1.5) * 1.15;
      pos.setY(i, -height * 0.35 + cornerFlare);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// Sculptural ancient pines around Yellow Crane Tower powered by real EZ-Tree Pine presets!
function addGnarledPine(parent: THREE.Group, x: number, y: number, z: number, scale = 1.0): void {
  const seed = (Math.abs(Math.round(x * 31 + z * 17)) % 997) + 11;
  const preset = seed % 2 === 0 ? 'Pine Large' : 'Pine Medium';
  const tint = seed % 3 === 0 ? '#244e2b' : seed % 3 === 1 ? '#2e5d33' : '#356838';
  const tree = createHeroEzTree(preset, 10.5 * scale, tint, seed);
  tree.position.set(x, y, z);
  tree.rotation.y = x * 1.7 + z * 0.6;
  parent.add(tree);
}

export class YellowCraneTowerAxis {
  public readonly group = new THREE.Group();
  private readonly floodLights: THREE.PointLight[] = [];
  private readonly windows = windowScreens();
  private readonly eavesGlowMat: THREE.MeshStandardMaterial;

  constructor(meta: HeroLandmarkMeta, mats: MaterialLibrary) {
    this.group.name = 'hero_yellow_crane_tower_axis';

    this.eavesGlowMat = new THREE.MeshStandardMaterial({
      color: '#ad5820',
      emissive: new THREE.Color('#ffaa28'),
      emissiveIntensity: 0,
      roughness: 0.35,
    });

    // 1) Main Yellow Crane Tower sculpted at exact Snake Hill summit ENU coordinate
    const tower = this.buildYellowCraneTower(meta, mats);
    this.group.add(tower);

    // 2) Coordinated Snake Hill Park Axis micro-landscape elements
    const subs = meta.sub_elements_enu || {};

    if (subs.baiyun_pavilion) {
      this.group.add(this.buildBaiyunPavilion(subs.baiyun_pavilion, mats));
    }
    if (subs.shengxiang_pagoda) {
      this.group.add(this.buildShengxiangPagoda(subs.shengxiang_pagoda, mats));
    }
    if (subs.millennium_bell) {
      this.group.add(this.buildMillenniumBellPavilion(subs.millennium_bell, mats));
    }
    if (subs.west_archway) {
      this.group.add(this.buildWestArchway(subs.west_archway, mats));
    }

    // 3) Axial Snake Hill promenade stone pavement connecting West Archway -> Yellow Crane Tower -> Bell -> Baiyun
    this.buildSnakeHillSpinePath(meta, subs, mats);
  }

  private buildYellowCraneTower(meta: HeroLandmarkMeta, mats: MaterialLibrary): THREE.Group {
    const g = new THREE.Group();
    const baseY = meta.ground_y + 1.5;
    // Deep retaining wall descends well below lowest slope point -> ZERO floating corners!
    const retainBottom = meta.min_ground_y - 10.0;
    const retainH = baseY - retainBottom;

    g.position.set(meta.x, baseY, meta.z);

    buildTerraces(g, retainH, mats);
    buildTowerFloors(g, mats, this.windows, this.eavesGlowMat);

    const yStart = 8;
    const floodA = new THREE.PointLight('#ffae38', 0, 140, 1.4);
    floodA.position.set(0, yStart + 18, 24);
    g.add(floodA);
    const floodB = new THREE.PointLight('#ffae38', 0, 140, 1.4);
    floodB.position.set(-22, yStart + 26, -12);
    g.add(floodB);
    this.floodLights.push(floodA, floodB);

    return g;
  }

  /** East Peak of Snake Hill: Baiyun Pavilion (白云阁 — 4-tier octagonal pavilion) */
  private buildBaiyunPavilion(
    loc: { x: number; z: number; ground_y: number; min_ground_y: number },
    mats: MaterialLibrary
  ): THREE.Group {
    const g = new THREE.Group();
    const baseY = loc.ground_y + 1.0;
    const retainH = Math.max(4, baseY - (loc.min_ground_y - 6));
    g.position.set(loc.x, baseY, loc.z);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(24, retainH + 3.0, 24), mats.stonePlinthHeroMat);
    plinth.position.y = -retainH * 0.5 + 1.5;
    g.add(plinth);

    const baiyunWallMat = new THREE.MeshStandardMaterial({ color: '#ddd4c2', roughness: 0.68 });
    const specs = [
      { y: 3.0, h: 4.8, r: 8.2, out: 13.0 },
      { y: 8.1, h: 4.4, r: 6.7, out: 11.0 },
      { y: 12.8, h: 4.0, r: 5.4, out: 9.2 },
      { y: 17.0, h: 3.8, r: 4.2, out: 7.5 },
    ];
    specs.forEach((sp, i) => {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(sp.r, sp.r * 1.02, sp.h, 8),
        baiyunWallMat
      );
      body.position.y = sp.y + sp.h * 0.5;
      body.castShadow = true;
      g.add(body);

      for (let c = 0; c < 8; c++) {
        const a = (c / 8) * Math.PI * 2 + Math.PI / 8;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, sp.h, 6), mats.vermilionWoodMat);
        col.position.set(Math.cos(a) * (sp.r + 0.6), sp.y + sp.h * 0.5, Math.sin(a) * (sp.r + 0.6));
        g.add(col);
      }

      const roof = new THREE.Mesh(
        createCurvedOctagonalRoof(sp.r * 0.85, sp.out, i === 3 ? 4.4 : 2.5, 1.3, i === 3),
        mats.roofGreyTileHeroMat
      );
      roof.position.y = sp.y + sp.h - 0.2;
      roof.castShadow = true;
      g.add(roof);
    });

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.8, 8), mats.goldAccentMat);
    spire.position.y = 26.2;
    g.add(spire);

    addGnarledPine(g, -13, 0, 10, 0.95);
    addGnarledPine(g, 13, 0, -10, 1.05);
    return g;
  }

  /** West Slope of Yellow Crane Tower: Shengxiang Pagoda (胜像宝塔 — Yuan-dynasty white Tibetan dagoba) */
  private buildShengxiangPagoda(
    loc: { x: number; z: number; ground_y: number; min_ground_y: number },
    mats: MaterialLibrary
  ): THREE.Group {
    const g = new THREE.Group();
    const baseY = loc.ground_y + 0.8;
    const retainH = Math.max(4, baseY - (loc.min_ground_y - 6));
    g.position.set(loc.x, baseY, loc.z);

    const foundation = new THREE.Mesh(new THREE.BoxGeometry(11, retainH, 11), mats.stonePlinthHeroMat);
    foundation.position.y = -retainH * 0.5;
    g.add(foundation);

    const sumeru = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.2, 7.2), mats.marblePlinthMat);
    sumeru.position.y = 1.6;
    sumeru.castShadow = true;
    g.add(sumeru);

    // Classic white inverted-bowl Dagoba body (覆钵)
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 12), mats.marblePlinthMat);
    bowl.scale.set(1, 1.18, 1);
    bowl.position.y = 5.6;
    bowl.castShadow = true;
    g.add(bowl);

    // 13-ring conical spire (十三天) + gilded umbrella finial
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.55, 4.4, 12), mats.marblePlinthMat);
    spire.position.y = 10.6;
    g.add(spire);

    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 1.2, 1.8, 10), mats.goldAccentMat);
    finial.position.y = 13.4;
    g.add(finial);

    return g;
  }

  /** Millennium Auspicious Bell Pavilion (千禧吉祥钟亭) */
  private buildMillenniumBellPavilion(
    loc: { x: number; z: number; ground_y: number; min_ground_y: number },
    mats: MaterialLibrary
  ): THREE.Group {
    const g = new THREE.Group();
    const baseY = loc.ground_y + 0.6;
    const retainH = Math.max(3, baseY - (loc.min_ground_y - 5));
    g.position.set(loc.x, baseY, loc.z);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.8, 8.6, retainH + 1.8, 6), mats.marblePlinthMat);
    plinth.position.y = -retainH * 0.5 + 0.9;
    g.add(plinth);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 8), mats.vermilionWoodMat);
      col.position.set(Math.cos(a) * 5.2, 4.4, Math.sin(a) * 5.2);
      g.add(col);
    }

    // Hanging bronze giant bell inside pavilion
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.85, 3.0, 12),
      new THREE.MeshStandardMaterial({ color: '#47392b', roughness: 0.45, metalness: 0.68 })
    );
    bell.position.y = 3.8;
    g.add(bell);

    const roof = new THREE.Mesh(createCurvedOctagonalRoof(0.2, 8.4, 3.8, 1.35, true), mats.roofGoldTileMat);
    roof.position.y = 6.9;
    roof.castShadow = true;
    g.add(roof);
    return g;
  }

  /** Traditional Chinese 4-pillar Ceremonial Archway ("三楚一楼" 牌坊) */
  private buildWestArchway(
    loc: { x: number; z: number; ground_y: number; min_ground_y: number },
    mats: MaterialLibrary
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(loc.x, loc.ground_y, loc.z);
    g.rotation.y = Math.PI * 0.5; // Faces West-East axis

    const xs = [-6.2, -2.4, 2.4, 6.2];
    xs.forEach((px, i) => {
      const h = i === 1 || i === 2 ? 10.2 : 8.0;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.46, h + 4, 8), mats.vermilionWoodMat);
      pillar.position.set(px, h * 0.5 - 2.0, 0);
      pillar.castShadow = true;
      g.add(pillar);
    });

    const beam = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.4, 1.0), mats.vermilionWoodMat);
    beam.position.set(0, 7.6, 0);
    g.add(beam);

    const centerRoof = new THREE.Mesh(createBaoshaRoof(6.8, 3.2, 2.2), mats.roofGoldTileMat);
    centerRoof.position.set(0, 10.6, 0);
    g.add(centerRoof);
    for (const side of [-1, 1]) {
      const sideRoof = new THREE.Mesh(createBaoshaRoof(4.6, 2.6, 1.8), mats.roofGoldTileMat);
      sideRoof.position.set(side * 4.5, 8.4, 0);
      g.add(sideRoof);
    }
    return g;
  }

  /** Stepped stone promenade linking the Snake Hill Park axial landmarks */
  private buildSnakeHillSpinePath(
    meta: HeroLandmarkMeta,
    subs: Record<string, { x: number; z: number; ground_y: number }>,
    mats: MaterialLibrary
  ): void {
    const waypoints: THREE.Vector3[] = [];
    if (subs.west_archway) waypoints.push(new THREE.Vector3(subs.west_archway.x, subs.west_archway.ground_y + 0.5, subs.west_archway.z));
    if (subs.shengxiang_pagoda) waypoints.push(new THREE.Vector3(subs.shengxiang_pagoda.x, subs.shengxiang_pagoda.ground_y + 0.5, subs.shengxiang_pagoda.z));
    waypoints.push(new THREE.Vector3(meta.x, meta.ground_y + 0.8, meta.z));
    if (subs.millennium_bell) waypoints.push(new THREE.Vector3(subs.millennium_bell.x, subs.millennium_bell.ground_y + 0.5, subs.millennium_bell.z));
    if (subs.baiyun_pavilion) waypoints.push(new THREE.Vector3(subs.baiyun_pavilion.x, subs.baiyun_pavilion.ground_y + 0.5, subs.baiyun_pavilion.z));

    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      const diff = b.clone().sub(a);
      const horiz = Math.hypot(diff.x, diff.z);
      const len = diff.length();
      if (len < 12) continue;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.8, len), mats.marblePlinthMat);
      slab.position.copy(a).add(b).multiplyScalar(0.5);
      slab.position.y -= 0.7;
      slab.rotation.order = 'YXZ';
      slab.rotation.y = Math.atan2(diff.x, diff.z);
      slab.rotation.x = -Math.atan2(diff.y, horiz);
      slab.receiveShadow = true;
      this.group.add(slab);
    }
  }

  private style: VisualStyle = 'realistic';

  public setStyle(style: VisualStyle): void {
    this.style = style;
    const ind = style === 'industrial';
    const cp = style === 'cyberpunk';
    this.windows.emissive.set(ind ? '#cce6ff' : cp ? '#00eeff' : '#ffac46');
    this.eavesGlowMat.color.set(ind ? '#3c4a58' : cp ? '#1a2432' : '#ad5820');
    this.eavesGlowMat.emissive.set(ind ? '#b8dcff' : cp ? '#ff2488' : '#ffaa28');
    for (let i = 0; i < this.floodLights.length; i++) {
      this.floodLights[i].color.set(ind ? '#d8eeff' : cp ? (i % 2 === 0 ? '#00e8ff' : '#ff2488') : '#ffae38');
    }
  }

  public setNightFactor(f: number): void {
    const cp = this.style === 'cyberpunk';
    this.windows.emissiveIntensity = Math.max(cp ? 1.85 : 0, f * (cp ? 2.6 : 1.98));
    this.eavesGlowMat.emissiveIntensity = Math.max(cp ? 1.65 : 0, f * (cp ? 2.4 : 1.48));
    for (const light of this.floodLights) {
      light.intensity = f * (cp ? 240 : 195);
    }
  }
}
