import { AtmosphereMode, Season, ViewpointMeta, VisualStyle, Weather } from '../types/wuhan';
import { SceneEngine, TelemetrySnapshot } from '../engine/SceneEngine';
import { TourMapModal } from './TourMapModal';

/** Custom minimalist architectural line-art SVG icons tailored to Wuhan's 7 dock shortcuts. */
const DOCK_ICONS: Record<string, string> = {
  map: `<svg viewBox="0 0 24 24"><path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg>`,
  panorama: `<svg viewBox="0 0 24 24"><path d="M2 15.5c3-2.5 5-6 7.5-6s4 3 6 3 4-4.5 6.5-2"/><path d="M2 18.5c4 1 8-1.2 12 0s6 0 8-.8"/><path d="M7 10.5l2-3 2 2.5"/></svg>`,
  pagoda: `<svg viewBox="0 0 24 24"><path d="M12 2.5v2"/><path d="M7.5 8.5c2.2-1 6.8-1 9 0l-4.5-4z"/><path d="M6 13c2.8-1 9.2-1 12 0l-2-2.8H8z"/><path d="M4.5 17.5c3.5-1.1 11.5-1.1 15 0l-2-3h-11z"/><path d="M6.5 21h11v-2.5h-11z"/></svg>`,
  bridge: `<svg viewBox="0 0 24 24"><path d="M2 16h20"/><path d="M4 16V9h3v7M17 16V9h3v7"/><path d="M7 13h10M7 16l2.5-3L12 16l2.5-3L17 16"/><path d="M2 19.5c4 .8 8-.8 12 0s5-.8 8 0"/></svg>`,
  lake: `<svg viewBox="0 0 24 24"><path d="M3 14.5c3-1.2 6 1.2 9 0s6 1.2 9 0"/><path d="M4 18.5c3.5-1 7 1 10.5 0s4.5.8 6.5 0"/><path d="M7.5 14.5a4.5 4.5 0 0 1 9 0"/><path d="M5 10.5c1-2 2.2-3 3.5-3"/></svg>`,
  skyline: `<svg viewBox="0 0 24 24"><path d="M3 20h18"/><path d="M5 20V11l2.5-2 2.5 2v9"/><path d="M10 20V6l3-2.5L16 6v14"/><path d="M16 20v-8h3.5v8"/><path d="M13 7v13"/></svg>`,
  theater: `<svg viewBox="0 0 24 24"><path d="M2.5 14.5L12 7.5l9.5 7"/><path d="M5 15v4.5h14V15"/><path d="M8.5 19.5V15M15.5 19.5V15"/><path d="M3 21c4.5.8 13.5.8 18 0"/></svg>`,
  modern: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M8 16c1.5-5 6.5-8 8-8-1.5 5-6.5 8-8 8z"/><circle cx="12" cy="12" r="2"/></svg>`,
};

export class UIManager {
  private readonly root: HTMLElement;
  private readonly engine: SceneEngine;
  private readonly tourMap: TourMapModal;

  private activeVp: ViewpointMeta;
  private vpSubEl!: HTMLElement;
  private vpTitleEl!: HTMLElement;
  private vpDescEl!: HTMLElement;
  private btnOrbit360!: HTMLButtonElement;
  private btnAutoRoam!: HTMLButtonElement;
  private compassNeedle!: HTMLElement;
  private telemetryEl!: HTMLElement;
  private dockButtons = new Map<string, HTMLButtonElement>();
  private readonly switches: (() => void)[] = [];
  private helpModal!: HTMLElement;
  private sourceModal!: HTMLElement;
  private loadingVeil!: HTMLElement;

