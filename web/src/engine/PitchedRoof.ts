import { ShapeUtils, Vector2 } from 'three';

type Point = [number, number];
type Face = [number, number, number];

const midpoint = (a: Point, b: Point): Point => [(a[0]+b[0])/2, (a[1]+b[1])/2];
const length = (a: Point, b: Point) => Math.hypot(b[0]-a[0], b[1]-a[1]);

// The first n points are exactly the wall tops in +Y winding. Every subsequent
// point belongs to a ridge. Adjacent facets always reference the same edge.
export function pitchedRoof(ring: Point[]) {
  const points = ring.slice();
  const faces: Face[] = [];
  const n = ring.length;
  const convex = ring.every(([x, z], i) => {
    const a = ring[(i+n-1)%n], b = ring[(i+1)%n];
    return (x-a[0])*(b[1]-z) - (z-a[1])*(b[0]-x) <= 1e-8;
  });

  if (convex) {
    if (n === 4) {
      // Join the midpoints of opposite end walls, inset the ridge by half
      // the building width. This also works for rotated and tapered blocks.
      const spans = ring.map((p, i) => length(p, ring[(i+1)%4]));
      const a = spans[0]+spans[2] <= spans[1]+spans[3] ? 0 : 1;
      const b = a+1, c = a+2, d = (a+3)%4;
      const left = midpoint(ring[a], ring[b]), right = midpoint(ring[c], ring[d]);
      const run = length(left, right);
      const inset = (spans[a]+spans[c])/4;
      if (run - 2*inset > 1.2) {
        const f = inset / run;
        const dx = (right[0]-left[0])*f, dz = (right[1]-left[1])*f;
        points.push([left[0]+dx, left[1]+dz], [right[0]-dx, right[1]-dz]);
        faces.push([a,b,4], [b,c,5], [b,5,4], [c,d,5], [d,a,4], [d,4,5]);
        return { points, faces };
      }
    }
    const center: Point = [0,0];
    for (const [x,z] of ring) {
      center[0] += x/n;
      center[1] += z/n;
    }
    points.push(center);
    for (let i = 0; i < n; i++) faces.push([i, (i+1)%n, n]);
    return { points, faces };
  }

  // For concave footprints, triangulate inside the outline first. Lift the
  // midpoint of each interior diagonal once, leaving the eaves untouched.
  const diagonals = new Map<number, number>();
  function ridge(a: number, b: number) {
    const delta = Math.abs(a-b);
    if (delta === 1 || delta === n-1) return -1;
    const key = Math.min(a,b)*n + Math.max(a,b);
    let index = diagonals.get(key);
    if (index === undefined) {
      index = points.push(midpoint(ring[a], ring[b])) - 1;
      diagonals.set(key, index);
    }
    return index;
  }

  // Chunk coordinates are stored to 0.1 m. Use integer predicates so aligned
  // recesses cannot generate paper-thin triangles from floating point noise.
  const contour = ring.map(([x,z]) => new Vector2(Math.round(x*10), Math.round(z*10)));
  for (const [i,j,k] of ShapeUtils.triangulateShape(contour, [])) {
    // Earcut returns the reverse of the +Y winding in XZ.
    const corners = [i,k,j];
    const mids = [ridge(i,k), ridge(k,j), ridge(j,i)];
    const boundary = mids.indexOf(-1);
    if (boundary < 0) {
      const [ab,bc,ca] = mids;
      faces.push([i,ab,ca], [k,bc,ab], [j,ca,bc], [ab,bc,ca]);
      continue;
    }
    // Rotate so CA is an exterior edge, then split AB and/or BC.
    const a = corners[(boundary+1)%3], b = corners[(boundary+2)%3], c = corners[boundary];
    const ab = mids[(boundary+1)%3], bc = mids[(boundary+2)%3];
    if (ab >= 0 && bc >= 0) faces.push([a,ab,bc], [ab,b,bc], [a,bc,c]);
    else if (ab >= 0) faces.push([a,ab,c], [ab,b,c]);
    else if (bc >= 0) faces.push([a,b,bc], [a,bc,c]);
    else faces.push([a,b,c]);
  }
  return { points, faces };
}
