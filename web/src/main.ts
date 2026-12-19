import { cityBase } from './city';
import './ui/style.css';
import { SceneEngine } from './engine/SceneEngine';
import { AtmosphereMode, GlobalDemData, Map2DData, Season, VisualStyle, Weather, WuhanManifest } from './types/wuhan';
import { UIManager } from './ui/UIManager';

declare global {
  interface Window {
    __WUHAN3D__?: {
      engine: SceneEngine;
      ui: UIManager;
      flyTo: (vpId: string, instant?: boolean) => void;
      setMood: (mode: AtmosphereMode, instant?: boolean) => void;
      setWeather: (weather: Weather, instant?: boolean) => void;
      setSeason: (season: Season, instant?: boolean) => void;
      setStyle: (style: VisualStyle, instant?: boolean) => void;
      openTourMap: () => void;
      closeModals: () => void;
      getStats: () => ReturnType<SceneEngine['getStats']>;
    };
  }
}

async function bootstrap(): Promise<void> {
  const canvasRoot = document.getElementById('canvas-root')!;
  const uiRoot = document.getElementById('ui-root')!;

  const [manifestResp, demResp, map2dResp] = await Promise.all([
    fetch(cityBase + 'manifest.json'),
    fetch(cityBase + 'dem_global.json'),
    fetch(cityBase + 'map2d.json'),
  ]);

  if (!manifestResp.ok || !demResp.ok || !map2dResp.ok) {
    throw new Error('Failed to load Wuhan 3D manifest/DEM/map2d data. Run pipeline first.');
  }

  const [manifest, dem, map2d]: [WuhanManifest, GlobalDemData, Map2DData] = await Promise.all([
    manifestResp.json(),
    demResp.json(),
    map2dResp.json(),
  ]);

  const engine = new SceneEngine(canvasRoot, manifest, dem, map2d);
  const ui = new UIManager(uiRoot, engine);

  engine.start();

  // Wait briefly until first core chunks around Two Rivers stream in, then fade veil smoothly
  const waitStart = performance.now();
  const checkReady = () => {
    const st = engine.getStats();
    if (st.loadedChunks >= 4 || performance.now() - waitStart > 3500) {
      ui.hideLoading();
    } else {
      requestAnimationFrame(checkReady);
    }
  };
  requestAnimationFrame(checkReady);

  window.__WUHAN3D__ = {
    engine,
    ui,
    flyTo: (vpId: string, instant = false) => {
      engine.flyToViewpointById(vpId, instant);
    },
    setMood: (mode: AtmosphereMode, instant = false) => {
      engine.setMood(mode, instant);
      ui.syncEnvironment();
    },
    setWeather: (weather, instant = false) => {
      engine.setWeather(weather, instant);
      ui.syncEnvironment();
    },
    setSeason: (season, instant = false) => {
      engine.setSeason(season, instant);
      ui.syncEnvironment();
    },
    setStyle: (style, instant = false) => {
      engine.setStyle(style, instant);
      ui.syncEnvironment();
    },
    openTourMap: () => ui.openTourMap(),
    closeModals: () => ui.closeModals(),
    getStats: () => engine.getStats(),
  };
}

bootstrap().catch((err) => {
  console.error('[WUHAN 3D] Bootstrap failed:', err);
  const root = document.getElementById('ui-root');
  if (root) {
    root.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#090e16;color:#e5c88b;font-family:sans-serif;padding:24px;text-align:center;">
      <div><h2>漫游武汉 · 数据加载失败</h2><p style="color:#ccc;margin-top:8px;">${String(err)}</p></div>
    </div>`;
  }
});