  constructor(root: HTMLElement, engine: SceneEngine) {
    this.root = root;
    this.engine = engine;
    this.activeVp = engine.manifest.viewpoints[0];

    this.tourMap = new TourMapModal(
      engine.manifest.viewpoints,
      engine.manifest.districts,
      engine.map2d,
      (vp) => {
        this.engine.setPaused(false);
        this.engine.cameraCtrl.flyToViewpoint(vp, false);
      },
      (wx, wz) => {
        this.engine.setPaused(false);
        this.engine.cameraCtrl.flyToFreeGroundPoint(wx, wz);
        this.vpSubEl.textContent = '— 自由取景 · 漫游武汉';
        this.vpTitleEl.textContent = '自由探索视点';
        this.vpDescEl.textContent = '已平滑飞抵你在游览地图上选取的位置，可自由环绕或使用 WASD 贴地飞行。';
        this.highlightDock('');
      },
      () => this.engine.setPaused(false)
    );

    this.buildDOM();
    this.root.appendChild(this.tourMap.backdrop);

    // Wire camera & telemetry callbacks
    this.engine.cameraCtrl.setCallbacks(
      engine.manifest.viewpoints,
      (vp) => this.updateViewpointDisplay(vp),
      (orbit360, autoRoam) => {
        this.btnOrbit360.classList.toggle('active', orbit360);
        this.btnAutoRoam.classList.toggle('active', autoRoam);
        this.btnAutoRoam.innerHTML = autoRoam ? '❚❚ 暂停漫游' : '▶ 自动漫游';
      }
    );

    this.engine.setTelemetryHandler((t) => this.updateTelemetry(t));
    this.updateViewpointDisplay(this.activeVp);
  }

  public hideLoading(): void {
    this.loadingVeil.classList.add('done');
  }

  public openTourMap(): void {
    this.engine.setPaused(true);
    this.tourMap.open(this.activeVp.id);
  }

  public closeModals(): void {
    this.tourMap.close();
    this.helpModal.classList.remove('open');
    this.sourceModal.classList.remove('open');
    this.engine.setPaused(false);
  }

  public syncEnvironment(): void {
    this.switches.forEach(sync => sync());
    const style = this.engine.getStyle();
    this.root.classList.toggle('style-solarpunk', style === 'solarpunk');
    this.root.classList.toggle('style-industrial', style === 'industrial');
    this.root.classList.toggle('style-cyberpunk', style === 'cyberpunk');
    if (this.activeVp.id.startsWith('industrial_')) {
      this.vpTitleEl.textContent = style === 'industrial' ? this.activeVp.name : '青山江岸';
      this.vpDescEl.textContent = style === 'industrial' ? this.activeVp.description : '沿长江眺望青山岸线。';
    } else if (this.activeVp.id.startsWith('cyberpunk_')) {
      this.vpTitleEl.textContent = style === 'cyberpunk' ? this.activeVp.name : '江汉路与两江核心';
      this.vpDescEl.textContent = style === 'cyberpunk' ? this.activeVp.description : '沿长江与江汉路俯瞰武汉都市风貌。';
    }
    this.root.classList.toggle('mood-night', this.engine.getMood() === 'night');
  }

