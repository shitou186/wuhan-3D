import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { pitchedRoof } from '../src/engine/PitchedRoof.ts';

function checkRoof(ring, id) {
  const n = ring.length;
  const area = ring.reduce((sum, [x,z], i) => {
    const [u,v] = ring[(i+1)%n];
    return sum + z*u - x*v;
  }, 0);
  if (area < 0) ring.reverse();
  const {points, faces} = pitchedRoof(ring);
  const edges = new Set();
  let total = 0;
  for (const [a,b,c] of faces) {
    const [x,z] = points[a], [u,v] = points[b], [p,q] = points[c];
    const up = (v-z)*(p-x) - (u-x)*(q-z);
    assert.ok(up > 0, id + ' flipped or empty triangle');
    total += up;
    for (const [i,j] of [[a,b],[b,c],[c,a]]) {
      if (!edges.delete(j+','+i)) {
        const key = i+','+j;
        assert.ok(!edges.has(key), id + ' duplicate edge');
        edges.add(key);
      }
    }
  }
  assert.ok(Math.abs(total - Math.abs(area)) < 1e-6, id + ' footprint mismatch');
  for (let i=0; i<n; i++) assert.ok(edges.delete(i+','+(i+1)%n), id + ' missing eave');
  assert.equal(edges.size, 0, id + ' open seam');
}

test('rotated, L and U roofs', () => {
  checkRoof([[0,0],[30,15],[26,23],[-4,8]], 'rotated');
  checkRoof([[0,0],[14,0],[14,5],[6,5],[6,18],[0,18]], 'L');
  checkRoof([[0,0],[18,0],[18,15],[12,15],[12,6],[6,6],[6,15],[0,15]], 'U');
});

test('aligned edges on either side of a recess', () => {
  checkRoof([
    [875.9,521.3], [875.6,523.4], [880,524], [880.3,521.9],
    [889.1,523.1], [891.2,508.7], [869.6,505.6], [867.5,520.1],
  ], 'aligned');
});

test('all shipped pitched roofs', t => {
  const load = name => JSON.parse(readFileSync(new URL('../public/data/'+name, import.meta.url)));
  let tested = 0;
  for (const {file} of load('manifest.json').chunks) {
    for (const [i, building] of load(file).buildings.entries()) {
      const coords = building.at(-1);
      if (building[7] < 2 || coords.length > 32) continue;
      const ring = [];
      for (let j=0; j<coords.length; j+=2) ring.push([coords[j],coords[j+1]]);
      const span = axis => Math.max(...ring.map(p=>p[axis])) - Math.min(...ring.map(p=>p[axis]));
      if (Math.min(span(0),span(1)) < 4.5) continue;
      checkRoof(ring, file+' #'+i);
      tested++;
    }
  }
  assert.ok(tested > 0);
  t.diagnostic(tested + ' roofs checked');
});
