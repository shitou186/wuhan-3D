import { cityBase } from '../city';
import * as THREE from 'three';
import { VisualStyle } from '../types/wuhan';
import { SurfaceWeather } from './SurfaceWeather';

/**
 * Procedural 1024x1024 PBR Material Library for Wuhan 3D.
 * Generates rich Albedo + Normal/Bump + Roughness + Night Emissive textures
 * across 10 Wuhan architectural facade styles, 4 roof tile styles, and granite plinths.
 * Supports seamless override if photographic facade packs are mounted in data_raw/external/facades/.
 */

export const FACADE_COUNT = 10;

interface FacadeRecipe {
  wallBase: string;
  wallAlt: string;
  mullion: string;
  windowDay: string;
  windowAlt: string;
  emissiveA: string;
  emissiveB: string;
  cols: number;
  rows: number;
  glassFracX: number;
  glassFracY: number;
  roughness: number;
  metalness: number;
  brickPattern?: boolean;
  balconyBand?: boolean;
  curtainWall?: boolean;
  litRatio: number;
}

const RECIPES: FacadeRecipe[] = [
  // 0: Glass Curtain Wall (Deep Sky-Blue CBD)
  {
    wallBase: '#334d66', wallAlt: '#2b435a', mullion: '#7d98b0',
    windowDay: '#5680a6', windowAlt: '#6c96ba', emissiveA: '#ffdfa0', emissiveB: '#c8e4ff',
    cols: 16, rows: 24, glassFracX: 0.86, glassFracY: 0.76, roughness: 0.16, metalness: 0.78, curtainWall: true, litRatio: 0.42,
  },
  // 1: Glass Curtain Wall (Silver-Slate CBD)
  {
    wallBase: '#5d6b78', wallAlt: '#52606d', mullion: '#9aa8b5',
    windowDay: '#7f98ad', windowAlt: '#95adc2', emissiveA: '#ffe5b0', emissiveB: '#d8ecff',
    cols: 14, rows: 24, glassFracX: 0.84, glassFracY: 0.74, roughness: 0.2, metalness: 0.72, curtainWall: true, litRatio: 0.38,
  },
  // 2: Modern Commercial / Office
  {
    wallBase: '#c8ccd0', wallAlt: '#b8bec4', mullion: '#636d78',
    windowDay: '#465e73', windowAlt: '#567085', emissiveA: '#ffdf9e', emissiveB: '#fff0d0',
    cols: 12, rows: 18, glassFracX: 0.72, glassFracY: 0.56, roughness: 0.45, metalness: 0.28, litRatio: 0.34,
  },
  // 3: Modern Residential Warm (Sand / Cream)
  {
    wallBase: '#d4ccbe', wallAlt: '#c5bcac', mullion: '#8f877b',
    windowDay: '#3e4f5c', windowAlt: '#4f6270', emissiveA: '#ffd285', emissiveB: '#ffbe66',
    cols: 10, rows: 18, glassFracX: 0.62, glassFracY: 0.52, roughness: 0.68, metalness: 0.08, balconyBand: true, litRatio: 0.32,
  },
  // 4: Modern Residential Cool (Mist Grey / White)
  {
    wallBase: '#cfd4d8', wallAlt: '#bfc5cb', mullion: '#7d858d',
    windowDay: '#435566', windowAlt: '#536778', emissiveA: '#ffd68c', emissiveB: '#ffe6b5',
    cols: 10, rows: 18, glassFracX: 0.64, glassFracY: 0.52, roughness: 0.64, metalness: 0.1, balconyBand: true, litRatio: 0.30,
  },
  // 5: Historic Hankou Red Brick (Lihuangpi Rd / Jianghan Rd / Bagong)
  {
    wallBase: '#9e5342', wallAlt: '#8a4435', mullion: '#d6ccb8',
    windowDay: '#2d3740', windowAlt: '#3b4852', emissiveA: '#ffc972', emissiveB: '#ffb352',
    cols: 8, rows: 10, glassFracX: 0.48, glassFracY: 0.58, roughness: 0.82, metalness: 0.04, brickPattern: true, litRatio: 0.36,
  },
  // 6: Historic Hankou Classical Stone
  {
    wallBase: '#c8bea8', wallAlt: '#b7ac95', mullion: '#e0d8c6',
    windowDay: '#35404a', windowAlt: '#44515c', emissiveA: '#ffd080', emissiveB: '#ffbe66',
    cols: 8, rows: 10, glassFracX: 0.48, glassFracY: 0.58, roughness: 0.76, metalness: 0.06, brickPattern: true, litRatio: 0.34,
  },
  // 7: Historic Wuchang Traditional Grey Brick & White Plaster
  {
    wallBase: '#cfc9be', wallAlt: '#bcb6aa', mullion: '#5a4b3f',
    windowDay: '#2c3035', windowAlt: '#3a3e42', emissiveA: '#ffc366', emissiveB: '#ffa844',
    cols: 8, rows: 8, glassFracX: 0.44, glassFracY: 0.46, roughness: 0.85, metalness: 0.03, litRatio: 0.28,
  },
  // 8: Campus Heritage (Wuhan University Republican Buff & Stone)
  {
    wallBase: '#cfc3a9', wallAlt: '#bfb296', mullion: '#8f7d63',
    windowDay: '#32424d', windowAlt: '#405360', emissiveA: '#ffd88a', emissiveB: '#ffca70',
    cols: 10, rows: 10, glassFracX: 0.52, glassFracY: 0.56, roughness: 0.74, metalness: 0.06, litRatio: 0.38,
  },
  // 9: Scenic Pavilion (Ochre Plaster & Vermilion Columns)
  {
    wallBase: '#c9a66b', wallAlt: '#b8945a', mullion: '#8f2920',
    windowDay: '#33221c', windowAlt: '#452e25', emissiveA: '#ffbe55', emissiveB: '#ff9d38',
    cols: 8, rows: 6, glassFracX: 0.45, glassFracY: 0.52, roughness: 0.78, metalness: 0.08, litRatio: 0.44,
  },
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(size = 1024): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createFacadeTextures(recipe: FacadeRecipe, idx: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const S = 1024;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const [cEmis, ctxEmis] = makeCanvas(S);

  const rand = seededRand(9101 + idx * 7919);

  // Base fill
  ctxCol.fillStyle = recipe.wallBase;
  ctxCol.fillRect(0, 0, S, S);

  const baseR = Math.round(recipe.roughness * 255);
  ctxRough.fillStyle = `rgb(${baseR},${baseR},${baseR})`;
  ctxRough.fillRect(0, 0, S, S);

  ctxBump.fillStyle = '#c0c0c0';
  ctxBump.fillRect(0, 0, S, S);

  ctxEmis.fillStyle = '#000000';
  ctxEmis.fillRect(0, 0, S, S);

  // Masonry / subtle concrete grain
  if (recipe.brickPattern) {
    const bh = 16;
    const bw = 40;
    for (let y = 0; y < S; y += bh) {
      const off = ((y / bh) % 2) * (bw * 0.5);
      for (let x = -bw; x < S; x += bw) {
        const shade = (rand() - 0.5) * 18;
        ctxCol.fillStyle = shade > 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
        ctxCol.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
      }
      ctxBump.fillStyle = 'rgba(0,0,0,0.22)';
      ctxBump.fillRect(0, y, S, 2);
    }
  } else {
    // Architectural panel joints & subtle weathering
    for (let i = 0; i < 600; i++) {
      const px = rand() * S;
      const py = rand() * S;
      const pw = 10 + rand() * 42;
      const ph = 8 + rand() * 24;
      ctxCol.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.028)';
      ctxCol.fillRect(px, py, pw, ph);
    }
  }

  const cellW = S / recipe.cols;
  const cellH = S / recipe.rows;

  // Floor slab spandrel bands & ground floor retail podium (bottom 2 rows)
  for (let r = 0; r < recipe.rows; r++) {
    const y0 = r * cellH;
    const isRefuge = recipe.curtainWall && (r === 8 || r === 16);
    if (isRefuge) {
      // Dark mechanical/refuge floor waist band on skyscrapers
      ctxCol.fillStyle = '#1f2b36';
      ctxCol.fillRect(0, y0, S, cellH);
      ctxRough.fillStyle = 'rgb(175,175,175)';
      ctxRough.fillRect(0, y0, S, cellH);
      continue;
    }

    // Horizontal slab cornice / balcony shadow band
    ctxCol.fillStyle = recipe.wallAlt;
    ctxCol.fillRect(0, y0, S, cellH * 0.16);
    ctxBump.fillStyle = '#e5e5e5';
    ctxBump.fillRect(0, y0, S, cellH * 0.12);

    if (recipe.balconyBand && r < recipe.rows - 1) {
      ctxCol.fillStyle = 'rgba(25,30,36,0.22)';
      ctxCol.fillRect(0, y0 + cellH * 0.14, S, cellH * 0.08);
    }

    const rowLitBias = rand() < 0.15 ? 0.65 : 1.0;

    for (let c = 0; c < recipe.cols; c++) {
      const x0 = c * cellW;
      const ww = cellW * recipe.glassFracX;
      const wh = cellH * recipe.glassFracY;
      const wx = x0 + (cellW - ww) * 0.5;
      const wy = y0 + (cellH - wh) * 0.55;

      // Recessed window frame shadow
      ctxCol.fillStyle = 'rgba(12,18,24,0.42)';
      ctxCol.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      ctxBump.fillStyle = '#505050';
      ctxBump.fillRect(wx, wy, ww, wh);

      // Subtle per-pane glass reflection tint + faux interior depth gradient
      const paneVar = rand();
      const grad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      if (recipe.curtainWall) {
        grad.addColorStop(0, paneVar > 0.5 ? recipe.windowAlt : recipe.windowDay);
        grad.addColorStop(0.55, recipe.windowDay);
        grad.addColorStop(1, '#263a4d');
      } else {
        grad.addColorStop(0, '#1f2b34');
        grad.addColorStop(0.45, paneVar > 0.5 ? recipe.windowDay : recipe.windowAlt);
        grad.addColorStop(1, '#2a3945');
      }
      ctxCol.fillStyle = grad;
      ctxCol.fillRect(wx, wy, ww, wh);

      // Glass is glossy in roughness map
      const glassR = recipe.curtainWall ? 28 + Math.floor(rand() * 24) : 45 + Math.floor(rand() * 30);
      ctxRough.fillStyle = `rgb(${glassR},${glassR},${glassR})`;
      ctxRough.fillRect(wx, wy, ww, wh);

      // Subtle curtain / blind detail inside window
      if (rand() < 0.35) {
        ctxCol.fillStyle = 'rgba(225,220,205,0.18)';
        ctxCol.fillRect(wx, wy, ww, wh * (0.25 + rand() * 0.35));
      }

      // Vertical mullion line
      ctxCol.fillStyle = recipe.mullion;
      ctxCol.fillRect(x0, y0, Math.max(2, cellW * 0.06), cellH);
      if (!recipe.curtainWall) {
        // Window crossbar
        ctxCol.fillStyle = recipe.mullion;
        ctxCol.fillRect(wx + ww * 0.48, wy, Math.max(1.5, ww * 0.05), wh);
      }

      // Night Emissive Window Lighting (organic varied occupancy, warm amber & crisp office white)
      const isGroundRetail = r === recipe.rows - 1;
      const litChance = isGroundRetail ? 0.68 : recipe.litRatio * rowLitBias;
      if (rand() < litChance) {
        const bright = 0.48 + rand() * 0.52;
        ctxEmis.globalAlpha = bright;
        ctxEmis.fillStyle = rand() < 0.76 ? recipe.emissiveA : recipe.emissiveB;
        ctxEmis.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Subtle interior ceiling gradient in lit window
        ctxEmis.fillStyle = 'rgba(0,0,0,0.22)';
        ctxEmis.fillRect(wx + 2, wy + wh * 0.65, ww - 4, wh * 0.35 - 2);
        ctxEmis.globalAlpha = 1.0;
      }
    }
  }

  // Ground-floor architectural base darkening (subtle contact AO baked at bottom)
  const aoGrad = ctxCol.createLinearGradient(0, S * 0.88, 0, S);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctxCol.fillStyle = aoGrad;
  ctxCol.fillRect(0, S * 0.88, S, S * 0.12);

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    bumpMap: mkTex(cBump, false),
    emissiveMap: mkTex(cEmis, true),
  };
}

