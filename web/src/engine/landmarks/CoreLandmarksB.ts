import * as THREE from 'three';
import type { HeroLandmarkMeta } from '../../types/wuhan';
import type { MaterialLibrary } from '../MaterialLibrary';
import type { LandmarkBuildResult } from './CoreLandmarksA';

/**
 * Core Wuhan Hero Landmarks (Part B):
 *  - Wuhan Greenland Center (武汉绿地中心 — 475.6m streamlined tri-lobe glass supertall)
 *  - Qintai Grand Theater (琴台大剧院 — sweeping folded pure-white winged roof on Moon Lake)
 *  - East Lake Moshan Chutiantai (东湖磨山楚天台 — stepped Chu-style hilltop palace)
 *  - Wuhan University Old Dormitory, Old Library & Main Archway (武汉大学老斋舍、樱顶老图与牌坊)
 *  - Hubei Provincial Museum (湖北省博物馆 — monumental symmetrical Chu-style big-roof complex)
 *  - Optics Valley Square "Galaxy" Sculpture (光谷广场星河雕塑)
 *  - East Lake Lingbomen Pier (东湖凌波门栈桥)
 */

export function buildWuhanGreenlandCenter(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_wuhan_greenland_center';
  g.position.set(meta.x, meta.ground_y, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? 24);

  const glassMat = mats.facades[0].clone();
  glassMat.roughness = 0.14;
  glassMat.metalness = 0.84;
  glassMat.envMapIntensity = 1.85;
  glassMat.vertexColors = false;

  const finMat = new THREE.MeshStandardMaterial({
    color: '#c9d7e3',
    roughness: 0.28,
    metalness: 0.72,
    emissive: new THREE.Color('#70b8ff'),
    emissiveIntensity: 0,
  });
  const crownLightMat = new THREE.MeshStandardMaterial({
    color: '#e8f4ff',
    emissive: new THREE.Color('#ffdca0'),
    emissiveIntensity: 0,
    roughness: 0.2,
  });

  // Sculpted podium base
  const podium = new THREE.Mesh(new THREE.CylinderGeometry(48, 52, 24, 6), mats.facadeGlassHeroMat);
  podium.position.y = 10;
  podium.castShadow = true;
  g.add(podium);

  // Iconic streamlined tri-lobe tapering tower (475.6 m!) built as 16 smooth progressively tapering tri-lobe tiers
  const totalH = meta.height_m ?? 475.6;
  const tiers = 18;
  const segH = (totalH - 22) / tiers;

  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const y = 20 + t * segH;
    // Aerodynamic bullet taper curve matching real Wuhan Greenland Center
    const taper = Math.pow(1.0 - frac * 0.62, 0.78);
    const coreR = 23.0 * taper;
    const lobeDist = 17.5 * taper;
    const lobeR = 13.5 * taper;

    // Central core cylinder
    const core = new THREE.Mesh(new THREE.CylinderGeometry(coreR * 0.96, coreR, segH + 0.4, 18), glassMat);
    core.position.y = y + segH * 0.5;
    core.castShadow = t < 12;
    g.add(core);

    // 3 aerodynamic rounded-triangular lobes spaced 120° apart!
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2;
      const lobe = new THREE.Mesh(
        new THREE.CylinderGeometry(lobeR * 0.94, lobeR, segH + 0.4, 12),
        glassMat
      );
      lobe.position.set(Math.cos(ang) * lobeDist, y + segH * 0.5, Math.sin(ang) * lobeDist);
      g.add(lobe);

      // Luminous vertical architectural rib along each lobe crest
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.1, segH, 1.4), finMat);
      const rPos = lobeDist + lobeR * 0.96;
      rib.position.set(Math.cos(ang) * rPos, y + segH * 0.5, Math.sin(ang) * rPos);
      rib.rotation.y = -ang;
      g.add(rib);
    }

    // Horizontal luminous wind-slot / refuge bands every 4 tiers
    if (t > 0 && t % 4 === 0) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(coreR + lobeR * 0.85, coreR + lobeR * 0.85, 2.2, 18),
        crownLightMat
      );
      band.position.y = y;
      g.add(band);
    }
  }

  // Rounded aerodynamic dome crown & illuminated spire halo
  const crown = new THREE.Mesh(
    new THREE.SphereGeometry(14.5, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
    crownLightMat
  );
  crown.scale.set(1, 1.45, 1);
  crown.position.y = totalH - 18;
  g.add(crown);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 8), mats.aviationRedMat);
  beacon.position.y = totalH + 5;
  g.add(beacon);

  return {
    group: g,
    setNightFactor: (f) => {
      glassMat.emissiveIntensity = f * 1.9;
      finMat.emissiveIntensity = f * 2.1;
      crownLightMat.emissiveIntensity = f * 2.8;
    },
  };
}

