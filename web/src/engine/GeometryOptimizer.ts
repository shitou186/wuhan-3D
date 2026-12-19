import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merges all static Mesh children sharing identical Materials inside a Group into
 * one batched Draw Call per material while preserving InstancedMeshes and Lights.
 * Dramatically cuts Hero Landmark & Bridge draw calls (from ~900 down to ~35).
 */
export function optimizeStaticGroup(root: THREE.Group): void {
  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();

  const buckets = new Map<
    THREE.Material,
    { geos: THREE.BufferGeometry[]; castShadow: boolean; receiveShadow: boolean }
  >();
  const toRemove: THREE.Mesh[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
    if (Array.isArray(obj.material)) return;
    const mat = obj.material;
    let g = obj.geometry.clone();
    if (g.index) g = g.toNonIndexed();
    // Apply transform relative to root
    const relMat = invRoot.clone().multiply(obj.matrixWorld);
    g.applyMatrix4(relMat);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const cnt = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    // Strip extra incompatible attributes so mergeGeometries never fails
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }

    let entry = buckets.get(mat);
    if (!entry) {
      entry = { geos: [], castShadow: false, receiveShadow: false };
      buckets.set(mat, entry);
    }
    entry.geos.push(g);
    if (obj.castShadow) entry.castShadow = true;
    if (obj.receiveShadow) entry.receiveShadow = true;
    toRemove.push(obj);
  });

  // Remove original scattered meshes
  for (const m of toRemove) {
    m.parent?.remove(m);
    m.geometry.dispose();
  }

  // Add merged meshes directly under root
  for (const [mat, entry] of buckets) {
    const merged = mergeGeometries(entry.geos, false);
    for (const g of entry.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = entry.castShadow;
    mesh.receiveShadow = entry.receiveShadow;
    root.add(mesh);
  }
}
