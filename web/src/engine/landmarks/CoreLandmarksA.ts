import * as THREE from 'three';
import { HeroLandmarkMeta } from '../../types/wuhan';
import { MaterialLibrary } from '../MaterialLibrary';

/**
 * Core Wuhan Hero Landmarks (Part A):
 *  - Guishan TV Tower (龟山电视塔)
 *  - Qingchuan Pavilion (晴川阁)
 *  - Jianghan Customs House (江汉关大楼)
 *  - Bagong House (巴公房子)
 *  - Wuchang 1911 Revolution Red Building (辛亥革命红楼)
 */

export interface LandmarkBuildResult {
  group: THREE.Group;
  setNightFactor: (f: number) => void;
}

export function buildGuishanTVTower(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_guishan_tv_tower';
  const baseY = meta.ground_y;
  const retainH = Math.max(8, baseY - (meta.min_ground_y - 8));
  g.position.set(meta.x, baseY, meta.z);

  const concreteMat = new THREE.MeshStandardMaterial({ color: '#d7d9dc', roughness: 0.58, metalness: 0.12 });
  const glassPodMat = new THREE.MeshStandardMaterial({
    color: '#3e6d94',
    roughness: 0.16,
    metalness: 0.78,
    emissive: new THREE.Color('#ffcf75'),
    emissiveIntensity: 0,
  });
  const ribGlowMat = new THREE.MeshStandardMaterial({
    color: '#e8eef5',
    emissive: new THREE.Color('#58b8ff'),
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const redStripeMat = new THREE.MeshStandardMaterial({ color: '#cc3126', roughness: 0.45 });

  // Grounded hilltop concrete podium & retaining foundation
  const foundation = new THREE.Mesh(new THREE.CylinderGeometry(16, 19, retainH + 6, 12), mats.stonePlinthHeroMat);
  foundation.position.y = -retainH * 0.5 + 3;
  g.add(foundation);

  const podium = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 15.2, 8, 12), concreteMat);
  podium.position.y = 7.5;
  podium.castShadow = true;
  g.add(podium);

  // Slender tapered concrete shaft (~148m)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 7.6, 146, 12), concreteMat);
  shaft.position.y = 82;
  shaft.castShadow = true;
  g.add(shaft);

  // 4 vertical nighttime LED accent ribs running up the shaft
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.65, 138, 1.2), ribGlowMat);
    rib.position.set(Math.cos(a) * 5.6, 82, Math.sin(a) * 5.6);
    rib.rotation.y = -a;
    g.add(rib);
  }

  // Iconic cantilevered flying-saucer observation sphere/pod at ~155m!
  const lowerCone = new THREE.Mesh(new THREE.CylinderGeometry(15.5, 5.2, 8.5, 24), concreteMat);
  lowerCone.position.y = 152;
  lowerCone.castShadow = true;
  g.add(lowerCone);

  const obsRing = new THREE.Mesh(new THREE.CylinderGeometry(16.2, 16.0, 5.4, 24), glassPodMat);
  obsRing.position.y = 158.8;
  g.add(obsRing);

  const upperDeck = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 15.8, 5.2, 24), concreteMat);
  upperDeck.position.y = 164.0;
  g.add(upperDeck);

  // Upper secondary pod
  const pod2 = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.8, 6.2, 16), glassPodMat);
  pod2.position.y = 171.5;
  g.add(pod2);

  // Red-and-white striped broadcast mast reaching ~221m!
  const mastBase = 175;
  for (let k = 0; k < 6; k++) {
    const segH = 7.6;
    const rBot = 2.0 - k * 0.28;
    const rTop = Math.max(0.25, rBot - 0.28);
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, segH, 8),
      k % 2 === 0 ? redStripeMat : concreteMat
    );
    seg.position.y = mastBase + k * segH + segH * 0.5;
    g.add(seg);
  }

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 8), mats.aviationRedMat);
  beacon.position.y = 222;
  g.add(beacon);

  return {
    group: g,
    setNightFactor: (f) => {
      glassPodMat.emissiveIntensity = f * 2.4;
      ribGlowMat.emissiveIntensity = f * 2.6;
    },
  };
}