export function buildQintaiGrandTheater(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_qintai_grand_theater';
  g.position.set(meta.x, meta.ground_y, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? -8);

  const whiteWingMat = new THREE.MeshStandardMaterial({
    color: '#f2f4f7',
    roughness: 0.34,
    metalness: 0.14,
    emissive: new THREE.Color('#fff0d8'),
    emissiveIntensity: 0,
  });
  const glassWallMat = new THREE.MeshStandardMaterial({
    color: '#48769c',
    roughness: 0.12,
    metalness: 0.72,
    transparent: true,
    opacity: 0.88,
    emissive: new THREE.Color('#ffc975'),
    emissiveIntensity: 0,
  });

  // Lakeside granite reflection terrace stepping toward Moon Lake
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(118, 6.0, 82), mats.marblePlinthMat);
  terrace.position.y = 0.5;
  terrace.receiveShadow = true;
  g.add(terrace);

  // Tilted crystal glass auditorium core
  const core = new THREE.Mesh(new THREE.BoxGeometry(82, 24, 52), glassWallMat);
  core.position.set(0, 15, 0);
  core.castShadow = true;
  g.add(core);

  // Iconic sweeping folded pure-white origami winged roof ("展翼折面纯白大屋顶")!
  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(62, 3.2, 66), whiteWingMat);
  leftWing.position.set(-28, 30.5, 0);
  leftWing.rotation.z = 0.19;
  leftWing.rotation.y = -0.06;
  leftWing.castShadow = true;
  g.add(leftWing);

  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(62, 3.2, 66), whiteWingMat);
  rightWing.position.set(28, 32.5, 0);
  rightWing.rotation.z = -0.22;
  rightWing.rotation.y = 0.06;
  rightWing.castShadow = true;
  g.add(rightWing);

  // Sculpted angular white side shells framing the glass foyer
  for (const side of [-1, 1]) {
    const shell = new THREE.Mesh(new THREE.BoxGeometry(14, 27, 56), whiteWingMat);
    shell.position.set(side * 44, 15.5, 0);
    shell.rotation.z = side * -0.14;
    g.add(shell);
  }

  return {
    group: g,
    setNightFactor: (f) => {
      glassWallMat.emissiveIntensity = f * 2.1;
      whiteWingMat.emissiveIntensity = f * 0.42;
    },
  };
}