  private switcher<T extends string>(
    key: 'mood' | 'season' | 'weather' | 'style', label: string,
    items: [T, string, string][], read: () => T, select: (value: T) => void
  ): HTMLElement {
    const group = document.createElement('div');
    group.className = 'mood-pill ' + key + '-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    for (const [value, text, icon] of items) {
      const btn = document.createElement('button');
      btn.className = 'mood-btn';
      btn.dataset[key] = value;
      btn.title = text;
      btn.setAttribute('aria-label', text);
      btn.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24">${icon}</svg><span>${text}</span>`;
      btn.addEventListener('click', () => {
        select(value);
        this.syncEnvironment();
      });
      this.switches.push(() => {
        const active = read() === value;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      group.appendChild(btn);
    }
    return group;
  }

  private buildDOM(): void {
    // Loading veil
    this.loadingVeil = document.createElement('div');
    this.loadingVeil.className = 'loading-veil';
    this.loadingVeil.innerHTML = `
      <div class="loading-title">漫游武汉</div>
      <div class="loading-sub">WUHAN 3D · 两江交汇 · 龟蛇锁大江</div>
      <div class="loading-bar-track"><div class="loading-bar-fill"></div></div>
    `;
    this.root.appendChild(this.loadingVeil);

    const vignette = document.createElement('div');
    vignette.className = 'vignette-overlay';
    this.root.appendChild(vignette);

    const hud = document.createElement('div');
    hud.className = 'hud-layer';
    this.root.appendChild(hud);

    // Restore HUD button when user enters immersive hidden-HUD mode
    const restoreBtn = document.createElement('button');
    restoreBtn.className = 'hud-restore-btn';
    restoreBtn.title = '显示界面';
    restoreBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>`;
    restoreBtn.addEventListener('click', () => this.root.classList.remove('hud-hidden'));
    this.root.appendChild(restoreBtn);

    // 1) Top-left Brand
    const brand = document.createElement('div');
    brand.className = 'brand-badge';
    brand.innerHTML = `
      <svg class="brand-icon" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 4v3"/>
        <path d="M12 12.5c3-1.4 9-1.4 12 0l-6-5.5z"/>
        <path d="M9.5 18c4-1.6 13-1.6 17 0l-2.8-3.6H12.3z"/>
        <path d="M6 24.5c5.5-1.5 18.5-1.5 24 0"/>
        <path d="M7.5 28.5c5 1.4 10-1.4 15 0s4.5-.8 6 0"/>
      </svg>
      <div class="brand-text">
        <span class="brand-title">漫游武汉</span>
        <span class="brand-sub">WUHAN 3D</span>
      </div>
    `;
    brand.addEventListener('click', () => {
      const first = this.engine.manifest.viewpoints[0];
      if (first) this.engine.cameraCtrl.flyToViewpoint(first, false);
    });
    hud.appendChild(brand);

    // 2) Top-right Mood Switcher + Help + Fullscreen
    const topRight = document.createElement('div');
    topRight.className = 'top-right-bar';
    topRight.append(
      this.switcher<VisualStyle>('style', '风格', [
        ['realistic', '写实', '<path d="M3 20h18M6 20V9l6-5 6 5v11M10 20v-5h4v5"/>'],
        ['solarpunk', '生态', '<path d="M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1M5 18c1-6 6-9 13-10-1 7-4 11-10 11-1.2 0-2.2-.4-3-1z"/><path d="M4 20l7-7"/>'],
        ['industrial', '重工', '<path d="M3 20h18M5 20V9l5 3V9l5 3V6h4v14M8 16h2M13 16h2"/>'],
        ['cyberpunk', '赛博', '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'],
      ], () => this.engine.getStyle(), value => this.engine.setStyle(value)),
      this.switcher<AtmosphereMode>('mood', '时段', [
        ['sunny', '白昼', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'],
        ['sunset', '落日', '<path d="M18 16a6 6 0 0 0-12 0M12 4v3m-9 1 2 2m16-2-2 2M2 16h20M6 20h12"/>'],
        ['night', '入夜', '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'],
      ], () => this.engine.getMood(), value => this.engine.setMood(value)),
      this.switcher<Weather>('weather', '天气', [
        ['clear', '晴朗', '<path d="M6 17a4 4 0 0 1 .1-8A6 6 0 0 1 17 10a3.5 3.5 0 1 1 1 7zM7 21h9"/>'],
        ['rain', '降雨', '<path d="M5 14a4 4 0 0 1 1-8 6 6 0 0 1 11 1 3.6 3.6 0 1 1 2 7M9 13l-2 5m6-3-2 6m6-8-2 5"/>'],
        ['snow', '降雪', '<path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-.3L6.5 6M20 14l-4 .3 1.5 3.7M4 14l4 .3L6.5 18M20 10l-4-.3L17.5 6"/>'],
      ], () => this.engine.climate.weather, value => this.engine.setWeather(value)),
      this.switcher<Season>('season', '季节', [
        ['spring', '春', '<path d="M9 8a3.6 3.6 0 1 1 6 0 3.6 3.6 0 1 1 3 5 3.6 3.6 0 1 1-6 4 3.6 3.6 0 1 1-6-4 3.6 3.6 0 1 1 3-5z"/><circle cx="12" cy="12" r="2"/>'],
        ['summer', '夏', '<path d="M6 18C-1 5 14 7 20 3c1 11-4 19-14 15zm-3 3 12-11"/>'],
        ['autumn', '秋', '<path d="M12 22v-6M12 2l3 6 3-2-1 6 5-1-5 6-5-1-5 1-5-6 5 1-1-6 3 2z"/>'],
        ['winter', '冬', '<path d="M12 2 6 10h3l-5 6h4l-3 3h14l-3-3h4l-5-6h3zM12 19v3"/>'],
      ], () => this.engine.climate.season, value => this.engine.setSeason(value))
    );
    this.syncEnvironment();

    const helpBtn = document.createElement('button');
    helpBtn.className = 'icon-circle-btn';
    helpBtn.title = '操作说明';
    helpBtn.innerHTML = '?';
    helpBtn.addEventListener('click', () => this.helpModal.classList.add('open'));
    topRight.appendChild(helpBtn);

    const fsBtn = document.createElement('button');
    fsBtn.className = 'icon-circle-btn';
    fsBtn.title = '切换全屏';
    fsBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>`;
    fsBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    });
    topRight.appendChild(fsBtn);
    hud.appendChild(topRight);