export function buildQingchuanPavilion(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_qingchuan_pavilion';
  const baseY = meta.ground_y + 1.2;
  const retainH = Math.max(10, baseY - 14.0); // Plunges down Yugongji rocky cliff to Yangtze shoreline!
  g.position.set(meta.x, baseY, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? -28);

  // Dramatic Yugongji stone riverside cliff terrace
  const cliff = new THREE.Mesh(new THREE.BoxGeometry(36, retainH, 28), mats.stonePlinthHeroMat);
  cliff.position.y = -retainH * 0.5;
  cliff.receiveShadow = true;
  g.add(cliff);

  const terrace = new THREE.Mesh(new THREE.BoxGeometry(32, 3.0, 24), mats.marblePlinthMat);
  terrace.position.y = 1.5;
  g.add(terrace);

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#e3dac8',
    roughness: 0.65,
    emissive: new THREE.Color('#ffad42'),
    emissiveIntensity: 0,
  });

  // Main 2-story Qingchuan Pavilion hall with double sweeping Xieshan dark-tile roofs
  const hall1 = new THREE.Mesh(new THREE.BoxGeometry(19, 6.2, 13.5), wallMat);
  hall1.position.y = 6.1;
  hall1.castShadow = true;
  g.add(hall1);

  // Vermilion perimeter columns
  for (let x = -8.5; x <= 8.5; x += 4.25) {
    for (const z of [-7.2, 7.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6.2, 6), mats.vermilionWoodMat);
      col.position.set(x, 6.1, z);
      g.add(col);
    }
  }

  const roof1 = new THREE.Mesh(new THREE.ConeGeometry(16.2, 3.8, 4), mats.roofGreyTileHeroMat);
  roof1.scale.set(1.18, 1, 0.88);
  roof1.rotation.y = Math.PI * 0.25;
  roof1.position.y = 10.6;
  roof1.castShadow = true;
  g.add(roof1);

  const hall2 = new THREE.Mesh(new THREE.BoxGeometry(14.5, 5.2, 10.2), wallMat);
  hall2.position.y = 13.8;
  g.add(hall2);

  const roof2 = new THREE.Mesh(new THREE.ConeGeometry(13.2, 4.4, 4), mats.roofGreyTileHeroMat);
  roof2.scale.set(1.18, 1, 0.86);
  roof2.rotation.y = Math.PI * 0.25;
  roof2.position.y = 18.2;
  roof2.castShadow = true;
  g.add(roof2);

  // Flanking Yuji Palace courtyard wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(16, 5.0, 9), wallMat);
  wing.position.set(-18, 4.5, -4);
  g.add(wing);
  const wingRoof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 3.2, 4), mats.roofGreyTileHeroMat);
  wingRoof.scale.set(1.2, 1, 0.72);
  wingRoof.rotation.y = Math.PI * 0.25;
  wingRoof.position.set(-18, 8.6, -4);
  g.add(wingRoof);

  return {
    group: g,
    setNightFactor: (f) => {
      wallMat.emissiveIntensity = f * 0.95;
    },
  };
}

export function buildJianghanCustoms(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_jianghan_customs';
  g.position.set(meta.x, meta.ground_y, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? -38);

  const graniteMat = new THREE.MeshStandardMaterial({
    color: '#cdc6b6',
    roughness: 0.72,
    metalness: 0.06,
    emissive: new THREE.Color('#ffca7a'),
    emissiveIntensity: 0,
  });
  const copperDomeMat = new THREE.MeshStandardMaterial({
    color: '#4e8a78',
    roughness: 0.42,
    metalness: 0.46,
  });
  const clockFaceMat = new THREE.MeshStandardMaterial({
    color: '#fff5dc',
    emissive: new THREE.Color('#ffe099'),
    emissiveIntensity: 0.2,
    roughness: 0.3,
  });

  // Foundation plinth
  const found = new THREE.Mesh(new THREE.BoxGeometry(40, 6, 30), mats.stonePlinthHeroMat);
  found.position.y = -2.5;
  g.add(found);

  // Neoclassical 4-story granite main edifice
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(36, 20.5, 25), graniteMat);
  mainBody.position.y = 10.25;
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Classical portico pediment & Corinthian columns facing Yanjiang Ave
  for (let x = -11; x <= 11; x += 4.4) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.65, 14.5, 10), graniteMat);
    col.position.set(x, 12.2, 13.4);
    g.add(col);
  }
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(38.4, 2.0, 27.6), graniteMat);
  cornice.position.y = 21.0;
  g.add(cornice);

  // Iconic square 4-faced Clock Tower rising cleanly to ~46.3m!
  const clockTower = new THREE.Mesh(new THREE.BoxGeometry(10.2, 16.5, 10.2), graniteMat);
  clockTower.position.y = 29.8;
  clockTower.castShadow = true;
  g.add(clockTower);

  // 4 illuminated round clock faces
  for (let d = 0; d < 4; d++) {
    const face = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.35, 16), clockFaceMat);
    const a = (d * Math.PI) * 0.5;
    face.position.set(Math.sin(a) * 5.15, 32.5, Math.cos(a) * 5.15);
    face.rotation.x = Math.PI * 0.5;
    face.rotation.z = -a;
    g.add(face);
  }

  // Verdigris green copper octagonal lantern dome + weathervane spire
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.4, 3.6, 8), graniteMat);
  drum.position.y = 39.8;
  g.add(drum);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(4.0, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), copperDomeMat);
  dome.position.y = 41.2;
  g.add(dome);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 4.2, 6), copperDomeMat);
  spire.position.y = 46.2;
  g.add(spire);

  return {
    group: g,
    setNightFactor: (f) => {
      graniteMat.emissiveIntensity = f * 0.52;
      clockFaceMat.emissiveIntensity = 0.2 + f * 2.8;
    },
  };
}

