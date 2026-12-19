import * as THREE from 'three';

export type Spray = 'leaves' | 'needles' | 'willow';

// Three greyscale branch silhouettes and an opaque swatch for wood, packed into
// one atlas. Colour, wind, leaf loss and snow stay on the 3D tree instances.
const cells: Record<Spray, [number, number]> = {
  leaves: [0, 0.5], needles: [0.5, 0.5], willow: [0, 0],
};

export function foliageAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  let state = 431;
  const rand = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296);
  function leaf(x: number, y: number, len: number, r: number, angle: number, shade: number) {
    const value = Math.max(0, Math.min(255, Math.floor(shade)));
    c.fillStyle = `rgb(${value},${value},${value})`;
    c.beginPath();
    c.ellipse(x, y, len, r, angle, 0, 2 * Math.PI);
    c.fill();
  }

  // Layer sprays of paired leaves over a dark interior. Light is correlated
  // across a twig so small clusters still read in the lower mip levels.
  for (let i = 0; i < 186; i++) {
    const a = i * 2.39996;
    const radius = Math.sqrt(rand()) * (171 + 18 * Math.sin(a * 5) + 13 * Math.cos(a * 7));
    const x = 256 + Math.cos(a) * radius, y = 256 + Math.sin(a) * radius;
    const light = 28 + 118 * rand() + 43 * i / 186 - 0.14 * (y - 256);
    const extent = 24 + rand() * 26;
    for (let j = 0; j < 9; j++) {
      const angle = a + j * 2.4 + rand() * 0.58;
      const length = extent * (0.56 + rand() * 0.54);
      const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
      const lit = light - dy * 0.92 + 46 * rand();
      leaf(x + dx / 2, y + dy / 2, length / 2, 1.4, angle, 38);
      for (let k = 0; k < 10; k++) {
        const side = k % 2 ? 1 : -1;
        const f = 0.10 + k * 0.095;
        const tilt = angle + side * (1.10 - f * 0.73 + rand() * 0.25);
        const len = 4 + rand() * 5.6;
        leaf(x + dx * f + Math.cos(tilt) * len, y + dy * f + Math.sin(tilt) * len,
          len, 2.2 + rand() * 2.3, tilt, lit + 86 * (f - 0.55) + 62 * rand() - 31);
      }
    }
  }
  // Needle sprays radiate from the base of the card to a tapered tip.
  for (let i = 0; i < 64; i++) {
    const t = i / 64;
    const sign = i % 2 ? 1 : -1;
    const width = (1 - t * 0.78) * (132 + 85 * rand());
    const light = 78 + 86 * rand() + 44 * t;
    for (let j = 0; j < 105; j++) {
      const p = rand();
      const x = 768 + sign * (width * p + (rand() - 0.5) * 32);
      const y = 481 - 412 * t - p * 66 + (rand() - 0.5) * 40;
      leaf(x, y, 9 + rand() * 13, 1.8 + rand() * 4.2, -sign * (0.25 + rand()), light + 68 * rand());
    }
  }
  // Long hanging willow shoots, kept separate at the ends.
  for (let i = 0; i < 54; i++) {
    const x = 45 + 418 * rand();
    const length = 210 + 232 * rand() - Math.abs(256 - x) * 0.22;
    const tone = 112 + rand() * 100;
    for (let j = 0; j < length; j += 5) {
      leaf(x + Math.sin(j / 62 + i) * 14 + 18 * rand() - 9, 552 + j, 13, 3 + 3 * rand(),
        1.57 + rand() - 0.5, tone + 48 * rand());
    }
  }
  c.fillStyle = 'white';
  c.fillRect(576, 576, 384, 384);
  const map = new THREE.CanvasTexture(canvas);
  // The shader recovers the leaf shade from premultiplied mip levels.
  map.premultiplyAlpha = true;
  map.anisotropy = 2;
  return map;
}

// Place each spray in its branch's local frame. Corner normals wrap around
// the crown, keeping the shading continuous as the camera orbits.
export function branchSpray(
  type: Spray, center: THREE.Vector3, across: THREE.Vector3, along: THREE.Vector3,
  outward: THREE.Vector3, twist: number
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2);
  const { position, normal, uv } = g.attributes;
  const [u, v] = cells[type];
  for (let i = 0; i < 4; i++) {
    const x = position.getX(i), y = position.getY(i);
    const corner = across.clone().multiplyScalar(x).addScaledVector(along, y);
    const p = center.clone().add(corner).addScaledVector(outward, twist * x * y);
    const n = corner.normalize().addScaledVector(outward, 0.56);
    // Neighbouring sprays share the radial light direction of the whole tree.
    n.x += p.x * 0.80;
    n.z += p.z * 0.80;
    n.y = n.y * 1.42 + 0.68 + (p.y - 0.60) * 1.5;
    n.normalize();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
    uv.setXY(i, u + uv.getX(i) * 0.5, v + uv.getY(i) * 0.5);
  }
  return g;
}
