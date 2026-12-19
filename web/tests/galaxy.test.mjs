import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildOpticsValleyGalaxy } from '../src/engine/landmarks/CoreLandmarksB.ts';
import { optimizeStaticGroup } from '../src/engine/GeometryOptimizer.ts';
import { IndustrialEffectsSystem } from '../src/engine/IndustrialEffectsSystem.ts';

test('the open centre of Galaxy has no floating industrial fixtures or steam', () => {
  const effects = new IndustrialEffectsSystem({
    hero_landmarks: [{ id: 'optics_valley_galaxy', x: 0, z: 0, ground_y: 32, height_m: 40 }],
    tier1_bridges: [],
  });
  assert.equal(effects.searchlights.length, 0);
  assert.equal(effects.staticBeacons.length, 0);
  assert.equal(effects.staticVents.length, 0);
  effects.dispose();
});

test('industrial rail light stays brighter than the web and restores on style exit', () => {
  const weight = { value: 0 };
  const { group, setNightFactor } = buildOpticsValleyGalaxy(
    { x: 0, ground_y: 0, z: 0 },
    { surfaces: { climate: { uniforms: { uIndustrialFactor: weight } } } }
  );
  const rail = group.children.find(m => m.geometry instanceof THREE.TubeGeometry).material;
  const web = group.children.find(m => m.material.side === THREE.DoubleSide).material;
  setNightFactor(1);
  const original = [rail.emissiveIntensity, web.emissiveIntensity];
  weight.value = 1;
  setNightFactor(1);
  assert.ok(rail.emissiveIntensity > web.emissiveIntensity && rail.emissiveIntensity < 1);
  weight.value = 0;
  setNightFactor(1);
  assert.deepEqual([rail.emissiveIntensity, web.emissiveIntensity], original);
});

test('Galaxy keeps its open centre and seven continuous illuminated rails', () => {
  const { group, setNightFactor } = buildOpticsValleyGalaxy({ x: 0, ground_y: 0, z: 0 });
  const rails = group.children.filter(mesh => mesh.geometry instanceof THREE.TubeGeometry);
  assert.equal(rails.length, 7);
  const bounds = new THREE.Box3();
  for (const rail of rails) {
    assert.ok(rail.geometry.parameters.closed);
    bounds.expandByObject(rail);
    const points = rail.geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const r = Math.hypot(points.getX(i), points.getZ(i));
      assert.ok(r > 30 && r < 46);
    }
  }
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.y - 40) < 1);
  assert.ok(Math.abs(size.x - 90) < 3 && Math.abs(size.z - 90) < 3);
  const steel = rails[0].material;
  optimizeStaticGroup(group);
  assert.ok(group.children.some(mesh => mesh.material === steel));
  setNightFactor(1);
  assert.ok(steel.emissiveIntensity > 0);
  setNightFactor(0);
  assert.equal(steel.emissiveIntensity, 0);
});
