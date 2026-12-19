import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Color, Group, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createServer } from 'vite';

const data = name => JSON.parse(readFileSync(new URL('../public/data/' + name + '.json', import.meta.url)));

test('water reflection clips at the waterline, reuses the projection and restores renderer state', async () => {
  const vite = await createServer({
    configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { WaterReflection } = await vite.ssrLoadModule('/src/engine/IndustrialLighting.ts');
    const reflection = new WaterReflection();
    const camera = new PerspectiveCamera(46, 1.8, 2, 36000);
    camera.position.set(0, 146, 180);
    camera.lookAt(0, 24, 0);
    camera.updateMatrixWorld();
    const scene = new Scene(), drops = new Group();
    const u = {
      uMirror: { value: null }, uMirrorLevel: { value: -100 }, uTime: { value: 0 },
      uFogColor: { value: new Color() }, uMirrorMatrix: { value: new Matrix4() },
    };
    const water = { uniforms: u, visible: true };
    let captures = 0, target = null;
    const renderer = {
      domElement: { width: 1800, height: 1000 },
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => target,
      setRenderTarget: t => { target = t; },
      clear() {},
      render(_, eye) {
        captures++;
        assert.ok(!water.visible && !drops.visible && target);
        assert.equal(eye.position.y, 2 * u.uMirrorLevel.value - camera.position.y);
        assert.ok(new Vector3(0, 17, 0).project(eye).z > -1);
        assert.ok(new Vector3(0, 15, 0).project(eye).z < -1);
      },
    };
    const draw = level => reflection.render(renderer, scene, camera, water, drops, level);
    draw(null);
    assert.equal(captures, 0);
    draw(16.2);
    u.uTime.value += 0.02;
    draw(16.2);
    assert.equal(captures, 1);
    draw(16.6);
    assert.equal(captures, 2);
    renderer.render = () => { throw new Error('test render failure'); };
    assert.throws(() => draw(16.2), /test render failure/);
    assert.ok(water.visible && drops.visible && renderer.shadowMap.autoUpdate);
    assert.equal(target, null);
    assert.equal(scene.background, null);
    reflection.dispose();
  } finally {
    await vite.close();
  }
});

test('the industrial network streams valid geometry throughout the Wuhan tour', async () => {
  const vite = await createServer({
    configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { IndustrialNetwork } = await vite.ssrLoadModule('/src/engine/IndustrialNetwork.ts');
    const manifest = data('manifest');
    const network = new IndustrialNetwork(data('map2d'), manifest, data('dem_global'), { apply() {} });
    const eye = new PerspectiveCamera(46, 16 / 9, 2, 36000);
    const focus = new Vector3();
    const effects = {
      setNetworkAnchors(...sets) {
        for (const anchors of sets) for (const point of anchors) {
          assert.ok(Object.values(point).every(Number.isFinite));
        }
      }
    };
    const coverage = new Set();
    for (const vp of manifest.viewpoints) {
      eye.position.fromArray(vp.camera_xyz);
      focus.fromArray(vp.target_xyz);
      eye.lookAt(focus);
      network.update(eye, focus, effects);
      for (const pool of network.root.children) {
        assert.ok(pool.count <= pool.instanceMatrix.count, vp.id);
        assert.ok(pool.instanceMatrix.array.subarray(0, pool.count * 16).every(Number.isFinite), vp.id);
      }
      assert.ok(network.near.count + network.far.count > 0, vp.id);
      if (network.near.count > 0) coverage.add(vp.district);
    }
    const spans = network.spans;
    console.log({
      views: manifest.viewpoints.length, districtsWithCloseSpans: [...coverage],
      waterfront: spans.filter(s => s.shore).length, inland: spans.filter(s => !s.shore).length,
      stations: spans.filter(s => s.tower).length, wharves: spans.filter(s => s.quay).length,
    });
    assert.ok(coverage.size >= 3);
    assert.ok(spans.some(s => s.shore && s.quay));
    assert.ok(spans.some(s => !s.shore && s.tower));
    network.dispose();
  } finally {
    await vite.close();
  }
});
