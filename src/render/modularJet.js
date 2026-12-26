// High-Detail Modular Low-Poly 3D Fighter Jet Assembly (10 Universal Slots × 3 Versions = 30 Parts + Base).
// Zero plain boxes on wings/fins/hulls: every module uses tapered airfoil slabs, sculpted multi-station
// octagonal lofts, swept trapezoidal tail fins, real open aerodynamic slots, beveled armor plates,
// and genuinely articulated/animated turrets, rotary gatlings, bomb doors, intake fans, and control surfaces!
// Local orientation: -Z forward (nose), +X right wing, +Y up.

import * as THREE from 'three';
import { addSubtleTriEdges, createFacetMaterial, facetize } from './lowpoly.js';

// Shared Attachment Interface Constants — guarantees flush mechanical fit across ALL 3^10 combinations
export const ATTACH = {
  NOSE_SEAM_Z: -1.52,
  NOSE_RX: 0.30,
  NOSE_RY: 0.22,
  COCKPIT_END_Z: -0.22,
  BODY_END_Z: 1.34,
  TAIL_END_Z: 2.38,
  NOZZLE_X: 0.26,
  AIRVENT_X: 0.56,
  AIRVENT_Z: -0.26,
  PYLONS: [
    { x: 1.12, y: -0.14, z: 0.48 },
    { x: 1.68, y: -0.14, z: 0.68 },
    { x: 2.24, y: -0.14, z: 0.88 },
  ],
  TANK_X: 2.84,
  TANK_Y: -0.02,
  TANK_Z: 0.96,
  YAW_X: 0.46,
  YAW_Y: 0.17,
  YAW_Z: 1.76,
  PITCH_X: 0.48,
  PITCH_Y: -0.02,
  PITCH_Z: 1.84,
};

function makeTriMesh(verts, colorHex, mat, jitter = 0.045, seed = 1) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  facetize(geo, colorHex, jitter, seed);
  return new THREE.Mesh(geo, mat);
}

/**
 * True tapered faceted airfoil slab: thicker at the inner root (pFL/pBL) and razor-tapered
 * toward the outer tip (pFR/pBR), with crisp faceted leading/trailing edges.
 */
function makeAirfoilSlab(
  pFL, pFR, pBR, pBL,
  yTopRoot, yBotRoot,
  yTopTip, yBotTip,
  colorHex, mat, edgeOpacity = 0.2, seed = 1,
) {
  const [x1, z1] = pFL; // inner leading
  const [x2, z2] = pFR; // outer leading
  const [x3, z3] = pBR; // outer trailing
  const [x4, z4] = pBL; // inner trailing

  const verts = [
    // Top face
    x1, yTopRoot, z1,   x4, yTopRoot, z4,   x3, yTopTip, z3,
    x1, yTopRoot, z1,   x3, yTopTip, z3,    x2, yTopTip, z2,
    // Bottom face
    x1, yBotRoot, z1,   x3, yBotTip, z3,    x4, yBotRoot, z4,
    x1, yBotRoot, z1,   x2, yBotTip, z2,    x3, yBotTip, z3,
    // Leading edge
    x1, yTopRoot, z1,   x2, yTopTip, z2,    x2, yBotTip, z2,
    x1, yTopRoot, z1,   x2, yBotTip, z2,    x1, yBotRoot, z1,
    // Trailing edge
    x4, yTopRoot, z4,   x4, yBotRoot, z4,   x3, yBotTip, z3,
    x4, yTopRoot, z4,   x3, yBotTip, z3,    x3, yTopTip, z3,
    // Outer tip face
    x2, yTopTip, z2,    x3, yTopTip, z3,    x3, yBotTip, z3,
    x2, yTopTip, z2,    x3, yBotTip, z3,    x2, yBotTip, z2,
    // Inner root face
    x1, yTopRoot, z1,   x1, yBotRoot, z1,   x4, yBotRoot, z4,
    x1, yTopRoot, z1,   x4, yBotRoot, z4,   x4, yTopRoot, z4,
  ];
  const m = makeTriMesh(verts, colorHex, mat, 0.04, seed);
  if (edgeOpacity > 0) addSubtleTriEdges(m, edgeOpacity, 0x09131e);
  return m;
}

/**
 * True swept, tapered vertical tail fin (trapezoidal fighter stabilizer, NEVER a plain box!).
 * Local fin coordinates: y = 0 at root -> height at tip; zFront/zBack define sweep.
 */
function makeSweptFin(
  zFrontRoot, zBackRoot,
  zFrontTip, zBackTip,
  height,
  halfThickRoot, halfThickTip,
  colorHex, mat, edgeOpacity = 0.22, seed = 1,
) {
  const hr = halfThickRoot;
  const ht = halfThickTip;
  const y0 = 0;
  const y1 = height;
  const verts = [
    // +X outer face
    hr, y0, zFrontRoot,   ht, y1, zBackTip,     hr, y0, zBackRoot,
    hr, y0, zFrontRoot,   ht, y1, zFrontTip,    ht, y1, zBackTip,
    // -X inner face
    -hr, y0, zFrontRoot,  -hr, y0, zBackRoot,   -ht, y1, zBackTip,
    -hr, y0, zFrontRoot,  -ht, y1, zBackTip,    -ht, y1, zFrontTip,
    // Leading edge
    -hr, y0, zFrontRoot,  hr, y0, zFrontRoot,   ht, y1, zFrontTip,
    -hr, y0, zFrontRoot,  ht, y1, zFrontTip,    -ht, y1, zFrontTip,
    // Trailing edge
    hr, y0, zBackRoot,    -hr, y0, zBackRoot,   -ht, y1, zBackTip,
    hr, y0, zBackRoot,    -ht, y1, zBackTip,    ht, y1, zBackTip,
    // Top clipped tip
    -ht, y1, zFrontTip,   ht, y1, zFrontTip,    ht, y1, zBackTip,
    -ht, y1, zFrontTip,   ht, y1, zBackTip,     -ht, y1, zBackTip,
    // Bottom root cap
    -hr, y0, zFrontRoot,  -hr, y0, zBackRoot,   hr, y0, zBackRoot,
    -hr, y0, zFrontRoot,  hr, y0, zBackRoot,    hr, y0, zFrontRoot,
  ];
  const m = makeTriMesh(verts, colorHex, mat, 0.04, seed);
  if (edgeOpacity > 0) addSubtleTriEdges(m, edgeOpacity, 0x09131e);
  return m;
}

/**
 * Multi-station sculpted octagonal hull loft along Z.
 * Each station: { z, rx, ry, yOff } — builds clean beveled military fuselage/gondola hulls!
 */
function makeLoftedHull(stations, colorHex, mat, edgeOpacity = 0.18, seed = 1, sides = 8) {
  const verts = [];
  const ringPts = (st) => {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      pts.push([
        Math.cos(a) * st.rx,
        (st.yOff || 0) + Math.sin(a) * st.ry,
        st.z,
      ]);
    }
    return pts;
  };

  const rings = stations.map(ringPts);
  for (let r = 0; r < rings.length - 1; r++) {
    const a = rings[r];
    const b = rings[r + 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const p00 = a[i];
      const p01 = a[j];
      const p10 = b[i];
      const p11 = b[j];
      verts.push(
        p00[0], p00[1], p00[2],  p11[0], p11[1], p11[2],  p10[0], p10[1], p10[2],
        p00[0], p00[1], p00[2],  p01[0], p01[1], p01[2],  p11[0], p11[1], p11[2],
      );
    }
  }
  // End caps (front & rear)
  const first = stations[0];
  const last = stations[stations.length - 1];
  const r0 = rings[0];
  const rN = rings[rings.length - 1];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    verts.push(
      0, first.yOff || 0, first.z,  r0[j][0], r0[j][1], r0[j][2],  r0[i][0], r0[i][1], r0[i][2],
      0, last.yOff || 0, last.z,    rN[i][0], rN[i][1], rN[i][2],  rN[j][0], rN[j][1], rN[j][2],
    );
  }

  const m = makeTriMesh(verts, colorHex, mat, 0.04, seed);
  if (edgeOpacity > 0) addSubtleTriEdges(m, edgeOpacity, 0x09131e);
  return m;
}

/** Builds a beveled hexagonal/octagonal armor plate with metallic rivet studs. */
function makeArmorPlate(w, h, d, colorHex, mat, metalMat, seed = 1) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(w * 0.52, w * 0.58, h, 6), colorHex, 0.035, seed),
    mat,
  );
  base.scale.set(1.0, 1.0, d / Math.max(0.05, w));
  addSubtleTriEdges(base, 0.26, 0x09131e);
  g.add(base);

  // Corner bolt rivets
  for (const [rx, rz] of [[-0.32, -0.30], [0.32, -0.30], [-0.32, 0.30], [0.32, 0.30]]) {
    const rivet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, h + 0.014, 5),
      metalMat,
    );
    rivet.position.set(rx * w, 0.005, rz * d);
    g.add(rivet);
  }
  return g;
}

/** Builds a detailed multi-barrel rotary Gatling cluster (spins around local Z!). */
function makeRotaryGatlingCluster(barrelCount, length, clusterRadius, pal, seed = 1) {
  const rotor = new THREE.Group();
  for (let b = 0; b < barrelCount; b++) {
    const a = (b / barrelCount) * Math.PI * 2;
    const barrel = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.012, 0.014, length, 5), 0xdbeafe, 0.02, seed + b),
      pal.metalMat,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(Math.cos(a) * clusterRadius, Math.sin(a) * clusterRadius, -length * 0.5);
    rotor.add(barrel);
  }
  // 2 muzzle clamp rings holding the barrels together
  for (const frac of [0.35, 0.84]) {
    const clamp = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(clusterRadius + 0.018, clusterRadius + 0.018, 0.042, 7), 0x334155, 0.02, seed + 20),
      pal.darkMat,
    );
    clamp.rotation.x = Math.PI / 2;
    clamp.position.z = -length * frac;
    rotor.add(clamp);
  }
  return rotor;
}

function makePalette(teamColorHex = null) {
  const accent = teamColorHex ? new THREE.Color(teamColorHex).getHex() : 0x1d5fa3;
  const trim = teamColorHex ? new THREE.Color(teamColorHex).offsetHSL(0, 0.1, 0.22).getHex() : 0x38bdf8;
  return {
    body: 0xe6eff8,
    spine: 0x2b4e74,
    wing: accent,
    flap: 0x10335c,
    trim,
    nose: 0x2d3a4b,
    dark: 0x101824,
    metal: 0x94a3b8,
    steel: 0x64748b,
    gunmetal: 0x3b4859,
    armor: 0x475569,
    hazard: 0xf59e0b,
    canopy: 0x38f2ff,
    frame: 0x1e293b,
    mat: createFacetMaterial({ roughness: 0.34, metalness: 0.26 }),
    darkMat: createFacetMaterial({ roughness: 0.56, metalness: 0.36 }),
    metalMat: createFacetMaterial({ roughness: 0.24, metalness: 0.68 }),
    matteMat: createFacetMaterial({ roughness: 0.72, metalness: 0.18 }),
    canopyMat: new THREE.MeshStandardMaterial({
      color: 0x38f2ff,
      flatShading: true,
      roughness: 0.08,
      metalness: 0.45,
      emissive: 0x38f2ff,
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.84,
    }),
  };
}

/** Mechanical bulkhead collar locking modular sections together cleanly. */
function makeSeamRing(rx, ry, z, col = 0x38bdf8, mat) {
  const geo = new THREE.CylinderGeometry(rx * 1.015, rx * 1.015, 0.048, 8);
  geo.rotateX(Math.PI / 2);
  geo.scale(1.0, ry / rx, 1.0);
  facetize(geo, col, 0.02, 7);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0.02, z);
  return m;
}