function createGlazedTileTexture(baseHex: string, ribHex: string, darkHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const rand = seededRand(baseHex.charCodeAt(1) * 97);

  ctxCol.fillStyle = baseHex;
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);

  const cols = 32;
  const rows = 24;
  const cw = S / cols;
  const rh = S / rows;

  // Vertical bamboo-ribbed Chinese glazed tile channels
  for (let c = 0; c < cols; c++) {
    const x = c * cw;
    const g = ctxCol.createLinearGradient(x, 0, x + cw, 0);
    g.addColorStop(0, darkHex);
    g.addColorStop(0.35, baseHex);
    g.addColorStop(0.6, ribHex);
    g.addColorStop(1, darkHex);
    ctxCol.fillStyle = g;
    ctxCol.fillRect(x, 0, cw, S);

    const gb = ctxBump.createLinearGradient(x, 0, x + cw, 0);
    gb.addColorStop(0, '#303030');
    gb.addColorStop(0.5, '#f0f0f0');
    gb.addColorStop(1, '#303030');
    ctxBump.fillStyle = gb;
    ctxBump.fillRect(x, 0, cw, S);
  }
  // Horizontal overlapping tile courses
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    ctxCol.fillStyle = 'rgba(0,0,0,0.22)';
    ctxCol.fillRect(0, y, S, 2.5);
    ctxBump.fillStyle = '#252525';
    ctxBump.fillRect(0, y, S, 2);
    for (let c = 0; c < cols; c++) {
      if (rand() < 0.25) {
        ctxCol.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
        ctxCol.fillRect(c * cw, y, cw, rh);
      }
    }
  }

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;
  return { map, bumpMap };
}

function createStonePlinthTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const rand = seededRand(4021);

  ctxCol.fillStyle = '#9b978d';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#b0b0b0';
  ctxBump.fillRect(0, 0, S, S);

  const bh = 32;
  const bw = 64;
  for (let y = 0; y < S; y += bh) {
    const off = ((y / bh) % 2) * (bw * 0.5);
    for (let x = -bw; x < S; x += bw) {
      const v = Math.floor(136 + (rand() - 0.5) * 28);
      ctxCol.fillStyle = `rgb(${v + 4},${v + 1},${v - 4})`;
      ctxCol.fillRect(x + off + 2, y + 2, bw - 3, bh - 3);
      ctxBump.fillStyle = '#dadada';
      ctxBump.fillRect(x + off + 2, y + 2, bw - 3, bh - 3);
    }
    ctxCol.fillStyle = 'rgba(40,38,34,0.45)';
    ctxCol.fillRect(0, y, S, 2);
    ctxBump.fillStyle = '#383838';
    ctxBump.fillRect(0, y, S, 2);
  }
  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function createRoofSurfaceTexture(): THREE.CanvasTexture {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const rand = seededRand(8831);
  ctxCol.fillStyle = '#9aa0a6';
  ctxCol.fillRect(0, 0, S, S);
  for (let i = 0; i < 1200; i++) {
    const v = Math.floor(130 + rand() * 44);
    ctxCol.fillStyle = `rgba(${v},${v + 2},${v + 4},0.22)`;
    ctxCol.fillRect(rand() * S, rand() * S, 6 + rand() * 28, 6 + rand() * 28);
  }
  // Subtle rooftop waterproofing seams
  ctxCol.strokeStyle = 'rgba(60,65,72,0.18)';
  ctxCol.lineWidth = 2;
  for (let i = 0; i < S; i += 64) {
    ctxCol.beginPath();
    ctxCol.moveTo(i, 0);
    ctxCol.lineTo(i, S);
    ctxCol.stroke();
  }
  const tex = new THREE.CanvasTexture(cCol);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface StoredFacadeTextures {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpMap: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  emissiveMap: THREE.Texture;
  roughness: number;
  metalness: number;
  bumpScale: number;
  envMapIntensity: number;
}

interface StoredRoofTextures {
  map: THREE.Texture;
  roughnessMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
}

/** Generate crisp tangent-space NormalMap from height values for photovoltaic cell grids & timber louvers. */
function heightToNormalCanvas(heightBuf: Float32Array, size: number, strength = 2.2): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dx = (heightBuf[y * size + xp] - heightBuf[y * size + xm]) * strength;
      const dy = (heightBuf[yp * size + x] - heightBuf[ym * size + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Procedural Solarpunk Eco-Tech 1024x1024 PBR Facade Atlas for modern Wuhan zones (idx 0..4):
 *  - idx 0, 1: Deep blue/indigo iridescent Photovoltaic Curtain Walls + warm cream eco-concrete frames + sky-garden refuge bands
 *  - idx 2, 3, 4: Warm sunlit cream precast eco-concrete (roughness ~0.5) + large Timber Louvers (#b57c43) + balcony planter bands
 */
function createSolarpunkFacadeTextures(idx: number): StoredFacadeTextures {
  const S = 1024;
  const NS = 512; // Fast 512px normal/bump relief (4x faster bake, crisp PV cell grid)
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const [cEmis, ctxEmis] = makeCanvas(S);
  const isPV = idx <= 1;
  const hBuf = isPV ? new Float32Array(NS * NS) : null;
  const [cBump, ctxBump] = isPV ? [null, null] : makeCanvas(NS);
  const setHeightRect = (x: number, y: number, w: number, h: number, val: number) => {
    if (hBuf) {
      const x0 = Math.max(0, Math.floor(x * 0.5));
      const y0 = Math.max(0, Math.floor(y * 0.5));
      const x1 = Math.min(NS, Math.ceil((x + w) * 0.5));
      const y1 = Math.min(NS, Math.ceil((y + h) * 0.5));
      for (let yy = y0; yy < y1; yy++) {
        hBuf.fill(val, yy * NS + x0, yy * NS + x1);
      }
    } else if (ctxBump) {
      const g = Math.round(val * 255);
      ctxBump.fillStyle = `rgb(${g},${g},${g})`;
      ctxBump.fillRect(x * 0.5, y * 0.5, w * 0.5, h * 0.5);
    }
  };

  const rand = seededRand(44101 + idx * 9137);

  // High-contrast crisp warm-white slabs + deep recessed glass + rich cedar timber (Reference Image 1 & 2 palette)
  const wallBase = idx === 0 ? '#f4f0e6' : idx === 1 ? '#efebe0' : idx === 2 ? '#f5f1e7' : idx === 3 ? '#f2ece0' : '#f0ece2';
  const timberMain = '#9c5d2c';
  const timberLight = '#b5733a';
  const timberDark = '#6b3b18';

  ctxCol.fillStyle = wallBase;
  ctxCol.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(122,122,122)'; // crisp satin precast eco-concrete (~0.48)
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = 'rgb(10,10,10)';
  ctxMetal.fillRect(0, 0, S, S);
  ctxEmis.fillStyle = '#000000';
  ctxEmis.fillRect(0, 0, S, S);
  if (hBuf) {
    hBuf.fill(0.62);
  } else if (ctxBump) {
    ctxBump.fillStyle = '#9a9a9a';
    ctxBump.fillRect(0, 0, NS, NS);
  }

  const cols = isPV ? (idx === 0 ? 14 : 12) : (idx === 2 ? 12 : 10);
  const rows = isPV ? 20 : 16;
  const cellW = S / cols;
  const cellH = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    const isSkyGarden = isPV && (r === 6 || r === 13);

    if (isSkyGarden) {
      // Deep photographic sky-garden terrace band framed by crisp white cantilever slabs
      ctxCol.fillStyle = '#182f12';
      ctxCol.fillRect(0, y0, S, cellH);
      for (let i = 0; i < 240; i++) {
        const lx = rand() * S;
        const ly = y0 + cellH * 0.12 + rand() * cellH * 0.72;
        const lr = 3 + rand() * 8;
        ctxCol.fillStyle = rand() > 0.5 ? '#2c4f1d' : rand() > 0.35 ? '#1f3b15' : '#426b29';
        ctxCol.beginPath();
        ctxCol.arc(lx, ly, lr, 0, Math.PI * 2);
        ctxCol.fill();
      }
      ctxCol.fillStyle = wallBase;
      ctxCol.fillRect(0, y0, S, cellH * 0.16);
      ctxCol.fillRect(0, y0 + cellH * 0.80, S, cellH * 0.20);
      ctxCol.fillStyle = timberDark;
      ctxCol.fillRect(0, y0 + cellH * 0.16, S, cellH * 0.08);
      ctxRough.fillStyle = 'rgb(210,210,210)';
      ctxRough.fillRect(0, y0 + cellH * 0.16, S, cellH * 0.64);
      ctxMetal.fillStyle = 'rgb(6,6,6)';
      ctxMetal.fillRect(0, y0, S, cellH);
      setHeightRect(0, y0 + cellH * 0.80, S, cellH * 0.20, 0.84);
      continue;
    }

    // Crisp bright white horizontal balcony slab band + deep architectural overhang shadow underneath!
    const slabH = cellH * (isPV ? 0.16 : 0.20);
    const overhangH = cellH * (isPV ? 0.10 : 0.14);
    ctxCol.fillStyle = wallBase;
    ctxCol.fillRect(0, y0, S, slabH);
    setHeightRect(0, y0, S, slabH, 0.86);
    // Warm timber soffit & deep balcony overhang shadow right under the white slab
    const shGrad = ctxCol.createLinearGradient(0, y0 + slabH, 0, y0 + slabH + overhangH);
    shGrad.addColorStop(0, isPV ? 'rgba(10,16,22,0.78)' : 'rgba(54,36,20,0.82)');
    shGrad.addColorStop(1, 'rgba(10,16,22,0.18)');
    ctxCol.fillStyle = shGrad;
    ctxCol.fillRect(0, y0 + slabH, S, overhangH);

    // Recessed floor-to-ceiling dark glass band across the entire floor
    const glassTop = y0 + slabH + overhangH * 0.55;
    const glassH = cellH - (slabH + overhangH * 0.55) - cellH * 0.06;
    const rowLitBias = rand() < 0.18 ? 0.68 : 1.0;

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      if (isPV) {
        const padX = cellW * 0.06;
        const wx = x0 + padX;
        const ww = cellW - padX * 2;
        const isSolarBand = ((c + r) % 3 !== 0);
        const grad = ctxCol.createLinearGradient(wx, glassTop, wx, glassTop + glassH);
        if (isSolarBand) {
          grad.addColorStop(0, '#0f1c33');
          grad.addColorStop(0.5, idx === 0 ? '#16294a' : '#1b2c4e');
          grad.addColorStop(1, '#101d34');
        } else {
          // Deep dark architectural curtain glass reflecting sky softly
          grad.addColorStop(0, '#0e1d26');
          grad.addColorStop(0.55, '#1d3646');
          grad.addColorStop(1, '#11222d');
        }
        ctxCol.fillStyle = grad;
        ctxCol.fillRect(wx, glassTop, ww, glassH);

        if (isSolarBand) {
          ctxCol.fillStyle = 'rgba(180, 212, 248, 0.20)';
          for (let sc = 1; sc < 3; sc++) ctxCol.fillRect(wx + (ww * sc) / 3, glassTop, 1.1, glassH);
          for (let sr = 1; sr < 4; sr++) ctxCol.fillRect(wx, glassTop + (glassH * sr) / 4, ww, 1.0);
          ctxRough.fillStyle = 'rgb(28,28,28)';
          ctxRough.fillRect(wx, glassTop, ww, glassH);
          ctxMetal.fillStyle = 'rgb(232,232,232)';
          ctxMetal.fillRect(wx, glassTop, ww, glassH);
          setHeightRect(wx, glassTop, ww, glassH, 0.28);
        } else {
          ctxRough.fillStyle = 'rgb(34,34,34)';
          ctxRough.fillRect(wx, glassTop, ww, glassH);
          ctxMetal.fillStyle = 'rgb(168,168,168)';
          ctxMetal.fillRect(wx, glassTop, ww, glassH);
          setHeightRect(wx, glassTop, ww, glassH, 0.22);
        }

        // Crisp slender white structural mullion
        ctxCol.fillStyle = wallBase;
        ctxCol.fillRect(x0, y0, Math.max(2.5, cellW * 0.065), cellH);
        setHeightRect(x0, y0, Math.max(2.5, cellW * 0.065), cellH, 0.78);

        const litChance = (r === rows - 1 ? 0.65 : 0.38) * rowLitBias;
        if (rand() < litChance) {
          ctxEmis.globalAlpha = 0.45 + rand() * 0.50;
          ctxEmis.fillStyle = rand() < 0.74 ? '#ffdfa0' : '#d2f0e8';
          ctxEmis.fillRect(wx + 2, glassTop + 2, ww - 4, glassH - 4);
          ctxEmis.globalAlpha = 1.0;
        }
      } else {
        // High-contrast recessed dark glass + rich caramel Timber Louvers + dense olive-green planter shadow strip
        const ww = cellW * 0.86;
        const wx = x0 + (cellW - ww) * 0.5;

        // Deep dark reflective interior glass (dramatic contrast behind white slabs & greenery!)
        const gGrad = ctxCol.createLinearGradient(wx, glassTop, wx, glassTop + glassH);
        gGrad.addColorStop(0, '#0d1921');
        gGrad.addColorStop(0.5, '#1a2e3b');
        gGrad.addColorStop(1, '#101d26');
        ctxCol.fillStyle = gGrad;
        ctxCol.fillRect(wx, glassTop, ww, glassH);
        ctxRough.fillStyle = 'rgb(36,36,36)';
        ctxRough.fillRect(wx, glassTop, ww, glassH);
        ctxMetal.fillStyle = 'rgb(152,152,152)';
        ctxMetal.fillRect(wx, glassTop, ww, glassH);
        setHeightRect(wx, glassTop, ww, glassH, 0.20);

        // Rich cedar Timber Louver panels (#9c5d2c) on alternating bays (matching Reference Image 2 right tower!)
        const louverMode = (c + r + idx) % 3;
        if (louverMode === 0) {
          const lx = wx + ww * 0.48;
          const lw = ww * 0.52;
          const slats = 7;
          const slatW = lw / slats;
          for (let s = 0; s < slats; s++) {
            ctxCol.fillStyle = s % 2 === 0 ? timberMain : timberLight;
            ctxCol.fillRect(lx + s * slatW, glassTop, slatW * 0.64, glassH);
            ctxCol.fillStyle = timberDark;
            ctxCol.fillRect(lx + s * slatW + slatW * 0.64, glassTop, slatW * 0.20, glassH);
            setHeightRect(lx + s * slatW, glassTop, slatW * 0.64, glassH, 0.72);
          }
          ctxRough.fillStyle = 'rgb(186,186,186)';
          ctxRough.fillRect(lx, glassTop, lw, glassH);
          ctxMetal.fillStyle = 'rgb(6,6,6)';
          ctxMetal.fillRect(lx, glassTop, lw, glassH);
        } else if (louverMode === 1) {
          // Slender dark anodized window frames + subtle warm interior amber hint
          ctxCol.fillStyle = '#243038';
          ctxCol.fillRect(wx + ww * 0.49, glassTop, 2.5, glassH);
          ctxCol.fillStyle = 'rgba(255, 224, 175, 0.08)';
          ctxCol.fillRect(wx + 4, glassTop + glassH * 0.25, ww * 0.42, glassH * 0.55);
        }

        // Deep dark-olive balcony planter foliage sitting directly above each white slab band
        if (rand() < 0.78) {
          const bushH = glassH * (0.20 + rand() * 0.16);
          const by = glassTop + glassH - bushH + 2;
          ctxCol.fillStyle = '#1b3512';
          ctxCol.fillRect(wx, by, ww, bushH);
          for (let b = 0; b < 10; b++) {
            ctxCol.fillStyle = b % 3 === 0 ? '#395c21' : b % 2 === 0 ? '#274619' : '#1b3412';
            ctxCol.beginPath();
            ctxCol.arc(wx + (b + 0.5) * (ww / 10), by + rand() * bushH * 0.6, 3 + rand() * 4.5, 0, Math.PI * 2);
            ctxCol.fill();
          }
          ctxRough.fillStyle = 'rgb(214,214,214)';
          ctxRough.fillRect(wx, by, ww, bushH);
          ctxMetal.fillStyle = 'rgb(5,5,5)';
          ctxMetal.fillRect(wx, by, ww, bushH);
        }

        // Night warm glowing interior windows
        const litChance = (r === rows - 1 ? 0.64 : 0.34) * rowLitBias;
        if (rand() < litChance) {
          ctxEmis.globalAlpha = 0.48 + rand() * 0.48;
          ctxEmis.fillStyle = rand() < 0.8 ? '#ffd68a' : '#ffefbf';
          ctxEmis.fillRect(wx + 2, glassTop + 2, ww * (louverMode === 0 ? 0.46 : 1.0) - 4, glassH * 0.72);
          ctxEmis.globalAlpha = 1.0;
        }
      }
    }
  }

  // Subtle bottom contact AO
  const aoGrad = ctxCol.createLinearGradient(0, S * 0.88, 0, S);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(12,18,14,0.28)');
  ctxCol.fillStyle = aoGrad;
  ctxCol.fillRect(0, S * 0.88, S, S * 0.12);

  const cNorm = hBuf ? heightToNormalCanvas(hBuf, NS, 2.4) : null;
  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    bumpMap: cBump ? mkTex(cBump, false) : null,
    normalMap: cNorm ? mkTex(cNorm, false) : null,
    metalnessMap: mkTex(cMetal, false),
    emissiveMap: mkTex(cEmis, true),
    roughness: 1.0,
    metalness: 1.0,
    bumpScale: cBump ? 0.24 : 0.0,
    envMapIntensity: isPV ? 1.55 : 0.85,
  };
}

/** Procedural Solarpunk flat rooftop texture: green-roof garden beds + angled rooftop solar arrays + warm stone walkways. */
function createSolarpunkRoofTextures(): StoredRoofTextures {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const rand = seededRand(55219);

  // Warm cream eco-concrete roof base
  ctxCol.fillStyle = '#ddd5c5';
  ctxCol.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(142,142,142)';
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = 'rgb(10,10,10)';
  ctxMetal.fillRect(0, 0, S, S);

  const grid = 4;
  const cell = S / grid;
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      const x = gx * cell + 8;
      const y = gy * cell + 8;
      const w = cell - 16;
      const h = cell - 16;
      if ((gx + gy) % 2 === 0) {
        // Lush rooftop lawn & garden plot
        ctxCol.fillStyle = '#3c6e27';
        ctxCol.fillRect(x, y, w, h);
        for (let i = 0; i < 45; i++) {
          ctxCol.fillStyle = rand() > 0.5 ? '#4f8532' : '#2e5c1e';
          ctxCol.fillRect(x + rand() * (w - 10), y + rand() * (h - 10), 6 + rand() * 12, 6 + rand() * 12);
        }
        ctxCol.strokeStyle = '#b57c43';
        ctxCol.lineWidth = 3;
        ctxCol.strokeRect(x, y, w, h);
        ctxRough.fillStyle = 'rgb(218,218,218)';
        ctxRough.fillRect(x, y, w, h);
        ctxMetal.fillStyle = 'rgb(6,6,6)';
        ctxMetal.fillRect(x, y, w, h);
      } else {
        // Neat rooftop photovoltaic solar panel rows
        const rows = 4;
        const rowH = (h - 10) / rows;
        for (let r = 0; r < rows; r++) {
          const py = y + 4 + r * rowH;
          const ph = rowH * 0.72;
          ctxCol.fillStyle = '#1b3154';
          ctxCol.fillRect(x + 4, py, w - 8, ph);
          ctxCol.fillStyle = 'rgba(185,215,255,0.28)';
          for (let sc = 1; sc < 4; sc++) {
            ctxCol.fillRect(x + 4 + ((w - 8) * sc) / 4, py, 1.5, ph);
          }
          ctxRough.fillStyle = 'rgb(34,34,34)';
          ctxRough.fillRect(x + 4, py, w - 8, ph);
          ctxMetal.fillStyle = 'rgb(228,228,228)';
          ctxMetal.fillRect(x + 4, py, w - 8, ph);
        }
      }
    }
  }

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 6;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    metalnessMap: mkTex(cMetal, false),
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 0.95,
  };
}

/** Draw weathered diagonal yellow-black hazard striping onto a canvas region. */
function drawHazardStripes(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stripeW: number,
  rand: () => number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#181d23';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#dca914';
  for (let sx = x - h; sx < x + w + h; sx += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(sx, y + h);
    ctx.lineTo(sx + stripeW, y + h);
    ctx.lineTo(sx + stripeW + h, y);
    ctx.lineTo(sx + h, y);
    ctx.closePath();
    ctx.fill();
  }
  // Grime & wear specks over hazard paint
  for (let i = 0; i < 45; i++) {
    ctx.fillStyle = rand() > 0.4 ? 'rgba(20,24,30,0.28)' : 'rgba(95,48,22,0.22)';
    ctx.fillRect(x + rand() * w, y + rand() * h, 4 + rand() * 14, 2 + rand() * 6);
  }
  ctx.restore();
}

/**
 * Procedural Industrial Infrastructure (Wandering Earth / Documentary Heavy Industry)
 * 1024x1024 PBR Facade Atlas covering ALL 10 Wuhan districts (idx 0..9, including historic zones):
 *  - idx 0, 1: Armored gunmetal steel mega-towers, diagonal exo-bracing, hazard refuge bands, rust/salt/snow traces
 *  - idx 2, 3, 4: Heavy brutalist concrete & exposed I-beam steel frames (idx 2 kept mid-slate for clean LOD1 transition)
 *  - idx 5..9: Oxidized cast-iron bunker walls, riveted blast steel, narrow frost-shielded industrial windows
 */
