import { Map2DData, ViewpointMeta } from '../types/wuhan';

/**
 * Interactive 2D Dark-Navy Wuhan Tour Map Modal (strictly inspired by frames/frame_011 & frame_014).
 * Features:
 *  - Real Wuhan river/lake water polygons (Yangtze, Hanjiang, East Lake with islands, Shahu, Yuehu, Nanhu)
 *  - Real Wuhan arterial road network vectors
 *  - 51 curated golden viewpoint dots with smart anti-overlap labels & hover highlight card
 *  - Live fuzzy search + 9 district filter tabs
 *  - Zoom (+/-/wheel), pan drag, reset extent
 *  - Click viewpoint pin -> fly smoothly to viewpoint; Click ANY empty space -> free-framing flight!
 */
export class TourMapModal {
  public readonly backdrop: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly viewpoints: ViewpointMeta[];
  private readonly districts: string[];
  private readonly map2d: Map2DData;
  private readonly onSelectViewpoint: (vp: ViewpointMeta) => void;
  private readonly onFreeFraming: (x: number, z: number) => void;
  private readonly onCloseCb?: () => void;

  private activeDistrict = '全部';
  private searchQuery = '';
  private activeViewpointId = '';
  private hoveredVp: ViewpointMeta | null = null;

  // 2D map viewport transform (world ENU x,z -> canvas px)
  private zoom = 1.0;
  private panX = 0;
  private panY = 0;
  private isDragging = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;

