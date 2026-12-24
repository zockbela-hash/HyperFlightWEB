// Deterministic procedural ocean & island generator.
// Exact port of tile_hash, get_tile_island, and get_surface_type from sky_strike_3d.py.
// Pure math — safe to run identically on client and future multiplayer server.

import { TILE_SIZE } from './constants.js';

const SIN_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  SIN_LUT[i] = Math.sin((i * 2.0 * Math.PI) / 256.0);
}

export function tileHash(ix, iz) {
  // Match Python 32-bit unsigned integer arithmetic using Math.imul
  let h = (Math.imul(ix | 0, 73856093) ^ Math.imul(iz | 0, 19349663) ^ 0x5A17) >>> 0;
  h = Math.imul(((h >>> 16) ^ h) >>> 0, 0x45D9F3B) >>> 0;
  return h;
}

export function getTileIsland(ix, iz) {
  const h = tileHash(ix, iz);
  if ((h % 10) >= 6) return null; // ~60% of tiles contain an island
  const ox = ((h >>> 4) % 91) - 45.0;
  const oz = ((h >>> 12) % 91) - 45.0;
  const rad = 24.0 + ((h >>> 20) % 24);
  const cx = (ix + 0.5) * TILE_SIZE + ox;
  const cz = (iz + 0.5) * TILE_SIZE + oz;
  const maxR = rad + 16.0;
  return { ix, iz, cx, cz, rad, maxR, maxRSq: maxR * maxR, h };
}

export function getIslandWobble(dx, dz, h) {
  const idx1 = ((Math.trunc(dx * 5.0) + (h & 63)) & 255);
  const idx2 = ((Math.trunc(dz * 5.5) + ((h >>> 6) & 63) + 64) & 255);
  return SIN_LUT[idx1] * 3.5 + SIN_LUT[idx2] * 3.5;
}

/** Smooth continuous wobble for nicer 3D mesh silhouettes while staying close to gameplay zones. */
export function getIslandWobbleSmooth(dx, dz, h) {
  const phase1 = ((h & 63) * 2.0 * Math.PI) / 256.0;
  const phase2 = (((h >>> 6) & 63) + 64) * 2.0 * Math.PI / 256.0;
  const k1 = (5.0 * 2.0 * Math.PI) / 256.0;
  const k2 = (5.5 * 2.0 * Math.PI) / 256.0;
  return Math.sin(dx * k1 + phase1) * 3.5 + Math.sin(dz * k2 + phase2) * 3.5;
}

export function getSurfaceType(wx, wz) {
  const ix = Math.floor(wx / TILE_SIZE);
  const iz = Math.floor(wz / TILE_SIZE);
  const isl = getTileIsland(ix, iz);
  if (!isl) return 'water';

  const dx = wx - isl.cx;
  const dz = wz - isl.cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > isl.maxRSq) return 'water';

  const dist = Math.sqrt(d2);
  const effRad = isl.rad + getIslandWobble(dx, dz, isl.h);

  if (dist < effRad * 0.36) return 'peak';
  if (dist < effRad * 0.78) return 'forest';
  if (dist < effRad) return 'beach';
  if (dist < effRad + 3.2) return 'surf';
  if (dist < effRad + 9.0) return 'lagoon';
  return 'water';
}

/** Deterministic elevation estimate (in meters) for building low-poly island meshes. */
export function getIslandElevation(wx, wz, isl) {
  const dx = wx - isl.cx;
  const dz = wz - isl.cz;
  const dist = Math.sqrt(dx * dx + dz * dz);
  const effRad = isl.rad + getIslandWobbleSmooth(dx, dz, isl.h);
  const norm = dist / Math.max(1.0, effRad);

  if (norm >= 1.0) {
    // Shallow turquoise lagoon & white surf visible above calm wave troughs
    const t = Math.min(1.0, (dist - effRad) / 9.0);
    return 0.55 - t * 1.15;
  }
  if (norm >= 0.78) {
    // Beach rises solidly above ocean wave peaks
    const t = (1.0 - norm) / 0.22;
    return 0.95 + t * 1.45;
  }
  if (norm >= 0.36) {
    // Lush jungle plateau
    const t = (0.78 - norm) / 0.42;
    const bump = Math.sin(dx * 0.22 + (isl.h & 15)) * Math.cos(dz * 0.21 + ((isl.h >>> 4) & 15)) * 0.55;
    return 2.4 + t * 2.8 + bump;
  }
  // Mountain peak pyramid
  const t = Math.max(0.0, 1.0 - norm / 0.36);
  const peakMax = 9.5 + ((isl.h >>> 16) % 9);
  const ridge = 1.0 + 0.14 * Math.sin(Math.atan2(dz, dx) * 5.0 + (isl.h & 7));
  return 5.2 + Math.pow(t, 1.15) * peakMax * ridge;
}

/**
 * Returns solid island terrain height (meters) at (wx, wz), matching the rendered mesh.
 * Returns null over open sea, lagoon, or surf so water stays non-lethal.
 */
export function getIslandGroundHeight(wx, wz) {
  const ix = Math.floor(wx / TILE_SIZE);
  const iz = Math.floor(wz / TILE_SIZE);
  const isl = getTileIsland(ix, iz);
  if (!isl) return null;

  const dx = wx - isl.cx;
  const dz = wz - isl.cz;
  const effRad = isl.rad + getIslandWobbleSmooth(dx, dz, isl.h);
  if (dx * dx + dz * dz >= effRad * effRad) return null;
  return getIslandElevation(wx, wz, isl);
}

/** Seeded PRNG (mulberry32) for deterministic palm & rock placement per tile. */
export function createSeededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