function createIndustrialFacadeTextures(idx: number): StoredFacadeTextures {
  const S = 1024;
  const NS = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const [cEmis, ctxEmis] = makeCanvas(S);
  const hBuf = new Float32Array(NS * NS);
  hBuf.fill(0.5);

  const setHeightRect = (x: number, y: number, w: number, h: number, val: number) => {
    const x0 = Math.max(0, Math.floor(x * 0.5));
    const y0 = Math.max(0, Math.floor(y * 0.5));
    const x1 = Math.min(NS, Math.ceil((x + w) * 0.5));
    const y1 = Math.min(NS, Math.ceil((y + h) * 0.5));
    for (let yy = y0; yy < y1; yy++) {
      hBuf.fill(val, yy * NS + x0, yy * NS + x1);
    }
  };

  const rand = seededRand(77201 + idx * 8123);
  const isMega = idx <= 1;
  const isBunker = idx >= 5;

  // Readable steel-slate tones so facades hold form under overcast winter light (idx=2 mid-slate for LOD1)
  const wallBases = [
    '#52606e', '#5c6a78', '#788490', '#687480', '#606d79',
    '#56626e', '#616d79', '#525d69', '#5c6874', '#4e5a66',
  ];
  const wallAlts = [
    '#394450', '#434f5b', '#5e6a75', '#515d68', '#4a5661',
    '#404b56', '#4a5560', '#3d4752', '#46515c', '#3b4550',
  ];
  const wallBase = wallBases[idx] ?? '#5c6874';
  const wallAlt = wallAlts[idx] ?? '#46515c';

  ctxCol.fillStyle = wallBase;
  ctxCol.fillRect(0, 0, S, S);
  const baseRoughByte = isMega ? 148 : isBunker ? 164 : 178;
  const baseMetalByte = isMega ? 196 : isBunker ? 132 : idx === 2 ? 84 : 112;
  ctxRough.fillStyle = `rgb(${baseRoughByte},${baseRoughByte},${baseRoughByte})`;
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = `rgb(${baseMetalByte},${baseMetalByte},${baseMetalByte})`;
  ctxMetal.fillRect(0, 0, S, S);
  ctxEmis.fillStyle = '#000000';
  ctxEmis.fillRect(0, 0, S, S);

  // Heavy industrial steel armor plate seams, rivets & weathered concrete joints
  const plateCols = isMega ? 8 : 6;
  const plateRows = isMega ? 16 : 12;
  const pw = S / plateCols;
  const ph = S / plateRows;
  for (let py = 0; py < plateRows; py++) {
    for (let px = 0; px < plateCols; px++) {
      const shade = (rand() - 0.5) * 26;
      ctxCol.fillStyle = shade > 0 ? 'rgba(210,225,240,0.045)' : 'rgba(8,12,18,0.08)';
      ctxCol.fillRect(px * pw + 2, py * ph + 2, pw - 4, ph - 4);
      const rShift = Math.round(THREE.MathUtils.clamp(baseRoughByte + (rand() - 0.5) * 34, 110, 220));
      ctxRough.fillStyle = `rgb(${rShift},${rShift},${rShift})`;
      ctxRough.fillRect(px * pw + 2, py * ph + 2, pw - 4, ph - 4);
    }
    // Horizontal recessed seam
    ctxCol.fillStyle = 'rgba(10,14,20,0.45)';
    ctxCol.fillRect(0, py * ph, S, 2.5);
    setHeightRect(0, py * ph, S, 3, 0.25);
  }
  for (let px = 0; px < plateCols; px++) {
    ctxCol.fillStyle = 'rgba(10,14,20,0.38)';
    ctxCol.fillRect(px * pw, 0, 2.5, S);
    setHeightRect(px * pw, 0, 3, S, 0.28);
  }

  const cols = isMega ? 12 : isBunker ? 8 : 10;
  const rows = isMega ? 20 : isBunker ? 12 : 16;
  const cellW = S / cols;
  const cellH = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    const isHazardRefuge = (isMega && (r === 7 || r === 15)) || (!isMega && r === rows - 2 && idx % 2 === 0);

    if (isHazardRefuge) {
      // Heavy industrial ventilation louver floor + Yellow-and-Black Hazard Striping waist band
      ctxCol.fillStyle = '#1d242c';
      ctxCol.fillRect(0, y0, S, cellH);
      for (let ly = y0 + 4; ly < y0 + cellH * 0.72; ly += 6) {
        ctxCol.fillStyle = 'rgba(110,126,142,0.32)';
        ctxCol.fillRect(0, ly, S, 2);
        setHeightRect(0, ly, S, 2, 0.75);
      }
      drawHazardStripes(ctxCol, 0, y0 + cellH * 0.72, S, cellH * 0.28, 14, rand);
      ctxRough.fillStyle = 'rgb(168,168,168)';
      ctxRough.fillRect(0, y0, S, cellH);
      ctxMetal.fillStyle = 'rgb(42,42,42)';
      ctxMetal.fillRect(0, y0 + cellH * 0.72, S, cellH * 0.28);
      continue;
    }

    // Thick riveted floor-slab steel girder + frost snow ledge
    ctxCol.fillStyle = wallAlt;
    ctxCol.fillRect(0, y0, S, cellH * 0.20);
    setHeightRect(0, y0, S, cellH * 0.18, 0.78);
    // Thin white-blue wind-packed frost/snow trace along upper girder lip
    ctxCol.fillStyle = 'rgba(195,212,228,0.28)';
    ctxCol.fillRect(0, y0, S, Math.max(2, cellH * 0.045));
    ctxRough.fillStyle = 'rgb(228,228,228)';
    ctxRough.fillRect(0, y0, S, Math.max(2, cellH * 0.045));

    const rowLitBias = rand() < 0.22 ? 0.55 : 1.0;

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      const wFrac = isMega ? 0.68 : isBunker ? 0.44 : 0.56;
      const hFrac = isMega ? 0.54 : isBunker ? 0.36 : 0.44;
      const ww = cellW * wFrac;
      const wh = cellH * hFrac;
      const wx = x0 + (cellW - ww) * 0.5;
      const wy = y0 + cellH * 0.30;

      // Armored recessed industrial window bay
      ctxCol.fillStyle = 'rgba(8,12,16,0.68)';
      ctxCol.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      setHeightRect(wx, wy, ww, wh, 0.22);

      const gGrad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      gGrad.addColorStop(0, '#131d27');
      gGrad.addColorStop(0.5, '#1e2c39');
      gGrad.addColorStop(1, '#101820');
      ctxCol.fillStyle = gGrad;
      ctxCol.fillRect(wx, wy, ww, wh);
      ctxRough.fillStyle = 'rgb(72,72,72)';
      ctxRough.fillRect(wx, wy, ww, wh);
      ctxMetal.fillStyle = 'rgb(160,160,160)';
      ctxMetal.fillRect(wx, wy, ww, wh);

      // Heavy steel window divider mullion
      ctxCol.fillStyle = '#2c3540';
      ctxCol.fillRect(wx + ww * 0.48, wy, Math.max(2, ww * 0.07), wh);

      // Vertical heavy structural steel I-beam / external conduit column
      const colW = Math.max(4, cellW * (isMega ? 0.12 : 0.14));
      ctxCol.fillStyle = '#2d3742';
      ctxCol.fillRect(x0, y0, colW, cellH);
      ctxMetal.fillStyle = 'rgb(232,232,232)';
      ctxMetal.fillRect(x0, y0, colW, cellH);
      ctxRough.fillStyle = 'rgb(142,142,142)';
      ctxRough.fillRect(x0, y0, colW, cellH);
      setHeightRect(x0, y0, colW, cellH, 0.85);

      // Rust drip & salt weathering streaks below window sills
      if (rand() < 0.52) {
        const dripH = cellH * (0.28 + rand() * 0.52);
        const rGrad = ctxCol.createLinearGradient(0, wy + wh, 0, wy + wh + dripH);
        rGrad.addColorStop(0, 'rgba(116,52,24,0.42)');
        rGrad.addColorStop(0.65, 'rgba(92,42,20,0.18)');
        rGrad.addColorStop(1, 'rgba(92,42,20,0)');
        ctxCol.fillStyle = rGrad;
        ctxCol.fillRect(wx + rand() * ww * 0.5, wy + wh, ww * (0.22 + rand() * 0.35), dripH);
        ctxRough.fillStyle = 'rgb(212,212,212)';
        ctxRough.fillRect(wx, wy + wh, ww * 0.5, dripH * 0.6);
        ctxMetal.fillStyle = 'rgb(64,64,64)';
        ctxMetal.fillRect(wx, wy + wh, ww * 0.5, dripH * 0.6);
      }

      // Cold industrial fluorescent (#d4ecff) & sodium vapor (#ff9d3b) night lighting
      const litChance = (r === rows - 1 ? 0.55 : isMega ? 0.36 : 0.28) * rowLitBias;
      if (rand() < litChance) {
        ctxEmis.globalAlpha = 0.45 + rand() * 0.52;
        ctxEmis.fillStyle = rand() < 0.70 ? '#d2ecff' : '#ff9b38';
        ctxEmis.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        ctxEmis.globalAlpha = 1.0;
      }
    }
  }

  // Diagonal exterior steel exo-bracing overlay on megastructures (idx 0, 1)
  if (isMega) {
    ctxCol.strokeStyle = 'rgba(34,42,52,0.82)';
    ctxCol.lineWidth = 10;
    for (let sy = 0; sy < S; sy += 256) {
      ctxCol.beginPath();
      ctxCol.moveTo(0, sy);
      ctxCol.lineTo(S, sy + 256);
      ctxCol.moveTo(S, sy);
      ctxCol.lineTo(0, sy + 256);
      ctxCol.stroke();
    }
  }

  // Salt stains & heavy base contact grime
  for (let i = 0; i < 240; i++) {
    const sx = rand() * S;
    const sy = rand() * S;
    const isRust = rand() < 0.55;
    ctxCol.fillStyle = isRust ? 'rgba(112,50,24,0.14)' : 'rgba(176,192,208,0.10)';
    ctxCol.fillRect(sx, sy, 6 + rand() * 24, 18 + rand() * 58);
  }

  const aoGrad = ctxCol.createLinearGradient(0, S * 0.84, 0, S);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(6,10,14,0.42)');
  ctxCol.fillStyle = aoGrad;
  ctxCol.fillRect(0, S * 0.84, S, S * 0.16);

  const cNorm = heightToNormalCanvas(hBuf, NS, 2.6);
  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    bumpMap: null,
    normalMap: mkTex(cNorm, false),
    metalnessMap: mkTex(cMetal, false),
    emissiveMap: mkTex(cEmis, true),
    roughness: 1.0,
    metalness: 1.0,
    bumpScale: 0.0,
    envMapIntensity: isMega ? 1.35 : 0.95,
  };
}

/** Procedural Industrial flat roof texture: dark steel catwalk plates, pipe ducts, hazard trim & frost patches. */
function createIndustrialRoofTextures(): StoredRoofTextures {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const rand = seededRand(88341);

  ctxCol.fillStyle = '#38424d';
  ctxCol.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(156,156,156)';
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = 'rgb(212,212,212)';
  ctxMetal.fillRect(0, 0, S, S);

  // Welded steel deck plates & catwalk grating
  const cell = 64;
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      ctxCol.fillStyle = rand() > 0.5 ? 'rgba(180,198,216,0.05)' : 'rgba(10,14,20,0.09)';
      ctxCol.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      ctxCol.strokeStyle = 'rgba(12,16,22,0.5)';
      ctxCol.lineWidth = 2;
      ctxCol.strokeRect(x, y, cell, cell);
    }
  }
  // Rust & wind-packed snow traces
  for (let i = 0; i < 160; i++) {
    const isSnow = rand() > 0.55;
    ctxCol.fillStyle = isSnow ? 'rgba(185,204,222,0.22)' : 'rgba(112,50,24,0.22)';
    const rx = rand() * S, ry = rand() * S, rw = 10 + rand() * 34, rh = 10 + rand() * 34;
    ctxCol.fillRect(rx, ry, rw, rh);
    if (isSnow) {
      ctxRough.fillStyle = 'rgb(232,232,232)';
      ctxRough.fillRect(rx, ry, rw, rh);
      ctxMetal.fillStyle = 'rgb(16,16,16)';
      ctxMetal.fillRect(rx, ry, rw, rh);
    }
  }
  // Service hatch hazard trim
  drawHazardStripes(ctxCol, 16, 16, S - 32, 14, 12, rand);
  ctxMetal.fillStyle = 'rgb(40,40,40)';
  ctxMetal.fillRect(16, 16, S - 32, 14);

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 6;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    metalnessMap: mkTex(cMetal, false),
    roughness: 1.0,
    metalness: 0.72,
    envMapIntensity: 0.72,
  };
}

