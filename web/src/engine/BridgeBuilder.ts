import * as THREE from 'three';
import {
  CausewayArchBridgeMeta,
  HeroLandmarkMeta,
  IslandPavilionMeta,
  Tier1BridgeMeta,
  VisualStyle,
} from '../types/wuhan';
import { optimizeStaticGroup } from './GeometryOptimizer';
import { MaterialLibrary } from './MaterialLibrary';

/**
 * Parametric Bridge & Lake Architecture Builder for Wuhan:
 *  - Tier 0 Hero Bridges:
 *      1. Wuhan Yangtze River Bridge (double-deck steel truss + twin Soviet-Chinese bridgehead towers + ramps)
 *      2. Yingwuzhou Yangtze River Bridge (iconic international orange 3-pylon 4-span suspension bridge)
 *  - Tier 1 Cross-River Bridges (Second Yangtze, Erqi, Yangsigang, Qingchuan Red Arch, Jianghan 1st, Yuehu, Zhiyin, Gutian, Shahu)
 *  - East Lake & Shahu Causeway White-Stone Arch Bridges
 *  - Lake Island Chinese Waterside Pavilions
 */

export class BridgeAndLakeStructureBuilder {
  private readonly nightMats: {
    mat: THREE.MeshStandardMaterial;
    origColor: THREE.Color;
    origEmissive: THREE.Color;
    indColor: string;
    indEmissive: string;
  }[] = [];