export function buildBagongHouse(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_bagong_house';
  g.position.set(meta.x, meta.ground_y, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? -35);

  const redBrickMat = new THREE.MeshStandardMaterial({
    color: '#a14334',
    roughness: 0.78,
    emissive: new THREE.Color('#ff9d47'),
    emissiveIntensity: 0,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#ddd3be', roughness: 0.68 });

  // Signature acute triangular flatiron Russian heritage building
  const shape = new THREE.Shape();
  shape.moveTo(0, -24);
  shape.lineTo(18, 18);
  shape.lineTo(-18, 18);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, { depth: 17.5, bevelEnabled: false });
  extrude.rotateX(-Math.PI * 0.5);
  const body = new THREE.Mesh(extrude, redBrickMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Horizontal cream limestone stringcourses
  for (const by of [4.8, 11.2, 17.2]) {
    const bandGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.75, bevelEnabled: false });
    bandGeo.rotateX(-Math.PI * 0.5);
    bandGeo.scale(1.03, 1, 1.03);
    const band = new THREE.Mesh(bandGeo, trimMat);
    band.position.y = by;
    g.add(band);
  }

  // Signature prow rounded turret & terracotta spire dome!
  const prow = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 20.5, 14), redBrickMat);
  prow.position.set(0, 10.25, 22);
  g.add(prow);
  const dome = new THREE.Mesh(new THREE.ConeGeometry(4.6, 5.8, 12), mats.roofRedTileHeroMat);
  dome.position.set(0, 23.2, 22);
  g.add(dome);

  return {
    group: g,
    setNightFactor: (f) => {
      redBrickMat.emissiveIntensity = f * 0.42;
    },
  };
}

export function buildWuchangRedBuilding(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_wuchang_red_building';
  g.position.set(meta.x, meta.ground_y, meta.z);

  const brickMat = new THREE.MeshStandardMaterial({
    color: '#a83c2e',
    roughness: 0.76,
    emissive: new THREE.Color('#ffa64d'),
    emissiveIntensity: 0,
  });
  const whiteTrim = new THREE.MeshStandardMaterial({ color: '#ece6d8', roughness: 0.65 });

  // Ceremonial stone base & forecourt steps
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(88, 3.0, 48), mats.marblePlinthMat);
  plaza.position.y = -0.8;
  plaza.receiveShadow = true;
  g.add(plaza);

  // Symmetrical 2-story red-brick main building + E/W projecting wings
  const mainWing = new THREE.Mesh(new THREE.BoxGeometry(72, 13.5, 19), brickMat);
  mainWing.position.set(0, 7.5, -4);
  mainWing.castShadow = true;
  mainWing.receiveShadow = true;
  g.add(mainWing);

  for (const side of [-1, 1]) {
    const pav = new THREE.Mesh(new THREE.BoxGeometry(15, 14.5, 23), brickMat);
    pav.position.set(side * 30, 8.0, -2);
    pav.castShadow = true;
    g.add(pav);

    const sideRoof = new THREE.Mesh(new THREE.ConeGeometry(13.5, 5.2, 4), mats.roofRedTileHeroMat);
    sideRoof.scale.set(0.95, 1, 1.35);
    sideRoof.rotation.y = Math.PI * 0.25;
    sideRoof.position.set(side * 30, 17.8, -2);
    g.add(sideRoof);
  }

  // Iconic colonnaded front verandah with white stone arch accents
  for (let x = -22; x <= 22; x += 4.4) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 13.2, 1.1), whiteTrim);
    col.position.set(x, 7.4, 6.2);
    g.add(col);
  }
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(74, 1.1, 21), whiteTrim);
  cornice.position.set(0, 14.2, -3.5);
  g.add(cornice);

  // Main pitched red-tile roof + iconic central square clock/cupola turret
  const mainRoof = new THREE.Mesh(new THREE.BoxGeometry(66, 4.4, 17), mats.roofRedTileHeroMat);
  mainRoof.position.set(0, 16.5, -4);
  g.add(mainRoof);

  const centralPortico = new THREE.Mesh(new THREE.BoxGeometry(15, 15.8, 22), brickMat);
  centralPortico.position.set(0, 8.6, -2.5);
  g.add(centralPortico);

  const cupola = new THREE.Mesh(new THREE.BoxGeometry(8.2, 7.2, 8.2), brickMat);
  cupola.position.set(0, 19.6, -2.5);
  g.add(cupola);
  const cupolaRoof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 4.5, 4), mats.roofRedTileHeroMat);
  cupolaRoof.rotation.y = Math.PI * 0.25;
  cupolaRoof.position.set(0, 25.4, -2.5);
  g.add(cupolaRoof);

  return {
    group: g,
    setNightFactor: (f) => {
      brickMat.emissiveIntensity = f * 0.55;
    },
  };
}