export function buildChutiantai(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_chutiantai';
  const baseY = meta.ground_y + 1.5;
  const retainH = Math.max(10, baseY - (meta.min_ground_y - 8));
  g.position.set(meta.x, baseY, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? 12);

  const chuWallMat = new THREE.MeshStandardMaterial({
    color: '#d8ceb8',
    roughness: 0.68,
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 0,
  });

  // Grand 5-tier stepped Chu-style stone mountain plinth embedded into Moshan summit
  const bastion = new THREE.Mesh(new THREE.BoxGeometry(64, retainH, 54), mats.stonePlinthHeroMat);
  bastion.position.y = -retainH * 0.5;
  g.add(bastion);

  for (let tier = 0; tier < 3; tier++) {
    const w = 56 - tier * 8;
    const d = 46 - tier * 6;
    const step = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), mats.marblePlinthMat);
    step.position.y = 1.6 + tier * 3.1;
    step.castShadow = true;
    step.receiveShadow = true;
    g.add(step);
  }

  // Grand ceremonial approach staircase descending toward East Lake
  for (let s = 0; s < 10; s++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(14, 1.0, 3.2), mats.marblePlinthMat);
    st.position.set(0, 9.0 - s * 1.1, 22 + s * 2.5);
    g.add(st);
  }

  // Main towering Chu-style palace hall (5-level interior, grand sweeping dark-tile Xieshan double roof!)
  const hall1 = new THREE.Mesh(new THREE.BoxGeometry(34, 9.5, 24), chuWallMat);
  hall1.position.y = 14.2;
  hall1.castShadow = true;
  g.add(hall1);

  for (let x = -16; x <= 16; x += 4.0) {
    for (const z of [-12.5, 12.5]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 9.5, 6), mats.vermilionWoodMat);
      col.position.set(x, 14.2, z);
      g.add(col);
    }
  }

  const roof1 = new THREE.Mesh(new THREE.ConeGeometry(28, 5.2, 4), mats.roofGreyTileHeroMat);
  roof1.scale.set(1.22, 1, 0.88);
  roof1.rotation.y = Math.PI * 0.25;
  roof1.position.y = 21.2;
  roof1.castShadow = true;
  g.add(roof1);

  const hall2 = new THREE.Mesh(new THREE.BoxGeometry(24, 8.2, 17), chuWallMat);
  hall2.position.y = 26.2;
  g.add(hall2);

  const roof2 = new THREE.Mesh(new THREE.ConeGeometry(22.5, 6.8, 4), mats.roofGreyTileHeroMat);
  roof2.scale.set(1.25, 1, 0.85);
  roof2.rotation.y = Math.PI * 0.25;
  roof2.position.y = 33.4;
  roof2.castShadow = true;
  g.add(roof2);

  return {
    group: g,
    setNightFactor: (f) => {
      chuWallMat.emissiveIntensity = f * 0.82;
    },
  };
}

export function buildWuhanUniversityComplex(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_whu_heritage';

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#d4c9b2',
    roughness: 0.7,
    emissive: new THREE.Color('#ffca72'),
    emissiveIntensity: 0,
  });

  // 1) Old Dormitory (老斋舍) & Cherry Peak Old Library (樱顶老图书馆) stepping up Luojia Hill!
  const complex = new THREE.Group();
  const baseY = meta.ground_y;
  const retainH = Math.max(10, baseY - (meta.min_ground_y - 8));
  complex.position.set(meta.x, baseY, meta.z);
  complex.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? 18);

  // Massive stone terraced retaining walls supporting Old Dormitory on Luojia slope
  const slopeRetain = new THREE.Mesh(new THREE.BoxGeometry(96, retainH, 52), mats.stonePlinthHeroMat);
  slopeRetain.position.set(0, -retainH * 0.5 + 1.5, 0);
  complex.add(slopeRetain);

  // Four symmetrical Old Dormitory green-glazed-tile blocks flanking the Hundred-Step Stairs
  for (const side of [-1, 1]) {
    const dorm = new THREE.Mesh(new THREE.BoxGeometry(36, 13.5, 18), wallMat);
    dorm.position.set(side * 25, 8.0, -8);
    dorm.castShadow = true;
    complex.add(dorm);

    const dormRoof = new THREE.Mesh(new THREE.ConeGeometry(28, 5.2, 4), mats.roofGreenTileHeroMat);
    dormRoof.scale.set(1.1, 1, 0.62);
    dormRoof.rotation.y = Math.PI * 0.25;
    dormRoof.position.set(side * 25, 17.2, -8);
    dormRoof.castShadow = true;
    complex.add(dormRoof);
  }

  // Central Hundred-Step Staircase (百步梯) rising between the dorms to Cherry Peak Library
  for (let s = 0; s < 10; s++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.4, 3.0), mats.marblePlinthMat);
    st.position.set(0, 1.5 + s * 1.4, -22 + s * 2.4);
    complex.add(st);
  }

  // Crowning Iconic Old Library (樱顶老图书馆 — octagonal green glazed-tile double Xieshan roof!)
  const libBase = new THREE.Mesh(new THREE.BoxGeometry(44, 15, 24), wallMat);
  libBase.position.set(0, 20.5, 14);
  libBase.castShadow = true;
  complex.add(libBase);

  const libOctagon = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 13.2, 10, 8), wallMat);
  libOctagon.position.set(0, 32.5, 14);
  complex.add(libOctagon);

  const libRoof = new THREE.Mesh(new THREE.ConeGeometry(16.5, 7.8, 8), mats.roofGreenTileHeroMat);
  libRoof.position.set(0, 41.2, 14);
  libRoof.castShadow = true;
  complex.add(libRoof);

  const libFlankRoof = new THREE.Mesh(new THREE.ConeGeometry(32, 4.8, 4), mats.roofGreenTileHeroMat);
  libFlankRoof.scale.set(1.12, 1, 0.66);
  libFlankRoof.rotation.y = Math.PI * 0.25;
  libFlankRoof.position.set(0, 30.2, 14);
  complex.add(libFlankRoof);

  g.add(complex);

  // 2) National Wuhan University Iconic Gate Archway (国立武汉大学牌坊) at real south-gate coordinates!
  if (meta.archway_xyz) {
    const arch = new THREE.Group();
    arch.position.set(meta.archway_xyz[0], meta.archway_xyz[1], meta.archway_xyz[2]);
    const archMat = new THREE.MeshStandardMaterial({ color: '#e6dfd0', roughness: 0.62 });
    const xs = [-11, -4.2, 4.2, 11];
    xs.forEach((px, i) => {
      const h = i === 1 || i === 2 ? 14.5 : 11.2;
      const pil = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), archMat);
      pil.position.set(px, h * 0.5, 0);
      pil.castShadow = true;
      arch.add(pil);
    });
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(24, 2.0, 1.8), archMat);
    lintel.position.set(0, 9.8, 0);
    arch.add(lintel);
    // Green-tile pagoda caps on the 3 archway bays
    const capC = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.4, 3.6), mats.roofGreenTileHeroMat);
    capC.position.set(0, 14.8, 0);
    arch.add(capC);
    for (const side of [-1, 1]) {
      const capS = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.2, 3.0), mats.roofGreenTileHeroMat);
      capS.position.set(side * 7.8, 11.5, 0);
      arch.add(capS);
    }
    g.add(arch);
  }

  return {
    group: g,
    setNightFactor: (f) => {
      wallMat.emissiveIntensity = f * 0.62;
    },
  };
}