    // 3) Bottom-left Viewpoint Info Overlay
    const vpPanel = document.createElement('div');
    vpPanel.className = 'viewpoint-panel';
    vpPanel.innerHTML = `
      <div class="vp-subdistrict"></div>
      <div class="vp-title-row">
        <h1 class="vp-title"></h1>
        <button class="vp-next-btn" title="下一机位">→</button>
      </div>
      <p class="vp-desc"></p>
      <div class="vp-actions">
        <button class="vp-pill-btn" data-act="orbit360">↻ 360° 环视</button>
        <button class="vp-pill-btn" data-act="overview">△ 高空俯瞰</button>
        <button class="vp-pill-btn vp-ind-btn" data-act="industrial_port">青山重工港</button>
        <button class="vp-pill-btn vp-ind-btn" data-act="industrial_freight">高架货运线</button>
        <button class="vp-pill-btn vp-cp-btn" data-act="cyberpunk_panorama">⚡ 两江赛博巨构</button>
        <button class="vp-pill-btn vp-cp-btn" data-act="cyberpunk_jianghan_alley">⚡ 江汉暗雨街景</button>
        <button class="vp-pill-btn vp-sp-btn" data-act="sp-panorama">✦ 光谷生态样板</button>
        <button class="vp-pill-btn vp-sp-btn" data-act="sp-skywalk">✦ 连廊街景</button>
      </div>
    `;
    this.vpSubEl = vpPanel.querySelector('.vp-subdistrict')!;
    this.vpTitleEl = vpPanel.querySelector('.vp-title')!;
    this.vpDescEl = vpPanel.querySelector('.vp-desc')!;
    this.btnOrbit360 = vpPanel.querySelector('[data-act="orbit360"]')!;