  constructor(
    viewpoints: ViewpointMeta[],
    districts: string[],
    map2d: Map2DData,
    onSelectViewpoint: (vp: ViewpointMeta) => void,
    onFreeFraming: (x: number, z: number) => void,
    onCloseCb?: () => void
  ) {
    this.viewpoints = viewpoints;
    this.districts = districts;
    this.map2d = map2d;
    this.onSelectViewpoint = onSelectViewpoint;
    this.onFreeFraming = onFreeFraming;
    this.onCloseCb = onCloseCb;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop';
    this.backdrop.id = 'tour-map-modal';
    this.backdrop.innerHTML = `
      <div class="tour-map-modal">
        <div class="modal-header">
          <div class="modal-title-group">
            <h3 class="modal-title">游览地图</h3>
            <span class="modal-count">${viewpoints.length} 个机位</span>
          </div>
          <button class="modal-close" aria-label="关闭">×</button>
        </div>
        <div class="tour-map-body">
          <div class="tour-left">
            <input class="tour-search" type="text" placeholder="搜索景点、街区或桥梁" />
            <div class="tour-list"></div>
          </div>
          <div class="tour-right">
            <div class="district-tabs"></div>
            <div class="map2d-stage">
              <canvas class="map2d-canvas"></canvas>
              <div class="map2d-hint">北↑ 点选机位，或点击地图自由取景</div>
              <div class="map2d-controls">
                <button class="map2d-ctrl-btn" data-act="zoom-in" title="放大">+</button>
                <button class="map2d-ctrl-btn" data-act="zoom-out" title="缩小">−</button>
                <button class="map2d-ctrl-btn" data-act="reset" title="复位全城">⌖</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.listEl = this.backdrop.querySelector('.tour-list')!;
    this.tabsEl = this.backdrop.querySelector('.district-tabs')!;
    this.searchInput = this.backdrop.querySelector('.tour-search')!;
    this.canvas = this.backdrop.querySelector('.map2d-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;

    this.bindEvents();
    this.renderTabs();
    this.renderList();
  }

  public open(activeVpId: string): void {
    this.activeViewpointId = activeVpId;
    this.backdrop.classList.add('open');
    this.renderList();
    requestAnimationFrame(() => {
      this.resizeCanvas();
      this.drawMap();
    });
  }

  public close(): void {
    this.backdrop.classList.remove('open');
    this.onCloseCb?.();
  }

  public isOpen(): boolean {
    return this.backdrop.classList.contains('open');
  }

  private getFilteredViewpoints(): ViewpointMeta[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.viewpoints.filter((vp) => {
      const distOk = this.activeDistrict === '全部' || vp.district === this.activeDistrict;
      if (!distOk) return false;
      if (!q) return true;
      return (
        vp.name.toLowerCase().includes(q) ||
        vp.district.toLowerCase().includes(q) ||
        vp.subdistrict.toLowerCase().includes(q) ||
        vp.description.toLowerCase().includes(q)
      );
    });
  }

  private renderTabs(): void {
    this.tabsEl.innerHTML = '';
    for (const d of this.districts) {
      const btn = document.createElement('button');
      btn.className = `district-tab${d === this.activeDistrict ? ' active' : ''}`;
      btn.textContent = d;
      btn.addEventListener('click', () => {
        this.activeDistrict = d;
        this.renderTabs();
        this.renderList();
        this.drawMap();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  private renderList(): void {
    const items = this.getFilteredViewpoints();
    this.listEl.innerHTML = '';
    for (const vp of items) {
      const btn = document.createElement('button');
      btn.className = `tour-list-item${vp.id === this.activeViewpointId ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="tour-list-name">${vp.name}</span>
        <span class="tour-list-sub">${vp.subdistrict.split('·')[0].trim()}</span>
      `;
      btn.addEventListener('click', () => {
        this.onSelectViewpoint(vp);
        this.close();
      });
      btn.addEventListener('mouseenter', () => {
        this.hoveredVp = vp;
        this.drawMap();
      });
      btn.addEventListener('mouseleave', () => {
        this.hoveredVp = null;
        this.drawMap();
      });
      this.listEl.appendChild(btn);
    }
  }

  private resizeCanvas(): void {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(10, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(10, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private worldToCanvas(wx: number, wz: number): [number, number] {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    const [minX, minZ, maxX, maxZ] = this.map2d.bounds;
    const spanX = Math.max(1000, maxX - minX);
    const spanZ = Math.max(1000, maxZ - minZ);
    const baseScale = Math.min((cw - 24) / spanX, (ch - 24) / spanZ);
    const s = baseScale * this.zoom;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    return [cw * 0.5 + (wx - cx) * s + this.panX, ch * 0.5 + (wz - cz) * s + this.panY];
  }

  private canvasToWorld(px: number, py: number): [number, number] {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    const [minX, minZ, maxX, maxZ] = this.map2d.bounds;
    const spanX = Math.max(1000, maxX - minX);
    const spanZ = Math.max(1000, maxZ - minZ);
    const baseScale = Math.min((cw - 24) / spanX, (ch - 24) / spanZ);
    const s = baseScale * this.zoom;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    return [cx + (px - cw * 0.5 - this.panX) / s, cz + (py - ch * 0.5 - this.panY) / s];
  }

  private drawMap(): void {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    if (cw < 10 || ch < 10) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, cw, ch);

    // 1) Deep-navy architectural map background + subtle coordinate grid
    ctx.fillStyle = '#0d1a26';
    ctx.fillRect(0, 0, cw, ch);

    ctx.strokeStyle = 'rgba(120, 165, 198, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x < cw; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke();
    }
    for (let y = 0; y < ch; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke();
    }

    // 2) Real Wuhan Water Polygons (Yangtze, Hanjiang, East Lake with islands, Shahu, Yuehu, Nanhu)
    ctx.fillStyle = '#1d5170';
    ctx.strokeStyle = 'rgba(92, 168, 206, 0.28)';
    ctx.lineWidth = 0.8;
    for (const wp of this.map2d.water) {
      if (wp.ext.length < 3) continue;
      ctx.beginPath();
      wp.ext.forEach(([x, z], i) => {
        const [px, py] = this.worldToCanvas(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      // Carve islands via evenodd fill rule!
      for (const hole of wp.holes) {
        if (hole.length < 3) continue;
        hole.forEach(([x, z], i) => {
          const [px, py] = this.worldToCanvas(x, z);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
      }
      ctx.fill('evenodd');
      ctx.stroke();
    }

    // 3) Real Wuhan Road Network Vectors
    ctx.strokeStyle = 'rgba(130, 164, 188, 0.14)';
    ctx.lineWidth = 0.7;
    for (const ln of this.map2d.roads_minor) {
      if (ln.length < 2) continue;
      ctx.beginPath();
      ln.forEach(([x, z], i) => {
        const [px, py] = this.worldToCanvas(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(155, 190, 214, 0.26)';
    ctx.lineWidth = 1.15;
    for (const ln of this.map2d.roads_major) {
      if (ln.length < 2) continue;
      ctx.beginPath();
      ln.forEach(([x, z], i) => {
        const [px, py] = this.worldToCanvas(x, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // 4) Curated Viewpoint Golden Pins & Anti-Overlap Labels
    const filtered = this.getFilteredViewpoints();
    const placedLabels: [number, number, number, number][] = [];
    ctx.font = '500 10.5px "Noto Sans SC", sans-serif';

    for (const vp of filtered) {
      const [px, py] = this.worldToCanvas(vp.target_xyz[0], vp.target_xyz[2]);
      if (px < -20 || px > cw + 20 || py < -20 || py > ch + 20) continue;

      const isActive = vp.id === this.activeViewpointId;
      const isHover = this.hoveredVp?.id === vp.id;

      // Subtle glow ring
      ctx.beginPath();
      ctx.arc(px, py, isHover || isActive ? 7.5 : 4.6, 0, Math.PI * 2);
      ctx.fillStyle = isHover || isActive ? 'rgba(229, 200, 139, 0.34)' : 'rgba(229, 200, 139, 0.16)';
      ctx.fill();

      // Core warm gold pin dot
      ctx.beginPath();
      ctx.arc(px, py, isHover || isActive ? 4.2 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = isHover ? '#fff4d2' : '#e5c88b';
      ctx.fill();

      // Smart anti-collision text placement
      const tw = ctx.measureText(vp.name).width;
      const lx = px + 6;
      const ly = py + 3.5;
      const box: [number, number, number, number] = [lx - 2, ly - 10, lx + tw + 3, ly + 3];
      const collides =
        !isHover &&
        !isActive &&
        placedLabels.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));

      if (!collides) {
        placedLabels.push(box);
        if (isHover) {
          ctx.fillStyle = 'rgba(246, 242, 232, 0.96)';
          ctx.beginPath();
          ctx.roundRect(lx - 4, ly - 12, tw + 10, 16, 4);
          ctx.fill();
          ctx.fillStyle = '#151a22';
          ctx.fillText(vp.name, lx + 1, ly);
        } else {
          ctx.fillStyle = isActive ? '#f7dfa8' : 'rgba(232, 236, 240, 0.86)';
          ctx.fillText(vp.name, lx, ly);
        }
      }
    }
  }

  private findPinAt(px: number, py: number): ViewpointMeta | null {
    let best: ViewpointMeta | null = null;
    let bestDist = 14;
    for (const vp of this.getFilteredViewpoints()) {
      const [vx, vy] = this.worldToCanvas(vp.target_xyz[0], vp.target_xyz[2]);
      const d = Math.hypot(vx - px, vy - py);
      if (d < bestDist) {
        bestDist = d;
        best = vp;
      }
    }
    return best;
  }

  private bindEvents(): void {
    this.backdrop.querySelector('.modal-close')!.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.searchInput.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value;
      this.renderList();
      this.drawMap();
    });

    this.backdrop.querySelectorAll('.map2d-ctrl-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = (btn as HTMLElement).dataset.act;
        if (act === 'zoom-in') this.zoom = Math.min(6, this.zoom * 1.32);
        else if (act === 'zoom-out') this.zoom = Math.max(0.75, this.zoom / 1.32);
        else {
          this.zoom = 1.0;
          this.panX = 0;
          this.panY = 0;
        }
        this.drawMap();
      });
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        this.zoom = Math.max(0.75, Math.min(6, this.zoom * factor));
        this.drawMap();
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (this.isDragging) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
        this.panX += dx;
        this.panY += dy;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.drawMap();
        return;
      }

      const hit = this.findPinAt(px, py);
      if (hit !== this.hoveredVp) {
        this.hoveredVp = hit;
        this.canvas.style.cursor = hit ? 'pointer' : 'crosshair';
        this.drawMap();
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (!this.dragMoved) {
        const rect = this.canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        if (px >= 0 && px <= rect.width && py >= 0 && py <= rect.height) {
          const hit = this.findPinAt(px, py);
          if (hit) {
            this.onSelectViewpoint(hit);
          } else {
            // Free-framing click anywhere on Wuhan map!
            const [wx, wz] = this.canvasToWorld(px, py);
            this.onFreeFraming(wx, wz);
          }
          this.close();
        }
      }
    });
  }
}