// =========================================================================
// 1. SPITZE (NOSE) — attaches flush at z = -1.52 (rx=0.30, ry=0.22)
// =========================================================================
function buildNose(version, pal, refs) {
  const g = new THREE.Group();
  const z0 = ATTACH.NOSE_SEAM_Z;
  g.add(makeSeamRing(ATTACH.NOSE_RX, ATTACH.NOSE_RY, z0, 0x38bdf8, pal.metalMat));

  if (version === 'radar_cone') {
    // Sculpted open-bezel radar housing + cooling louver vents + 2-axis scanning faceted dish
    g.add(makeLoftedHull([
      { z: z0 - 0.56, rx: 0.25, ry: 0.19, yOff: 0.02 },
      { z: z0 - 0.24, rx: 0.29, ry: 0.215, yOff: 0.02 },
      { z: z0,        rx: ATTACH.NOSE_RX, ry: ATTACH.NOSE_RY, yOff: 0.02 },
    ], 0x2c3b4f, pal.mat, 0.22, 11));

    // Side sensor blisters + cyan RF trim rails
    for (const s of [-1, 1]) {
      const blister = makeAirfoilSlab(
        [s * 0.22, z0 - 0.50], [s * 0.33, z0 - 0.36],
        [s * 0.33, z0 - 0.06], [s * 0.26, z0 - 0.04],
        0.06, -0.02, 0.03, 0.00, 0x38bdf8, pal.metalMat, 0.2, 12 + s,
      );
      g.add(blister);
    }

    // Dark recessed radar bay interior
    const recess = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.21, 0.16, 0.14, 8), 0x09111c, 0.02, 13),
      pal.darkMat,
    );
    recess.rotation.x = Math.PI / 2;
    recess.position.set(0, 0.02, z0 - 0.54);
    g.add(recess);

    // Animated gimballed radar dish assembly
    const dishGimbal = new THREE.Group();
    dishGimbal.position.set(0, 0.02, z0 - 0.64);

    // Multi-ring parabolic dish (outer reflector + inner dish)
    const dishMat = createFacetMaterial({ roughness: 0.22, metalness: 0.62, side: THREE.DoubleSide });
    const outerDishGeo = new THREE.ConeGeometry(0.34, 0.22, 10, 1, true);
    outerDishGeo.rotateX(Math.PI / 2);
    facetize(outerDishGeo, 0xe2e8f0, 0.03, 14);
    const outerDish = new THREE.Mesh(outerDishGeo, dishMat);
    addSubtleTriEdges(outerDish, 0.3, 0x0284c7);
    dishGimbal.add(outerDish);

    const rimRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.33, 0.022, 5, 10),
      pal.metalMat,
    );
    rimRing.position.z = -0.10;
    dishGimbal.add(rimRing);

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.17, 0.014, 4, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    innerRing.position.z = -0.02;
    dishGimbal.add(innerRing);

    // Glowing cyan transceiver feed horn + 4 precision tripod struts
    const hornBase = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.045, 0.07, 0.14, 6), 0x334155, 0.02, 15),
      pal.metalMat,
    );
    hornBase.rotation.x = Math.PI / 2;
    hornBase.position.z = -0.14;
    dishGimbal.add(hornBase);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.068, 0),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    crystal.position.z = -0.23;
    dishGimbal.add(crystal);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.014, 0.32, 4),
        pal.metalMat,
      );
      strut.position.set(Math.cos(a) * 0.16, Math.sin(a) * 0.16, -0.11);
      strut.lookAt(0, 0, -0.23);
      strut.rotateX(Math.PI / 2);
      dishGimbal.add(strut);
    }

    g.add(dishGimbal);
    refs.radarDish = dishGimbal;
  } else if (version === 'bulletpoint_cone') {
    // Tungsten kinetic ramming spear with armored collar, shock pistons & 4 swept titanium blades!
    g.add(makeLoftedHull([
      { z: z0 - 1.72, rx: 0.045, ry: 0.038, yOff: 0.02 },
      { z: z0 - 1.05, rx: 0.19,  ry: 0.145, yOff: 0.02 },
      { z: z0 - 0.42, rx: 0.285, ry: 0.215, yOff: 0.02 },
      { z: z0,        rx: ATTACH.NOSE_RX, ry: ATTACH.NOSE_RY, yOff: 0.02 },
    ], 0x991b1b, pal.metalMat, 0.26, 16));

    // Heavy titanium reinforcement collar + hazard band
    const band = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.24, 0.27, 0.18, 8), 0x334155, 0.03, 17),
      pal.metalMat,
    );
    band.rotation.x = Math.PI / 2;
    band.scale.set(1.0, 0.74, 1.0);
    band.position.set(0, 0.02, z0 - 0.42);
    g.add(band);

    // 4 swept razor-edged kinetic ramming strakes hugging the armored spear + shock pistons
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const bladeGrp = new THREE.Group();
      bladeGrp.position.set(0, 0.02, z0);
      bladeGrp.rotation.z = a;
      const blade = makeSweptFin(-1.42, -0.14, -1.08, -0.34, 0.14, 0.020, 0.006, 0xe2e8f0, pal.metalMat, 0.26, 18 + i);
      blade.position.y = 0.12;
      bladeGrp.add(blade);

      // Hydraulic shock damper rod at blade base
      const piston = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.018, 0.022, 0.30, 5), 0xf59e0b, 0.02, 22 + i),
        pal.metalMat,
      );
      piston.rotation.x = Math.PI / 2;
      piston.position.set(0, 0.21, -0.22);
      bladeGrp.add(piston);
      g.add(bladeGrp);
    }

    // Faceted tungsten diamond penetrator tip
    const tip = new THREE.Mesh(
      facetize(new THREE.ConeGeometry(0.075, 0.56, 4), 0xf8fafc, 0.02, 26),
      pal.metalMat,
    );
    tip.rotation.x = -Math.PI / 2;
    tip.rotation.z = Math.PI / 4;
    tip.position.set(0, 0.02, z0 - 1.98);
    addSubtleTriEdges(tip, 0.3, 0x0f172a);
    g.add(tip);
  } else if (version === 'davy_cone') {
    // Sculpted hollowpoint split-petal nuke launch bay with detailed Davy rocket nestled inside!
    g.add(makeLoftedHull([
      { z: z0 - 0.72, rx: 0.32, ry: 0.24, yOff: 0.02 },
      { z: z0 - 0.30, rx: 0.32, ry: 0.24, yOff: 0.02 },
      { z: z0,        rx: ATTACH.NOSE_RX, ry: ATTACH.NOSE_RY, yOff: 0.02 },
    ], 0x1e293b, pal.mat, 0.24, 28));

    // Dark recessed launch tube
    const tube = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.20, 0.18, 0.42, 8), 0x050911, 0.02, 29),
      pal.darkMat,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.02, z0 - 0.54);
    g.add(tube);

    // 4 articulated beveled hollowpoint blast jaws (open slightly during reload/firing!)
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const jawPivot = new THREE.Group();
      jawPivot.position.set(Math.cos(a) * 0.25, 0.02 + Math.sin(a) * 0.185, z0 - 0.68);
      jawPivot.rotation.z = a;
      const jaw = makeAirfoilSlab(
        [-0.08, 0.02], [0.08, 0.02],
        [0.05, -0.44], [-0.05, -0.44],
        0.065, -0.02, 0.022, -0.015,
        i % 2 === 0 ? 0xf59e0b : 0x334155, pal.metalMat, 0.26, 30 + i,
      );
      jaw.rotation.z = Math.PI / 2;
      jawPivot.add(jaw);
      g.add(jawPivot);
      refs.davyJaws.push(jawPivot);
    }

    // Detailed Multi-Stage Davy Nuke Rocket nested down the center
    const davy = new THREE.Group();
    davy.position.set(0, 0.02, z0 - 0.78);

    const boosterBody = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.125, 0.145, 0.88, 8), 0x475569, 0.03, 34),
      pal.metalMat,
    );
    boosterBody.rotation.x = Math.PI / 2;
    addSubtleTriEdges(boosterBody, 0.24, 0x09131e);
    davy.add(boosterBody);

    // Yellow hazard/radiation collar + red ogive warhead + steel fuse tip
    const radBand = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.135, 0.135, 0.14, 8), 0xfacc15, 0.02, 35),
      pal.mat,
    );
    radBand.rotation.x = Math.PI / 2;
    radBand.position.z = -0.34;
    davy.add(radBand);

    const warhead = new THREE.Mesh(
      facetize(new THREE.ConeGeometry(0.155, 0.52, 8), 0xdc2626, 0.03, 36),
      pal.mat,
    );
    warhead.rotation.x = -Math.PI / 2;
    warhead.position.z = -0.66;
    addSubtleTriEdges(warhead, 0.24, 0x09131e);
    davy.add(warhead);

    const fuseTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.042, 0.16, 6),
      pal.metalMat,
    );
    fuseTip.rotation.x = -Math.PI / 2;
    fuseTip.position.z = -0.96;
    davy.add(fuseTip);

    // 4 cruciform rocket stabilizer fins
    for (let i = 0; i < 4; i++) {
      const fGrp = new THREE.Group();
      fGrp.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
      const fin = makeSweptFin(-0.14, 0.34, 0.06, 0.34, 0.15, 0.012, 0.005, 0x94a3b8, pal.metalMat, 0.2, 37 + i);
      fin.position.y = 0.11;
      fGrp.add(fin);
      davy.add(fGrp);
    }

    g.add(davy);
    refs.davyNoseMissile = davy;
  } else {
    // Sleek sculpted multi-station military stealth radome + lightning diverters + pitot needle
    g.add(makeLoftedHull([
      { z: z0 - 1.12, rx: 0.03, ry: 0.025, yOff: 0.01 },
      { z: z0 - 0.72, rx: 0.155, ry: 0.115, yOff: 0.015 },
      { z: z0 - 0.30, rx: 0.255, ry: 0.19, yOff: 0.02 },
      { z: z0,        rx: ATTACH.NOSE_RX, ry: ATTACH.NOSE_RY, yOff: 0.02 },
    ], pal.nose, pal.mat, 0.2, 2));

    // Side AoA sensor probes
    for (const s of [-1, 1]) {
      const aoa = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.11, 4), pal.metalMat);
      aoa.rotation.z = -s * Math.PI / 2;
      aoa.position.set(s * 0.27, 0.01, z0 - 0.18);
      g.add(aoa);
    }

    const pitot = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.010, 0.024, 0.48, 5), 0xe2e8f0, 0.02, 3),
      pal.metalMat,
    );
    pitot.rotation.x = Math.PI / 2;
    pitot.position.set(0, 0.01, z0 - 1.34);
    g.add(pitot);
  }
  return g;
}