    vpPanel.querySelector('.vp-next-btn')!.addEventListener('click', () => {
      const list = this.engine.manifest.viewpoints;
      const idx = list.findIndex((v) => v.id === this.activeVp.id);
      const next = list[(idx + 1) % list.length];
      this.engine.cameraCtrl.flyToViewpoint(next, false);
    });
    this.btnOrbit360.addEventListener('click', () => this.engine.cameraCtrl.toggleOrbit360());
    vpPanel.querySelector('[data-act="overview"]')!.addEventListener('click', () => {
      this.engine.cameraCtrl.flyAerialOverview();
    });
    vpPanel.querySelector('[data-act="sp-panorama"]')!.addEventListener('click', () => {
      this.engine.flyToViewpointById('solarpunk_panorama', false);
    });
    vpPanel.querySelector('[data-act="sp-skywalk"]')!.addEventListener('click', () => {
      this.engine.flyToViewpointById('solarpunk_skywalk', false);
    });
    vpPanel.querySelectorAll<HTMLButtonElement>('.vp-ind-btn, .vp-cp-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.engine.cameraCtrl.cancelAutoModes();
        this.engine.flyToViewpointById(btn.dataset.act!);
      });
    });
    hud.appendChild(vpPanel);

    // 4) Bottom-center Main Navigation Dock (Tour Map + 7 curated Wuhan icons + Auto-Roam)
    const dock = document.createElement('div');
    dock.className = 'main-dock';

    const mapBtn = document.createElement('button');
    mapBtn.className = 'dock-item';
    mapBtn.id = 'btn-tour-map';
    mapBtn.innerHTML = `${DOCK_ICONS.map}<span>游览地图</span>`;
    mapBtn.addEventListener('click', () => this.openTourMap());
    dock.appendChild(mapBtn);

    const div1 = document.createElement('div');
    div1.className = 'dock-divider';
    dock.appendChild(div1);

    for (const vpId of this.engine.manifest.dock_shortcuts) {
      const vp = this.engine.manifest.viewpoints.find((v) => v.id === vpId);
      if (!vp) continue;
      const btn = document.createElement('button');
      btn.className = 'dock-item';
      btn.dataset.vpid = vp.id;
      const iconSvg = DOCK_ICONS[vp.dock_icon || 'panorama'] || DOCK_ICONS.panorama;
      btn.innerHTML = `${iconSvg}<span>${vp.name}</span>`;
      btn.addEventListener('click', () => this.engine.cameraCtrl.flyToViewpoint(vp, false));
      this.dockButtons.set(vp.id, btn);
      dock.appendChild(btn);
    }

    this.btnAutoRoam = document.createElement('button');
    this.btnAutoRoam.className = 'dock-roam-btn';
    this.btnAutoRoam.innerHTML = '▶ 自动漫游';
    this.btnAutoRoam.addEventListener('click', () => this.engine.cameraCtrl.toggleAutoRoam());
    dock.appendChild(this.btnAutoRoam);
    hud.appendChild(dock);

    // 5) Right Vertical Camera Toolbar
    const rightBar = document.createElement('div');
    rightBar.className = 'right-toolbar';
    rightBar.innerHTML = `
      <button class="compass-btn" title="点击回正北">
        <span class="compass-n">N</span>
        <svg class="compass-needle" viewBox="0 0 24 24">
          <polygon points="12,2 16,13 12,11 8,13" fill="#e5c88b"/>
          <polygon points="12,22 16,13 12,15 8,13" fill="rgba(255,255,255,0.4)"/>
        </svg>
      </button>
      <div class="zoom-stack">
        <button data-act="zin" title="拉近">+</button>
        <div class="z-sep"></div>
        <button data-act="zout" title="拉远">−</button>
      </div>
      <button class="icon-circle-btn" data-act="reset" title="当前机位复位">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>
      </button>
      <button class="icon-circle-btn" data-act="hide-hud" title="沉浸模式（隐藏界面）">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
      </button>
    `;
    this.compassNeedle = rightBar.querySelector('.compass-needle')!;
    rightBar.querySelector('.compass-btn')!.addEventListener('click', () => this.engine.cameraCtrl.resetNorth());
    rightBar.querySelector('[data-act="zin"]')!.addEventListener('click', () => this.engine.cameraCtrl.zoomBy(0.74));
    rightBar.querySelector('[data-act="zout"]')!.addEventListener('click', () => this.engine.cameraCtrl.zoomBy(1.35));
    rightBar.querySelector('[data-act="reset"]')!.addEventListener('click', () => this.engine.cameraCtrl.resetCurrentViewpoint());
    rightBar.querySelector('[data-act="hide-hud"]')!.addEventListener('click', () => this.root.classList.add('hud-hidden'));
    hud.appendChild(rightBar);

    // 6) Ultra-thin Bottom Status Bar
    const status = document.createElement('div');
    status.className = 'status-bar';
    status.innerHTML = `
      <div class="status-attribution">
        <a class="status-link status-repository" href="https://github.com/shitou186/wuhan-3D" target="_blank" rel="noopener noreferrer">github.com/shitou186/wuhan-3D</a>
        <span class="status-link" id="btn-data-sources">© OpenStreetMap contributors · Copernicus · 数据来源</span>
      </div>
      <span>拖动环绕 · 滚轮缩放 · WASD 飞行 · Q/E 升降</span>
      <span class="status-telemetry">视点高程 680 m / 000°</span>
    `;
    this.telemetryEl = status.querySelector('.status-telemetry')!;
    status.querySelector('#btn-data-sources')!.addEventListener('click', () => this.sourceModal.classList.add('open'));
    hud.appendChild(status);

    // 7) Help & Data Sources Modals
    this.helpModal = this.buildHelpModal();
    this.sourceModal = this.buildDataSourcesModal();
    this.root.appendChild(this.helpModal);
    this.root.appendChild(this.sourceModal);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeModals();
    });
  }

  private buildHelpModal(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'modal-backdrop';
    el.innerHTML = `
      <div class="info-dialog">
        <div class="modal-header">
          <div class="modal-title-group"><h3 class="modal-title">交互指南 · 漫游武汉</h3></div>
          <button class="modal-close">×</button>
        </div>
        <div class="info-dialog-body">
          <div class="info-section">
            <h4>自由视角与飞行控制</h4>
            <div class="key-grid">
              <div class="key-row"><span>环绕旋转</span><span class="key-cap">鼠标左键拖动</span></div>
              <div class="key-row"><span>水平平移</span><span class="key-cap">鼠标右键拖动</span></div>
              <div class="key-row"><span>视野缩放</span><span class="key-cap">滚轮 / +/-</span></div>
              <div class="key-row"><span>前后左右飞行</span><span class="key-cap">W A S D</span></div>
              <div class="key-row"><span>升高 / 降低</span><span class="key-cap">E / Q</span></div>
              <div class="key-row"><span>高速巡航</span><span class="key-cap">按住 Shift</span></div>
            </div>
          </div>
          <div class="info-section">
            <h4>游览地图与四季天气</h4>
            <p>打开底部「游览地图」可按 8 大片区筛选或搜索 51 个武汉真实机位，亦可在 2D 水系路网地图上<strong>点击任意空白处自由取景</strong>。</p>
            <p>右上角可分别切换时段、天气和季节。试试春天去武大看樱花，秋天去东湖看水杉，或在黄鹤楼看雪落屋檐。</p>
          </div>
        </div>
      </div>
    `;
    el.querySelector('.modal-close')!.addEventListener('click', () => el.classList.remove('open'));
    el.addEventListener('click', (e) => { if (e.target === el) el.classList.remove('open'); });
    return el;
  }

  private buildDataSourcesModal(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'modal-backdrop';
    const groupsHtml = this.engine.manifest.data_sources
      .map(
        (g) => `
        <div class="info-section">
          <h4>${g.group}</h4>
          ${g.items
            .map(
              (it) => `<div class="source-item"><strong>${it.name}</strong><span>${it.desc}</span></div>`
            )
            .join('')}
        </div>
      `
      )
      .join('');
    el.innerHTML = `
      <div class="info-dialog">
        <div class="modal-header">
          <div class="modal-title-group"><h3 class="modal-title">开源地理数据来源</h3></div>
          <button class="modal-close">×</button>
        </div>
        <div class="info-dialog-body">${groupsHtml}</div>
      </div>
    `;
    el.querySelector('.modal-close')!.addEventListener('click', () => el.classList.remove('open'));
    el.addEventListener('click', (e) => { if (e.target === el) el.classList.remove('open'); });
    return el;
  }

  private highlightDock(vpId: string): void {
    this.dockButtons.forEach((btn, id) => btn.classList.toggle('active', id === vpId));
  }

  private updateViewpointDisplay(vp: ViewpointMeta): void {
    this.activeVp = vp;
    this.vpSubEl.textContent = `— ${vp.subdistrict}`;
    this.vpTitleEl.textContent = vp.name;
    this.vpDescEl.textContent = vp.description;
    this.highlightDock(vp.id);
  }

  private updateTelemetry(t: TelemetrySnapshot): void {
    const degStr = String(t.headingDeg).padStart(3, '0');
    this.telemetryEl.textContent = `视点高程 ${t.altM} m / ${degStr}°`;
    this.compassNeedle.style.transform = `rotate(${-t.headingDeg}deg)`;
  }
}
