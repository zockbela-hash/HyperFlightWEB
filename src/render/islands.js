// Dynamic tile-cached faceted low-poly islands (5 zones + 3D triangulated palms & mountain peaks).

import * as THREE from 'three';
import { TILE_SIZE } from '../core/constants.js';
import {
  createSeededRng,
  getIslandElevation,
  getIslandWobbleSmooth,
  getTileIsland,
} from '../core/terrain.js';
import { facetize } from './lowpoly.js';

const ZONE_COLORS = {
  lagoon: new THREE.Color(0x1cc5c5),
  surf: new THREE.Color(0xe9fbff),
  beach: new THREE.Color(0xeed28e),
  forest: new THREE.Color(0x2f9e44),
  forestDark: new THREE.Color(0x237a36),
  rock: new THREE.Color(0x6d747d),
  peakSnow: new THREE.Color(0xdce6ee),
};

function createPalmTree(rng) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
  });
  const height = 2.6 + rng() * 1.6;
  const trunkGeo = facetize(new THREE.CylinderGeometry(0.14, 0.28, height, 5), 0x8b5a2b, 0.08, Math.floor(rng() * 100));
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = height * 0.5;
  trunk.rotation.z = (rng() - 0.5) * 0.28;
  g.add(trunk);

  const leafGeo = facetize(new THREE.ConeGeometry(0.55, 2.3, 3), 0x37b24d, 0.09, Math.floor(rng() * 100));
  leafGeo.rotateX(Math.PI * 0.42);
  leafGeo.translate(0, 0, 1.0);

  const leafCount = 5;
  for (let i = 0; i < leafCount; i++) {
    const leaf = new THREE.Mesh(leafGeo, trunkMat);
    leaf.position.set(0, height * 0.96, 0);
    leaf.rotation.y = (i * Math.PI * 2) / leafCount + rng() * 0.35;
    leaf.rotation.x = 0.22 + rng() * 0.25;
    g.add(leaf);
  }
  return g;
}