// =========================================================================
// 2. COCKPIT — spans z = -1.52 .. -0.22
// =========================================================================
function buildCockpit(version, pal, refs) {
  const g = new THREE.Group();
  const zFront = ATTACH.NOSE_SEAM_Z; // -1.52
  const zBack = ATTACH.COCKPIT_END_Z; // -0.22
  const midZ = (zFront + zBack) * 0.5; // -0.87
  const isTwoSeat = version === 'two_seated_cockpit';

  // Sculpted multi-station forward fuselage loft + strakes (LEX)
  g.add(makeLoftedHull([
    { z: zFront,       rx: ATTACH.NOSE_RX, ry: ATTACH.NOSE_RY, yOff: 0.02 },
    { z: zFront + 0.42, rx: 0.38,          ry: 0.24,           yOff: 0.025 },
    { z: zFront + 0.90, rx: 0.455,         ry: 0.255,          yOff: 0.025 },
    { z: zBack,         rx: 0.48,          ry: 0.25,           yOff: 0.02 },
  ], pal.body, pal.mat, 0.16, 40));

  // Leading-Edge Extensions (LEX) smoothly blending nose/cockpit into the wings
  for (const s of [-1, 1]) {
    g.add(makeAirfoilSlab(
      [s * 0.28, zFront + 0.22], [s * 0.54, zFront + 0.80],
      [s * 0.72, zBack + 0.05],  [s * 0.42, zBack + 0.05],
      0.09, -0.02, 0.04, -0.01, pal.spine, pal.mat, 0.18, 41 + s,
    ));
  }

  // Dark recessed cockpit tub
  const tub = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.42, 0.16, isTwoSeat ? 1.16 : 0.92), pal.dark, 0.02, 43),
    pal.darkMat,
  );
  tub.position.set(0, 0.20, midZ + (isTwoSeat ? 0.06 : -0.02));
  g.add(tub);

  // Armored canopy sill rails
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.055, 0.055, isTwoSeat ? 1.24 : 1.02), pal.frame, 0.02, 44),
      pal.darkMat,
    );
    rail.position.set(s * 0.23, 0.22, midZ + (isTwoSeat ? 0.06 : -0.02));
    g.add(rail);
  }

  // Faceted bubble canopy + bow arches
  const canGeo = new THREE.IcosahedronGeometry(0.28, 1);
  canGeo.scale(0.86, 0.66, isTwoSeat ? 2.48 : 2.02);
  const canopy = new THREE.Mesh(canGeo, pal.canopyMat);
  canopy.position.set(0, 0.26, midZ + (isTwoSeat ? 0.08 : -0.02));
  g.add(canopy);

  const bowZ = isTwoSeat ? [midZ - 0.34, midZ + 0.06, midZ + 0.44] : [midZ - 0.32, midZ + 0.22];
  for (const bz of bowZ) {
    const arcGeo = new THREE.TorusGeometry(0.235, 0.022, 4, 8, Math.PI);
    facetize(arcGeo, pal.frame, 0.02, 45);
    const arc = new THREE.Mesh(arcGeo, pal.darkMat);
    arc.position.set(0, 0.22, bz);
    g.add(arc);
  }

  if (version === 'heavy_cockpit') {
    // Heavy armored blast-shutter canopy with curved titanium slats, glowing cyan vision slits & cheek armor!
    for (let i = 0; i < 6; i++) {
      const frac = i / 5;
      const z = midZ - 0.44 + frac * 0.88;
      const curveY = 0.235 + Math.sin(frac * Math.PI) * 0.04;
      const arcR = 0.255 + Math.sin(frac * Math.PI) * 0.032;
      const slatGeo = new THREE.CylinderGeometry(arcR, arcR, 0.125, 10, 1, true, -Math.PI * 0.5, Math.PI);
      // rotateX(-PI/2): (x, y, z) -> (x, z, -y) -> axis along Z, symmetric arch from -X over +Y to +X!
      slatGeo.rotateX(-Math.PI / 2);
      facetize(slatGeo, i % 2 === 0 ? 0x64748b : 0x475569, 0.03, 46 + i);
      const slat = new THREE.Mesh(slatGeo, createFacetMaterial({ roughness: 0.28, metalness: 0.65, side: THREE.DoubleSide }));
      slat.position.set(0, curveY, z);
      addSubtleTriEdges(slat, 0.28, 0x09131e);
      g.add(slat);
    }

    // Glowing cyan armored viewport slit in the front louver
    const slit = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.035, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    slit.position.set(0, 0.33, midZ - 0.40);
    g.add(slit);

    // Side bolted cockpit cheek armor plates
    for (const s of [-1, 1]) {
      const cheek = makeArmorPlate(0.24, 0.055, 0.78, 0x475569, pal.metalMat, pal.metalMat, 52 + s);
      cheek.rotation.z = -s * 1.15;
      cheek.position.set(s * 0.42, 0.08, midZ + 0.04);
      g.add(cheek);
    }
  } else if (version === 'super_hud_cockpit') {
    // High-tech tactical helmet + luminous AR visor + dual holographic HUD panes + IRST targeting orb!
    const seat = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.20, 0.24, 0.12), 0x1e293b, 0.03, 54), pal.darkMat);
    seat.position.set(0, 0.27, midZ + 0.14);
    g.add(seat);

    const helm = new THREE.Mesh(
      facetize(new THREE.IcosahedronGeometry(0.115, 1), 0xf8fafc, 0.02, 55),
      pal.metalMat,
    );
    helm.position.set(0, 0.34, midZ - 0.02);
    g.add(helm);

    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(0.108, 6, 4, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.28, Math.PI * 0.36),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff, side: THREE.DoubleSide }),
    );
    visor.rotation.y = Math.PI;
    visor.position.set(0, 0.345, midZ - 0.04);
    g.add(visor);

    // Dual floating holographic HUD projection panes
    for (const [hz, hx, sc] of [[-0.30, 0, 1.0], [-0.18, -0.11, 0.55], [-0.18, 0.11, 0.55]]) {
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.20 * sc, 0.13 * sc),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.68, side: THREE.DoubleSide }),
      );
      pane.position.set(hx, 0.33, midZ + hz);
      pane.rotation.x = -0.35;
      pane.rotation.y = hx * -3.0;
      g.add(pane);
    }

    // Forward nose-top optical IRST / FLIR targeting turret ball!
    const irstMount = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.06, 0.08, 0.09, 6), 0x334155, 0.02, 56),
      pal.metalMat,
    );
    irstMount.position.set(0.09, 0.25, zFront + 0.16);
    g.add(irstMount);
    const irstBall = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.062, 1),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    irstBall.position.set(0.09, 0.31, zFront + 0.16);
    g.add(irstBall);
  } else if (version === 'two_seated_cockpit') {
    // Tandem Pilot + WSO Gunner + FULL 2-AXIS ANIMATED DORSAL REAR TURRET!
    for (const [pz, col] of [[midZ - 0.24, 0xf8fafc], [midZ + 0.22, 0x38bdf8]]) {
      const seat = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.18, 0.22, 0.10), 0x334155, 0.02, 57), pal.darkMat);
      seat.position.set(0, 0.26, pz + 0.10);
      g.add(seat);
      const helm = new THREE.Mesh(facetize(new THREE.IcosahedronGeometry(0.095, 0), col, 0.03, 58), pal.mat);
      helm.position.set(0, 0.33, pz);
      g.add(helm);
      const vis = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.06), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
      vis.position.set(0, 0.33, pz - 0.06);
      g.add(vis);
    }

    // Faired dorsal turret pedestal sitting right behind tandem canopy
    const ped = makeLoftedHull([
      { z: zBack - 0.08, rx: 0.22, ry: 0.12, yOff: 0.28 },
      { z: zBack + 0.34, rx: 0.26, ry: 0.15, yOff: 0.28 },
      { z: zBack + 0.54, rx: 0.16, ry: 0.09, yOff: 0.25 },
    ], 0x334155, pal.metalMat, 0.22, 59, 6);
    g.add(ped);

    // Articulated 2-Axis Rear Defensive Turret (yawPivot -> pitchPivot -> twin recoil barrels + muzzle flashes!)
    const turretBase = new THREE.Group();
    turretBase.position.set(0, 0.42, zBack + 0.22);

    const turretRing = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.17, 0.20, 0.07, 8), 0x1e293b, 0.02, 60),
      pal.metalMat,
    );
    turretBase.add(turretRing);

    const yawPivot = new THREE.Group();
    yawPivot.position.y = 0.05;
    turretBase.add(yawPivot);

    // Armored cupola cheek shields + side ammo drum + top optical targeter
    const cupola = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.12, 0.16, 0.14, 6), 0x475569, 0.03, 61),
      pal.metalMat,
    );
    cupola.position.y = 0.05;
    addSubtleTriEdges(cupola, 0.26, 0x09131e);
    yawPivot.add(cupola);

    const ammoDrum = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 7), 0xf59e0b, 0.02, 62),
      pal.mat,
    );
    ammoDrum.rotation.z = Math.PI / 2;
    ammoDrum.position.set(-0.15, 0.06, -0.02);
    yawPivot.add(ammoDrum);

    const sensorPod = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.08, 0.07, 0.11), 0x1e293b, 0.02, 63),
      pal.darkMat,
    );
    sensorPod.position.set(0.12, 0.12, 0.03);
    yawPivot.add(sensorPod);
    const sensorLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.02, 6),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    sensorLens.rotation.x = Math.PI / 2;
    sensorLens.position.set(0.12, 0.12, 0.09);
    yawPivot.add(sensorLens);

    const pitchPivot = new THREE.Group();
    pitchPivot.position.set(0, 0.09, 0.04);
    yawPivot.add(pitchPivot);

    const gunCradle = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.16, 0.09, 0.22), 0x334155, 0.02, 64),
      pal.metalMat,
    );
    pitchPivot.add(gunCradle);

    const barrelsGroup = new THREE.Group();
    pitchPivot.add(barrelsGroup);
    const rearFlashes = [];
    for (const bx of [-0.052, 0.052]) {
      const jacket = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.024, 0.028, 0.24, 6), 0x475569, 0.02, 65),
        pal.metalMat,
      );
      jacket.rotation.x = Math.PI / 2;
      jacket.position.set(bx, 0.01, 0.18);
      barrelsGroup.add(jacket);

      const barrel = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.014, 0.018, 0.56, 6), 0xe2e8f0, 0.02, 66),
        pal.metalMat,
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, 0.01, 0.36);
      barrelsGroup.add(barrel);

      const flash = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.38, 5),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 }),
      );
      flash.rotation.x = Math.PI / 2;
      flash.position.set(bx, 0.01, 0.80);
      flash.visible = false;
      barrelsGroup.add(flash);
      rearFlashes.push(flash);
    }

    g.add(turretBase);
    refs.rearTurret = { yawPivot, pitchPivot, barrelsGroup, flashes: rearFlashes, curYaw: 0, curPitch: 0.12 };
  } else {
    // Detailed base single-seat cockpit interior (ejection seat + helmet + HUD pane)
    const seat = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.20, 0.24, 0.12), 0x334155, 0.03, 67), pal.darkMat);
    seat.position.set(0, 0.26, midZ + 0.14);
    g.add(seat);
    const helm = new THREE.Mesh(facetize(new THREE.IcosahedronGeometry(0.10, 0), 0xf8fafc, 0.03, 68), pal.mat);
    helm.position.set(0, 0.34, midZ - 0.02);
    g.add(helm);
    const hud = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.11, 0.016),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.7 }),
    );
    hud.position.set(0, 0.32, midZ - 0.28);
    hud.rotation.x = -0.35;
    g.add(hud);
  }

  return g;
}

// =========================================================================
// 3. LUFTEINLASS (AIRVENT) — symmetric left/right at x = ±0.56, z = -0.26
// =========================================================================
function buildAirvents(version, pal, refs) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const x = s * ATTACH.AIRVENT_X;
    const z = ATTACH.AIRVENT_Z;

    if (version === 'big_airvent') {
      // Sculpted flared turbofan suction nacelles with spinning intake blades + glowing cyan vortex rings!
      const nac = makeLoftedHull([
        { z: z - 0.44, rx: 0.27, ry: 0.25, yOff: -0.02 },
        { z: z - 0.12, rx: 0.25, ry: 0.23, yOff: -0.02 },
        { z: z + 0.56, rx: 0.20, ry: 0.19, yOff: -0.02 },
      ], 0x2563eb, pal.mat, 0.22, 70 + s, 8);
      nac.position.x = x + s * 0.09;
      g.add(nac);

      // Dark recessed bellmouth interior
      const bore = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.21, 0.17, 0.20, 8), 0x060b14, 0.02, 72),
        pal.darkMat,
      );
      bore.rotation.x = Math.PI / 2;
      bore.position.set(x + s * 0.09, -0.02, z - 0.38);
      g.add(bore);

      // Animated spinning turbine fan blades inside the big intake!
      const fanGroup = new THREE.Group();
      fanGroup.position.set(x + s * 0.09, -0.02, z - 0.34);
      const hub = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 6), pal.metalMat);
      hub.rotation.x = -Math.PI / 2;
      fanGroup.add(hub);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.032, 0.015), pal.metalMat);
        blade.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.02);
        blade.rotation.z = a;
        blade.rotation.x = 0.45;
        fanGroup.add(blade);
      }
      g.add(fanGroup);
      refs.intakeFans.push(fanGroup);

      // Glowing cyan magnetic suction lip ring
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.024, 5, 10),
        new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
      );
      ring.position.set(x + s * 0.09, -0.02, z - 0.44);
      g.add(ring);
    } else if (version === 'dynamic_airvent') {
      // Variable-geometry supersonic caret intakes with animated movable inlet louvers & actuator rods!
      const body = makeLoftedHull([
        { z: z - 0.42, rx: 0.19, ry: 0.18, yOff: -0.02 },
        { z: z + 0.06, rx: 0.21, ry: 0.20, yOff: -0.02 },
        { z: z + 0.56, rx: 0.18, ry: 0.17, yOff: -0.02 },
      ], 0x1d4ed8, pal.mat, 0.22, 74 + s, 6);
      body.position.x = x + s * 0.03;
      g.add(body);

      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.12), pal.darkMat);
      duct.position.set(x + s * 0.03, -0.02, z - 0.39);
      g.add(duct);

      // Animated upper ramp louver (pivots with speed!)
      const flapPivot = new THREE.Group();
      flapPivot.position.set(x + s * 0.03, 0.14, z - 0.26);
      const flap = makeAirfoilSlab(
        [-0.16, 0.0], [0.16, 0.0],
        [0.14, -0.26], [-0.14, -0.26],
        0.025, -0.015, 0.012, -0.01,
        0x38bdf8, pal.metalMat, 0.22, 76 + s,
      );
      flapPivot.add(flap);
      flapPivot.rotation.x = 0.46;
      g.add(flapPivot);
      refs.dynamicFlaps.push(flapPivot);

      // Hydraulic side actuator rod + cyan telemetry accent
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 5), pal.metalMat);
      rod.rotation.x = Math.PI / 2 - 0.3;
      rod.position.set(x + s * 0.21, 0.06, z - 0.30);
      g.add(rod);
    } else if (version === 'armoured_airvent') {
      // Heavy sloped glacis armor intake housing with forged steel FOD protection grid & amber hazard trim!
      const body = makeLoftedHull([
        { z: z - 0.40, rx: 0.21, ry: 0.20, yOff: -0.02 },
        { z: z + 0.10, rx: 0.23, ry: 0.21, yOff: -0.02 },
        { z: z + 0.58, rx: 0.20, ry: 0.18, yOff: -0.02 },
      ], 0x475569, pal.metalMat, 0.26, 78 + s, 6);
      body.position.x = x + s * 0.04;
      g.add(body);

      // Recessed dark duct behind beveled steel frame
      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.27, 0.08), pal.darkMat);
      duct.position.set(x + s * 0.04, -0.02, z - 0.39);
      g.add(duct);

      // Dense steel grill bars (horizontal + vertical)
      for (let i = -2; i <= 2; i++) {
        const bar = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.32, 0.026, 0.055), 0x94a3b8, 0.02, 80 + i),
          pal.metalMat,
        );
        bar.position.set(x + s * 0.04, -0.02 + i * 0.056, z - 0.42);
        g.add(bar);
      }
      for (const gx of [-0.08, 0, 0.08]) {
        const vbar = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.28, 0.045), pal.metalMat);
        vbar.position.set(x + s * 0.04 + gx, -0.02, z - 0.415);
        g.add(vbar);
      }
      // Top armor overhang plate + amber hazard accent
      const hood = makeAirfoilSlab(
        [-0.18, z - 0.48], [0.18, z - 0.48],
        [0.16, z - 0.10], [-0.16, z - 0.10],
        0.21, 0.15, 0.20, 0.15, 0xf59e0b, pal.mat, 0.22, 84 + s,
      );
      hood.position.x = x + s * 0.04;
      g.add(hood);
    } else {
      // Sleek sculpted base supersonic caret intakes with angled top splitter cowl
      const body = makeLoftedHull([
        { z: z - 0.36, rx: 0.17, ry: 0.17, yOff: -0.02 },
        { z: z + 0.10, rx: 0.19, ry: 0.18, yOff: -0.02 },
        { z: z + 0.56, rx: 0.17, ry: 0.16, yOff: -0.02 },
      ], pal.body, pal.mat, 0.18, 86 + s, 6);
      body.position.x = x;
      g.add(body);

      const cowl = makeAirfoilSlab(
        [s * 0.36, z - 0.42], [s * 0.74, z - 0.32],
        [s * 0.74, z + 0.02], [s * 0.36, z + 0.02],
        0.18, 0.13, 0.15, 0.12, pal.spine, pal.mat, 0.18, 88 + s,
      );
      g.add(cowl);

      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.08), pal.darkMat);
      duct.position.set(x, -0.02, z - 0.35);
      g.add(duct);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.24, 0.10), pal.mat);
      trim.material = createFacetMaterial({ roughness: 0.3, metalness: 0.3 });
      facetize(trim.geometry, pal.trim, 0.02, 89);
      trim.position.set(x + s * 0.16, -0.02, z - 0.34);
      g.add(trim);
    }
  }
  return g;
}