/** Procedural corrugated armored steel roof texture replacing all pitched & glazed tile roofs in industrial mode. */
function createIndustrialCorrugatedRoofTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const rand = seededRand(91417);

  ctxCol.fillStyle = '#3c4652';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(152,152,152)';
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = 'rgb(220,220,220)';
  ctxMetal.fillRect(0, 0, S, S);

  const ribs = 32;
  const rw = S / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    const g = ctxCol.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, '#252e37');
    g.addColorStop(0.35, '#434f5c');
    g.addColorStop(0.65, '#546270');
    g.addColorStop(1, '#232b34');
    ctxCol.fillStyle = g;
    ctxCol.fillRect(x, 0, rw, S);

    const gb = ctxBump.createLinearGradient(x, 0, x + rw, 0);
    gb.addColorStop(0, '#282828');
    gb.addColorStop(0.5, '#f0f0f0');
    gb.addColorStop(1, '#282828');
    ctxBump.fillStyle = gb;
    ctxBump.fillRect(x, 0, rw, S);
  }
  // Horizontal overlapping armor sheet seams + rust/snow traces
  for (let y = 0; y < S; y += 64) {
    ctxCol.fillStyle = 'rgba(10,14,20,0.48)';
    ctxCol.fillRect(0, y, S, 3);
    ctxBump.fillStyle = '#202020';
    ctxBump.fillRect(0, y, S, 3);
  }
  for (let i = 0; i < 140; i++) {
    const isSnow = rand() > 0.62;
    const x = rand() * S, y = rand() * S, w = 6 + rand() * 18, h = 16 + rand() * 48;
    ctxCol.fillStyle = isSnow ? 'rgba(188,206,224,0.28)' : 'rgba(116,52,24,0.28)';
    ctxCol.fillRect(x, y, w, h);
    ctxRough.fillStyle = isSnow ? 'rgb(232,232,232)' : 'rgb(208,208,208)';
    ctxRough.fillRect(x, y, w, h);
    ctxMetal.fillStyle = isSnow ? 'rgb(20,20,20)' : 'rgb(70,70,70)';
    ctxMetal.fillRect(x, y, w, h);
  }

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 6;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: mkTex(cCol, true),
    bumpMap: mkTex(cBump, false),
    roughnessMap: mkTex(cRough, false),
    metalnessMap: mkTex(cMetal, false),
  };
}

/** Procedural dark riveted reinforced-concrete bunker foundation texture for plinths & historic terraces. */
function createIndustrialPlinthTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const rand = seededRand(61209);

  ctxCol.fillStyle = '#3b434c';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#909090';
  ctxBump.fillRect(0, 0, S, S);

  const bh = 64, bw = 128;
  for (let y = 0; y < S; y += bh) {
    for (let x = 0; x < S; x += bw) {
      const v = Math.floor(54 + (rand() - 0.5) * 18);
      ctxCol.fillStyle = `rgb(${v},${v + 7},${v + 14})`;
      ctxCol.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      ctxBump.fillStyle = '#c8c8c8';
      ctxBump.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Formwork tie-rod bolts
      ctxCol.fillStyle = '#1d242c';
      ctxCol.fillRect(x + 18, y + 18, 5, 5);
      ctxCol.fillRect(x + bw - 23, y + 18, 5, 5);
    }
    ctxCol.fillStyle = 'rgba(10,14,18,0.52)';
    ctxCol.fillRect(0, y, S, 3);
    ctxBump.fillStyle = '#242424';
    ctxBump.fillRect(0, y, S, 3);
  }
  for (let i = 0; i < 90; i++) {
    ctxCol.fillStyle = rand() > 0.45 ? 'rgba(108,48,22,0.22)' : 'rgba(175,192,208,0.12)';
    ctxCol.fillRect(rand() * S, rand() * S, 8 + rand() * 20, 18 + rand() * 44);
  }
  // Base safety hazard stripe band near plinth footing
  drawHazardStripes(ctxCol, 0, S - 36, S, 36, 18, rand);

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

/**
 * Procedural Cyberpunk 2077 Night City 1024x1024 PBR Facade Atlas covering ALL 10 districts (Choice 1:B):
 *  - idx 0, 1: Dark obsidian/gunmetal megastructure skyscrapers with high-contrast 40-45% lit windows
 *    (cyan / warm amber / magenta / cool-white mix), neon floor waist bands & glowing ground retail
 *  - idx 2, 3, 4: Brutalist rain-streaked concrete megablocks & dense tenement towers with balconies,
 *    AC grilles, 36-42% multi-hue lit windows & glowing lower neon sign strips
 *  - idx 5..9: Full Night City slum/industrial dark concrete & weathered alloy over historic zones
 *    (zero warm red brick or imperial yellow remaining), dense warm/magenta/cyan windows & storefront glow
 */
function createCyberpunkFacadeTextures(idx: number): StoredFacadeTextures {
  const S = 1024;
  const NS = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const [cEmis, ctxEmis] = makeCanvas(S);
  const hBuf = new Float32Array(NS * NS);
  hBuf.fill(0.5);

  const setHeightRect = (x: number, y: number, w: number, h: number, val: number) => {
    const x0 = Math.max(0, Math.floor(x * 0.5));
    const y0 = Math.max(0, Math.floor(y * 0.5));
    const x1 = Math.min(NS, Math.ceil((x + w) * 0.5));
    const y1 = Math.min(NS, Math.ceil((y + h) * 0.5));
    for (let yy = y0; yy < y1; yy++) {
      hBuf.fill(val, yy * NS + x0, yy * NS + x1);
    }
  };

  const rand = seededRand(20771 + idx * 6733);
  const isMega = idx <= 1;
  const isDense = idx >= 5;

  // Dark rain-soaked slate / brutalist night concrete (idx=2 slightly brighter mid-dark slate for clean LOD1 readability)
  const wallBases = [
    '#141c24', '#1a232c', '#26313c', '#1e2730', '#1b242e',
    '#1c232b', '#222a33', '#192129', '#202831', '#182028',
  ];
  const wallAlts = [
    '#0d1319', '#111820', '#19222b', '#141b22', '#121921',
    '#131920', '#171f27', '#11171e', '#151d25', '#10161c',
  ];
  const wallBase = wallBases[idx] ?? '#1d2630';
  const wallAlt = wallAlts[idx] ?? '#121920';

  ctxCol.fillStyle = wallBase;
  ctxCol.fillRect(0, 0, S, S);
  const baseRoughByte = isMega ? 92 : 126;
  const baseMetalByte = isMega ? 190 : isDense ? 112 : 96;
  ctxRough.fillStyle = `rgb(${baseRoughByte},${baseRoughByte},${baseRoughByte})`;
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = `rgb(${baseMetalByte},${baseMetalByte},${baseMetalByte})`;
  ctxMetal.fillRect(0, 0, S, S);
  ctxEmis.fillStyle = '#000000';
  ctxEmis.fillRect(0, 0, S, S);

  // Brutalist panel grid & rain streaks
  const pCols = isMega ? 8 : 6;
  const pRows = isMega ? 16 : 12;
  const pw = S / pCols;
  const ph = S / pRows;
  for (let py = 0; py < pRows; py++) {
    for (let px = 0; px < pCols; px++) {
      const sh = (rand() - 0.5) * 20;
      ctxCol.fillStyle = sh > 0 ? 'rgba(130,175,210,0.045)' : 'rgba(2,5,9,0.14)';
      ctxCol.fillRect(px * pw + 2, py * ph + 2, pw - 4, ph - 4);
      // Rain-slick glossy dark vertical patches
      const rByte = Math.round(THREE.MathUtils.clamp(baseRoughByte + (rand() - 0.5) * 48, 56, 175));
      ctxRough.fillStyle = `rgb(${rByte},${rByte},${rByte})`;
      ctxRough.fillRect(px * pw + 2, py * ph + 2, pw - 4, ph - 4);
    }
    ctxCol.fillStyle = 'rgba(4,8,12,0.58)';
    ctxCol.fillRect(0, py * ph, S, 2.5);
    setHeightRect(0, py * ph, S, 3, 0.22);
  }

  const cols = isMega ? 16 : isDense ? 10 : 12;
  const rows = isMega ? 24 : isDense ? 16 : 20;
  const cellW = S / cols;
  const cellH = S / rows;

  const neonAccents = ['#00ecff', '#ff2488', '#ff9b26', '#72f4ff', '#ff4057'];
  const accentHex = neonAccents[idx % neonAccents.length];
  const accentAlt = neonAccents[(idx + 2) % neonAccents.length];

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    const isNeonBelt = (isMega && (r === 7 || r === 15)) || (!isMega && r === rows - 3 && idx % 2 === 0);

    if (isNeonBelt) {
      // Dark mechanical ventilation band + crisp HDR neon architectural accent strip!
      ctxCol.fillStyle = '#0c1218';
      ctxCol.fillRect(0, y0, S, cellH);
      for (let ly = y0 + 3; ly < y0 + cellH * 0.72; ly += 5) {
        ctxCol.fillStyle = 'rgba(70,95,120,0.28)';
        ctxCol.fillRect(0, ly, S, 2);
      }
      const stripY = y0 + cellH * 0.74;
      const stripH = Math.max(3, cellH * 0.16);
      const beltColor = r === 7 ? accentHex : accentAlt;
      ctxCol.fillStyle = beltColor;
      ctxCol.fillRect(0, stripY, S, stripH);
      ctxEmis.fillStyle = beltColor;
      ctxEmis.globalAlpha = 0.92;
      ctxEmis.fillRect(0, stripY, S, stripH);
      ctxEmis.globalAlpha = 1.0;
      setHeightRect(0, stripY, S, stripH, 0.85);
      continue;
    }

    // Heavy brutalist concrete slab band
    ctxCol.fillStyle = wallAlt;
    ctxCol.fillRect(0, y0, S, cellH * 0.18);
    setHeightRect(0, y0, S, cellH * 0.18, 0.80);

    const rowLitBias = rand() < 0.18 ? 0.65 : 1.05;
    const isGroundRetail = r >= rows - 2;

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      const wFrac = isMega ? 0.78 : isDense ? 0.56 : 0.66;
      const hFrac = isMega ? 0.66 : isDense ? 0.48 : 0.54;
      const ww = cellW * wFrac;
      const wh = cellH * hFrac;
      const wx = x0 + (cellW - ww) * 0.5;
      const wy = y0 + cellH * 0.25;

      // Recessed dark window frame
      ctxCol.fillStyle = 'rgba(3,6,10,0.78)';
      ctxCol.fillRect(wx - 2.5, wy - 2.5, ww + 5, wh + 5);
      setHeightRect(wx, wy, ww, wh, 0.20);

      // Dark glossy night window glass
      const gGrad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      gGrad.addColorStop(0, '#09131c');
      gGrad.addColorStop(0.55, '#132433');
      gGrad.addColorStop(1, '#081018');
      ctxCol.fillStyle = gGrad;
      ctxCol.fillRect(wx, wy, ww, wh);
      ctxRough.fillStyle = 'rgb(24,24,24)';
      ctxRough.fillRect(wx, wy, ww, wh);
      ctxMetal.fillStyle = 'rgb(196,196,196)';
      ctxMetal.fillRect(wx, wy, ww, wh);

      // Vertical heavy structural mullion / pipe conduit
      ctxCol.fillStyle = '#141d26';
      ctxCol.fillRect(x0, y0, Math.max(3, cellW * 0.09), cellH);
      setHeightRect(x0, y0, Math.max(3, cellW * 0.09), cellH, 0.84);

      // Disciplined 36%~42% Night City emissive window lighting: warm sodium-amber & crisp cyan-white dominant,
      // keeping magenta/crimson focal accents concentrated on ground retail & skyscraper belts (avoids noisy confetti!)
      const baseOcc = isMega ? 0.42 : isDense ? 0.36 : 0.38;
      const litChance = isGroundRetail ? 0.72 : baseOcc * rowLitBias;
      if (rand() < litChance) {
        const hueRoll = rand();
        let eCol: string;
        if (isGroundRetail) {
          eCol = hueRoll < 0.36 ? '#00d8f2' : hueRoll < 0.66 ? '#f2247e' : hueRoll < 0.88 ? '#f5a632' : '#f23a4a';
        } else if (isMega) {
          eCol = hueRoll < 0.42 ? '#6ee6ff' : hueRoll < 0.78 ? '#f0b65c' : hueRoll < 0.90 ? '#e6f6ff' : '#f04296';
        } else {
          // Ordinary blocks: grounded warm amber & pale fluorescent with sparse cyan/magenta accents (matches 7-1.webp!)
          eCol = hueRoll < 0.60 ? '#e6a64c' : hueRoll < 0.86 ? '#9adcf0' : hueRoll < 0.94 ? '#d4e8f5' : '#e63c8a';
        }
        const bright = isGroundRetail ? 0.68 + rand() * 0.32 : 0.38 + rand() * 0.56;
        ctxEmis.globalAlpha = bright;
        ctxEmis.fillStyle = eCol;
        ctxEmis.fillRect(wx + 2.5, wy + 2.5, ww - 5, wh - 5);
        // Subtle venetian blind / interior floor-line shadow inside lit pane
        if (!isGroundRetail && rand() < 0.52) {
          ctxEmis.fillStyle = 'rgba(0,0,0,0.38)';
          ctxEmis.fillRect(wx + 2.5, wy + wh * 0.58, ww - 5, wh * 0.40);
        }
        ctxEmis.globalAlpha = 1.0;
      }
    }
  }

  // Vertical rain-streak grime drips down brutalist facades
  for (let i = 0; i < 220; i++) {
    const sx = rand() * S;
    const sy = rand() * S;
    ctxCol.fillStyle = rand() < 0.65 ? 'rgba(4,9,14,0.26)' : 'rgba(45,80,102,0.10)';
    ctxCol.fillRect(sx, sy, 3 + rand() * 14, 20 + rand() * 74);
  }

  // Ground contact darkening + zero emissive at bottom foundation margin (keeps LOD1 roof UV (0.02, 0.02) strictly dark!)
  const aoGrad = ctxCol.createLinearGradient(0, S * 0.84, 0, S);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(2,5,9,0.52)');
  ctxCol.fillStyle = aoGrad;
  ctxCol.fillRect(0, S * 0.84, S, S * 0.16);
  ctxEmis.fillStyle = '#000000';
  ctxEmis.fillRect(0, S - 42, S, 42);

  const cNorm = heightToNormalCanvas(hBuf, NS, 2.5);
  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    bumpMap: null,
    normalMap: mkTex(cNorm, false),
    metalnessMap: mkTex(cMetal, false),
    emissiveMap: mkTex(cEmis, true),
    roughness: 1.0,
    metalness: 1.0,
    bumpScale: 0.0,
    envMapIntensity: isMega ? 1.55 : 1.05,
  };
}

