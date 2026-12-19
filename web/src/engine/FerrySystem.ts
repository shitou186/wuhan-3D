import * as THREE from 'three';
import { FerryRouteMeta, VisualStyle } from '../types/wuhan';

interface AnimatedVessel {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  length: number;
  speed: number;
  phase: number;
  direction: number;
  wakeMesh: THREE.Mesh;
}

/**
 * Animated 3D Vessels & Soft Trailing Wakes across the Yangtze, Hanjiang, and East Lake:
 *  - Wuhan Yangtze Ferry (武汉关—中华路轮渡)
 *  - Zhiyinhao Vintage River Cruise Ship (知音号)
 *  - Yangtze River Cargo Vessel
 *  - East Lake Traditional Chu-style Painted Boats (东湖画舫)
 */
export class FerrySystem {
  public readonly root = new THREE.Group();
  private readonly vessels: AnimatedVessel[] = [];
  private readonly cabinGlowMat: THREE.MeshStandardMaterial;
  private readonly wakeMat: THREE.MeshBasicMaterial;

  constructor(routes: FerryRouteMeta[]) {
    this.root.name = 'WuhanFerrySystem';

    this.cabinGlowMat = new THREE.MeshStandardMaterial({
      color: '#fff0cc',
      emissive: new THREE.Color('#ffbe58'),
      emissiveIntensity: 0.15,
      roughness: 0.4,
    });

    // Soft V-shaped translucent foam wake texture
    const wakeCanvas = document.createElement('canvas');
    wakeCanvas.width = 128;
    wakeCanvas.height = 256;
    const ctx = wakeCanvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(235, 246, 252, 0.58)');
    grad.addColorStop(0.55, 'rgba(210, 232, 245, 0.24)');
    grad.addColorStop(1, 'rgba(200, 225, 240, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(58, 0);
    ctx.lineTo(70, 0);
    ctx.lineTo(124, 256);
    ctx.lineTo(4, 256);
    ctx.closePath();
    ctx.fill();
    const wakeTex = new THREE.CanvasTexture(wakeCanvas);
    this.wakeMat = new THREE.MeshBasicMaterial({
      map: wakeTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });

    routes.forEach((route, rIdx) => {
      if (route.points.length < 2) return;
      const pts = route.points.map(([x, z]) => new THREE.Vector3(x, route.water_level_m + 0.18, z));
      const curve = new THREE.CatmullRomCurve3(pts, false);
      const length = curve.getLength();
      // Spawn 2 staggered vessels per major river/lake route for lively waterfront atmosphere
      const count = route.vessel_type === 'cruise' ? 1 : 2;
      for (let k = 0; k < count; k++) {
        const { group, wakeMesh } = this.createVesselMesh(route.vessel_type);
        this.root.add(group);
        this.vessels.push({
          group,
          curve,
          length,
          speed: route.speed_mps,
          phase: (k / count + rIdx * 0.17) % 1,
          direction: k % 2 === 0 ? 1 : -1,
          wakeMesh,
        });
      }
    });
  }

  private createVesselMesh(type: FerryRouteMeta['vessel_type']): { group: THREE.Group; wakeMesh: THREE.Mesh } {
    const g = new THREE.Group();
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#eceee9', roughness: 0.55 });
    const hullMat = new THREE.MeshStandardMaterial({
      color: type === 'huafang' ? '#6e3d28' : type === 'cargo' ? '#3a4956' : '#243a52',
      roughness: 0.62,
    });

    let wakeW = 14;
    let wakeL = 42;
    let wakeZ = -18;

    if (type === 'cruise') {
      // Zhiyinhao Vintage 3-deck illuminated steamer
      const hull = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.2, 48), hullMat);
      hull.position.y = 1.4;
      g.add(hull);
      const deck1 = new THREE.Mesh(new THREE.BoxGeometry(10.4, 3.0, 40), whiteMat);
      deck1.position.y = 4.3;
      g.add(deck1);
      const deck2 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 2.8, 30), whiteMat);
      deck2.position.y = 7.1;
      g.add(deck2);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(10.7, 1.4, 38), this.cabinGlowMat);
      glow.position.y = 4.4;
      g.add(glow);
      const glow2 = new THREE.Mesh(new THREE.BoxGeometry(8.9, 1.2, 28), this.cabinGlowMat);
      glow2.position.y = 7.1;
      g.add(glow2);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 5.2, 8), new THREE.MeshStandardMaterial({ color: '#9c2d24' }));
      stack.position.set(0, 10.6, -2);
      g.add(stack);
      wakeW = 22; wakeL = 74; wakeZ = -58;
    } else if (type === 'huafang') {
      // East Lake Traditional Chu-style Painted Boat (画舫)
      const hull = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.5, 19), hullMat);
      hull.position.y = 0.7;
      g.add(hull);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.2, 12.5), this.cabinGlowMat);
      cabin.position.y = 2.4;
      g.add(cabin);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(6.2, 0.85, 14.5),
        new THREE.MeshStandardMaterial({ color: '#2f3940', roughness: 0.6 })
      );
      roof.position.y = 3.9;
      g.add(roof);
      wakeW = 9; wakeL = 28; wakeZ = -22;
    } else if (type === 'cargo') {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.6, 46), hullMat);
      hull.position.y = 1.2;
      g.add(hull);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.2, 7.5), whiteMat);
      bridge.position.set(0, 4.4, -15);
      g.add(bridge);
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.4, 28), new THREE.MeshStandardMaterial({ color: '#6b757d', roughness: 0.75 }));
      cargo.position.set(0, 3.2, 4);
      g.add(cargo);
      wakeW = 18; wakeL = 62; wakeZ = -52;
    } else {
      // Wuhan Yangtze Ferry
      const hull = new THREE.Mesh(new THREE.BoxGeometry(8.4, 2.2, 28), hullMat);
      hull.position.y = 1.0;
      g.add(hull);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.2, 20), whiteMat);
      cabin.position.y = 3.5;
      g.add(cabin);
      const windows = new THREE.Mesh(new THREE.BoxGeometry(7.5, 1.3, 18), this.cabinGlowMat);
      windows.position.y = 3.8;
      g.add(windows);
      wakeW = 14; wakeL = 44; wakeZ = -35;
    }

    const wakeMesh = new THREE.Mesh(new THREE.PlaneGeometry(wakeW, wakeL), this.wakeMat);
    wakeMesh.rotation.x = -Math.PI * 0.5;
    wakeMesh.position.set(0, 0.25, wakeZ);
    g.add(wakeMesh);

    return { group: g, wakeMesh };
  }

  private style: VisualStyle = 'realistic';

  public setStyle(style: VisualStyle): void {
    this.style = style;
    const ind = style === 'industrial';
    const cp = style === 'cyberpunk';
    this.cabinGlowMat.color.set(ind ? '#d8ecff' : cp ? '#4ff2ff' : '#fff0cc');
    this.cabinGlowMat.emissive.set(ind ? '#cce6ff' : cp ? '#00e5ff' : '#ffbe58');
  }

  public setNightFactor(f: number): void {
    const cpFloor = this.style === 'cyberpunk' ? 1.6 : 0.15;
    this.cabinGlowMat.emissiveIntensity = Math.max(cpFloor, 0.15 + f * (this.style === 'cyberpunk' ? 3.2 : 2.5));
    this.wakeMat.opacity = THREE.MathUtils.lerp(0.72, 0.32, f);
  }

  public update(dt: number, elapsed: number): void {
    for (const v of this.vessels) {
      const step = (v.speed * dt) / Math.max(100, v.length);
      v.phase += step * v.direction;
      if (v.phase >= 0.98) {
        v.phase = 0.98;
        v.direction = -1;
      } else if (v.phase <= 0.02) {
        v.phase = 0.02;
        v.direction = 1;
      }

      const pos = v.curve.getPointAt(v.phase);
      const tan = v.curve.getTangentAt(v.phase);
      if (v.direction < 0) tan.negate();

      v.group.position.copy(pos);
      v.group.rotation.y = Math.atan2(tan.x, tan.z);
      // Gentle wave bobbing
      v.group.rotation.z = Math.sin(elapsed * 1.8 + v.phase * 15) * 0.015;
    }
  }
}