// =========================================================================
// 4. HAUPTKÖRPER (BODY + TAPERED AIRFOIL WINGS) — spans z = -0.22 .. +1.34
// =========================================================================
function buildBody(version, pal, refs) {
  const g = new THREE.Group();
  const z0 = ATTACH.COCKPIT_END_Z; // -0.22
  const z1 = ATTACH.BODY_END_Z;    // +1.34
  const midZ = (z0 + z1) * 0.5;    // +0.56

  g.add(makeSeamRing(0.47, 0.24, z0, 0x818cf8, pal.metalMat));
  g.add(makeSeamRing(0.47, 0.24, z1, 0x38bdf8, pal.metalMat));

  // Sculpted multi-station octagonal main fuselage (NO plain box!)
  const fuseCol = version === 'bomber_body' ? 0x334155 : version === 'gunship' ? 0x3b4859 : pal.body;
  g.add(makeLoftedHull([
    { z: z0,        rx: 0.48, ry: 0.25, yOff: 0.02 },
    { z: midZ - 0.2, rx: 0.54, ry: 0.27, yOff: 0.02 },
    { z: midZ + 0.35, rx: 0.52, ry: 0.26, yOff: 0.02 },
    { z: z1,        rx: 0.48, ry: 0.24, yOff: 0.02 },
  ], fuseCol, pal.mat, 0.18, 90, 8));

  // Sculpted dorsal avionics spine fairing
  g.add(makeLoftedHull([
    { z: z0 - 0.04, rx: 0.20, ry: 0.12, yOff: 0.23 },
    { z: midZ,      rx: 0.28, ry: 0.15, yOff: 0.25 },
    { z: z1 + 0.04, rx: 0.24, ry: 0.12, yOff: 0.22 },
  ], pal.spine, pal.mat, 0.16, 91, 6));

  // True tapered airfoil swept delta wings + articulated ailerons + twin root autocannons
  for (const s of [-1, 1]) {
    // Main airfoil wing (thick at root, sleek razor-thin at wingtip!)
    g.add(makeAirfoilSlab(
      [s * 0.46, -0.14], [s * 2.80, 0.70],
      [s * 2.80, 1.18],  [s * 0.46, 1.24],
      0.075, -0.075, 0.026, -0.026,
      pal.wing, pal.mat, 0.2, 92 + s,
    ));

    // Leading-edge combat slat / accent trim
    g.add(makeAirfoilSlab(
      [s * 0.52, -0.11], [s * 2.72, 0.70],
      [s * 2.64, 0.82],  [s * 0.62, 0.09],
      0.082, 0.050, 0.032, 0.018,
      pal.trim, pal.mat, 0.12, 94 + s,
    ));

    // Articulated trailing-edge aileron/flap panel
    const flapPivot = new THREE.Group();
    flapPivot.position.set(s * 1.45, 0.0, 1.14);
    const flap = makeAirfoilSlab(
      [s * -0.78, -0.12], [s * 0.88, -0.06],
      [s * 0.88, 0.10],   [s * -0.78, 0.14],
      0.045, -0.04, 0.022, -0.02,
      pal.flap, pal.mat, 0.18, 96 + s,
    );
    flapPivot.add(flap);
    g.add(flapPivot);
    refs.ailerons.push({ pivot: flapPivot, side: s });

    // Wing-root fence strake for crisp military silhouette
    const fence = makeSweptFin(0.28, 1.12, 0.46, 1.14, 0.12, 0.016, 0.008, pal.spine, pal.mat, 0.18, 98 + s);
    fence.position.set(s * 1.38, 0.04, 0);
    g.add(fence);

    // 2 Base wing-root autocannons (always mounted on Level-0 jet!)
    const gunFairing = makeLoftedHull([
      { z: -0.26, rx: 0.055, ry: 0.055, yOff: -0.08 },
      { z: 0.22,  rx: 0.075, ry: 0.065, yOff: -0.08 },
    ], 0x334155, pal.metalMat, 0.18, 100 + s, 6);
    gunFairing.position.x = s * 0.74;
    g.add(gunFairing);

    const cannon = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.026, 0.036, 0.56, 6), 0xcbd5e1, 0.02, 102 + s),
      pal.metalMat,
    );
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(s * 0.74, -0.08, -0.46);
    g.add(cannon);

    const mf = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.54, 5),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }),
    );
    mf.rotation.x = -Math.PI / 2;
    mf.position.set(s * 0.74, -0.08, -0.96);
    mf.visible = false;
    g.add(mf);
    refs.muzzleFlashes.push(mf);
  }

  if (version === 'bomber_body') {
    // Conformal beveled ventral bomb bay with ANIMATED twin bay doors + visible bomb rack + skull crest!
    g.add(makeLoftedHull([
      { z: z0 - 0.04, rx: 0.34, ry: 0.12, yOff: -0.22 },
      { z: z0 + 0.22, rx: 0.44, ry: 0.19, yOff: -0.26 },
      { z: z1 - 0.22, rx: 0.44, ry: 0.19, yOff: -0.26 },
      { z: z1 + 0.04, rx: 0.32, ry: 0.11, yOff: -0.21 },
    ], 0x1e293b, pal.darkMat, 0.22, 105, 6));

    // Visible low-poly bomb rack tucked inside the ventral bay
    for (const bx of [-0.14, 0.14]) {
      for (const bz of [midZ - 0.26, midZ + 0.22]) {
        const bBody = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.065, 0.055, 0.40, 6), 0x475569, 0.02, 106),
          pal.metalMat,
        );
        bBody.rotation.x = Math.PI / 2;
        bBody.position.set(bx, -0.34, bz);
        g.add(bBody);
        const bTip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.12, 6), pal.mat);
        facetize(bTip.geometry, 0xf59e0b, 0.02, 107);
        bTip.rotation.x = -Math.PI / 2;
        bTip.position.set(bx, -0.34, bz - 0.24);
        g.add(bTip);
      }
    }

    // Animated twin beveled bomb-bay doors (swing open when bombing!)
    for (const s of [-1, 1]) {
      const doorPivot = new THREE.Group();
      doorPivot.position.set(s * 0.38, -0.36, midZ);
      const door = makeAirfoilSlab(
        [0, -0.54], [-s * 0.36, -0.50],
        [-s * 0.36, 0.50], [0, 0.54],
        0.025, -0.025, 0.015, -0.015,
        0xf59e0b, pal.mat, 0.24, 108 + s,
      );
      doorPivot.add(door);
      doorPivot.rotation.z = s * 0.22;
      g.add(doorPivot);
      refs.bomberDoors.push({ pivot: doorPivot, side: s });
    }

    // Thick deeply-seated faceted armored Skull Crest conforming to the dorsal spine (zero floating edges!)
    const skull = new THREE.Group();
    skull.position.set(0, 0.35, midZ + 0.04);
    const badgeBack = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.24, 0.30, 0.19, 6), 0x0f172a, 0.025, 110),
      pal.darkMat,
    );
    badgeBack.position.y = -0.02;
    addSubtleTriEdges(badgeBack, 0.28, 0x38bdf8);
    skull.add(badgeBack);
    const badgeRim = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.25, 0.25, 0.045, 6), 0x334155, 0.02, 110),
      pal.metalMat,
    );
    badgeRim.position.y = 0.06;
    skull.add(badgeRim);
    const cranium = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.165, 0.135, 0.09, 7), 0xf8fafc, 0.02, 111),
      pal.mat,
    );
    cranium.position.set(0, 0.095, -0.035);
    skull.add(cranium);
    const jaw = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.145, 0.075, 0.13), 0xf1f5f9, 0.02, 112), pal.mat);
    jaw.position.set(0, 0.088, 0.095);
    skull.add(jaw);
    for (const ex of [-0.058, 0.058]) {
      const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), pal.darkMat);
      eye.scale.set(1.05, 0.72, 1.05);
      eye.position.set(ex, 0.125, -0.025);
      skull.add(eye);
    }
    const noseHole = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.045, 4), pal.darkMat);
    noseHole.rotation.x = Math.PI / 2;
    noseHole.position.set(0, 0.12, 0.035);
    skull.add(noseHole);
    g.add(skull);
  } else if (version === 'energy_shield') {
    // High-detail dorsal hexagonal shield projector + 3 capacitor prongs + floating spinning energy core + glowing wing conduits!
    const emitterBase = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.22, 0.30, 0.14, 6), 0x1e293b, 0.03, 115),
      pal.metalMat,
    );
    emitterBase.position.set(0, 0.38, midZ);
    addSubtleTriEdges(emitterBase, 0.26, 0x38bdf8);
    g.add(emitterBase);

    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const prong = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.05, 0.24, 0.06), 0x64748b, 0.02, 116 + i),
        pal.metalMat,
      );
      prong.position.set(Math.cos(a) * 0.19, 0.50, midZ + Math.sin(a) * 0.19);
      prong.rotation.z = -Math.cos(a) * 0.35;
      prong.rotation.x = Math.sin(a) * 0.35;
      g.add(prong);
    }

    const coreMat = new THREE.MeshBasicMaterial({ color: 0x38f2ff });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), coreMat);
    core.position.set(0, 0.56, midZ);
    g.add(core);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.20, 0.016, 4, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 0.54, midZ);
    g.add(halo);

    // Translucent faceted hexagonal forcefield hull envelope (cyan -> amber -> crimson)
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.20,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shieldGeo = new THREE.IcosahedronGeometry(1.0, 1);
    shieldGeo.scale(2.96, 0.86, 2.78);
    const shieldShell = new THREE.Mesh(shieldGeo, shieldMat);
    shieldShell.position.set(0, 0.05, 0.25);
    addSubtleTriEdges(shieldShell, 0.32, 0x7dd3fc);
    g.add(shieldShell);
    refs.energyShield = { shell: shieldShell, mat: shieldMat, core, coreMat, halo };
  } else if (version === 'gunship') {
    // =========================================================================
    // FULL AC-130 SPECTRE GUNSHIP REWORK!
    // Sculpted beveled armored belly gondola + swept wing brace sponsons +
    // forward FLIR targeting turret + open illuminated gun bays +
    // 4 ARTICULATED ANIMATED SIDE GUNS (2× 105mm Howitzers + 2× 6-Barrel Rotary Gatlings)
    // + 4 detailed armored low-poly crew gunners with helmets, visors & arms!
    // =========================================================================

    // 1) Aerodynamic tapered forward nose fairing + rear ramp fairing of the belly gondola
    g.add(makeLoftedHull([
      { z: z0 - 0.34, rx: 0.24, ry: 0.12, yOff: -0.22 },
      { z: z0 - 0.02, rx: 0.54, ry: 0.26, yOff: -0.34 },
      { z: z0 + 0.10, rx: 0.62, ry: 0.28, yOff: -0.38 },
    ], 0x2c3a4b, pal.mat, 0.24, 120, 6));

    g.add(makeLoftedHull([
      { z: z1 - 0.12, rx: 0.62, ry: 0.28, yOff: -0.38 },
      { z: z1 + 0.12, rx: 0.48, ry: 0.22, yOff: -0.30 },
      { z: z1 + 0.38, rx: 0.22, ry: 0.10, yOff: -0.18 },
    ], 0x2c3a4b, pal.mat, 0.24, 121, 6));

    // Forward belly FLIR sensor targeting pod
    const flirBase = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.09, 0.11, 0.09, 6), 0x1e293b, 0.02, 122),
      pal.metalMat,
    );
    flirBase.position.set(0, -0.38, z0 - 0.14);
    g.add(flirBase);
    const flirBall = new THREE.Mesh(
      facetize(new THREE.IcosahedronGeometry(0.095, 1), 0x334155, 0.02, 123),
      pal.metalMat,
    );
    flirBall.position.set(0, -0.47, z0 - 0.14);
    g.add(flirBall);
    const flirEye = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.04, 6),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    flirEye.rotation.x = Math.PI / 2;
    flirEye.position.set(0, -0.47, z0 - 0.22);
    g.add(flirEye);

    // 2) Armored upper overhang deck & beveled armored lower floor deck (leaving wide open gun bays L/R!)
    g.add(makeAirfoilSlab(
      [-0.68, z0 - 0.02], [0.68, z0 - 0.02],
      [0.68, z1 - 0.06],  [-0.68, z1 - 0.06],
      -0.14, -0.24, -0.14, -0.24, 0x334155, pal.metalMat, 0.24, 124,
    ));
    g.add(makeAirfoilSlab(
      [-0.64, z0 + 0.04], [0.64, z0 + 0.04],
      [0.64, z1 - 0.10],  [-0.64, z1 - 0.10],
      -0.60, -0.71, -0.60, -0.71, 0x1e293b, pal.darkMat, 0.24, 125,
    ));

    // Central armored spine bulkhead inside the cargo bay + warm amber interior battle lighting strips!
    const spineWall = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.24, 0.42, 1.24), 0x1e293b, 0.03, 126),
      pal.darkMat,
    );
    spineWall.position.set(0, -0.42, midZ - 0.04);
    g.add(spineWall);

    const bayGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.035, 1.10),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
    );
    bayGlow.position.set(0, -0.25, midZ - 0.04);
    g.add(bayGlow);

    // Swept aerodynamic side sponsons / wing-brace struts + open-bay corner roll-cage armor frames
    for (const s of [-1, 1]) {
      const strut = makeAirfoilSlab(
        [s * 0.56, z0 + 0.12], [s * 1.18, z0 + 0.36],
        [s * 1.18, z1 - 0.22], [s * 0.56, z1 - 0.14],
        -0.06, -0.16, -0.02, -0.08, 0x475569, pal.metalMat, 0.22, 127 + s,
      );
      g.add(strut);

      // Slanted blast-frame pillars at front, center divider, and rear of open gun bay
      for (const pz of [z0 + 0.08, midZ - 0.04, z1 - 0.14]) {
        const post = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.075, 0.42, 0.085), 0x64748b, 0.02, 129),
          pal.metalMat,
        );
        post.position.set(s * 0.58, -0.42, pz);
        g.add(post);
      }

      // Low armored waist-high gunwale blast shield along the open bay floor
      const gunwale = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.06, 0.13, 1.22), 0x475569, 0.03, 130),
        pal.metalMat,
      );
      gunwale.position.set(s * 0.60, -0.56, midZ - 0.04);
      g.add(gunwale);

      // Yellow/black hazard edge strip along the gunwale
      const haz = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.03, 1.18),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      haz.position.set(s * 0.605, -0.50, midZ - 0.04);
      g.add(haz);

      // 3) TWO ARTICULATED ANIMATED SIDE GUNS PER SIDE:
      //    Front bay (z = midZ - 0.34): Heavy 105mm Howitzer with recoil cradle & slotted muzzle brake!
      //    Rear bay  (z = midZ + 0.28): 6-Barrel 25mm Rotary Gatling Gun with spinning barrel cluster!
      const gunSpecs = [
        { kind: 'howitzer', zPos: midZ - 0.34 },
        { kind: 'gatling',  zPos: midZ + 0.28 },
      ];

      for (const spec of gunSpecs) {
        const mountBase = new THREE.Group();
        mountBase.position.set(s * 0.56, -0.45, spec.zPos);
        g.add(mountBase);

        // Armored ball-mount pintle pedestal
        const pintle = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.07, 0.095, 0.16, 6), 0x334155, 0.02, 131),
          pal.metalMat,
        );
        pintle.position.y = -0.08;
        mountBase.add(pintle);

        const yawPivot = new THREE.Group();
        mountBase.add(yawPivot);

        const pitchPivot = new THREE.Group();
        // Default outward + downward pointing orientation
        pitchPivot.rotation.z = -s * 0.58;
        yawPivot.add(pitchPivot);

        // Armored gun shield plate
        const shield = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.04, 0.20, 0.22), 0x475569, 0.02, 132),
          pal.metalMat,
        );
        shield.position.set(s * 0.08, 0.03, 0);
        pitchPivot.add(shield);

        const recoilGroup = new THREE.Group();
        pitchPivot.add(recoilGroup);

        let rotor = null;
        let flash = null;
        if (spec.kind === 'howitzer') {
          // Heavy 105mm Howitzer breech + hydraulic recoil recuperator + tapered cannon barrel + muzzle brake!
          const breech = new THREE.Mesh(
            facetize(new THREE.BoxGeometry(0.24, 0.12, 0.12), 0x334155, 0.02, 133),
            pal.metalMat,
          );
          breech.position.x = s * 0.04;
          recoilGroup.add(breech);

          const recup = new THREE.Mesh(
            facetize(new THREE.CylinderGeometry(0.032, 0.036, 0.38, 6), 0x64748b, 0.02, 134),
            pal.metalMat,
          );
          recup.rotation.z = Math.PI / 2;
          recup.position.set(s * 0.24, -0.05, 0);
          recoilGroup.add(recup);

          const barrel = new THREE.Mesh(
            facetize(new THREE.CylinderGeometry(0.038, 0.056, 0.72, 7), 0xcbd5e1, 0.02, 135),
            pal.metalMat,
          );
          barrel.rotation.z = -s * Math.PI / 2;
          barrel.position.set(s * 0.42, 0.01, 0);
          recoilGroup.add(barrel);

          const brake = new THREE.Mesh(
            facetize(new THREE.BoxGeometry(0.11, 0.095, 0.095), 0x1e293b, 0.02, 136),
            pal.darkMat,
          );
          brake.position.set(s * 0.78, 0.01, 0);
          recoilGroup.add(brake);

          flash = new THREE.Mesh(
            new THREE.ConeGeometry(0.16, 0.56, 6),
            new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.92 }),
          );
          flash.rotation.z = -s * Math.PI / 2;
          flash.position.set(s * 1.12, 0.01, 0);
          flash.visible = false;
          recoilGroup.add(flash);
        } else {
          // 6-Barrel 25mm Rotary Gatling Gun + ammo drum + spinning cluster!
          const housing = new THREE.Mesh(
            facetize(new THREE.CylinderGeometry(0.072, 0.078, 0.28, 7), 0x334155, 0.02, 137),
            pal.metalMat,
          );
          housing.rotation.z = Math.PI / 2;
          housing.position.x = s * 0.10;
          recoilGroup.add(housing);

          const ammoBox = new THREE.Mesh(
            facetize(new THREE.BoxGeometry(0.14, 0.11, 0.14), 0xf59e0b, 0.02, 138),
            pal.mat,
          );
          ammoBox.position.set(s * 0.04, -0.09, 0.07);
          recoilGroup.add(ammoBox);

          // Rotate Z-aligned cluster to point outward along +s*X
          const clusterWrap = new THREE.Group();
          clusterWrap.position.set(s * 0.22, 0, 0);
          clusterWrap.rotation.y = -s * Math.PI / 2;
          rotor = makeRotaryGatlingCluster(6, 0.54, 0.044, pal, 140);
          clusterWrap.add(rotor);
          recoilGroup.add(clusterWrap);
          refs.gatlingRotors.push(rotor);

          flash = new THREE.Mesh(
            new THREE.ConeGeometry(0.11, 0.44, 5),
            new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 }),
          );
          flash.rotation.z = -s * Math.PI / 2;
          flash.position.set(s * 0.94, 0, 0);
          flash.visible = false;
          recoilGroup.add(flash);
        }

        refs.gunshipTurrets.push({
          side: s,
          kind: spec.kind,
          yawPivot,
          pitchPivot,
          recoilGroup,
          rotor,
          flash,
          curYaw: 0,
          curPitch: -s * 0.58,
        });

        // 4) Detailed Armored Crew Gunner behind each gun (helmet + cyan visor + tactical vest + gripping arms!)
        const gunner = new THREE.Group();
        gunner.position.set(s * 0.30, -0.58, spec.zPos);
        const legs = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.10, 0.12, 0.12), 0x1e293b, 0.02, 146), pal.darkMat);
        legs.position.y = 0.06;
        gunner.add(legs);
        const vest = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.12, 0.15, 0.14), 0x475569, 0.02, 147), pal.mat);
        vest.position.y = 0.19;
        gunner.add(vest);
        const gHead = new THREE.Mesh(facetize(new THREE.IcosahedronGeometry(0.062, 0), 0xe2e8f0, 0.02, 148), pal.mat);
        gHead.position.y = 0.31;
        gunner.add(gHead);
        const gVisor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.032, 0.08), new THREE.MeshBasicMaterial({ color: 0x38f2ff }));
        gVisor.position.set(s * 0.045, 0.315, 0);
        gunner.add(gVisor);
        // Two arms reaching out to grip the gun handles
        for (const az of [-0.065, 0.065]) {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.042), pal.darkMat);
          arm.position.set(s * 0.11, 0.21, az);
          arm.rotation.z = -s * 0.28;
          gunner.add(arm);
        }
        g.add(gunner);
      }
    }
  }

  return g;
}