/** Procedural Cyberpunk wet asphalt/concrete flat roof with reflective rain puddles & mechanical pads. */
function createCyberpunkRoofTextures(): StoredRoofTextures {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const [cMetal, ctxMetal] = makeCanvas(S);
  const rand = seededRand(20779);

  ctxCol.fillStyle = '#182028';
  ctxCol.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(112,112,112)'; // damp concrete (~0.44)
  ctxRough.fillRect(0, 0, S, S);
  ctxMetal.fillStyle = 'rgb(74,74,74)';
  ctxMetal.fillRect(0, 0, S, S);

  // Dark puddles (roughness 0.06..0.12 -> byte 16..30)
  for (let i = 0; i < 65; i++) {
    const px = rand() * S;
    const py = rand() * S;
    const pr = 14 + rand() * 44;
    ctxCol.fillStyle = 'rgba(8,14,22,0.55)';
    ctxCol.beginPath();
    ctxCol.ellipse(px, py, pr, pr * (0.55 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    ctxCol.fill();
    const rByte = 16 + Math.floor(rand() * 14);
    ctxRough.fillStyle = `rgb(${rByte},${rByte},${rByte})`;
    ctxRough.beginPath();
    ctxRough.ellipse(px, py, pr, pr * (0.55 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    ctxRough.fill();
  }

  // Rooftop tar seams & helipad/vent grid lines
  ctxCol.strokeStyle = 'rgba(6,10,16,0.65)';
  ctxCol.lineWidth = 2;
  for (let i = 0; i < S; i += 64) {
    ctxCol.beginPath();
    ctxCol.moveTo(i, 0);
    ctxCol.lineTo(i, S);
    ctxCol.moveTo(0, i);
    ctxCol.lineTo(S, i);
    ctxCol.stroke();
  }

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 6;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: mkTex(cCol, true),
    roughnessMap: mkTex(cRough, false),
    metalnessMap: mkTex(cMetal, false),
    roughness: 1.0,
    metalness: 0.45,
    envMapIntensity: 1.25,
  };
}

/** Procedural dark wet alloy corrugated roof replacing pitched/glazed tiles in Cyberpunk mode (Choice 1:B). */
function createCyberpunkDarkRoofTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S);
  const [cBump, ctxBump] = makeCanvas(S);
  const [cRough, ctxRough] = makeCanvas(S);
  const rand = seededRand(20783);

  ctxCol.fillStyle = '#17202a';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);
  ctxRough.fillStyle = 'rgb(86,86,86)';
  ctxRough.fillRect(0, 0, S, S);

  const ribs = 32;
  const rw = S / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    const g = ctxCol.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, '#0d131a');
    g.addColorStop(0.5, '#222f3c');
    g.addColorStop(1, '#0c1118');
    ctxCol.fillStyle = g;
    ctxCol.fillRect(x, 0, rw, S);
    const gb = ctxBump.createLinearGradient(x, 0, x + rw, 0);
    gb.addColorStop(0, '#303030');
    gb.addColorStop(0.5, '#e8e8e8');
    gb.addColorStop(1, '#303030');
    ctxBump.fillStyle = gb;
    ctxBump.fillRect(x, 0, rw, S);
  }
  for (let i = 0; i < 80; i++) {
    const rByte = 22 + Math.floor(rand() * 34);
    ctxRough.fillStyle = `rgb(${rByte},${rByte},${rByte})`;
    ctxRough.fillRect(rand() * S, rand() * S, 12 + rand() * 32, 24 + rand() * 58);
  }

  const mkTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 6;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: mkTex(cCol, true),
    bumpMap: mkTex(cBump, false),
    roughnessMap: mkTex(cRough, false),
  };
}

interface StoredTileMatState {
  map: THREE.Texture | null;
  bumpMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  color: THREE.Color;
  emissive: THREE.Color;
  roughness: number;
  metalness: number;
  bumpScale: number;
  envMapIntensity: number;
}

export class MaterialLibrary {
  public readonly facades: THREE.MeshStandardMaterial[] = [];
  public readonly roofFlatMat: THREE.MeshStandardMaterial;
  public readonly roofGreyTileMat: THREE.MeshStandardMaterial;
  public readonly roofRedTileMat: THREE.MeshStandardMaterial;
  public readonly roofGreenTileMat: THREE.MeshStandardMaterial;
  public readonly roofGoldTileMat: THREE.MeshStandardMaterial;
  public readonly stonePlinthMat: THREE.MeshStandardMaterial;
  // Non-vertex-colored variants for Hero Landmarks & Bridges (prevents black rendering on standard geometries!)
  public readonly stonePlinthHeroMat: THREE.MeshStandardMaterial;
  public readonly roofGreyTileHeroMat: THREE.MeshStandardMaterial;
  public readonly roofRedTileHeroMat: THREE.MeshStandardMaterial;
  public readonly roofGreenTileHeroMat: THREE.MeshStandardMaterial;
  public readonly facadeGlassHeroMat: THREE.MeshStandardMaterial;
  public readonly marblePlinthMat: THREE.MeshStandardMaterial;
  public readonly vermilionWoodMat: THREE.MeshStandardMaterial;
  public readonly darkEaveMat: THREE.MeshStandardMaterial;
  public readonly goldAccentMat: THREE.MeshStandardMaterial;
  public readonly crownGlowMat: THREE.MeshStandardMaterial;
  public readonly aviationRedMat: THREE.MeshBasicMaterial;
  public readonly nightWarmGlowMat: THREE.MeshStandardMaterial;

  private nightFactor = 0;
  private style: VisualStyle = 'realistic';
  private readonly realisticFacades: StoredFacadeTextures[] = [];
  private solarpunkFacades: StoredFacadeTextures[] | null = null;
  private industrialFacades: StoredFacadeTextures[] | null = null;
  private cyberpunkFacades: StoredFacadeTextures[] | null = null;
  private readonly realisticFlatRoof: StoredRoofTextures;
  private solarpunkFlatRoof: StoredRoofTextures | null = null;
  private industrialFlatRoof: StoredRoofTextures | null = null;
  private cyberpunkFlatRoof: StoredRoofTextures | null = null;
  private industrialCorrugatedRoof: ReturnType<typeof createIndustrialCorrugatedRoofTextures> | null = null;
  private cyberpunkDarkRoof: ReturnType<typeof createCyberpunkDarkRoofTextures> | null = null;
  private industrialPlinth: ReturnType<typeof createIndustrialPlinthTextures> | null = null;
  private readonly realisticSpecialMats = new Map<THREE.MeshStandardMaterial, StoredTileMatState>();

  constructor(public readonly surfaces: SurfaceWeather, customFacadeUrls: string[] = []) {
    for (let i = 0; i < RECIPES.length; i++) {
      const r = RECIPES[i];
      const tex = createFacadeTextures(r, i);
      const roughness = r.curtainWall ? 0.24 : 0.78;
      const bumpScale = r.brickPattern ? 0.35 : 0.16;
      const envMapIntensity = r.curtainWall ? 1.45 : 0.55;
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        roughnessMap: tex.roughnessMap,
        bumpMap: tex.bumpMap,
        bumpScale,
        emissiveMap: tex.emissiveMap,
        emissive: new THREE.Color('#ffdca4'),
        emissiveIntensity: 0.0,
        roughness,
        metalness: r.metalness,
        vertexColors: true,
        envMapIntensity,
      });

