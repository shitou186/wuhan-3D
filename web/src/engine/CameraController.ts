import * as THREE from 'three';
import { GlobalDemData, ViewpointMeta } from '../types/wuhan';
import { JIANGHAN_SHOWCASE_CENTER } from './CyberpunkHoloSystem';
import { JIANGHAN_STREET_Y } from './CyberpunkJianghanStreet';

interface FlightState {
  active: boolean;
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  arcLift: number;
}

/**
 * Silky Damped 3D Camera Controller with Real-Time DEM Anti-Clipping:
 *  - Left drag: Orbit around target
 *  - Right/Middle drag: Ground-plane Pan
 *  - Wheel: Smooth Zoom
 *  - WASD: Horizontal Flight + Q/E: Vertical Ascend/Descend + Shift: 2.6x Boost
 *  - Parabolic Arc Viewpoint Flights (never clips through hills or towers!)
 *  - 360° Orbit mode, High Aerial Overview, and Cinematic Auto-Roam Tour (instant manual takeover)
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly target = new THREE.Vector3(0, 40, 0);
  public industrial = false;
  public cyberpunk = false;

  private readonly dom: HTMLElement;
  private readonly dem: GlobalDemData;
  private readonly bbox: [number, number, number, number];

  // Spherical state around target
  private desiredTarget = new THREE.Vector3(0, 40, 0);
  private spherical = new THREE.Spherical(650, 1.12, 0.3);
  private desiredSpherical = new THREE.Spherical(650, 1.12, 0.3);

  private isDragging = false;
  private dragButton = 0;
  private lastX = 0;
  private lastY = 0;
  private keys = new Set<string>();

  private orbit360Active = false;
  private autoRoamActive = false;
  private autoRoamIndex = 0;
  private autoRoamDwell = 0;
  private viewpoints: ViewpointMeta[] = [];
  private activeViewpoint: ViewpointMeta | null = null;
  private onViewpointChange?: (vp: ViewpointMeta) => void;
  private onModeStateChange?: (orbit360: boolean, autoRoam: boolean) => void;

  private flight: FlightState = {
    active: false,
    startTime: 0,
    duration: 1.6,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
    arcLift: 80,
  };

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    dem: GlobalDemData,
    bbox: [number, number, number, number]
  ) {
    this.camera = camera;
    this.dom = dom;
    this.dem = dem;
    this.bbox = bbox;
    this.bindEvents();
  }

  public setCallbacks(
    viewpoints: ViewpointMeta[],
    onViewpointChange: (vp: ViewpointMeta) => void,
    onModeStateChange: (orbit360: boolean, autoRoam: boolean) => void
  ): void {
    this.viewpoints = viewpoints;
    this.onViewpointChange = onViewpointChange;
    this.onModeStateChange = onModeStateChange;
  }

  /** Fast O(1) bilinear terrain/water surface elevation lookup for anti-clipping. */
  public sampleSurfaceElevation(x: number, z: number): number {
    const c = (x - this.dem.min_x) / this.dem.step_m;
    const r = (z - this.dem.min_z) / this.dem.step_m;
    const ci = THREE.MathUtils.clamp(Math.floor(c), 0, this.dem.width - 2);
    const ri = THREE.MathUtils.clamp(Math.floor(r), 0, this.dem.height - 2);
    const dc = THREE.MathUtils.clamp(c - ci, 0, 1);
    const dr = THREE.MathUtils.clamp(r - ri, 0, 1);
    const w = this.dem.width;
    const e00 = this.dem.elev[ri * w + ci];
    const e01 = this.dem.elev[ri * w + ci + 1];
    const e10 = this.dem.elev[(ri + 1) * w + ci];
    const e11 = this.dem.elev[(ri + 1) * w + ci + 1];
    return (
      e00 * (1 - dr) * (1 - dc) +
      e01 * (1 - dr) * dc +
      e10 * dr * (1 - dc) +
      e11 * dr * dc
    );
  }

  public cancelAutoModes(): void {
    let changed = false;
    if (this.orbit360Active) {
      this.orbit360Active = false;
      changed = true;
    }
    if (this.autoRoamActive) {
      this.autoRoamActive = false;
      changed = true;
    }
    if (this.flight.active) {
      this.syncSphericalFromCamera();
      this.flight.active = false;
    }
    if (changed) this.onModeStateChange?.(this.orbit360Active, this.autoRoamActive);
  }

  private syncSphericalFromCamera(): void {
    const offset = this.camera.position.clone().sub(this.target);
    this.spherical.setFromVector3(offset);
    this.desiredSpherical.copy(this.spherical);
    this.desiredTarget.copy(this.target);
  }

  public flyToViewpoint(vp: ViewpointMeta, instant = false): void {
    this.activeViewpoint = vp;
    this.orbit360Active = false;
    const toPos = new THREE.Vector3(...vp.camera_xyz);
    const toTarget = new THREE.Vector3(...vp.target_xyz);
    // Move in along the bank for the industrial waterfront tour. Preserve
    // free-flight camera position when toggling styles at the same location.
    if (this.industrial) {
      if (vp.id === 'hankou_riverfront') {
        toPos.set(-184,154,-3004);
        toTarget.set(-447,64,-3550);
      } else if (vp.id === 'east_lake_greenway') {
        toPos.lerp(toTarget,0.58);
        toPos.y=136;
        toTarget.y=55;
      } else if (vp.id.endsWith('_riverfront')) {
        toPos.lerp(toTarget,0.55);
        toTarget.y+=22;
      }
    }
    this.flyTo(toPos, toTarget, instant);
    this.onViewpointChange?.(vp);
    this.onModeStateChange?.(this.orbit360Active, this.autoRoamActive);
  }

  public flyToFreeGroundPoint(x: number, z: number): void {
    this.cancelAutoModes();
    const gY = this.sampleSurfaceElevation(x, z);
    const toTarget = new THREE.Vector3(x, gY + 12, z);
    const toPos = new THREE.Vector3(x + 280, Math.max(gY + 210, 235), z + 360);
    this.flyTo(toPos, toTarget, false);
  }

  private isInCyberStreetZone(x: number, z: number): boolean {
    if (!this.cyberpunk) return false;
    return Math.hypot(x - JIANGHAN_SHOWCASE_CENTER[0], z - JIANGHAN_SHOWCASE_CENTER[1]) < 165;
  }

  public flyTo(toPos: THREE.Vector3, toTarget: THREE.Vector3, instant = false): void {
    // Enforce DEM safety floor on destination camera (relaxed to street-eye level inside Cyberpunk Jianghan Alley)
    const inStreet = this.isInCyberStreetZone(toPos.x, toPos.z);
    const floorY = inStreet
      ? Math.max(this.sampleSurfaceElevation(toPos.x, toPos.z) + 2.0, JIANGHAN_STREET_Y + 1.8)
      : this.sampleSurfaceElevation(toPos.x, toPos.z) + 12;
    const safePos = toPos.clone();
    if (safePos.y < floorY) safePos.y = floorY;

    if (instant) {
      this.flight.active = false;
      this.camera.position.copy(safePos);
      this.target.copy(toTarget);
      this.camera.lookAt(this.target);
      this.syncSphericalFromCamera();
      return;
    }

    const dist = this.camera.position.distanceTo(safePos);
    const duration = THREE.MathUtils.clamp(0.95 + dist / 4200, 1.05, 2.35);
    const arcLift = THREE.MathUtils.clamp(dist * 0.16, 25, 420);

    this.flight = {
      active: true,
      startTime: performance.now() * 0.001,
      duration,
      fromPos: this.camera.position.clone(),
      toPos: safePos,
      fromTarget: this.target.clone(),
      toTarget: toTarget.clone(),
      arcLift,
    };
  }

  public toggleOrbit360(): boolean {
    this.autoRoamActive = false;
    this.flight.active = false;
    this.syncSphericalFromCamera();
    this.orbit360Active = !this.orbit360Active;
    this.onModeStateChange?.(this.orbit360Active, this.autoRoamActive);
    return this.orbit360Active;
  }

  public flyAerialOverview(): void {
    this.cancelAutoModes();
    const t = this.target.clone();
    const curDist = Math.max(this.camera.position.distanceTo(t), 400);
    const newAlt = Math.max(t.y + 820, curDist * 1.45);
    const toPos = new THREE.Vector3(t.x + 120, Math.min(newAlt, 2200), t.z + 420);
    this.flyTo(toPos, t, false);
  }

  public toggleAutoRoam(): boolean {
    this.orbit360Active = false;
    this.autoRoamActive = !this.autoRoamActive;
    if (this.autoRoamActive && this.viewpoints.length > 0) {
      const idx = this.activeViewpoint
        ? this.viewpoints.findIndex((v) => v.id === this.activeViewpoint!.id)
        : 0;
      this.autoRoamIndex = idx >= 0 ? idx : 0;
      this.autoRoamDwell = 0;
      this.flyToViewpoint(this.viewpoints[this.autoRoamIndex], false);
    }
    this.onModeStateChange?.(this.orbit360Active, this.autoRoamActive);
    return this.autoRoamActive;
  }

  public resetNorth(): void {
    this.cancelAutoModes();
    this.desiredSpherical.theta = 0;
  }

  public zoomBy(factor: number): void {
    this.cancelAutoModes();
    this.desiredSpherical.radius = THREE.MathUtils.clamp(
      this.desiredSpherical.radius * factor,
      48,
      7800
    );
  }

  public resetCurrentViewpoint(): void {
    if (this.activeViewpoint) {
      this.flyToViewpoint(this.activeViewpoint, false);
    }
  }

  /** Compass heading in degrees [0..359], where 0° = looking North (-Z), 90° = East (+X). */
  public getHeadingDeg(): number {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    // North = (0, -1), East = (1, 0) in (x, z)
    const rad = Math.atan2(dir.x, -dir.z);
    return ((THREE.MathUtils.radToDeg(rad) % 360) + 360) % 360;
  }

  public getAltitudeM(): number {
    return Math.max(0, Math.round(this.camera.position.y));
  }

  public update(dt: number): void {
    const now = performance.now() * 0.001;

    // 1) Active Parabolic Arc Flight
    if (this.flight.active) {
      const rawT = THREE.MathUtils.clamp((now - this.flight.startTime) / this.flight.duration, 0, 1);
      // Smooth cubic-quintic ease
      const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
      const pos = this.flight.fromPos.clone().lerp(this.flight.toPos, ease);
      pos.y += Math.sin(rawT * Math.PI) * this.flight.arcLift;

      // Enforce DEM safety floor mid-flight too
      const floorY = this.sampleSurfaceElevation(pos.x, pos.z) + 16;
      if (pos.y < floorY) pos.y = floorY;

      this.target.copy(this.flight.fromTarget).lerp(this.flight.toTarget, ease);
      this.camera.position.copy(pos);
      this.camera.lookAt(this.target);

      if (rawT >= 1) {
        this.flight.active = false;
        this.syncSphericalFromCamera();
      }
      return;
    }

    // 2) Auto-Roam Cinematic Tour (gentle orbit dwell then fly to next curated landmark)
    if (this.autoRoamActive && this.viewpoints.length > 0) {
      this.desiredSpherical.theta += dt * 0.14;
      this.autoRoamDwell += dt;
      if (this.autoRoamDwell > 7.5) {
        this.autoRoamDwell = 0;
        // Cycle through top iconic viewpoints first, then rest
        const tourCount = Math.min(14, this.viewpoints.length);
        this.autoRoamIndex = (this.autoRoamIndex + 1) % tourCount;
        this.flyToViewpoint(this.viewpoints[this.autoRoamIndex], false);
      }
    }

    // 3) 360° Smooth Orbit Mode
    if (this.orbit360Active) {
      this.desiredSpherical.theta += dt * 0.24;
    }

    // 4) WASD + Q/E + Shift Free Flight
    if (this.keys.size > 0) {
      const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.6 : 1.0;
      const speed = THREE.MathUtils.clamp(this.desiredSpherical.radius * 0.55, 85, 950) * boost * dt;
      const forward = new THREE.Vector3();
      this.camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 1e-5) forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();

      const move = new THREE.Vector3();
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.addScaledVector(forward, speed);
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.addScaledVector(forward, -speed);
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.addScaledVector(right, speed);
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.addScaledVector(right, -speed);
      if (this.keys.has('KeyE')) move.y += speed * 0.65;
      if (this.keys.has('KeyQ')) move.y -= speed * 0.65;

      if (move.lengthSq() > 0) {
        this.cancelAutoModes();
        this.desiredTarget.add(move);
      }
    }

    // Clamp target comfortably inside Wuhan study bounds
    const [minX, minZ, maxX, maxZ] = this.bbox;
    this.desiredTarget.x = THREE.MathUtils.clamp(this.desiredTarget.x, minX - 1500, maxX + 1500);
    this.desiredTarget.z = THREE.MathUtils.clamp(this.desiredTarget.z, minZ - 1500, maxZ + 1500);
    const tFloor = this.sampleSurfaceElevation(this.desiredTarget.x, this.desiredTarget.z) + 2;
    this.desiredTarget.y = THREE.MathUtils.clamp(this.desiredTarget.y, tFloor, 1800);

    // Clamp polar pitch & radius (allow street-eye close range & upward framing inside Cyberpunk Jianghan Alley)
    const inCyberStreet = this.isInCyberStreetZone(this.desiredTarget.x, this.desiredTarget.z);
    const minRad = inCyberStreet ? 10 : 48;
    const maxPhi = inCyberStreet ? Math.PI * 0.62 : Math.PI * 0.56;
    this.desiredSpherical.phi = THREE.MathUtils.clamp(this.desiredSpherical.phi, 0.12, maxPhi);
    this.desiredSpherical.radius = THREE.MathUtils.clamp(this.desiredSpherical.radius, minRad, 7800);

    // Exponential damping for silky filmic motion
    const damp = 1 - Math.exp(-dt * 7.5);
    this.target.lerp(this.desiredTarget, damp);
    this.spherical.radius = THREE.MathUtils.lerp(this.spherical.radius, this.desiredSpherical.radius, damp);
    this.spherical.phi = THREE.MathUtils.lerp(this.spherical.phi, this.desiredSpherical.phi, damp);
    this.spherical.theta = THREE.MathUtils.lerp(this.spherical.theta, this.desiredSpherical.theta, damp);

    const offset = new THREE.Vector3().setFromSpherical(this.spherical);
    const nextPos = this.target.clone().add(offset);

    // Real-time DEM Anti-Clipping Guarantee (street-level eye clearance inside Jianghan Cyberpunk showcase)
    const camFloor = this.isInCyberStreetZone(nextPos.x, nextPos.z)
      ? Math.max(this.sampleSurfaceElevation(nextPos.x, nextPos.z) + 1.8, JIANGHAN_STREET_Y + 1.8)
      : this.sampleSurfaceElevation(nextPos.x, nextPos.z) + 11.0;
    if (nextPos.y < camFloor) {
      nextPos.y = camFloor;
    }

    this.camera.position.copy(nextPos);
    this.camera.lookAt(this.target);
  }

  private bindEvents(): void {
    this.dom.addEventListener('contextmenu', (e) => e.preventDefault());

    this.dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      this.cancelAutoModes();
      this.isDragging = true;
      this.dragButton = e.button;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.dom.setPointerCapture(e.pointerId);
    });

    this.dom.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.dragButton === 0 && !e.shiftKey) {
        // Orbit (allow upward skybridge look-up inside Cyberpunk Jianghan Alley)
        const maxOrbitPhi = this.isInCyberStreetZone(this.desiredTarget.x, this.desiredTarget.z)
          ? Math.PI * 0.60
          : Math.PI * 0.475;
        this.desiredSpherical.theta -= dx * 0.0052;
        this.desiredSpherical.phi = THREE.MathUtils.clamp(
          this.desiredSpherical.phi - dy * 0.0048,
          0.12,
          maxOrbitPhi
        );
      } else {
        // Ground-plane Pan
        const panScale = this.desiredSpherical.radius * 0.00145;
        const forward = new THREE.Vector3();
        this.camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
        this.desiredTarget.addScaledVector(right, -dx * panScale);
        this.desiredTarget.addScaledVector(forward, dy * panScale);
      }
    });

    const endDrag = () => {
      this.isDragging = false;
    };
    this.dom.addEventListener('pointerup', endDrag);
    this.dom.addEventListener('pointercancel', endDrag);

    this.dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.cancelAutoModes();
        const factor = Math.exp(Math.sign(e.deltaY) * 0.11);
        const minZoomR = this.isInCyberStreetZone(this.desiredTarget.x, this.desiredTarget.z) ? 10 : 48;
        this.desiredSpherical.radius = THREE.MathUtils.clamp(
          this.desiredSpherical.radius * factor,
          minZoomR,
          7800
        );
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
  }
}