// =========================================================================
// 5. HECK + TRIEBWERKE (TAIL & THRUSTERS) — spans z = +1.34 .. +2.38
// =========================================================================
function buildThruster(version, pal, refs) {
  const g = new THREE.Group();
  const z0 = ATTACH.BODY_END_Z; // +1.34
  const z1 = ATTACH.TAIL_END_Z; // +2.38

  const tailCol = version === 'stealth_thruster'
    ? 0x0f172a
    : version === 'starship_thruster'
      ? 0xf1f5f9
      : pal.body;

  // Sculpted tapered twin-engine tail cone (NO plain box!)
  g.add(makeLoftedHull([
    { z: z0,        rx: 0.48, ry: 0.24, yOff: 0.02 },
    { z: z0 + 0.48, rx: 0.49, ry: 0.23, yOff: 0.015 },
    { z: z1 - 0.18, rx: 0.46, ry: 0.20, yOff: 0.005 },
  ], tailCol, pal.mat, 0.18, 150, 8));

  // Central tailboom stinger (flare/chaff dispenser) between twin engines
  g.add(makeLoftedHull([
    { z: z0 + 0.50, rx: 0.10, ry: 0.10, yOff: 0.02 },
    { z: z1 + 0.18, rx: 0.055, ry: 0.055, yOff: 0.00 },
    { z: z1 + 0.34, rx: 0.015, ry: 0.015, yOff: 0.00 },
  ], version === 'stealth_thruster' ? 0x1e293b : pal.spine, pal.metalMat, 0.2, 151, 6));

  for (const s of [-1, 1]) {
    const nx = s * ATTACH.NOZZLE_X;
    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(nx, -0.01, z1 - 0.18);

    if (version === 'vektoring_thruster') {
      // Heavy F-22/Su-57 3D thrust-vectoring gimbal nozzles with hydraulic actuators & 6 articulated petals!
      const mountCollar = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.215, 0.22, 0.12, 8), 0x334155, 0.03, 152),
        pal.metalMat,
      );
      mountCollar.rotation.x = Math.PI / 2;
      mountCollar.position.z = -0.02;
      nozzleGroup.add(mountCollar);

      // Articulated gimballed exhaust assembly (swivels dynamically!)
      const gimbalPivot = new THREE.Group();
      gimbalPivot.position.z = 0.05;
      nozzleGroup.add(gimbalPivot);

      const coreTube = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.185, 0.145, 0.38, 8), 0x475569, 0.03, 153),
        pal.metalMat,
      );
      coreTube.rotation.x = Math.PI / 2;
      coreTube.position.z = 0.18;
      addSubtleTriEdges(coreTube, 0.28, 0x38bdf8);
      gimbalPivot.add(coreTube);

      // 6 serrated overlapping vectoring exhaust petals + 4 hydraulic push-rods
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pGrp = new THREE.Group();
        pGrp.rotation.z = a;
        const petal = makeAirfoilSlab(
          [-0.065, 0.04], [0.065, 0.04],
          [0.045, 0.42],  [-0.045, 0.42],
          0.20, 0.17, 0.16, 0.14, 0x94a3b8, pal.metalMat, 0.26, 154 + i,
        );
        pGrp.add(petal);
        gimbalPivot.add(pGrp);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 5), pal.metalMat);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(Math.cos(a) * 0.205, Math.sin(a) * 0.205, 0.08);
        gimbalPivot.add(rod);
      }

      const glowRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.145, 0.020, 5, 8),
        new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
      );
      glowRing.position.z = 0.38;
      gimbalPivot.add(glowRing);

      refs.vectoringNozzles.push(gimbalPivot);
    } else if (version === 'stealth_thruster') {
      // Extra-long F-22/YF-23 matte-obsidian sawtooth stealth exhaust shrouds with flattened 2D heat ducts!
      const trough = makeLoftedHull([
        { z: -0.05, rx: 0.22, ry: 0.18, yOff: 0.0 },
        { z: 0.45,  rx: 0.23, ry: 0.15, yOff: 0.0 },
        { z: 0.96,  rx: 0.19, ry: 0.10, yOff: 0.0 },
      ], 0x0b111c, pal.matteMat, 0.28, 162, 6);
      nozzleGroup.add(trough);

      // Serrated stealth sawtooth upper & lower chevron shields
      for (const vy of [-1, 1]) {
        const chevron = makeAirfoilSlab(
          [-0.17, 0.72], [0.17, 0.72],
          [0.0, 1.12],   [0.0, 1.12],
          vy * 0.11, vy * 0.085, vy * 0.09, vy * 0.07,
          0x1e293b, pal.darkMat, 0.3, 164 + vy,
        );
        nozzleGroup.add(chevron);
      }
      // Dark cooled internal heat baffle
      const slit = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.08, 0.08),
        new THREE.MeshBasicMaterial({ color: 0x1e293b }),
      );
      slit.position.z = 0.96;
      nozzleGroup.add(slit);
    } else if (version === 'starship_thruster') {
      // Aerospace Raptor-style orbital rocket bells with cryogenic manifolds, gold foil & glowing throats!
      // White ceramic heat-shield shroud collar
      const shroud = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.22, 0.23, 0.22, 8), 0xf8fafc, 0.02, 168),
        pal.mat,
      );
      shroud.rotation.x = Math.PI / 2;
      shroud.position.z = 0.04;
      addSubtleTriEdges(shroud, 0.22, 0x09131e);
      nozzleGroup.add(shroud);

      // Gold-foil turbopump manifold band
      const goldBand = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 8), 0xf59e0b, 0.03, 169),
        pal.metalMat,
      );
      goldBand.rotation.x = Math.PI / 2;
      goldBand.position.z = 0.18;
      nozzleGroup.add(goldBand);

      // Ribbed flared regenerative rocket bell
      const bell = makeLoftedHull([
        { z: 0.16, rx: 0.13, ry: 0.13, yOff: 0.0 },
        { z: 0.36, rx: 0.22, ry: 0.22, yOff: 0.0 },
        { z: 0.66, rx: 0.29, ry: 0.29, yOff: 0.0 },
      ], 0x334155, pal.metalMat, 0.28, 170, 10);
      nozzleGroup.add(bell);

      // Cooling ribs around the rocket bell
      for (const rz of [0.34, 0.50, 0.64]) {
        const rRad = rz < 0.4 ? 0.22 : rz < 0.55 ? 0.26 : 0.295;
        const rib = new THREE.Mesh(new THREE.TorusGeometry(rRad, 0.014, 4, 10), pal.metalMat);
        rib.position.z = rz;
        nozzleGroup.add(rib);
      }

      // Glowing white-gold combustion throat
      const throat = new THREE.Mesh(
        new THREE.CircleGeometry(0.24, 10),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide }),
      );
      throat.position.z = 0.665;
      nozzleGroup.add(throat);
    } else {
      // Detailed base serrated twin fighter nozzles with dark inner turbine cone
      const baseNoz = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.20, 0.155, 0.36, 8), 0x475569, 0.03, 174),
        pal.metalMat,
      );
      baseNoz.rotation.x = Math.PI / 2;
      baseNoz.position.z = 0.14;
      addSubtleTriEdges(baseNoz, 0.24, 0x09131e);
      nozzleGroup.add(baseNoz);

      const innerRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.018, 4, 8),
        pal.darkMat,
      );
      innerRim.position.z = 0.31;
      nozzleGroup.add(innerRim);

      const core = new THREE.Mesh(
        new THREE.CircleGeometry(0.12, 8),
        new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide }),
      );
      core.position.z = 0.30;
      nozzleGroup.add(core);
    }
    g.add(nozzleGroup);
  }
  return g;
}