      // Lightweight photovoltaic iridescence (Solarpunk) + subtle cyberpunk neon skyscraper rim glow & pulse (idx 0, 1)
      if (i <= 1) {
        mat.customProgramCacheKey = () => `facade_pv_${i}`;
        mat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <lights_physical_fragment>',
            `if (uStyleFactor > 0.001) {
               float pvMask = smoothstep(0.55, 0.88, metalnessFactor);
               float ndv = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
               float irid = pow(1.0 - ndv, 2.4) * pvMask * uStyleFactor;
               vec3 filmTint = mix(vec3(0.24, 0.42, 0.92), vec3(0.18, 0.82, 0.76), smoothstep(0.05, 0.65, ndv));
               diffuseColor.rgb += filmTint * irid * 0.42;
             }
             if (uCyberpunkFactor > 0.001) {
               vec3 wpCf = cameraPosition - vViewPosition * mat3(viewMatrix);
               float ndvC = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
               float rimEdge = pow(1.0 - ndvC, 3.4) * smoothstep(38.0, 110.0, wpCf.y);
               float altHue = smoothstep(0.35, 0.65, weatherNoise(wpCf.xz * 0.0045));
               vec3 neonRim = mix(vec3(0.0, 0.85, 1.0), vec3(1.0, 0.14, 0.56), altHue);
               // Subtle slow electrical shimmer on emissive glass panes
               float cellPulse = 0.90 + 0.10 * sin(uClimateTime * 2.6 + floor(wpCf.y * 0.25) * 3.7 + floor((wpCf.x + wpCf.z) * 0.12) * 5.3);
               totalEmissiveRadiance *= mix(1.0, cellPulse, uCyberpunkFactor);
               totalEmissiveRadiance += neonRim * rimEdge * 0.48 * uCyberpunkFactor;
             }
             #include <lights_physical_fragment>`
          );
        };
      }

      this.realisticFacades.push({
        map: tex.map,
        roughnessMap: tex.roughnessMap,
        bumpMap: tex.bumpMap,
        normalMap: null,
        metalnessMap: null,
        emissiveMap: tex.emissiveMap,
        roughness,
        metalness: r.metalness,
        bumpScale,
        envMapIntensity,
      });
      this.facades.push(mat);
    }

    // Optional external photographic facade texture override
    if (customFacadeUrls.length > 0) {
      const loader = new THREE.TextureLoader();
      customFacadeUrls.slice(0, 4).forEach((relUrl, i) => {
        loader.load(`${cityBase}${relUrl}`, (tex) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          const targetIdx = [2, 3, 4, 5][i];
          if (this.realisticFacades[targetIdx]) {
            this.realisticFacades[targetIdx].map = tex;
          }
          if (this.facades[targetIdx] && (this.style === 'realistic' || (this.style === 'solarpunk' && targetIdx > 4))) {
            this.facades[targetIdx].map = tex;
            this.facades[targetIdx].needsUpdate = true;
          }
        });
      });
    }

    const roofFlatTex = createRoofSurfaceTexture();
    this.realisticFlatRoof = {
      map: roofFlatTex,
      roughnessMap: null,
      metalnessMap: null,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.55,
    };
    this.roofFlatMat = new THREE.MeshStandardMaterial({
      map: roofFlatTex,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.55,
      vertexColors: true,
    });

    const greyTile = createGlazedTileTexture('#444a52', '#5b636d', '#2b3036');
    this.roofGreyTileMat = new THREE.MeshStandardMaterial({
      map: greyTile.map,
      bumpMap: greyTile.bumpMap,
      bumpScale: 0.28,
      roughness: 0.62,
      metalness: 0.14,
      vertexColors: true,
    });

    const redTile = createGlazedTileTexture('#944332', '#b35a44', '#662b1e');
    this.roofRedTileMat = new THREE.MeshStandardMaterial({
      map: redTile.map,
      bumpMap: redTile.bumpMap,
      bumpScale: 0.28,
      roughness: 0.58,
      metalness: 0.1,
      vertexColors: true,
    });

    const greenTile = createGlazedTileTexture('#1e6452', '#2e8870', '#124034');
    this.roofGreenTileMat = new THREE.MeshStandardMaterial({
      map: greenTile.map,
      bumpMap: greenTile.bumpMap,
      bumpScale: 0.3,
      roughness: 0.28,
      metalness: 0.22,
      envMapIntensity: 1.15,
      vertexColors: true,
    });

    // Imperial Golden Glazed Tile for Yellow Crane Tower!
    const goldTile = createGlazedTileTexture('#d89524', '#f5bb49', '#8e4818');
    this.roofGoldTileMat = new THREE.MeshStandardMaterial({
      map: goldTile.map,
      bumpMap: goldTile.bumpMap,
      bumpScale: 0.24,
      roughness: 0.45,
      metalness: 0.14,
      emissive: new THREE.Color('#ffaa2b'),
      emissiveIntensity: 0.0,
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
    });

    const stone = createStonePlinthTexture();
    this.stonePlinthMat = new THREE.MeshStandardMaterial({
      map: stone.map,
      bumpMap: stone.bumpMap,
      bumpScale: 0.42,
      roughness: 0.88,
      metalness: 0.04,
      vertexColors: true,
    });

    this.stonePlinthHeroMat = new THREE.MeshStandardMaterial({
      map: stone.map,
      bumpMap: stone.bumpMap,
      bumpScale: 0.38,
      color: new THREE.Color('#c8c1b2'),
      roughness: 0.82,
      metalness: 0.04,
      vertexColors: false,
    });

    this.roofGreyTileHeroMat = this.roofGreyTileMat.clone();
    this.roofGreyTileHeroMat.vertexColors = false;
    this.roofGreyTileHeroMat.side = THREE.DoubleSide;

    this.roofRedTileHeroMat = this.roofRedTileMat.clone();
    this.roofRedTileHeroMat.vertexColors = false;
    this.roofRedTileHeroMat.side = THREE.DoubleSide;

    this.roofGreenTileHeroMat = this.roofGreenTileMat.clone();
    this.roofGreenTileHeroMat.vertexColors = false;
    this.roofGreenTileHeroMat.side = THREE.DoubleSide;

    this.facadeGlassHeroMat = this.facades[1].clone();
    this.facadeGlassHeroMat.vertexColors = false;

    this.marblePlinthMat = new THREE.MeshStandardMaterial({
      map: stone.map,
      bumpMap: stone.bumpMap,
      bumpScale: 0.18,
      color: new THREE.Color('#ece7db'),
      roughness: 0.58,
      metalness: 0.06,
    });

    this.vermilionWoodMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9e261e'),
      roughness: 0.52,
      metalness: 0.08,
    });

    this.darkEaveMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#273332'),
      roughness: 0.72,
      metalness: 0.12,
      emissive: new THREE.Color('#ffaa40'),
      emissiveIntensity: 0.0,
    });

    this.goldAccentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f4c852'),
      roughness: 0.22,
      metalness: 0.85,
      emissive: new THREE.Color('#ffb938'),
      emissiveIntensity: 0.0,
    });

    this.crownGlowMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#d8e2ec'),
      roughness: 0.3,
      metalness: 0.65,
      emissive: new THREE.Color('#ffe0a8'),
      emissiveIntensity: 0.0,
    });

    this.aviationRedMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff2b2b'),
    });

    this.nightWarmGlowMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffdf9e'),
      emissive: new THREE.Color('#ffb84d'),
      emissiveIntensity: 0.0,
      roughness: 0.4,
    });

    for (const mat of [...this.facades, this.stonePlinthMat, this.roofFlatMat,
      this.roofGreyTileMat, this.roofRedTileMat, this.roofGreenTileMat, this.crownGlowMat]) {
      surfaces.apply(mat, 'structure');
    }

    // Snapshot realistic baselines for all roofs, plinths & historic landmark shared materials
    const specialList = [
      this.roofGreyTileMat, this.roofRedTileMat, this.roofGreenTileMat, this.roofGoldTileMat,
      this.roofGreyTileHeroMat, this.roofRedTileHeroMat, this.roofGreenTileHeroMat,
      this.stonePlinthMat, this.stonePlinthHeroMat, this.marblePlinthMat,
      this.vermilionWoodMat, this.darkEaveMat, this.goldAccentMat,
      this.facadeGlassHeroMat, this.crownGlowMat, this.nightWarmGlowMat,
    ];
    for (const m of specialList) {
      this.realisticSpecialMats.set(m, {
        map: m.map,
        bumpMap: m.bumpMap,
        roughnessMap: m.roughnessMap,
        metalnessMap: m.metalnessMap,
        color: m.color.clone(),
        emissive: m.emissive.clone(),
        roughness: m.roughness,
        metalness: m.metalness,
        bumpScale: m.bumpScale,
        envMapIntensity: m.envMapIntensity,
      });
    }
  }

  /** Smoothly drive night emissive window & landmark lighting across sunny(0) / sunset(0.28) / night(1.0). */
  public setNightFactor(f: number): void {
    if (Math.abs(f - this.nightFactor) < 0.002) return;
    this.nightFactor = f;

    const ind = this.style === 'industrial';
    const cp = this.style === 'cyberpunk';
    const dayWorkFloor = ind ? 0.29 : cp ? 1.25 : 0.0;
    for (let i = 0; i < this.facades.length; i++) {
      const r = RECIPES[i];
      const baseBoost = cp ? (r.curtainWall ? 2.15 : 1.50) : r.curtainWall ? 1.85 : 1.55;
      this.facades[i].emissiveIntensity = Math.max(r.curtainWall && cp ? 1.65 : dayWorkFloor, f * baseBoost);
    }
    this.facadeGlassHeroMat.emissiveIntensity = Math.max(cp ? 1.75 : dayWorkFloor, f * (cp ? 2.25 : 1.8));
    this.roofGoldTileMat.emissiveIntensity = ind ? f * 0.08 : cp ? Math.max(0.08, f * 0.14) : f * 0.24;
    this.darkEaveMat.emissiveIntensity = cp ? Math.max(0.95, f * 1.45) : f * 0.45;
    this.goldAccentMat.emissiveIntensity = ind ? f * 0.32 : cp ? Math.max(1.1, f * 1.65) : f * 0.95;
    this.crownGlowMat.emissiveIntensity = ind ? 0.015 + f * 0.12 : cp ? Math.max(0.38, f * 0.58) : f * 1.45;
    this.nightWarmGlowMat.emissiveIntensity = Math.max(ind ? 0.30 : cp ? 1.45 : 0, f * (cp ? 1.95 : 2.1));
    if (!ind && !cp) {
      this.aviationRedMat.color.setRGB(0.6 + 0.4 * f, 0.12, 0.12);
    }
  }

  /** Per-frame update for high-frequency HDR red aviation strobe in industrial & cyberpunk modes. */
  public update(elapsed: number): void {
    if (this.style === 'industrial') {
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 12.0), 2.6);
      const hdr = 0.55 + pulse * 3.1;
      this.aviationRedMat.color.setRGB(hdr, 0.07 * hdr, 0.03 * hdr);
    } else if (this.style === 'cyberpunk') {
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 7.5), 2.2);
      const hdr = 1.2 + pulse * 2.8;
      this.aviationRedMat.color.setRGB(hdr, 0.05 * hdr, 0.18 * hdr);
    }
  }

  private applyFacadeTextures(mat: THREE.MeshStandardMaterial, src: StoredFacadeTextures, emissiveHex: string): void {
    mat.map = src.map;
    mat.roughnessMap = src.roughnessMap;
    mat.bumpMap = src.bumpMap;
    mat.bumpScale = src.bumpScale;
    mat.normalMap = src.normalMap;
    mat.normalScale.set(0.75, 0.75);
    mat.metalnessMap = src.metalnessMap;
    mat.emissiveMap = src.emissiveMap;
    mat.emissive.set(emissiveHex);
    mat.roughness = src.roughness;
    mat.metalness = src.metalness;
    mat.envMapIntensity = src.envMapIntensity;
    mat.needsUpdate = true;
  }

  /**
   * Switch building & landmark materials in-place across realistic / solarpunk / industrial
   * without rebuilding chunk geometries:
   *  - solarpunk: transforms modern zones (idx 0..4) & flat roofs, preserves historic districts & landmarks.
   *  - industrial: transforms ALL districts (idx 0..9), ALL roofs (flat + pitched + glazed), plinths & historic landmark materials.
   */
  public setStyle(style: VisualStyle): void {
    if (this.style === style) return;
    this.style = style;

    if (style === 'solarpunk') {
      if (!this.solarpunkFacades) {
        this.solarpunkFacades = [0, 1, 2, 3, 4].map((i) => createSolarpunkFacadeTextures(i));
      }
      if (!this.solarpunkFlatRoof) {
        this.solarpunkFlatRoof = createSolarpunkRoofTextures();
      }
    } else if (style === 'industrial') {
      if (!this.industrialFacades) {
        this.industrialFacades = Array.from({ length: FACADE_COUNT }, (_, i) => createIndustrialFacadeTextures(i));
      }
      if (!this.industrialFlatRoof) {
        this.industrialFlatRoof = createIndustrialRoofTextures();
      }
      if (!this.industrialCorrugatedRoof) {
        this.industrialCorrugatedRoof = createIndustrialCorrugatedRoofTextures();
      }
      if (!this.industrialPlinth) {
        this.industrialPlinth = createIndustrialPlinthTextures();
      }
    } else if (style === 'cyberpunk') {
      if (!this.cyberpunkFacades) {
        this.cyberpunkFacades = Array.from({ length: FACADE_COUNT }, (_, i) => createCyberpunkFacadeTextures(i));
      }
      if (!this.cyberpunkFlatRoof) {
        this.cyberpunkFlatRoof = createCyberpunkRoofTextures();
      }
      if (!this.cyberpunkDarkRoof) {
        this.cyberpunkDarkRoof = createCyberpunkDarkRoofTextures();
      }
      if (!this.industrialPlinth) {
        this.industrialPlinth = createIndustrialPlinthTextures();
      }
    }

    // 1) All 10 urban facades
    const facadeEmissive = style === 'industrial' || style === 'cyberpunk' ? '#ffffff' : '#ffdca4';
    for (let i = 0; i < FACADE_COUNT; i++) {
      const src =
        style === 'cyberpunk'
          ? this.cyberpunkFacades![i]
          : style === 'industrial'
          ? this.industrialFacades![i]
          : style === 'solarpunk' && i <= 4
          ? this.solarpunkFacades![i]
          : this.realisticFacades[i];
      this.applyFacadeTextures(this.facades[i], src, facadeEmissive);
    }

    // 2) Flat roofs
    const rSrc =
      style === 'cyberpunk'
        ? this.cyberpunkFlatRoof!
        : style === 'industrial'
        ? this.industrialFlatRoof!
        : style === 'solarpunk'
        ? this.solarpunkFlatRoof!
        : this.realisticFlatRoof;
    this.roofFlatMat.map = rSrc.map;
    this.roofFlatMat.roughnessMap = rSrc.roughnessMap;
    this.roofFlatMat.metalnessMap = rSrc.metalnessMap;
    this.roofFlatMat.roughness = rSrc.roughness;
    this.roofFlatMat.metalness = rSrc.metalness;
    this.roofFlatMat.envMapIntensity = rSrc.envMapIntensity;
    this.roofFlatMat.needsUpdate = true;

    // 3) Pitched / glazed tile roofs, plinths & historic landmark shared materials
    if (style === 'cyberpunk') {
      const dRoof = this.cyberpunkDarkRoof!;
      const roofTargets = [
        this.roofGreyTileMat, this.roofRedTileMat, this.roofGreenTileMat, this.roofGoldTileMat,
        this.roofGreyTileHeroMat, this.roofRedTileHeroMat, this.roofGreenTileHeroMat,
      ];
      for (const rm of roofTargets) {
        rm.map = dRoof.map;
        rm.bumpMap = dRoof.bumpMap;
        rm.bumpScale = 0.30;
        rm.roughnessMap = dRoof.roughnessMap;
        rm.metalnessMap = null;
        rm.roughness = 0.55;
        rm.metalness = 0.68;
        rm.color.set('#384a5c');
        rm.emissive.set(rm === this.roofGoldTileMat ? '#00a8cc' : '#000000');
        rm.envMapIntensity = 1.15;
        rm.needsUpdate = true;
      }

      const pl = this.industrialPlinth!;
      for (const pm of [this.stonePlinthMat, this.stonePlinthHeroMat, this.marblePlinthMat]) {
        pm.map = pl.map;
        pm.bumpMap = pl.bumpMap;
        pm.bumpScale = 0.42;
        pm.color.set('#3a4856');
        pm.roughness = 0.48;
        pm.metalness = 0.32;
        pm.needsUpdate = true;
      }

      this.vermilionWoodMat.color.set('#1c2632');
      this.vermilionWoodMat.roughness = 0.44;
      this.vermilionWoodMat.metalness = 0.72;
      this.vermilionWoodMat.needsUpdate = true;

      this.darkEaveMat.color.set('#141d26');
      this.darkEaveMat.roughness = 0.45;
      this.darkEaveMat.metalness = 0.74;
      this.darkEaveMat.emissive.set('#00e4ff');
      this.darkEaveMat.needsUpdate = true;

      this.goldAccentMat.color.set('#283644');
      this.goldAccentMat.roughness = 0.32;
      this.goldAccentMat.metalness = 0.85;
      this.goldAccentMat.emissive.set('#ff2488');
      this.goldAccentMat.needsUpdate = true;

      this.crownGlowMat.map = rSrc.map;
      this.crownGlowMat.color.set('#141e28');
      this.crownGlowMat.metalness = 0.72;
      this.crownGlowMat.emissive.set('#146a88');
      this.crownGlowMat.needsUpdate = true;

      this.nightWarmGlowMat.color.set('#ff4da6');
      this.nightWarmGlowMat.emissive.set('#ff2688');
      this.nightWarmGlowMat.needsUpdate = true;

      this.applyFacadeTextures(this.facadeGlassHeroMat, this.cyberpunkFacades![1], '#ffffff');
    } else if (style === 'industrial') {
      const corr = this.industrialCorrugatedRoof!;
      const roofTargets = [
        this.roofGreyTileMat, this.roofRedTileMat, this.roofGreenTileMat, this.roofGoldTileMat,
        this.roofGreyTileHeroMat, this.roofRedTileHeroMat, this.roofGreenTileHeroMat,
      ];
      for (const rm of roofTargets) {
        rm.map = corr.map;
        rm.bumpMap = corr.bumpMap;
        rm.bumpScale = 0.34;
        rm.roughnessMap = corr.roughnessMap;
        rm.metalnessMap = corr.metalnessMap;
        rm.roughness = 1.0;
        rm.metalness = 0.80;
        rm.color.set('#7a8794');
        rm.emissive.set(rm === this.roofGoldTileMat ? '#486885' : '#000000');
        rm.envMapIntensity = 0.75;
        rm.needsUpdate = true;
      }

      const pl = this.industrialPlinth!;
      for (const pm of [this.stonePlinthMat, this.stonePlinthHeroMat, this.marblePlinthMat]) {
        pm.map = pl.map;
        pm.bumpMap = pl.bumpMap;
        pm.bumpScale = 0.42;
        pm.color.set('#aeb8c2');
        pm.roughness = 0.72;
        pm.metalness = 0.28;
        pm.needsUpdate = true;
      }

      this.vermilionWoodMat.color.set('#37434e');
      this.vermilionWoodMat.roughness = 0.54;
      this.vermilionWoodMat.metalness = 0.84;
      this.vermilionWoodMat.needsUpdate = true;

      this.darkEaveMat.color.set('#222b34');
      this.darkEaveMat.roughness = 0.58;
      this.darkEaveMat.metalness = 0.80;
      this.darkEaveMat.emissive.set('#9ecbff');
      this.darkEaveMat.needsUpdate = true;

      this.goldAccentMat.color.set('#5a6773');
      this.goldAccentMat.roughness = 0.42;
      this.goldAccentMat.metalness = 0.88;
      this.goldAccentMat.emissive.set('#cce6ff');
      this.goldAccentMat.needsUpdate = true;

      this.crownGlowMat.map = rSrc.map;
      this.crownGlowMat.color.set('#626d77');
      this.crownGlowMat.metalness = 0.58;
      this.crownGlowMat.emissive.set('#cce6ff');
      this.crownGlowMat.needsUpdate = true;

      this.nightWarmGlowMat.color.set('#d8ecff');
      this.nightWarmGlowMat.emissive.set('#cce6ff');
      this.nightWarmGlowMat.needsUpdate = true;

      this.applyFacadeTextures(this.facadeGlassHeroMat, this.industrialFacades![1], '#ffffff');
    } else {
      // Restore exact realistic/solarpunk baselines for all historic roofs, plinths & hero trim
      for (const [m, base] of this.realisticSpecialMats) {
        m.map = base.map;
        m.bumpMap = base.bumpMap;
        m.roughnessMap = base.roughnessMap;
        m.metalnessMap = base.metalnessMap;
        m.normalMap = null;
        m.color.copy(base.color);
        m.emissive.copy(base.emissive);
        m.roughness = base.roughness;
        m.metalness = base.metalness;
        m.bumpScale = base.bumpScale;
        m.envMapIntensity = base.envMapIntensity;
        m.needsUpdate = true;
      }
      this.facadeGlassHeroMat.emissiveMap = this.realisticFacades[1].emissiveMap;
      this.facadeGlassHeroMat.needsUpdate = true;
      this.aviationRedMat.color.setRGB(0.6 + 0.4 * this.nightFactor, 0.12, 0.12);
    }

    // Re-sync emissive intensities immediately for the active style
    const prevNight = this.nightFactor;
    this.nightFactor = -1;
    this.setNightFactor(prevNight);
  }

  public dispose(): void {
    const disposeFacadeSet = (set: StoredFacadeTextures[] | null) => {
      if (!set) return;
      for (const s of set) {
        s.map.dispose();
        s.roughnessMap.dispose();
        s.bumpMap?.dispose();
        s.normalMap?.dispose();
        s.metalnessMap?.dispose();
        s.emissiveMap.dispose();
      }
    };
    disposeFacadeSet(this.solarpunkFacades);
    this.solarpunkFacades = null;
    disposeFacadeSet(this.industrialFacades);
    this.industrialFacades = null;
    disposeFacadeSet(this.cyberpunkFacades);
    this.cyberpunkFacades = null;

    for (const r of [this.solarpunkFlatRoof, this.industrialFlatRoof, this.cyberpunkFlatRoof]) {
      if (!r) continue;
      r.map.dispose();
      r.roughnessMap?.dispose();
      r.metalnessMap?.dispose();
    }
    this.solarpunkFlatRoof = null;
    this.industrialFlatRoof = null;
    this.cyberpunkFlatRoof = null;

    if (this.cyberpunkDarkRoof) {
      this.cyberpunkDarkRoof.map.dispose();
      this.cyberpunkDarkRoof.bumpMap.dispose();
      this.cyberpunkDarkRoof.roughnessMap.dispose();
      this.cyberpunkDarkRoof = null;
    }

    if (this.industrialCorrugatedRoof) {
      this.industrialCorrugatedRoof.map.dispose();
      this.industrialCorrugatedRoof.bumpMap.dispose();
      this.industrialCorrugatedRoof.roughnessMap.dispose();
      this.industrialCorrugatedRoof.metalnessMap.dispose();
      this.industrialCorrugatedRoof = null;
    }
    if (this.industrialPlinth) {
      this.industrialPlinth.map.dispose();
      this.industrialPlinth.bumpMap.dispose();
      this.industrialPlinth = null;
    }
  }
}