export function buildHubeiProvincialMuseum(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_hubei_provincial_museum';
  g.position.set(meta.x, meta.ground_y, meta.z);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#cfc7b8',
    roughness: 0.68,
    emissive: new THREE.Color('#ffd38a'),
    emissiveIntensity: 0,
  });

  // Wide symmetrical granite ceremonial court
  const court = new THREE.Mesh(new THREE.BoxGeometry(165, 3.5, 115), mats.marblePlinthMat);
  court.position.y = 0.2;
  court.receiveShadow = true;
  g.add(court);

  // Three monumental symmetrical Chu-style big-roof museum halls (Main + West + East wings)
  const halls: [number, number, number, number, number][] = [
    [0, -18, 76, 20, 44],     // Central Grand Hall
    [-54, 16, 42, 16, 48],    // West Chime-Bells Pavilion
    [54, 16, 42, 16, 48],     // East Chu Culture Hall
  ];
  for (const [hx, hz, w, h, d] of halls) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 6, 3.8, d + 6), mats.stonePlinthHeroMat);
    base.position.set(hx, 3.2, hz);
    g.add(base);

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
    body.position.set(hx, 5.0 + h * 0.5, hz);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Sweeping dark-slate overhanging Chu big hip roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 8.2, 4), mats.roofGreyTileHeroMat);
    roof.scale.set((w + 8) / Math.max(w, d), 1, (d + 8) / Math.max(w, d));
    roof.rotation.y = Math.PI * 0.25;
    roof.position.set(hx, 5.0 + h + 3.8, hz);
    roof.castShadow = true;
    g.add(roof);
  }

  return {
    group: g,
    setNightFactor: (f) => {
      stoneMat.emissiveIntensity = f * 0.55;
    },
  };
}