// =========================================================================
// 6. NACHBRENNER (AFTERBURNERS + MACH SHOCK DIAMONDS / RIFT / CHRONO RINGS)
// =========================================================================
function buildBooster(version, refs) {
  const g = new THREE.Group();
  const isPlasma = version === 'plasma_booster';
  const isWarp = version === 'warp_booster';
  const isTime = version === 'time_booster';

  const outerCol = isPlasma ? 0x38bdf8 : isWarp ? 0xa855f7 : isTime ? 0x22c55e : 0xf97316;
  const innerCol = isPlasma ? 0xe0f2fe : isWarp ? 0xf5d0fe : isTime ? 0xdcfce7 : 0xfef08a;

  for (const s of [-1, 1]) {
    const fg = new THREE.Group();
    fg.position.set(s * ATTACH.NOZZLE_X, -0.01, ATTACH.TAIL_END_Z + 0.16);

    const outer = new THREE.Mesh(
      new THREE.ConeGeometry(0.165, 1.45, 7),
      new THREE.MeshBasicMaterial({ color: outerCol, transparent: true, opacity: 0.72 }),
    );
    outer.rotation.x = Math.PI / 2;
    outer.position.z = 0.72;
    fg.add(outer);

    const inner = new THREE.Mesh(
      new THREE.ConeGeometry(0.095, 0.92, 6),
      new THREE.MeshBasicMaterial({ color: innerCol, transparent: true, opacity: 0.94 }),
    );
    inner.rotation.x = Math.PI / 2;
    inner.position.z = 0.44;
    fg.add(inner);

    // 3 Mach shock diamonds inside the afterburner plume
    for (let d = 0; d < 3; d++) {
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.065 - d * 0.012, 0),
        new THREE.MeshBasicMaterial({ color: innerCol, transparent: true, opacity: 0.85 }),
      );
      diamond.scale.set(1.0, 1.0, 1.8);
      diamond.position.z = 0.28 + d * 0.30;
      fg.add(diamond);
      refs.machDisks.push(diamond);
    }

    // Special energy rings for Warp-Booster (violet rift rings) & Time-Booster (emerald chrono rings)
    if (isWarp || isTime) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.018, 4, 8),
        new THREE.MeshBasicMaterial({ color: outerCol, transparent: true, opacity: 0.85 }),
      );
      ring.position.z = 0.34;
      fg.add(ring);
      refs.boosterRings.push(ring);
    }

    g.add(fg);
    refs.afterburners.push(fg);
  }
  return g;
}

// =========================================================================
// 7. HÖHENRUDER (PITCH RUDDERS / ARTICULATED HORIZONTAL STABILATORS)
//    Zero plain boxes! Tapered airfoils, real slotted multi-elements, beveled armor!
// =========================================================================
function buildPitchRudder(version, pal, refs) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * ATTACH.PITCH_X, ATTACH.PITCH_Y, ATTACH.PITCH_Z);

    // Sleek actuator hub collar where stabilator meets tail fuselage
    const hub = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.065, 0.075, 0.14, 6), 0x334155, 0.02, 180),
      pal.metalMat,
    );
    hub.rotation.z = Math.PI / 2;
    pivot.add(hub);

    if (version === 'fast_pitchrudder') {
      // Compact razor-clipped high-speed delta stabilators with cyan leading strips & tip strakes
      pivot.add(makeAirfoilSlab(
        [0, -0.22], [s * 0.78, 0.18],
        [s * 0.72, 0.40], [0, 0.26],
        0.032, -0.032, 0.010, -0.010,
        0x1d5fa3, pal.mat, 0.22, 181 + s,
      ));
      pivot.add(makeAirfoilSlab(
        [s * 0.04, -0.21], [s * 0.76, 0.18],
        [s * 0.68, 0.24], [s * 0.10, -0.10],
        0.036, 0.022, 0.014, 0.008,
        0x38bdf8, pal.mat, 0.14, 183 + s,
      ));
      // Sleek upturned vortex winglet tip
      const tiplet = makeSweptFin(0.16, 0.40, 0.24, 0.42, 0.12, 0.010, 0.004, 0x38bdf8, pal.mat, 0.2, 185 + s);
      tiplet.position.set(s * 0.75, 0.0, 0.0);
      tiplet.rotation.z = -s * 0.35;
      pivot.add(tiplet);
    } else if (version === 'efficient_pitchrudder') {
      // REAL multi-element slotted stabilators with genuine open airflow gaps + endplate winglets!
      // Front main plane
      pivot.add(makeAirfoilSlab(
        [0, -0.32], [s * 1.04, 0.08],
        [s * 1.02, 0.22], [0, -0.02],
        0.034, -0.032, 0.012, -0.012,
        pal.wing, pal.mat, 0.22, 187 + s,
      ));
      // Separated slotted trailing vane (real visible open slot gap between z = -0.02..+0.07!)
      pivot.add(makeAirfoilSlab(
        [s * 0.04, 0.08], [s * 1.00, 0.31],
        [s * 0.96, 0.48], [s * 0.04, 0.36],
        0.026, -0.024, 0.010, -0.010,
        0x38bdf8, pal.mat, 0.22, 189 + s,
      ));
      // 3 aerodynamic chordwise rib bridges + outer endplate linking the slotted elements
      for (const frac of [0.22, 0.58, 0.95]) {
        const bx = s * (frac * 1.02);
        const bz = -0.04 + frac * 0.28;
        const rib = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.036, 0.055, 0.32), 0x334155, 0.02, 191),
          pal.metalMat,
        );
        rib.position.set(bx, 0, bz);
        pivot.add(rib);
      }
    } else if (version === 'armoured_pitchrudder') {
      // Heavy broad swept stabilators clad in beveled overlapping titanium armor plates + steel leading bar!
      pivot.add(makeAirfoilSlab(
        [0, -0.36], [s * 1.24, 0.14],
        [s * 1.18, 0.54], [0, 0.44],
        0.048, -0.048, 0.022, -0.022,
        0x475569, pal.metalMat, 0.26, 193 + s,
      ));
      // Reinforced forged-steel leading edge guard
      pivot.add(makeAirfoilSlab(
        [0, -0.39], [s * 1.26, 0.12],
        [s * 1.18, 0.20], [0, -0.24],
        0.056, -0.054, 0.028, -0.026,
        0x94a3b8, pal.metalMat, 0.24, 195 + s,
      ));
      // Layered beveled hexagonal armor shingles with rivets
      for (const [ax, az, sc] of [[0.42, 0.08, 1.0], [0.84, 0.26, 0.78]]) {
        const shingle = makeArmorPlate(0.38 * sc, 0.038, 0.32 * sc, 0x64748b, pal.metalMat, pal.metalMat, 197 + s);
        shingle.position.set(s * ax, 0.045, az);
        shingle.rotation.y = -s * 0.35;
        pivot.add(shingle);
      }
    } else {
      // Sleek base tapered airfoil stabilators with dark trailing trim tab
      pivot.add(makeAirfoilSlab(
        [0, -0.28], [s * 0.96, 0.16],
        [s * 0.92, 0.46], [0, 0.36],
        0.032, -0.032, 0.011, -0.011,
        pal.wing, pal.mat, 0.2, 199 + s,
      ));
      pivot.add(makeAirfoilSlab(
        [s * 0.08, 0.20], [s * 0.86, 0.34],
        [s * 0.84, 0.45], [s * 0.08, 0.35],
        0.034, -0.030, 0.013, -0.011,
        pal.flap, pal.mat, 0.16, 201 + s,
      ));
    }

    g.add(pivot);
    refs.pitchSurfaces.push(pivot);
  }
  return g;
}

