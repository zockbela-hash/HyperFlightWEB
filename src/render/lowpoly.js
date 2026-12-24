// Faceted low-poly geometry & coordinate conversion helpers ("Poly Bridge" triangle aesthetic).
// Converts simulation coordinates (x, y, z) -> Three.js right-handed (x, y, -z)
// so +fwd=(0,0,1) maps to -Z, +up=(0,1,0) to +Y, and +right=(1,0,0) to +X (screen right).

import * as THREE from 'three';

export function simToThreeVec3(v, target = new THREE.Vector3()) {
  return target.set(v[0], v[1], -v[2]);
}

const _basisMat = new THREE.Matrix4();
const _rx = new THREE.Vector3();
const _uy = new THREE.Vector3();
const _bz = new THREE.Vector3();

/** Orients a Three.js Object3D so its local -Z is fwd, +X is right, +Y is up. */
export function applySimBasis(obj, right, up, fwd) {
  _rx.set(right[0], right[1], -right[2]);
  _uy.set(up[0], up[1], -up[2]);
  _bz.set(-fwd[0], -fwd[1], fwd[2]); // local +Z is tail (-fwd)
  _basisMat.makeBasis(_rx, _uy, _bz);
  obj.quaternion.setFromRotationMatrix(_basisMat);
}

/**
 * Converts a BufferGeometry to crisp non-indexed flat-shaded triangles with
 * optional per-triangle brightness jitter (authentic triangulated low-poly look).
 */
export function facetize(geometry, baseHex, jitter = 0.07, seedOffset = 0) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.computeVertexNormals();

  const pos = g.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const base = new THREE.Color(baseHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i += 3) {
    // Deterministic pseudo-random per triangle
    const t = Math.sin((i + seedOffset) * 12.9898 + pos.getX(i) * 4.13 + pos.getZ(i) * 7.71) * 43758.5453;
    const r = (t - Math.floor(t)) * 2.0 - 1.0;
    tmp.copy(base);
    tmp.offsetHSL(r * 0.008, r * 0.03, r * jitter);
    for (let k = 0; k < 3; k++) {
      const idx = (i + k) * 3;
      colors[idx] = tmp.r;
      colors[idx + 1] = tmp.g;
      colors[idx + 2] = tmp.b;
    }
  }

  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function createFacetMaterial({
  roughness = 0.85,
  metalness = 0.06,
  emissive = 0x000000,
  emissiveIntensity = 0.0,
  side = THREE.FrontSide,
  transparent = false,
  opacity = 1.0,
} = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    side,
    transparent,
    opacity,
  });
}

/** Optional ultra-crisp triangle wireframe overlay for subtle architectural Poly-Bridge edges. */
export function addSubtleTriEdges(mesh, opacity = 0.14, color = 0xffffff) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 8);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
  );
  mesh.add(line);
  return line;
}