export function buildOpticsValleyGalaxy(meta: HeroLandmarkMeta, mats?: MaterialLibrary): LandmarkBuildResult {
  const industrial = mats?.surfaces.climate.uniforms.uIndustrialFactor;
  const group = new THREE.Group();
  group.name = 'hero_optics_valley_galaxy';
  group.position.set(meta.x, meta.ground_y, meta.z);
  group.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? 0);
  const tau = 2 * Math.PI;
  const ground = 1.1;
  const material = (color: string, emissive = '#000000', metalness = 0.05) =>
    new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0, metalness, roughness: 0.52 });
  const steel = material('#f5f6fc', '#b0a4ff', 0.28);
  const lattice = material('#e4edf6', '#f0efff', 0.18);
  const stone = material('#cec4b3');
  const grass = material('#507742');
  const hedge = material('#285139');
  const glass = material('#597b8b', '#94caff', 0.35);
  const lighting = material('#e3c298', '#ffa858');
  const add = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, y = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.castShadow = mat === steel;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // CAFA's 90 m wide, 40 m high Galaxy. Estimated arch elevations
  // around the open lawn, starting at the dominant crest.
  const heights = [36.5, 1.4, 6, 1, 16, 1.2, 7, 1, 13, 1.1, 18, 1];
  const crestAngle = 4.83;
  const steps = 480;
  const rails: THREE.Vector3[][] = [];
  for (let k = -3; k <= 3; k++) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < steps; i++) {
      const a = tau * i / steps;
      const theta = a + crestAngle;
      const phase = i * heights.length / steps + 0.07 * k * Math.cos(3 * a);
      const j = Math.floor(phase);
      const h = THREE.MathUtils.lerp(
        heights[(j + heights.length) % heights.length], heights[(j + 1) % heights.length],
        (1 - Math.cos(Math.PI * (phase - j))) / 2
      );
      const u = k / 3;
      const r = 38 + u * (6 + Math.sin(3 * a));
      const y = h + 3 * (1 - u * u) + 0.55 * u * Math.sin(4 * a);
      points.push(new THREE.Vector3(r * Math.cos(theta), ground + y, r * Math.sin(theta)));
    }
    rails.push(points);
    const curve = new THREE.CatmullRomCurve3(points, true);
    add(new THREE.TubeGeometry(curve, steps, Math.abs(k) === 3 ? 0.56 : 0.23, 6, true), steel);
  }

  // Anchor each rail to its paved footing at the local minimum.
  for (const rail of rails) {
    for (let i = 0; i < steps; i++) {
      const p = rail[i];
      if (p.y > rail[(i + steps - 1) % steps].y || p.y >= rail[(i + 1) % steps].y) continue;
      const height = p.y - ground;
      const post = new THREE.CylinderGeometry(0.33, 0.55, height, 8);
      add(post.translate(p.x, ground + height / 2, p.z), steel);
    }
  }

  // Triangular cross-bracing between adjacent rails in one mesh.
  const vertices: number[] = [];
  lattice.side = THREE.DoubleSide;
  function brace(a: THREE.Vector3, b: THREE.Vector3, along: THREE.Vector3) {
    const d = along.clone().sub(a).setLength(0.075);
    for (const [p, sign] of [[a,-1], [a,1], [b,1], [b,1], [b,-1], [a,-1]] as const) {
      vertices.push(p.x + sign * d.x, p.y + sign * d.y, p.z + sign * d.z);
    }
  }
  for (let i = 0; i < steps; i++) {
    const next = (i + 1) % steps;
    for (let k = 0; k < rails.length - 1; k++) {
      const a = rails[k], b = rails[k + 1];
      brace(a[i], b[i], a[next]);
      if ((i + k) % 2) brace(a[i], b[next], a[next]);
      else brace(b[i], a[next], b[next]);
    }
  }
  const web = new THREE.BufferGeometry();
  web.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  web.computeVertexNormals();
  add(web, lattice);

  // Annular walks and segmented skylights around the central lawn.
  add(new THREE.CylinderGeometry(88, 88.5, 2, 144), grass, ground - 1);
  function arc(inner: number, outer: number, level: number, mat: THREE.MeshStandardMaterial,
               start = 0, span = tau) {
    const geo = new THREE.RingGeometry(inner, outer, Math.max(3, Math.ceil(span * 28)), 1, start, span);
    add(geo.rotateX(-Math.PI / 2), mat, ground + level);
  }
  arc(48, 50.5, 0.08, stone);
  arc(61, 64, 0.08, stone);
  arc(86, 88, 0.08, stone);
  for (let i = 0; i < 6; i++) {
    const a = tau * i / 6 - crestAngle - Math.PI / 6;
    arc(30, 47, 0.1, stone, a - 0.09, 0.18);
    arc(47, 86, 0.11, stone, a - 0.022, 0.044);
    arc(52, 55, 0.16, hedge, a + 0.08, 0.88);
    arc(55, 55.45, 0.18, lighting, a + 0.08, 0.88);
    arc(83, 85, 0.16, hedge, a + 0.05, 0.94);
    for (let j = 0; j < 12; j++) {
      const angle = a + 0.12 + j * 0.071;
      const radius = 52.8 + Math.sin(7 * j + i);
      const size = 1.45 + 0.45 * Math.cos(4 * j + i);
      const canopy = new THREE.IcosahedronGeometry(size, 1);
      canopy.scale(1.24, 0.84, 1.15);
      canopy.translate(radius * Math.cos(angle), ground + size * 0.77, -radius * Math.sin(angle));
      add(canopy, hedge);
    }
    for (const offset of [0.09, 0.57]) {
      const start = a + offset;
      arc(68, 80, 0.21, stone, start, 0.386);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 10; col++) {
          arc(68.5 + row * 2.8, 71.1 + row * 2.8, 0.26, glass, start + 0.009 + col * 0.037, 0.034);
        }
      }
      arc(80, 80.35, 0.22, lighting, start, 0.386);
    }
  }
  return {
    group,
    setNightFactor(f) {
      // Trace the seven continuous rails. Keep the fine web darker so its
      // overlapping braces don't bloom into an opaque sheet at night.
      const weight = industrial?.value ?? 0;
      steel.emissiveIntensity = THREE.MathUtils.lerp(1.35 * f, 0.045 + 0.72 * f, weight);
      lattice.emissiveIntensity = THREE.MathUtils.lerp(2.3 * f, 0.01 + 0.14 * f, weight);
      glass.emissiveIntensity = THREE.MathUtils.lerp(0.35 * f, 0.085 * f, weight);
      lighting.emissiveIntensity = THREE.MathUtils.lerp(1.65 * f, 0.055 + 0.45 * f, weight);
    },
  };
}