// =========================================================================
// 8. SEITENRUDER (YAW RUDDERS / TWIN CANTED SWEPT VERTICAL TAIL FINS)
//    Zero plain squares/rectangles! True swept fighter trapezoids + real slots + armor!
// =========================================================================
function buildYawRudder(version, pal, refs) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const finGroup = new THREE.Group();
    finGroup.position.set(s * ATTACH.YAW_X, ATTACH.YAW_Y, ATTACH.YAW_Z);
    finGroup.rotation.z = -s * 0.30; // aggressive outward F-22/F-18 cant!

    // Sculpted dorsal root fillet fairing blending fin into rear fuselage
    const fillet = makeLoftedHull([
      { z: -0.52, rx: 0.055, ry: 0.05, yOff: 0.02 },
      { z: 0.02,  rx: 0.085, ry: 0.075, yOff: 0.03 },
      { z: 0.56,  rx: 0.055, ry: 0.05, yOff: 0.02 },
    ], pal.frame, pal.darkMat, 0.18, 204 + s, 6);
    finGroup.add(fillet);

    // Animated rudder flap sub-pivot at trailing edge
    const rudderPivot = new THREE.Group();

    if (version === 'fast_yawrudder') {
      // Sleek low-profile aggressively swept supersonic interceptor fins with cyan speed chevrons!
      const mainFin = makeSweptFin(-0.40, 0.26, 0.16, 0.52, 0.68, 0.038, 0.012, 0x1d5fa3, pal.mat, 0.24, 206 + s);
      finGroup.add(mainFin);

      // Swept cyan leading-edge speed blade
      const lead = makeSweptFin(-0.44, -0.24, 0.12, 0.26, 0.69, 0.042, 0.015, 0x38bdf8, pal.mat, 0.16, 208 + s);
      finGroup.add(lead);

      // Articulated rudder trailing tab
      rudderPivot.position.set(0, 0.04, 0.28);
      const rud = makeSweptFin(-0.02, 0.18, 0.18, 0.34, 0.58, 0.026, 0.010, 0x38bdf8, pal.mat, 0.2, 210 + s);
      rudderPivot.add(rud);
      finGroup.add(rudderPivot);
    } else if (version === 'efficient_yawrudder') {
      // Swept vertical stabilizer with REAL cut-through open airflow slot between front vane & rear rudder!
      // Front swept leading airfoil
      const frontFin = makeSweptFin(-0.48, 0.02, 0.04, 0.32, 0.92, 0.042, 0.014, pal.spine, pal.mat, 0.24, 212 + s);
      finGroup.add(frontFin);

      // Rear slotted airfoil (REAL visible open air slot between z = 0.02..0.11!)
      rudderPivot.position.set(0, 0, 0.14);
      const rearFin = makeSweptFin(0.0, 0.36, 0.28, 0.54, 0.88, 0.032, 0.012, 0x38bdf8, pal.mat, 0.24, 214 + s);
      rudderPivot.add(rearFin);
      finGroup.add(rudderPivot);

      // Horizontal aerodynamic bridge fences + tip RWR cap spanning the real airflow slot
      for (const fy of [0.34, 0.66, 0.90]) {
        const zMid = -0.02 + fy * 0.44;
        const fence = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.11, 0.026, 0.34), 0x334155, 0.02, 216),
          pal.metalMat,
        );
        fence.position.set(0, fy, zMid);
        finGroup.add(fence);
      }
    } else if (version === 'armoured_yawrudder') {
      // Tall, broad heavy-interceptor swept fins clad in beveled overlapping titanium armor plates + RWR dome!
      const mainFin = makeSweptFin(-0.56, 0.48, 0.02, 0.64, 1.12, 0.056, 0.022, 0x475569, pal.metalMat, 0.28, 218 + s);
      finGroup.add(mainFin);

      // Heavy forged steel leading-edge spine bar
      const spineBar = makeSweptFin(-0.62, -0.34, -0.04, 0.18, 1.13, 0.064, 0.028, 0x94a3b8, pal.metalMat, 0.24, 220 + s);
      finGroup.add(spineBar);

      // Overlapping beveled armor shingles bolted to both sides of the fin
      for (const sideFace of [-1, 1]) {
        for (const [ay, az, sc] of [[0.34, 0.04, 1.0], [0.72, 0.24, 0.75]]) {
          const plate = makeArmorPlate(0.38 * sc, 0.032, 0.36 * sc, 0x64748b, pal.metalMat, pal.metalMat, 222 + s);
          plate.rotation.z = Math.PI / 2;
          plate.position.set(sideFace * 0.048, ay, az);
          finGroup.add(plate);
        }
      }

      // Top RWR sensor fairing pod
      const rwr = makeLoftedHull([
        { z: -0.04, rx: 0.042, ry: 0.042, yOff: 1.12 },
        { z: 0.68,  rx: 0.048, ry: 0.048, yOff: 1.12 },
      ], 0x1e293b, pal.darkMat, 0.22, 226 + s, 6);
      finGroup.add(rwr);

      rudderPivot.position.set(0, 0.06, 0.44);
      const rud = makeSweptFin(-0.02, 0.16, 0.12, 0.26, 0.92, 0.035, 0.016, 0xf59e0b, pal.metalMat, 0.22, 228 + s);
      rudderPivot.add(rud);
      finGroup.add(rudderPivot);
    } else {
      // Sleek swept base fighter vertical stabilizers with clipped RWR tip & articulated rudder panel
      const mainFin = makeSweptFin(-0.46, 0.34, 0.12, 0.56, 0.90, 0.042, 0.014, pal.spine, pal.mat, 0.22, 230 + s);
      finGroup.add(mainFin);

      // Tip RWR sensor cap + trim stripe
      const tipCap = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.052, 0.06, 0.44), pal.trim, 0.02, 232 + s),
        pal.mat,
      );
      tipCap.position.set(0, 0.89, 0.34);
      finGroup.add(tipCap);

      rudderPivot.position.set(0, 0.04, 0.34);
      const rud = makeSweptFin(-0.02, 0.18, 0.16, 0.30, 0.76, 0.028, 0.010, pal.flap, pal.mat, 0.18, 234 + s);
      rudderPivot.add(rud);
      finGroup.add(rudderPivot);
    }

    g.add(finGroup);
    refs.yawSurfaces.push(rudderPivot);
  }
  return g;
}

// =========================================================================
// 9. BEWAFFNUNG (6 UNDER-WING ORDNANCE PYLONS — GATLING / HOMING / ANT)
// =========================================================================
function buildWeapons(version, pal, refs) {
  const g = new THREE.Group();

  // Sculpted trapezoidal swept ordnance pylons with sway braces under both wings!
  for (const s of [-1, 1]) {
    for (const p of ATTACH.PYLONS) {
      const pylon = makeSweptFin(-0.28, 0.26, -0.18, 0.22, 0.16, 0.032, 0.022, 0x334155, pal.metalMat, 0.2, 240);
      pylon.rotation.x = Math.PI; // hang downward from wing
      pylon.position.set(s * p.x, p.y + 0.12, p.z);
      g.add(pylon);
    }
  }

  if (version === 'gattling_reinforcement') {
    // 6 Under-wing aerodynamic GAU-8 / Vulcan 6-barrel ROTARY Gatling Gunpods (physically spin when firing!)
    for (const s of [-1, 1]) {
      for (const p of ATTACH.PYLONS) {
        const pod = new THREE.Group();
        pod.position.set(s * p.x, p.y - 0.09, p.z);

        // Sculpted aerodynamic gunpod fuselage + ammo drum belly
        pod.add(makeLoftedHull([
          { z: -0.32, rx: 0.095, ry: 0.095, yOff: 0 },
          { z: 0.02,  rx: 0.125, ry: 0.115, yOff: -0.01 },
          { z: 0.42,  rx: 0.075, ry: 0.075, yOff: 0 },
          { z: 0.56,  rx: 0.02,  ry: 0.02,  yOff: 0 },
        ], 0x334155, pal.metalMat, 0.24, 242, 8));

        // Amber ammo feed stripe
        const stripe = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.128, 0.128, 0.09, 8), 0xf59e0b, 0.02, 243),
          pal.mat,
        );
        stripe.rotation.x = Math.PI / 2;
        stripe.position.z = -0.02;
        pod.add(stripe);

        // 6-Barrel spinning rotary cluster protruding forward!
        const rotor = makeRotaryGatlingCluster(6, 0.56, 0.052, pal, 244);
        rotor.position.z = -0.28;
        pod.add(rotor);
        refs.gatlingRotors.push(rotor);

        // Muzzle flash cone
        const mf = new THREE.Mesh(
          new THREE.ConeGeometry(0.12, 0.46, 5),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.90 }),
        );
        mf.rotation.x = -Math.PI / 2;
        mf.position.set(0, 0, -1.04);
        mf.visible = false;
        pod.add(mf);
        refs.muzzleFlashes.push(mf);

        g.add(pod);
      }
    }
  } else if (version === 'homing_missiles') {
    // Sleek AIM-9X / AMRAAM air-to-air homing missiles on inner & mid wing pylons
    for (const s of [-1, 1]) {
      for (const idx of [0, 1]) {
        const p = ATTACH.PYLONS[idx];
        const m = new THREE.Group();
        m.position.set(s * p.x, p.y - 0.09, p.z - 0.06);

        const body = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.058, 0.058, 1.18, 7), 0xf8fafc, 0.025, 250),
          pal.mat,
        );
        body.rotation.x = Math.PI / 2;
        addSubtleTriEdges(body, 0.18, 0x09131e);
        m.add(body);

        // Yellow high-explosive warhead band + dark seeker glass tip
        const band = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.061, 0.061, 0.09, 7), 0xfacc15, 0.02, 251),
          pal.mat,
        );
        band.rotation.x = Math.PI / 2;
        band.position.z = -0.34;
        m.add(band);

        const nose = new THREE.Mesh(
          facetize(new THREE.ConeGeometry(0.058, 0.22, 7), 0xef4444, 0.025, 252),
          pal.mat,
        );
        nose.rotation.x = -Math.PI / 2;
        nose.position.z = -0.70;
        m.add(nose);

        const seeker = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 6, 4),
          new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
        );
        seeker.position.z = -0.78;
        m.add(seeker);

        // Cruciform forward canards + swept rear tail fins
        for (let i = 0; i < 4; i++) {
          const fGrp = new THREE.Group();
          fGrp.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
          const canard = makeSweptFin(-0.46, -0.30, -0.36, -0.30, 0.12, 0.008, 0.004, 0x334155, pal.metalMat, 0.16, 253);
          canard.position.y = 0.04;
          fGrp.add(canard);
          const tailFin = makeSweptFin(0.28, 0.56, 0.44, 0.56, 0.16, 0.010, 0.004, 0x1e293b, pal.darkMat, 0.18, 254);
          tailFin.position.y = 0.04;
          fGrp.add(tailFin);
          m.add(fGrp);
        }

        g.add(m);
      }
    }
  } else if (version === 'ant_missiles') {
    // Sculpted hexagonal LAU-61 / Hydra multi-tube Rocket Pods packed with 7 micro-rockets per pod (42 visible tips!)
    for (const s of [-1, 1]) {
      for (const p of ATTACH.PYLONS) {
        const pod = new THREE.Group();
        pod.position.set(s * p.x, p.y - 0.10, p.z);

        // Beveled hexagonal armored launcher pod
        pod.add(makeLoftedHull([
          { z: -0.38, rx: 0.145, ry: 0.135, yOff: 0 },
          { z: -0.26, rx: 0.165, ry: 0.155, yOff: 0 },
          { z: 0.28,  rx: 0.165, ry: 0.155, yOff: 0 },
          { z: 0.42,  rx: 0.125, ry: 0.120, yOff: 0 },
        ], 0x334155, pal.metalMat, 0.26, 260, 6));

        // Dark recessed honeycomb face
        const face = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 6), 0x070c14, 0.02, 261),
          pal.darkMat,
        );
        face.rotation.x = Math.PI / 2;
        face.position.z = -0.37;
        pod.add(face);

        // 7 visible orange/red micro-rocket warheads in a 1+6 honeycomb ring!
        const tubePts = [[0, 0]];
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          tubePts.push([Math.cos(a) * 0.072, Math.sin(a) * 0.072]);
        }
        for (const [rx, ry] of tubePts) {
          const tip = new THREE.Mesh(
            new THREE.ConeGeometry(0.024, 0.10, 5),
            new THREE.MeshBasicMaterial({ color: 0xf97316 }),
          );
          tip.rotation.x = -Math.PI / 2;
          tip.position.set(rx, ry, -0.41);
          pod.add(tip);
        }

        // Rear blast exhaust ring
        const rear = new THREE.Mesh(
          new THREE.TorusGeometry(0.10, 0.018, 4, 6),
          pal.darkMat,
        );
        rear.position.z = 0.42;
        pod.add(rear);

        g.add(pod);
      }
    }
  }

  return g;
}