function buildIslandGroup(isl) {
  const group = new THREE.Group();
  const rng = createSeededRng(isl.h);

  // Radial triangulated disc covering from peak (0) out to lagoon (rad + 14)
  const rings = 9;
  const sectors = 18;
  const maxR = isl.rad + 14.0;

  // Build ring vertices in simulation (wx, wz) then convert to Three (x, y, -z)
  const ringPts = [];
  for (let ri = 0; ri <= rings; ri++) {
    const row = [];
    const frac = ri / rings;
    for (let si = 0; si < sectors; si++) {
      const ang = (si * Math.PI * 2) / sectors;
      // Add subtle angular jitter on inner rings for organic low-poly facets
      const rScale = frac === 0 ? 0 : frac;
      const baseDist = rScale * maxR;
      const wx = isl.cx + Math.cos(ang) * baseDist;
      const wz = isl.cz + Math.sin(ang) * baseDist;
      const dx = wx - isl.cx;
      const dz = wz - isl.cz;
      const effRad = isl.rad + getIslandWobbleSmooth(dx, dz, isl.h);
      const elev = getIslandElevation(wx, wz, isl);
      // Slight rocky crag jitter on mountain & forest rings
      const vertJitter = ri >= 1 && ri <= 5 ? (rng() - 0.5) * 0.75 : 0;
      const norm = baseDist / Math.max(1.0, effRad);
      row.push({
        x: wx,
        y: elev + vertJitter,
        z: -wz,
        norm,
        dist: baseDist,
        effRad,
      });
    }
    ringPts.push(row);
  }

  const positions = [];
  const colors = [];
  const tmpColor = new THREE.Color();

  function pickColor(p0, p1, p2, seed) {
    const avgNorm = (p0.norm + p1.norm + p2.norm) / 3;
    const avgDist = (p0.dist + p1.dist + p2.dist) / 3;
    const avgEff = (p0.effRad + p1.effRad + p2.effRad) / 3;
    const avgY = (p0.y + p1.y + p2.y) / 3;
    const r = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
    const jitter = (Math.abs(r) * 2 - 1) * 0.055;

    if (avgY > 11.2) {
      tmpColor.copy(ZONE_COLORS.peakSnow);
    } else if (avgNorm < 0.36) {
      tmpColor.copy(ZONE_COLORS.rock);
    } else if (avgNorm < 0.78) {
      tmpColor.copy(seed % 2 === 0 ? ZONE_COLORS.forest : ZONE_COLORS.forestDark);
    } else if (avgDist < avgEff) {
      tmpColor.copy(ZONE_COLORS.beach);
    } else if (avgDist < avgEff + 3.8) {
      tmpColor.copy(ZONE_COLORS.surf);
    } else {
      tmpColor.copy(ZONE_COLORS.lagoon);
    }
    tmpColor.offsetHSL(0, jitter * 0.25, jitter);
    return tmpColor;
  }

  function pushTri(a, b, c, seed) {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const col = pickColor(a, b, c, seed);
    colors.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b);
  }

  let triIdx = 0;
  for (let ri = 0; ri < rings; ri++) {
    for (let si = 0; si < sectors; si++) {
      const sn = (si + 1) % sectors;
      const a = ringPts[ri][si];
      const b = ringPts[ri][sn];
      const c = ringPts[ri + 1][si];
      const d = ringPts[ri + 1][sn];

      if (ri === 0) {
        // Center peak fan — CCW winding facing +Y (since z = -wz mirrors handedness)
        pushTri(a, c, d, triIdx++);
      } else {
        pushTri(a, c, d, triIdx++);
        pushTri(a, d, b, triIdx++);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  group.add(mesh);

  // Subtle architectural triangle crease lines for authentic Poly-Bridge low-poly charm
  const edges = new THREE.EdgesGeometry(geo, 16);
  const edgeLine = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: 0x0b1f2a, transparent: true, opacity: 0.14 }),
  );
  group.add(edgeLine);

  // Extra sculpted rocky peak pyramid in the center
  const peakH = 8.5 + ((isl.h >>> 16) % 9);
  const peakR = isl.rad * 0.34;
  const peakGeo = facetize(new THREE.ConeGeometry(peakR, peakH, 6), 0x67707a, 0.09, isl.h);
  const peak = new THREE.Mesh(peakGeo, mat);
  peak.position.set(isl.cx, peakH * 0.5 + 1.5, -isl.cz);
  peak.rotation.y = rng() * Math.PI;
  group.add(peak);

  // Low-poly 3D palm trees scattered on the forest zone
  const palmCount = 8 + Math.floor(rng() * 7);
  for (let i = 0; i < palmCount; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = isl.rad * (0.43 + rng() * 0.30);
    const wx = isl.cx + Math.cos(ang) * dist;
    const wz = isl.cz + Math.sin(ang) * dist;
    const py = getIslandElevation(wx, wz, isl);
    if (py > 1.2) {
      const palm = createPalmTree(rng);
      palm.position.set(wx, py - 0.15, -wz);
      palm.scale.setScalar(0.85 + rng() * 0.45);
      group.add(palm);
    }
  }

  return group;
}

export class LowPolyIslands {
  constructor() {
    this.group = new THREE.Group();
    this.tiles = new Map(); // "ix,iz" -> Group | null
    this.perfMode = false;
  }

  setPerformanceMode(enabled) {
    this.perfMode = Boolean(enabled);
  }

  update(simPlayerPos) {
    const pix = Math.floor(simPlayerPos[0] / TILE_SIZE);
    const piz = Math.floor(simPlayerPos[2] / TILE_SIZE);
    const viewRadius = this.perfMode ? 1 : 2; // 3x3 in perf mode vs 5x5 normal

    const keepKeys = new Set();
    for (let dx = -viewRadius; dx <= viewRadius; dx++) {
      for (let dz = -viewRadius; dz <= viewRadius; dz++) {
        const ix = pix + dx;
        const iz = piz + dz;
        const key = `${ix},${iz}`;
        keepKeys.add(key);

        if (!this.tiles.has(key)) {
          const isl = getTileIsland(ix, iz);
          if (isl) {
            const g = buildIslandGroup(isl);
            this.group.add(g);
            this.tiles.set(key, g);
          } else {
            this.tiles.set(key, null);
          }
        }
      }
    }

    // Recycle distant tiles
    for (const [key, g] of this.tiles.entries()) {
      if (!keepKeys.has(key)) {
        if (g) {
          this.group.remove(g);
          const disposedMats = new Set();
          g.traverse((obj) => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const mat of mats) {
                if (mat && !disposedMats.has(mat)) {
                  disposedMats.add(mat);
                  mat.dispose?.();
                }
              }
            }
          });
        }
        this.tiles.delete(key);
      }
    }
  }
}
