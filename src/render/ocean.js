// Animated faceted triangulated ocean centered around the player.
// Supports a lightweight Performance Mode (26x26 mesh, ~12Hz wave updates, no wireframe/specular math) for iPad/mobile!

import * as THREE from 'three';
import { SUN_DIR } from '../core/constants.js';

const GRID_STEP = 18.0;
const HALF_EXTENT = 594.0; // 1188m x 1188m faceted sea extending seamlessly into fog

const DEEP_BLUE = new THREE.Color(0x0b4c8c);
const MID_BLUE = new THREE.Color(0x0d72b8);
const CREST_CYAN = new THREE.Color(0x38bdf8);
const FOAM_WHITE = new THREE.Color(0xe6f9ff);
const SUN_GLINT = new THREE.Color(0xfff4c2);

function buildOceanGeo(segments) {
  const plane = new THREE.PlaneGeometry(HALF_EXTENT * 2, HALF_EXTENT * 2, segments, segments);
  plane.rotateX(-Math.PI / 2);
  const geometry = plane.toNonIndexed();
  const pos = geometry.attributes.position;
  const vertCount = pos.count;

  const baseX = new Float32Array(vertCount);
  const baseZ = new Float32Array(vertCount);
  const triJitter = new Float32Array(vertCount / 3);
  for (let i = 0; i < vertCount; i++) {
    baseX[i] = pos.getX(i);
    baseZ[i] = pos.getZ(i);
  }
  for (let t = 0; t < triJitter.length; t++) {
    triJitter[t] = (t % 2 === 0 ? -0.025 : 0.025);
  }

  const colors = new Float32Array(vertCount * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return { geometry, vertCount, baseX, baseZ, triJitter, step: (HALF_EXTENT * 2) / segments };
}

export class LowPolyOcean {
  constructor() {
    this.hi = buildOceanGeo(Math.floor((HALF_EXTENT * 2) / GRID_STEP)); // 66x66 quads
    this.lo = buildOceanGeo(26); // 26x26 quads (~6.4x fewer triangles for Performance Mode)
    this.perfMode = false;
    this.active = this.hi;
    this.lastWaveUpdate = -99;

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.34,
      metalness: 0.14,
    });

    this.mesh = new THREE.Mesh(this.active.geometry, this.material);
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;

    // Subtle crisp triangle edge grid overlay (disabled in Performance Mode)
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xbdeeff,
      wireframe: true,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    });
    this.wireMesh = new THREE.Mesh(this.hi.geometry, wireMat);
    this.wireMesh.position.y = 0.04;
    this.wireMesh.frustumCulled = false;
    this.mesh.add(this.wireMesh);

    this.sunThree = new THREE.Vector3(SUN_DIR[0], SUN_DIR[1], -SUN_DIR[2]).normalize();
    this._camDir = new THREE.Vector3();
    this._triCenter = new THREE.Vector3();
    this._tmpColor = new THREE.Color();
    this._normal = new THREE.Vector3();
    this._e1 = new THREE.Vector3();
    this._e2 = new THREE.Vector3();
  }

  setPerformanceMode(enabled) {
    const next = Boolean(enabled);
    if (this.perfMode === next) return;
    this.perfMode = next;
    this.active = next ? this.lo : this.hi;
    this.mesh.geometry = this.active.geometry;
    this.wireMesh.visible = !next;
    this.lastWaveUpdate = -99;
  }

  update(time, simPlayerPos, camThreePos) {
    const cur = this.active;
    const step = cur.step;
    const snapX = Math.floor(simPlayerPos[0] / step) * step;
    const snapZ = Math.floor(-simPlayerPos[2] / step) * step;
    const moved = snapX !== this.mesh.position.x || snapZ !== this.mesh.position.z;
    this.mesh.position.set(snapX, 0.0, snapZ);

    // In Performance Mode, refresh ocean vertex heights/normals at ~12Hz (or on grid snap) instead of 60Hz!
    if (this.perfMode && !moved && Math.abs(time - this.lastWaveUpdate) < 0.085) {
      return;
    }
    this.lastWaveUpdate = time;

    const pos = cur.geometry.attributes.position;
    const col = cur.geometry.attributes.color;
    const pArr = pos.array;
    const cArr = col.array;
    const baseX = cur.baseX;
    const baseZ = cur.baseZ;
    const triJitter = cur.triJitter;
    const vertCount = cur.vertCount;

    const t1 = time * 1.45;
    const t2 = time * 1.1;

    for (let i = 0; i < vertCount; i++) {
      const wx = snapX + baseX[i];
      const wz = snapZ + baseZ[i];
      pArr[i * 3 + 1] =
        Math.sin(wx * 0.036 + t1) * 0.62 +
        Math.cos(wz * 0.042 - t2) * 0.56 +
        Math.sin((wx + wz) * 0.025 + time * 1.9) * 0.34;
    }

    const tmp = this._tmpColor;
    const skipGlint = this.perfMode;
    for (let i = 0; i < vertCount; i += 3) {
      const i0 = i * 3;
      const i1 = (i + 1) * 3;
      const i2 = (i + 2) * 3;

      const x0 = pArr[i0], y0 = pArr[i0 + 1], z0 = pArr[i0 + 2];
      const x1 = pArr[i1], y1 = pArr[i1 + 1], z1 = pArr[i1 + 2];
      const x2 = pArr[i2], y2 = pArr[i2 + 1], z2 = pArr[i2 + 2];

      const avgY = (y0 + y1 + y2) * 0.3333;
      const jitter = triJitter[i / 3];

      if (avgY < -0.35) {
        tmp.copy(DEEP_BLUE).lerp(MID_BLUE, Math.max(0, (avgY + 1.4) / 1.05));
      } else if (avgY < 0.72) {
        tmp.copy(MID_BLUE).lerp(CREST_CYAN, (avgY + 0.35) / 1.07);
      } else {
        const f = Math.min(1.0, (avgY - 0.72) / 0.72);
        tmp.copy(CREST_CYAN).lerp(FOAM_WHITE, f * 0.78);
      }

      if (!skipGlint) {
        this._e1.set(x1 - x0, y1 - y0, z1 - z0);
        this._e2.set(x2 - x0, y2 - y0, z2 - z0);
        this._normal.crossVectors(this._e1, this._e2).normalize();

        this._triCenter.set(snapX + (x0 + x1 + x2) * 0.3333, avgY, snapZ + (z0 + z1 + z2) * 0.3333);
        this._camDir.subVectors(this._triCenter, camThreePos).normalize();

        const reflDot = Math.max(
          0.0,
          this._camDir.x * this.sunThree.x +
            (-this._camDir.y + 2.0 * this._normal.y * Math.max(0, this._camDir.dot(this._normal))) * this.sunThree.y * 0.1 +
            this._camDir.z * this.sunThree.z,
        );
        const spec = Math.pow(Math.max(0, reflDot), 10.0);
        const nSun = Math.max(0, this._normal.dot(this.sunThree));
        const glint = Math.min(0.85, spec * (0.4 + nSun * 0.8));

        if (glint > 0.08) {
          tmp.lerp(SUN_GLINT, glint * 0.55);
        }
      }

      tmp.r = Math.min(1, Math.max(0, tmp.r + jitter));
      tmp.g = Math.min(1, Math.max(0, tmp.g + jitter * 1.1));
      tmp.b = Math.min(1, Math.max(0, tmp.b + jitter * 1.2));

      cArr[i0] = cArr[i1] = cArr[i2] = tmp.r;
      cArr[i0 + 1] = cArr[i1 + 1] = cArr[i2 + 1] = tmp.g;
      cArr[i0 + 2] = cArr[i1 + 2] = cArr[i2 + 2] = tmp.b;
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    cur.geometry.computeVertexNormals();
  }
}