// =========================================================================
// 10. KRAFTSTOFFKANISTER (WINGTIP FUEL TANKS) — at x = ±2.84, z = +0.96
// =========================================================================
function buildFuelTanks(version, pal, refs) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const tx = s * ATTACH.TANK_X;
    const ty = ATTACH.TANK_Y;
    const tz = ATTACH.TANK_Z;

    // Sculpted aerodynamic wingtip launcher/tank mounting rail
    const rail = makeLoftedHull([
      { z: tz - 0.38, rx: 0.032, ry: 0.032, yOff: ty },
      { z: tz + 0.34, rx: 0.042, ry: 0.038, yOff: ty },
    ], 0x334155, pal.metalMat, 0.2, 270 + s, 6);
    rail.position.x = tx - s * 0.02;
    g.add(rail);

    if (version === 'converter_tank') {
      // Sleek metallic energy-converter pod with armored cage framing a glowing pulsing emerald glass core!
      const ox = tx + s * 0.11;
      const frontCone = makeLoftedHull([
        { z: tz - 0.64, rx: 0.02, ry: 0.02, yOff: ty },
        { z: tz - 0.34, rx: 0.125, ry: 0.125, yOff: ty },
        { z: tz - 0.24, rx: 0.135, ry: 0.135, yOff: ty },
      ], 0x64748b, pal.metalMat, 0.24, 272 + s, 8);
      frontCone.position.x = ox;
      g.add(frontCone);

      const rearCone = makeLoftedHull([
        { z: tz + 0.24, rx: 0.135, ry: 0.135, yOff: ty },
        { z: tz + 0.36, rx: 0.12, ry: 0.12, yOff: ty },
        { z: tz + 0.62, rx: 0.025, ry: 0.025, yOff: ty },
      ], 0x64748b, pal.metalMat, 0.24, 274 + s, 8);
      rearCone.position.x = ox;
      g.add(rearCone);

      // Glowing emerald fuel-cell sight-glass cylinder
      const glassMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      const glassCore = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.50, 8), glassMat);
      glassCore.rotation.x = Math.PI / 2;
      glassCore.position.set(ox, ty, tz);
      g.add(glassCore);
      refs.converterCores.push(glassMat);

      // 4 protective metallic cage ribs around the glass tube
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.52), pal.metalMat);
        bar.position.set(ox + Math.cos(a) * 0.115, ty + Math.sin(a) * 0.115, tz);
        g.add(bar);
      }

      // Micro-stabilizer fin on outer flank
      const fin = makeSweptFin(tz + 0.10, tz + 0.44, tz + 0.24, tz + 0.46, 0.14, 0.010, 0.005, 0x22c55e, pal.mat, 0.18, 276 + s);
      fin.rotation.z = -s * Math.PI / 2;
      fin.position.set(ox + s * 0.08, ty, 0);
      g.add(fin);
    } else if (version === 'collector_tank') {
      // Industrial magnetic harvester pod with sculpted flared collector funnel + spinning green intake ring!
      const ox = tx + s * 0.12;
      const body = makeLoftedHull([
        { z: tz - 0.32, rx: 0.13, ry: 0.13, yOff: ty },
        { z: tz + 0.26, rx: 0.145, ry: 0.145, yOff: ty },
        { z: tz + 0.58, rx: 0.075, ry: 0.075, yOff: ty },
      ], 0x334155, pal.metalMat, 0.24, 278 + s, 8);
      body.position.x = ox;
      g.add(body);

      // Flared multi-faceted harvester scoop funnel at front
      const funnelMat = createFacetMaterial({ roughness: 0.28, metalness: 0.52, side: THREE.DoubleSide });
      const funnelGeo = new THREE.ConeGeometry(0.26, 0.42, 8, 1, true);
      funnelGeo.rotateX(Math.PI / 2);
      facetize(funnelGeo, 0x16a34a, 0.035, 280 + s);
      const funnel = new THREE.Mesh(funnelGeo, funnelMat);
      funnel.position.set(ox, ty, tz - 0.52);
      addSubtleTriEdges(funnel, 0.3, 0x052e16);
      g.add(funnel);

      const funnelLip = new THREE.Mesh(
        new THREE.TorusGeometry(0.255, 0.020, 4, 8),
        new THREE.MeshBasicMaterial({ color: 0x4ade80 }),
      );
      funnelLip.position.set(ox, ty, tz - 0.72);
      g.add(funnelLip);

      // Glowing magnetic core + 3 strut braces inside scoop
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.085, 0),
        new THREE.MeshBasicMaterial({ color: 0x4ade80 }),
      );
      core.position.set(ox, ty, tz - 0.44);
      g.add(core);
      refs.intakeFans.push(core);
    } else if (version === 'big_tank') {
      // Oversized supersonic long-range drop tanks with ogive nose/tail, structural straps & stabilizer fins!
      const ox = tx + s * 0.18;
      const tank = makeLoftedHull([
        { z: tz - 1.12, rx: 0.025, ry: 0.025, yOff: ty },
        { z: tz - 0.68, rx: 0.20,  ry: 0.20,  yOff: ty },
        { z: tz + 0.58, rx: 0.22,  ry: 0.22,  yOff: ty },
        { z: tz + 0.94, rx: 0.12,  ry: 0.12,  yOff: ty },
        { z: tz + 1.14, rx: 0.02,  ry: 0.02,  yOff: ty },
      ], 0x0284c7, pal.mat, 0.22, 284 + s, 10);
      tank.position.x = ox;
      g.add(tank);

      // Heavy circumferential steel mounting bands + amber fuel stripe
      for (const bz of [-0.36, 0.0, 0.36]) {
        const band = new THREE.Mesh(
          facetize(new THREE.TorusGeometry(0.222, 0.022, 5, 10), bz === 0 ? 0xf59e0b : 0x334155, 0.02, 286),
          pal.metalMat,
        );
        band.position.set(ox, ty, tz + bz);
        g.add(band);
      }

      // Swept vertical & horizontal drop-tank tail stabilizer fins
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const fGrp = new THREE.Group();
        fGrp.position.set(ox, ty, tz);
        fGrp.rotation.z = a;
        const fin = makeSweptFin(0.46, 0.94, 0.66, 0.96, 0.16, 0.012, 0.005, 0x334155, pal.metalMat, 0.2, 288);
        fin.position.y = 0.14;
        fGrp.add(fin);
        g.add(fGrp);
      }
    } else {
      // Sleek base wingtip nav light dome + static discharger needle
      const nav = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.062, 0),
        new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff3b3b : 0x22c55e }),
      );
      nav.position.set(tx + s * 0.03, ty + 0.02, tz - 0.32);
      g.add(nav);
      const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.010, 0.22, 4), pal.metalMat);
      wick.rotation.x = Math.PI / 2;
      wick.position.set(tx + s * 0.02, ty, tz + 0.42);
      g.add(wick);
    }
  }
  return g;
}

/**
 * Builds the complete High-Detail Modular Low-Poly Fighter Jet from a 10-slot loadout object.
 * Exposes all live animation handles in userData for renderer.updateModularJetFX()!
 */
export function createModularJetModel(loadout = {}, { teamColor = null } = {}) {
  const g = new THREE.Group();
  const pal = makePalette(teamColor);
  const refs = {
    afterburners: [],
    machDisks: [],
    boosterRings: [],
    muzzleFlashes: [],
    vectoringNozzles: [],
    radarDish: null,
    davyNoseMissile: null,
    davyJaws: [],
    rearTurret: null,
    gunshipTurrets: [],
    gatlingRotors: [],
    bomberDoors: [],
    intakeFans: [],
    dynamicFlaps: [],
    converterCores: [],
    pitchSurfaces: [],
    yawSurfaces: [],
    ailerons: [],
    energyShield: null,
  };

  g.add(buildNose(loadout.nose || null, pal, refs));
  g.add(buildCockpit(loadout.cockpit || null, pal, refs));
  g.add(buildAirvents(loadout.airvent || null, pal, refs));
  g.add(buildBody(loadout.body || null, pal, refs));
  const thrusterGroup = buildThruster(loadout.thruster || null, pal, refs);
  const boosterGroup = buildBooster(loadout.booster || null, refs);
  g.add(thrusterGroup);
  // Ensure afterburners (flames, Mach diamonds, booster rings) follow 3D thrust-vectoring nozzle swivels!
  if (refs.vectoringNozzles.length === 2 && refs.afterburners.length === 2) {
    for (let i = 0; i < 2; i++) {
      const ab = refs.afterburners[i];
      const noz = refs.vectoringNozzles[i];
      ab.position.set(0, 0, 0.36);
      noz.add(ab);
    }
  } else {
    g.add(boosterGroup);
  }
  g.add(buildPitchRudder(loadout.pitchRudder || null, pal, refs));
  g.add(buildYawRudder(loadout.yawRudder || null, pal, refs));
  g.add(buildWeapons(loadout.weapons || null, pal, refs));
  g.add(buildFuelTanks(loadout.fuelTank || null, pal, refs));

  g.userData = {
    ...refs,
    loadoutKey: getLoadoutSignature(loadout, teamColor),
  };
  return g;
}

export function getLoadoutSignature(loadout = {}, teamColor = null) {
  return [
    loadout.nose || '',
    loadout.cockpit || '',
    loadout.airvent || '',
    loadout.body || '',
    loadout.thruster || '',
    loadout.booster || '',
    loadout.pitchRudder || '',
    loadout.yawRudder || '',
    loadout.weapons || '',
    loadout.fuelTank || '',
    teamColor || '',
  ].join('|');
}

/**
 * Builds an isolated centered 3D mesh for a single part version (for inspection / icon studio).
 */
export function createIsolatedPartMesh(slot, partId) {
  const pal = makePalette(null);
  const refs = {
    afterburners: [],
    machDisks: [],
    boosterRings: [],
    muzzleFlashes: [],
    vectoringNozzles: [],
    radarDish: null,
    davyNoseMissile: null,
    davyJaws: [],
    rearTurret: null,
    gunshipTurrets: [],
    gatlingRotors: [],
    bomberDoors: [],
    intakeFans: [],
    dynamicFlaps: [],
    converterCores: [],
    pitchSurfaces: [],
    yawSurfaces: [],
    ailerons: [],
    energyShield: null,
  };
  let group;
  switch (slot) {
    case 'nose':        group = buildNose(partId, pal, refs); break;
    case 'cockpit':     group = buildCockpit(partId, pal, refs); break;
    case 'airvent':     group = buildAirvents(partId, pal, refs); break;
    case 'body':        group = buildBody(partId, pal, refs); break;
    case 'thruster':    group = buildThruster(partId, pal, refs); break;
    case 'booster': {
      group = new THREE.Group();
      group.add(buildThruster(null, pal, refs));
      group.add(buildBooster(partId, refs));
      break;
    }
    case 'pitchRudder': group = buildPitchRudder(partId, pal, refs); break;
    case 'yawRudder':   group = buildYawRudder(partId, pal, refs); break;
    case 'weapons':     group = buildWeapons(partId, pal, refs); break;
    case 'fuelTank':    group = buildFuelTanks(partId, pal, refs); break;
    default:            group = createModularJetModel({}); break;
  }

  const box = new THREE.Box3().setFromObject(group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const maxDim = Math.max(0.5, size.x, size.y, size.z);
  const wrapper = new THREE.Group();
  group.position.sub(center);
  wrapper.add(group);
  wrapper.scale.setScalar(2.4 / maxDim);
  return wrapper;
}