  /** Inject procedural world-space yellow-black hazard striping on bridge piers in industrial mode (0 extra Draw Calls). */
  private attachHazardStripeShader(mat: THREE.MeshStandardMaterial, cacheTag: string, minY = 16.2, maxY = 23.0): void {
    mat.customProgramCacheKey = () => `bridge_hazard_${cacheTag}`;
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `if (uIndustrialFactor > 0.001) {
           vec3 wpHz = cameraPosition - vViewPosition * mat3(viewMatrix);
           float upHz = abs((nonPerturbedNormal * mat3(viewMatrix)).y);
           float bandLow = smoothstep(${minY.toFixed(1)}, ${(minY + 0.6).toFixed(1)}, wpHz.y)
                         * (1.0 - smoothstep(${(maxY - 0.6).toFixed(1)}, ${maxY.toFixed(1)}, wpHz.y));
           float bandCap = smoothstep(32.5, 33.2, wpHz.y) * (1.0 - smoothstep(35.8, 36.5, wpHz.y));
           float hzMask = max(bandLow, bandCap * 0.85) * (1.0 - smoothstep(0.65, 0.90, upHz));
           if (hzMask > 0.01) {
             float stripe = step(0.5, fract((wpHz.x + wpHz.z + wpHz.y * 1.1) * 0.34));
             vec3 hzCol = mix(vec3(0.018, 0.022, 0.028), vec3(0.76, 0.44, 0.012), stripe);
             diffuseColor.rgb = mix(diffuseColor.rgb, hzCol, hzMask * uIndustrialFactor * 0.92);
             roughnessFactor = mix(roughnessFactor, 0.62, hzMask * uIndustrialFactor);
             metalnessFactor = mix(metalnessFactor, 0.18, hzMask * uIndustrialFactor);
           }
         }
         #include <lights_physical_fragment>`
      );
    };
  }

  private registerNightMat(
    mat: THREE.MeshStandardMaterial,
    nightMax: number,
    indColor = '#46525e',
    indEmissive = '#cde6ff'
  ): void {
    mat.userData.nightMax = nightMax;
    this.nightMats.push({
      mat,
      origColor: mat.color.clone(),
      origEmissive: mat.emissive.clone(),
      indColor,
      indEmissive,
    });
  }

  public buildAll(
    heroes: HeroLandmarkMeta[],
    tier1Bridges: Tier1BridgeMeta[],
    archBridges: CausewayArchBridgeMeta[],
    pavilions: IslandPavilionMeta[],
    mats: MaterialLibrary
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = 'WuhanBridgesAndLakeStructures';

    for (const h of heroes) {
      if (h.category !== 'hero_bridge' || !h.start_xz || !h.end_xz) continue;
      if (h.bridge_type === 'double_deck_truss') {
        root.add(this.buildWuhanYangtzeBridge(h, mats));
      } else if (h.bridge_type === 'three_pylon_orange_suspension') {
        root.add(this.buildYingwuzhouBridge(h));
      }
    }

    for (const br of tier1Bridges) {
      root.add(this.buildTier1Bridge(br));
    }

    for (const ab of archBridges) {
      root.add(this.buildCausewayArchBridge(ab, mats));
    }

    for (const pav of pavilions) {
      root.add(this.buildIslandPavilion(pav, mats));
    }

    // Batch all static bridge piers, stay cables, towers, and arch decks by material (~450 meshes -> ~14 draw calls!)
    optimizeStaticGroup(root);
    mats.surfaces.applyToStructures(root);
    return root;
  }

  private style: VisualStyle = 'realistic';

  public setStyle(style: VisualStyle): void {
    this.style = style;
    const ind = style === 'industrial';
    const cp = style === 'cyberpunk';
    this.nightMats.forEach((item, idx) => {
      if (ind) {
        item.mat.color.set(item.indColor);
        item.mat.emissive.set(item.indEmissive);
      } else if (cp) {
        const neonCols = ['#00e8ff', '#ff2488', '#ff9824'];
        const c = neonCols[idx % neonCols.length];
        item.mat.color.set('#182430');
        item.mat.emissive.set(c);
      } else {
        item.mat.color.copy(item.origColor);
        item.mat.emissive.copy(item.origEmissive);
      }
    });
  }

  public setNightFactor(f: number): void {
    const cpFloor = this.style === 'cyberpunk' ? 1.85 : 0;
    const boost = this.style === 'cyberpunk' ? 1.35 : 1.0;
    for (const item of this.nightMats) {
      item.mat.emissiveIntensity = Math.max(cpFloor, f * (item.mat.userData.nightMax ?? 2.2) * boost);
    }
  }

  private makeGlowMat(
    colorHex: string,
    emissiveHex: string,
    nightMax = 2.4,
    indColor = '#9ab4cc',
    indEmissive = '#d2ecff'
  ): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: 0,
      roughness: 0.35,
      metalness: 0.2,
    });
    this.registerNightMat(m, nightMax, indColor, indEmissive);
    return m;
  }

  private alignSpanGroup(sx: number, sz: number, ex: number, ez: number): {
    group: THREE.Group;
    length: number;
  } {
    const dx = ex - sx;
    const dz = ez - sz;
    const length = Math.hypot(dx, dz);
    const group = new THREE.Group();
    group.position.set((sx + ex) * 0.5, 0, (sz + ez) * 0.5);
    // Align local +Z along bridge span vector (sx,sz) -> (ex,ez)
    group.rotation.y = Math.atan2(dx, dz);
    return { group, length };
  }

  private addRamp(
    parent: THREE.Group,
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    width: number,
    roadMat: THREE.Material,
    pierMat: THREE.Material
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 10) return;
    const len = Math.hypot(horiz, dy);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 2.4, len), roadMat);
    deck.position.set((ax + bx) * 0.5, (ay + by) * 0.5 - 1.2, (az + bz) * 0.5);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, horiz);
    deck.rotation.order = 'YXZ';
    deck.rotation.y = yaw;
    deck.rotation.x = pitch;
    deck.castShadow = true;
    deck.receiveShadow = true;
    parent.add(deck);

    // Intermediate approach piers
    const nPiers = Math.max(2, Math.floor(horiz / 65));
    for (let i = 1; i < nPiers; i++) {
      const t = i / nPiers;
      const px = ax + dx * t;
      const py = ay + dy * t;
      const pz = az + dz * t;
      const pH = Math.max(8, py - 14);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(width * 0.55, pH, 4.2), pierMat);
      pier.position.set(px, py - 1.5 - pH * 0.5, pz);
      pier.rotation.y = yaw;
      parent.add(pier);
    }
  }

  /**
   * 1. Wuhan Yangtze River Bridge (武汉长江大桥 — 万里长江第一桥)
   * Double-deck steel Warren truss + 8 river piers + iconic Soviet-Chinese twin Bridgehead Towers.
   */
  private buildWuhanYangtzeBridge(h: HeroLandmarkMeta, mats: MaterialLibrary): THREE.Group {
    const container = new THREE.Group();
    container.name = 'hero_wuhan_yangtze_bridge';
    const [sx, sz] = h.start_xz!;
    const [ex, ez] = h.end_xz!;
    const deckY = h.deck_elevation_m ?? 46.5;
    const width = h.width_m ?? 22.5;
    const { group, length } = this.alignSpanGroup(sx, sz, ex, ez);

    const steelMat = new THREE.MeshStandardMaterial({
      color: '#535f69',
      roughness: 0.48,
      metalness: 0.65,
    });
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#4b5057',
      roughness: 0.85,
      metalness: 0.05,
    });
    roadMat.userData.surface = 'road';
    const pierStoneMat = new THREE.MeshStandardMaterial({
      color: '#b8b2a4',
      roughness: 0.78,
      metalness: 0.05,
    });
    this.attachHazardStripeShader(pierStoneMat, 'yangtze_pier', 16.5, 22.8);
    const towerCreamMat = new THREE.MeshStandardMaterial({
      color: '#dfd8c8',
      roughness: 0.62,
      metalness: 0.06,
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0,
    });
    this.registerNightMat(towerCreamMat, 0.55, '#4c5763', '#b8dcff');

    const railGlowMat = this.makeGlowMat('#f4e2b8', '#ffbb55', 2.8, '#b8d4ec', '#d8eeff');

    // Upper highway deck + lower railway deck
    const trussH = 10.2;
    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 1.8, length), roadMat);
    upperDeck.position.set(0, deckY, 0);
    upperDeck.castShadow = true;
    upperDeck.receiveShadow = true;
    group.add(upperDeck);

    const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 1.5, length), steelMat);
    lowerDeck.position.set(0, deckY - trussH, 0);
    group.add(lowerDeck);

    // Upper & lower steel truss chords on both sides
    for (const side of [-1, 1]) {
      const tx = side * (width * 0.44);
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, length), steelMat);
      topChord.position.set(tx, deckY - 0.6, 0);
      group.add(topChord);

      const botChord = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, length), steelMat);
      botChord.position.set(tx, deckY - trussH + 0.6, 0);
      group.add(botChord);

      // Continuous glowing golden necklace handrail along highway deck
      const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, length), railGlowMat);
      lightStrip.position.set(side * (width * 0.49), deckY + 1.35, 0);
      group.add(lightStrip);
    }

    // Diagonal & vertical Warren steel truss web members (InstancedMesh for ultra-low draw calls!)
    const bayLen = 16.0;
    const numBays = Math.floor(length / bayLen);
    const diagLen = Math.hypot(bayLen * 0.5, trussH);
    const diagAngle = Math.atan2(bayLen * 0.5, trussH);
    const diagGeo = new THREE.BoxGeometry(0.65, diagLen, 0.65);
    const diagInst = new THREE.InstancedMesh(diagGeo, steelMat, numBays * 4);
    const dummy = new THREE.Object3D();
    let dIdx = 0;
    for (let i = 0; i < numBays; i++) {
      const zStart = -length * 0.5 + i * bayLen;
      for (const side of [-1, 1]) {
        const tx = side * (width * 0.44);
        // Up-right diagonal
        dummy.position.set(tx, deckY - trussH * 0.5, zStart + bayLen * 0.25);
        dummy.rotation.set(diagAngle, 0, 0);
        dummy.updateMatrix();
        diagInst.setMatrixAt(dIdx++, dummy.matrix);
        // Down-right diagonal
        dummy.position.set(tx, deckY - trussH * 0.5, zStart + bayLen * 0.75);
        dummy.rotation.set(-diagAngle, 0, 0);
        dummy.updateMatrix();
        diagInst.setMatrixAt(dIdx++, dummy.matrix);
      }
    }
    diagInst.instanceMatrix.needsUpdate = true;
    group.add(diagInst);

    // 8 Classic Flared Concrete/Granite River Piers seated deep below riverbed (y=8m -> deckY-trussH)
    const numSpans = 9;
    const pierTop = deckY - trussH - 0.5;
    const pierBot = 8.0;
    const pierH = pierTop - pierBot;
    for (let i = 1; i < numSpans; i++) {
      const pz = -length * 0.5 + (i / numSpans) * length;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(width * 0.82, pierH, 8.2), pierStoneMat);
      shaft.position.set(0, pierBot + pierH * 0.5, pz);
      shaft.castShadow = true;
      group.add(shaft);

      // Cutwater flared footing near waterline
      const base = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.6, 11.0, 6), pierStoneMat);
      base.scale.set(1.65, 1, 0.85);
      base.position.set(0, 14.5, pz);
      group.add(base);

      // Decorative pier cap collar
      const cap = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 2.4, 10.2), pierStoneMat);
      cap.position.set(0, pierTop - 1.2, pz);
      group.add(cap);
    }

    // Iconic Soviet-Chinese Eclectic Twin Bridgehead Towers (武昌桥头堡 & 汉阳桥头堡)
    for (const endSign of [-1, 1]) {
      const zEnd = endSign * (length * 0.5 - 6.0);
      const bHead = new THREE.Group();
      bHead.position.set(0, 0, zEnd);

      // Monumental masonry abutment base descending to y=12m
      const abutH = deckY - 12.0;
      const abut = new THREE.Mesh(new THREE.BoxGeometry(width + 18, abutH, 19), pierStoneMat);
      abut.position.set(0, 12.0 + abutH * 0.5, 0);
      abut.castShadow = true;
      bHead.add(abut);

      // Twin 7-story stepped monumental towers flanking the roadway
      for (const side of [-1, 1]) {
        const tx = side * (width * 0.5 + 6.2);
        const towerBase = new THREE.Mesh(new THREE.BoxGeometry(10.5, 22, 12.5), towerCreamMat);
        towerBase.position.set(tx, deckY + 11, 0);
        towerBase.castShadow = true;
        bHead.add(towerBase);

        // Colonnaded upper belvedere pavilion
        const belv = new THREE.Mesh(new THREE.BoxGeometry(8.2, 8.5, 9.6), towerCreamMat);
        belv.position.set(tx, deckY + 26.2, 0);
        bHead.add(belv);

        // Traditional Chinese upturned roof cap on each bridgehead tower!
        const cap1 = new THREE.Mesh(new THREE.ConeGeometry(7.6, 4.2, 4), mats.roofGreyTileHeroMat);
        cap1.rotation.y = Math.PI * 0.25;
        cap1.position.set(tx, deckY + 32.4, 0);
        bHead.add(cap1);

        const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.55, 5.2, 6), mats.goldAccentMat);
        finial.position.set(tx, deckY + 36.8, 0);
        bHead.add(finial);

        // Night warm flood bands on towers
        const glowBand = new THREE.Mesh(new THREE.BoxGeometry(10.9, 1.1, 12.9), railGlowMat);
        glowBand.position.set(tx, deckY + 21.8, 0);
        bHead.add(glowBand);
      }

      group.add(bHead);
    }

    container.add(group);

    // Smooth approach viaducts onto Snake Hill & Guishan
    if (h.approach_start_xz && h.approach_end_xz) {
      this.addRamp(
        container,
        h.approach_start_xz[0], Math.max(h.approach_start_y ?? 26, 22), h.approach_start_xz[1],
        sx, deckY, sz,
        width * 0.9, roadMat, pierStoneMat
      );
      this.addRamp(
        container,
        ex, deckY, ez,
        h.approach_end_xz[0], Math.max(h.approach_end_y ?? 28, 22), h.approach_end_xz[1],
        width * 0.9, roadMat, pierStoneMat
      );
    }

    return container;
  }

  /**
   * 2. Yingwuzhou Yangtze River Bridge (鹦鹉洲长江大桥)
   * Signature International Orange 3-Pylon 4-Span Suspension Bridge!
   */
  private buildYingwuzhouBridge(h: HeroLandmarkMeta): THREE.Group {
    const container = new THREE.Group();
    container.name = 'hero_yingwuzhou_bridge';
    const [sx, sz] = h.start_xz!;
    const [ex, ez] = h.end_xz!;
    const deckY = h.deck_elevation_m ?? 45.0;
    const width = h.width_m ?? 32.0;
    const { group, length } = this.alignSpanGroup(sx, sz, ex, ez);

    const orangeMat = new THREE.MeshStandardMaterial({
      color: '#dc4a1c',
      roughness: 0.42,
      metalness: 0.38,
      emissive: new THREE.Color('#ff551a'),
      emissiveIntensity: 0,
    });
    this.registerNightMat(orangeMat, 0.72, '#3d4854', '#d88228');

    const roadMat = new THREE.MeshStandardMaterial({ color: '#464c54', roughness: 0.82 });
    roadMat.userData.surface = 'road';
    const cableMat = this.makeGlowMat('#e87846', '#ff9447', 1.8, '#7d92a8', '#c8e4ff');
    const pierMat = new THREE.MeshStandardMaterial({ color: '#9ea4aa', roughness: 0.78 });
    this.attachHazardStripeShader(pierMat, 'yingwuzhou_pier', 16.5, 22.5);

    // Main double-side streamlined box girder deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 3.2, length), roadMat);
    deck.position.set(0, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    // Orange edge fairing beams
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.4, length), orangeMat);
      edge.position.set(side * (width * 0.5 + 0.5), deckY, 0);
      group.add(edge);
    }

    // 3 Towering International-Orange Portal/A-Frame Pylons (center + two side main pylons)
    const pylonZ = [-length * 0.34, 0, length * 0.34];
    const pylonTopY = deckY + 118.0;
    const pylonBotY = 9.0;
    const pylonH = pylonTopY - pylonBotY;

    for (const pz of pylonZ) {
      // Submerged concrete caisson pier cap
      const cap = new THREE.Mesh(new THREE.BoxGeometry(width + 18, 12, 16), pierMat);
      cap.position.set(0, 15, pz);
      group.add(cap);

      // Two slightly inward-leaning orange legs
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(4.4, pylonH, 6.2), orangeMat);
        leg.position.set(side * (width * 0.5 + 3.2), pylonBotY + pylonH * 0.5, pz);
        leg.rotation.z = side * 0.045;
        leg.castShadow = true;
        group.add(leg);
      }
      // Three horizontal portal cross-struts
      for (const strutY of [deckY - 4.0, deckY + 56.0, pylonTopY - 8.0]) {
        const spanW = width + 6.5 - ((strutY - pylonBotY) / pylonH) * 6.0;
        const strut = new THREE.Mesh(new THREE.BoxGeometry(spanW, 5.2, 4.6), orangeMat);
        strut.position.set(0, strutY, pz);
        group.add(strut);
      }
    }

    // Continuous 4-span Catenary Main Suspension Cables + Dense Vertical Suspenders
    const anchorZ = [-length * 0.5, pylonZ[0], pylonZ[1], pylonZ[2], length * 0.5];
    const anchorY = [deckY + 2, pylonTopY - 2, pylonTopY - 2, pylonTopY - 2, deckY + 2];
    const suspPositions: [number, number, number, number][] = [];

    for (const side of [-1, 1]) {
      const cx = side * (width * 0.48);
      for (let s = 0; s < 4; s++) {
        const za = anchorZ[s];
        const zb = anchorZ[s + 1];
        const ya = anchorY[s];
        const yb = anchorY[s + 1];
        const pts: THREE.Vector3[] = [];
        const segs = 28;
        const sag = s === 1 || s === 2 ? (pylonTopY - deckY - 12) : (pylonTopY - deckY - 16) * 0.42;

        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const z = THREE.MathUtils.lerp(za, zb, t);
          // Parabolic catenary droop between towers
          const linY = THREE.MathUtils.lerp(ya, yb, t);
          const droop = s === 1 || s === 2 ? 4 * t * (1 - t) * sag : Math.sin(t * Math.PI) * sag * 0.35;
          const y = Math.max(deckY + 4.5, linY - droop);
          pts.push(new THREE.Vector3(cx, y, z));

          if (i > 1 && i < segs && i % 2 === 0) {
            suspPositions.push([cx, deckY + 1.5, y, z]);
          }
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.72, 6, false), cableMat);
        group.add(tube);
      }
    }

    // Instanced vertical steel suspenders
    if (suspPositions.length > 0) {
      const sGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.0, 4);
      const sInst = new THREE.InstancedMesh(sGeo, cableMat, suspPositions.length);
      const dummy = new THREE.Object3D();
      suspPositions.forEach(([x, y0, y1, z], idx) => {
        const hLen = Math.max(1, y1 - y0);
        dummy.position.set(x, (y0 + y1) * 0.5, z);
        dummy.scale.set(1, hLen, 1);
        dummy.updateMatrix();
        sInst.setMatrixAt(idx, dummy.matrix);
      });
      sInst.instanceMatrix.needsUpdate = true;
      group.add(sInst);
    }

    container.add(group);

    if (h.approach_start_xz && h.approach_end_xz) {
      this.addRamp(
        container,
        h.approach_start_xz[0], Math.max(h.approach_start_y ?? 24, 22), h.approach_start_xz[1],
        sx, deckY, sz, width * 0.85, roadMat, pierMat
      );
      this.addRamp(
        container,
        ex, deckY, ez,
        h.approach_end_xz[0], Math.max(h.approach_end_y ?? 24, 22), h.approach_end_xz[1],
        width * 0.85, roadMat, pierMat
      );
    }

    return container;
  }

  /**
   * 3. Tier-1 Bridges (Cable-stayed twin/triple, Golden/Pale-Blue Suspension, Red/Steel Arch, Girder)
   */
  private buildTier1Bridge(br: Tier1BridgeMeta): THREE.Group {
    const [sx, sz] = br.start_xz;
    const [ex, ez] = br.end_xz;
    const { group, length } = this.alignSpanGroup(sx, sz, ex, ez);
    group.name = `bridge_${br.id}`;

    const deckY = br.deck_elevation_m;
    const w = br.width_m;
    const accentMat = new THREE.MeshStandardMaterial({
      color: br.color,
      roughness: 0.45,
      metalness: 0.35,
      emissive: new THREE.Color(br.color),
      emissiveIntensity: 0,
    });
    this.registerNightMat(accentMat, 0.55, '#424e5b', '#b8d8f5');

    const roadMat = new THREE.MeshStandardMaterial({ color: '#4d535c', roughness: 0.82 });
    roadMat.userData.surface = 'road';
    const pierMat = new THREE.MeshStandardMaterial({ color: '#9fa5ac', roughness: 0.78 });
    this.attachHazardStripeShader(pierMat, `t1_${br.id}`, 16.5, 22.5);
    const cableMat = this.makeGlowMat('#d6dfe8', '#ffe3a8', 1.65, '#9ab2c8', '#cde6ff');

    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, length), roadMat);
    deck.position.set(0, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    // Glowing deck edge lines
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.6, length), cableMat);
      rail.position.set(side * (w * 0.5), deckY + 1.4, 0);
      group.add(rail);
    }

    if (br.type === 'cable_stayed_twin' || br.type === 'cable_stayed_triple') {
      const pylonZs = br.type === 'cable_stayed_triple'
        ? [-length * 0.30, 0, length * 0.30]
        : [-length * 0.24, length * 0.24];
      const topY = deckY + br.pylon_height_m;
      const h = topY - 10;

      for (const pz of pylonZs) {
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(3.4, h, 4.6), accentMat);
          leg.position.set(side * (w * 0.5 + 1.8), 10 + h * 0.5, pz);
          leg.rotation.z = side * 0.06;
          leg.castShadow = true;
          group.add(leg);
        }
        const cross = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 4.0, 3.8), accentMat);
        cross.position.set(0, topY - 12, pz);
        group.add(cross);

        // Fan of stay cables
        const fanReach = length * (br.type === 'cable_stayed_triple' ? 0.145 : 0.21);
        const nStays = 9;
        for (let k = 1; k <= nStays; k++) {
          const frac = k / nStays;
          for (const dir of [-1, 1]) {
            for (const side of [-1, 1]) {
              const pTop = new THREE.Vector3(side * (w * 0.34), topY - 8 - (1 - frac) * 24, pz);
              const pBot = new THREE.Vector3(side * (w * 0.48), deckY + 1.0, pz + dir * frac * fanReach);
              const diff = pBot.clone().sub(pTop);
              const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, diff.length(), 4), cableMat);
              stay.position.copy(pTop).add(pBot).multiplyScalar(0.5);
              stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
              group.add(stay);
            }
          }
        }
      }
    } else if (br.type === 'golden_suspension' || br.type === 'pale_blue_suspension') {
      const pylonZs = [-length * 0.32, length * 0.32];
      const topY = deckY + br.pylon_height_m;
      const h = topY - 10;
      for (const pz of pylonZs) {
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(4.0, h, 5.2), accentMat);
          leg.position.set(side * (w * 0.5 + 2.4), 10 + h * 0.5, pz);
          leg.castShadow = true;
          group.add(leg);
        }
        const topBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 6, 4.8, 4.4), accentMat);
        topBeam.position.set(0, topY - 6, pz);
        group.add(topBeam);
      }
      // Suspension main cables
      for (const side of [-1, 1]) {
        const cx = side * (w * 0.48);
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const z = THREE.MathUtils.lerp(pylonZs[0], pylonZs[1], t);
          const y = topY - 4 - 4 * t * (1 - t) * (br.pylon_height_m - 12);
          pts.push(new THREE.Vector3(cx, y, z));
        }
        group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.65, 6, false), accentMat));
      }
    } else if (br.type === 'red_arch' || br.type === 'steel_arch') {
      // Iconic Qingchuan Scarlet Arch Bridge (晴川桥彩虹桥)!
      const archSpan = length * 0.74;
      const archRise = br.pylon_height_m;
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const z = (t - 0.5) * archSpan;
          const y = deckY - 3 + Math.sin(t * Math.PI) * archRise;
          pts.push(new THREE.Vector3(side * (w * 0.46), y, z));
        }
        const archMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 1.35, 8, false),
          accentMat
        );
        archMesh.castShadow = true;
        group.add(archMesh);

        // Vertical arch hangers
        for (let k = 2; k <= 14; k++) {
          const t = k / 16;
          const z = (t - 0.5) * archSpan;
          const topY = deckY - 3 + Math.sin(t * Math.PI) * archRise;
          if (topY > deckY + 2) {
            const hLen = topY - deckY;
            const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, hLen, 4), cableMat);
            hanger.position.set(side * (w * 0.46), deckY + hLen * 0.5, z);
            group.add(hanger);
          }
        }
      }
    } else {
      // Girder bridge piers
      const nPiers = Math.max(4, Math.floor(length / 95));
      for (let i = 1; i < nPiers; i++) {
        const pz = -length * 0.5 + (i / nPiers) * length;
        const pH = deckY - 12;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, pH, 4.2), pierMat);
        pier.position.set(0, 12 + pH * 0.5, pz);
        group.add(pier);
      }
    }

    return group;
  }

  /**
   * 4. Graceful White-Granite Chinese Arch Bridges along East Lake Causeways & Shahu!
   */
  private buildCausewayArchBridge(ab: CausewayArchBridgeMeta, mats: MaterialLibrary): THREE.Group {
    const g = new THREE.Group();
    g.position.set(ab.x, ab.y, ab.z);
    g.rotation.y = ab.yaw_rad;

    const span = ab.span_m;
    const width = ab.width_m;
    const rise = 4.6;

    // Humped stone arch deck curve
    const segs = 16;
    const deckPts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = (t - 0.5) * span;
      const y = Math.sin(t * Math.PI) * rise;
      deckPts.push(new THREE.Vector3(0, y, z));
    }

    for (let i = 0; i < segs; i++) {
      const a = deckPts[i];
      const b = deckPts[i + 1];
      const dz = b.z - a.z;
      const dy = b.y - a.y;
      const len = Math.hypot(dz, dy) + 0.18;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 1.35, len), mats.marblePlinthMat);
      seg.position.set(0, (a.y + b.y) * 0.5 - 0.3, (a.z + b.z) * 0.5);
      seg.rotation.x = -Math.atan2(dy, dz);
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);

      // Carved white stone railings on both sides
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, len), mats.marblePlinthMat);
        rail.position.set(side * (width * 0.46), (a.y + b.y) * 0.5 + 0.9, (a.z + b.z) * 0.5);
        rail.rotation.x = -Math.atan2(dy, dz);
        g.add(rail);
      }
    }

    // Two stone bridge abutments anchoring into lakebed
    for (const endSign of [-1, 1]) {
      const abutt = new THREE.Mesh(new THREE.BoxGeometry(width + 1.2, 5.5, 4.2), mats.stonePlinthHeroMat);
      abutt.position.set(0, -2.5, endSign * (span * 0.48));
      g.add(abutt);
    }

    return g;
  }

  /**
   * 5. Traditional Hexagonal Lakeside Pavilions on East Lake & Shahu Islands (九女墩/湖心亭/沙湖岛)
   */
  private buildIslandPavilion(pav: IslandPavilionMeta, mats: MaterialLibrary): THREE.Group {
    const g = new THREE.Group();
    g.position.set(pav.x, pav.y, pav.z);

    // Stone terrace plinth embedded into island summit
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10.2, 4.2, 6), mats.marblePlinthMat);
    plinth.position.y = -0.8;
    plinth.receiveShadow = true;
    g.add(plinth);

    // 6 Vermilion timber columns
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 5.6, 8), mats.vermilionWoodMat);
      col.position.set(Math.cos(ang) * 5.8, 4.1, Math.sin(ang) * 5.8);
      col.castShadow = true;
      g.add(col);
    }

    // Double-tiered hexagonal dark-tile eaves + golden finial
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(9.2, 3.2, 6), mats.roofGreyTileHeroMat);
    roof1.position.y = 8.1;
    roof1.castShadow = true;
    g.add(roof1);

    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(6.2, 3.0, 6), mats.roofGreyTileHeroMat);
    roof2.position.y = 10.6;
    roof2.castShadow = true;
    g.add(roof2);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 8), mats.goldAccentMat);
    finial.position.y = 12.4;
    g.add(finial);

    // Warm night lantern glow beneath eaves
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 1.4, 6), mats.nightWarmGlowMat);
    lantern.position.y = 6.2;
    g.add(lantern);

    return g;
  }
}