export function buildLingbomenPier(meta: HeroLandmarkMeta, mats: MaterialLibrary): LandmarkBuildResult {
  const g = new THREE.Group();
  g.name = 'hero_lingbomen_pier';
  // Seated directly at East Lake water elevation (19.6m) extending out into water!
  g.position.set(meta.x, 19.8, meta.z);
  g.rotation.y = THREE.MathUtils.degToRad(meta.rotation_deg ?? 24);

  const deckMat = new THREE.MeshStandardMaterial({ color: '#d8d5cc', roughness: 0.72 });
  const postGlow = new THREE.MeshStandardMaterial({
    color: '#fff2cc',
    emissive: new THREE.Color('#ffbd55'),
    emissiveIntensity: 0,
  });

  // Main lakeside boardwalk & two iconic concrete swimming piers jutting into East Lake
  const walk = new THREE.Mesh(new THREE.BoxGeometry(64, 0.9, 5.2), deckMat);
  walk.position.set(0, 0.45, 0);
  walk.receiveShadow = true;
  g.add(walk);

  for (const px of [-18, 16]) {
    const jetty = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.75, 42), deckMat);
    jetty.position.set(px, 0.35, -21);
    jetty.receiveShadow = true;
    g.add(jetty);

    // Concrete stilts standing cleanly in lakebed
    for (let z = -6; z >= -40; z -= 8.5) {
      const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.0, 6), mats.stonePlinthHeroMat);
      stilt.position.set(px, -1.6, z);
      g.add(stilt);
    }

    // End viewing lamp post
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), postGlow);
    lamp.position.set(px, 3.6, -40);
    g.add(lamp);
  }

  // Transverse connecting pier forming Lingbomen's iconic swimming pool frame in East Lake
  const cross = new THREE.Mesh(new THREE.BoxGeometry(38, 0.7, 3.2), deckMat);
  cross.position.set(-1, 0.35, -40);
  g.add(cross);

  return {
    group: g,
    setNightFactor: (f) => {
      postGlow.emissiveIntensity = f * 3.0;
    },
  };
}
