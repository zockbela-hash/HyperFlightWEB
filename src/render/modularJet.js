// Modular Low-Poly 3D Fighter Jet Assembly (10 Universal Attachment Slots × 3 Versions = 30 Parts).
// Every part aligns seamlessly to shared fuselage/wing attachment seams (-Z forward, +X right, +Y up).

import * as THREE from 'three';
import { addSubtleTriEdges, createFacetMaterial, facetize } from './lowpoly.js';

// Shared Attachment Interface Constants — guarantees seamless fit across ALL 3^10 combinations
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
  YAW_Y: 0.18,
  YAW_Z: 1.78,
  PITCH_X: 0.52,
  PITCH_Y: -0.02,
  PITCH_Z: 1.82,
};

function makeTriMesh(verts, colorHex, mat, jitter = 0.05, seed = 1) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  facetize(geo, colorHex, jitter, seed);
  return new THREE.Mesh(geo, mat);
}

function makeSlab(pFL, pFR, pBR, pBL, yTop, yBot, colorHex, mat, edgeOpacity = 0.18, seed = 1) {
  const [x1, z1] = pFL;
  const [x2, z2] = pFR;
  const [x3, z3] = pBR;
  const [x4, z4] = pBL;
  const verts = [
    x1, yTop, z1,  x4, yTop, z4,  x3, yTop, z3,
    x1, yTop, z1,  x3, yTop, z3,  x2, yTop, z2,
    x1, yBot, z1,  x3, yBot, z3,  x4, yBot, z4,
    x1, yBot, z1,  x2, yBot, z2,  x3, yBot, z3,
    x1, yTop, z1,  x2, yTop, z2,  x2, yBot, z2,
    x1, yTop, z1,  x2, yBot, z2,  x1, yBot, z1,
    x4, yTop, z4,  x4, yBot, z4,  x3, yBot, z3,
    x4, yTop, z4,  x3, yBot, z3,  x3, yTop, z3,
    x2, yTop, z2,  x3, yTop, z3,  x3, yBot, z3,
    x2, yTop, z2,  x3, yBot, z3,  x2, yBot, z2,
    x1, yTop, z1,  x1, yBot, z1,  x4, yBot, z4,
    x1, yTop, z1,  x4, yBot, z4,  x4, yTop, z4,
  ];
  const m = makeTriMesh(verts, colorHex, mat, 0.045, seed);
  if (edgeOpacity > 0) addSubtleTriEdges(m, edgeOpacity, 0x0b1724);
  return m;
}

function makePalette(teamColorHex = null) {
  const accent = teamColorHex ? new THREE.Color(teamColorHex).getHex() : 0x1e5da0;
  const trim = teamColorHex ? new THREE.Color(teamColorHex).offsetHSL(0, 0.1, 0.22).getHex() : 0x38bdf8;
  return {
    body: 0xe2ecf6,
    spine: 0x305882,
    wing: accent,
    flap: 0x123862,
    trim,
    nose: 0x334155,
    dark: 0x141d29,
    metal: 0x94a3b8,
    gunmetal: 0x475569,
    canopy: 0x38f2ff,
    frame: 0x1e293b,
    mat: createFacetMaterial({ roughness: 0.36, metalness: 0.24 }),
    darkMat: createFacetMaterial({ roughness: 0.54, metalness: 0.34 }),
    metalMat: createFacetMaterial({ roughness: 0.26, metalness: 0.62 }),
    canopyMat: new THREE.MeshStandardMaterial({
      color: 0x38f2ff,
      flatShading: true,
      roughness: 0.1,
      metalness: 0.42,
      emissive: 0x38f2ff,
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.84,
    }),
  };
}

/** Universal seam collar ring to ensure every nose/cockpit/body/tail joint looks mechanically locked. */
function makeSeamRing(rx, ry, z, col = 0x38bdf8, mat) {
  const geo = new THREE.CylinderGeometry(rx * 1.02, rx * 1.02, 0.055, 8);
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
  g.add(makeSeamRing(ATTACH.NOSE_RX, ATTACH.NOSE_RY, ATTACH.NOSE_SEAM_Z, 0x38bdf8, pal.metalMat));

  if (version === 'radar_cone') {
    // Shorter radome shroud + rotating faceted radar dish right at the nose!
    const collarGeo = new THREE.CylinderGeometry(0.24, ATTACH.NOSE_RX, 0.52, 8);
    collarGeo.rotateX(Math.PI / 2);
    collarGeo.scale(1.0, ATTACH.NOSE_RY / ATTACH.NOSE_RX, 1.0);
    facetize(collarGeo, 0x334155, 0.04, 11);
    const collar = new THREE.Mesh(collarGeo, pal.mat);
    collar.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.26);
    addSubtleTriEdges(collar, 0.22, 0x09131e);
    g.add(collar);

    // Parabolic low-poly radar dish mounted forward
    const dishGroup = new THREE.Group();
    dishGroup.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.62);
    const dishGeo = new THREE.ConeGeometry(0.32, 0.24, 8, 1, true);
    dishGeo.rotateX(Math.PI / 2);
    facetize(dishGeo, 0xdbeafe, 0.03, 12);
    const dishMat = createFacetMaterial({ roughness: 0.25, metalness: 0.55, side: THREE.DoubleSide });
    const dish = new THREE.Mesh(dishGeo, dishMat);
    addSubtleTriEdges(dish, 0.28, 0x0284c7);
    dishGroup.add(dish);

    // Glowing cyan emitter feed horn in center of dish
    const horn = new THREE.Mesh(
      facetize(new THREE.OctahedronGeometry(0.08, 0), 0x38bdf8, 0.02, 13),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    horn.position.z = -0.16;
    dishGroup.add(horn);

    // 3 thin radar struts
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const strut = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.025, 0.025, 0.24), 0x64748b, 0.02, 14 + i),
        pal.metalMat,
      );
      strut.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, -0.08);
      strut.lookAt(0, 0, -0.2);
      dishGroup.add(strut);
    }
    g.add(dishGroup);
    refs.radarDish = dishGroup;
  } else if (version === 'bulletpoint_cone') {
    // Extra-long razor-sharp reinforced armored ramming spike!
    const spikeGeo = new THREE.ConeGeometry(ATTACH.NOSE_RX * 1.03, 1.75, 8);
    spikeGeo.rotateX(-Math.PI / 2);
    spikeGeo.scale(1.0, ATTACH.NOSE_RY / ATTACH.NOSE_RX, 1.0);
    facetize(spikeGeo, 0xb91c1c, 0.04, 15);
    const spike = new THREE.Mesh(spikeGeo, pal.metalMat);
    spike.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.875);
    addSubtleTriEdges(spike, 0.28, 0x09131e);
    g.add(spike);

    // 4 steel ramming blades/ribs running along the spike
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const blade = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.05, 0.14, 1.15), 0xe2e8f0, 0.03, 16 + i),
        pal.metalMat,
      );
      blade.position.set(Math.cos(a) * 0.16, 0.02 + Math.sin(a) * 0.12, ATTACH.NOSE_SEAM_Z - 0.56);
      blade.rotation.z = a;
      g.add(blade);
    }
    const tipNeedle = new THREE.Mesh(
      facetize(new THREE.ConeGeometry(0.06, 0.52, 4), 0xf8fafc, 0.02, 19),
      pal.metalMat,
    );
    tipNeedle.rotation.x = -Math.PI / 2;
    tipNeedle.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 1.9);
    g.add(tipNeedle);
  } else if (version === 'davy_cone') {
    // Hollowpoint split-ring nose shroud with giant Davy nuke-rocket nested right down the center!
    const outerGeo = new THREE.CylinderGeometry(0.28, ATTACH.NOSE_RX, 0.82, 8, 1, true);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.scale(1.0, ATTACH.NOSE_RY / ATTACH.NOSE_RX, 1.0);
    facetize(outerGeo, 0x1e293b, 0.04, 21);
    const shroud = new THREE.Mesh(outerGeo, createFacetMaterial({ roughness: 0.4, metalness: 0.45, side: THREE.DoubleSide }));
    shroud.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.41);
    addSubtleTriEdges(shroud, 0.24, 0xf59e0b);
    g.add(shroud);

    // 4 hazard-striped hollowpoint jaws
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const jaw = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.11, 0.08, 0.36), i % 2 === 0 ? 0xf59e0b : 0x334155, 0.03, 22 + i),
        pal.mat,
      );
      jaw.position.set(Math.cos(a) * 0.23, 0.02 + Math.sin(a) * 0.17, ATTACH.NOSE_SEAM_Z - 0.78);
      jaw.rotation.z = a;
      g.add(jaw);
    }

    // Giant Davy Rocket protruding out of the hollow center
    const davy = new THREE.Group();
    davy.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.72);
    const rBody = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.13, 0.15, 0.85, 6), 0x475569, 0.03, 26),
      pal.metalMat,
    );
    rBody.rotation.x = Math.PI / 2;
    davy.add(rBody);
    const rHead = new THREE.Mesh(
      facetize(new THREE.ConeGeometry(0.16, 0.46, 6), 0xef4444, 0.03, 27),
      pal.mat,
    );
    rHead.rotation.x = -Math.PI / 2;
    rHead.position.z = -0.62;
    davy.add(rHead);
    const rRing = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.165, 0.165, 0.1, 6), 0xfacc15, 0.02, 28),
      pal.mat,
    );
    rRing.rotation.x = Math.PI / 2;
    rRing.position.z = -0.34;
    davy.add(rRing);
    g.add(davy);
    refs.davyNoseMissile = davy;
  } else {
    // Base neutral radome + pitot probe
    const coneGeo = new THREE.ConeGeometry(ATTACH.NOSE_RX, 1.05, 8);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.scale(1.0, ATTACH.NOSE_RY / ATTACH.NOSE_RX, 1.0);
    facetize(coneGeo, pal.nose, 0.04, 2);
    const radome = new THREE.Mesh(coneGeo, pal.mat);
    radome.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 0.525);
    addSubtleTriEdges(radome, 0.2, 0x09131e);
    g.add(radome);

    const pitot = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.012, 0.024, 0.46, 4), 0xcbd5e1, 0.03, 1),
      pal.metalMat,
    );
    pitot.rotation.x = Math.PI / 2;
    pitot.position.set(0, 0.02, ATTACH.NOSE_SEAM_Z - 1.24);
    g.add(pitot);
  }
  return g;
}

// =========================================================================
// 2. COCKPIT — spans z = -1.52 .. -0.22
// =========================================================================
function buildCockpit(version, pal, refs) {
  const g = new THREE.Group();
  const len = ATTACH.COCKPIT_END_Z - ATTACH.NOSE_SEAM_Z; // 1.30
  const midZ = (ATTACH.NOSE_SEAM_Z + ATTACH.COCKPIT_END_Z) * 0.5; // -0.87

  // Seamless forward fuselage loft from (0.30, 0.22) to (0.48, 0.24)
  const fwdGeo = new THREE.CylinderGeometry(ATTACH.NOSE_RX, 0.48, len, 8);
  fwdGeo.rotateX(Math.PI / 2);
  fwdGeo.scale(1.0, 0.68, 1.0);
  facetize(fwdGeo, pal.body, 0.045, 31);
  const fwd = new THREE.Mesh(fwdGeo, pal.mat);
  fwd.position.set(0, 0.02, midZ);
  addSubtleTriEdges(fwd, 0.16, 0x0b1724);
  g.add(fwd);

  // Canopy glass
  const isTwoSeat = version === 'two_seated_cockpit';
  const canopyGeo = new THREE.SphereGeometry(0.24, 6, 4);
  canopyGeo.scale(1.02, 0.82, isTwoSeat ? 2.85 : 2.35);
  const canopy = new THREE.Mesh(canopyGeo, pal.canopyMat);
  canopy.position.set(0, 0.24, midZ + (isTwoSeat ? 0.08 : -0.02));
  g.add(canopy);

  // Canopy sill frame
  const sill = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.50, 0.06, isTwoSeat ? 1.28 : 1.08), pal.frame, 0.03, 32),
    pal.darkMat,
  );
  sill.position.set(0, 0.19, midZ + (isTwoSeat ? 0.08 : -0.02));
  g.add(sill);

  if (version === 'heavy_cockpit') {
    // Armored metal shutter slats (Metalljalousien) across the canopy!
    for (let i = 0; i < 6; i++) {
      const z = midZ - 0.40 + i * 0.16;
      const w = 0.48 - Math.abs(i - 2.5) * 0.05;
      const slat = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(w, 0.05, 0.11), 0x64748b, 0.03, 33 + i),
        pal.metalMat,
      );
      slat.position.set(0, 0.36 - Math.abs(i - 2.5) * 0.022, z);
      slat.rotation.x = 0.22;
      addSubtleTriEdges(slat, 0.28, 0x0f172a);
      g.add(slat);
    }
    // Reinforced brow armor bar
    const brow = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.54, 0.08, 0.20), 0x334155, 0.03, 40),
      pal.metalMat,
    );
    brow.position.set(0, 0.26, midZ - 0.48);
    g.add(brow);
  } else if (version === 'super_hud_cockpit') {
    // Modern futuristic glowing-visor tactical pilot helmet + holographic HUD prism
    const helm = new THREE.Mesh(
      facetize(new THREE.IcosahedronGeometry(0.115, 0), 0xf8fafc, 0.03, 41),
      pal.mat,
    );
    helm.position.set(0, 0.27, midZ - 0.06);
    g.add(helm);
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.065, 0.11),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff }),
    );
    visor.position.set(0, 0.275, midZ - 0.12);
    g.add(visor);
    const hudGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.11, 0.015),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.7 }),
    );
    hudGlass.position.set(0, 0.29, midZ - 0.30);
    hudGlass.rotation.x = -0.45;
    g.add(hudGlass);
  } else if (version === 'two_seated_cockpit') {
    // Two pilots in tandem + automated rear defensive turret behind canopy!
    for (const pz of [midZ - 0.24, midZ + 0.18]) {
      const helm = new THREE.Mesh(
        facetize(new THREE.DodecahedronGeometry(0.09, 0), 0xe2e8f0, 0.03, 42),
        pal.mat,
      );
      helm.position.set(0, 0.26, pz);
      g.add(helm);
    }
    // Rear dorsal turret pod
    const turret = new THREE.Group();
    turret.position.set(0, 0.31, ATTACH.COCKPIT_END_Z + 0.06);
    const base = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.12, 0.15, 0.11, 6), 0x334155, 0.03, 43),
      pal.metalMat,
    );
    turret.add(base);
    for (const bx of [-0.045, 0.045]) {
      const barrel = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.018, 0.022, 0.44, 5), 0x94a3b8, 0.02, 44),
        pal.metalMat,
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, 0.03, 0.24);
      turret.add(barrel);
    }
    g.add(turret);
    refs.rearTurret = turret;
  } else {
    // Standard single pilot helmet
    const helm = new THREE.Mesh(
      facetize(new THREE.DodecahedronGeometry(0.095, 0), 0x0f172a, 0.03, 45),
      pal.darkMat,
    );
    helm.position.set(0, 0.25, midZ - 0.02);
    g.add(helm);
  }

  return g;
}

// =========================================================================
// 3. LUFTEINLASS (AIRVENT) — symmetric left/right at x = ±0.56, z = -0.26
// =========================================================================
function buildAirvents(version, pal) {
  const g = new THREE.Group();
  for (const side of [-1, 1]) {
    const x = side * ATTACH.AIRVENT_X;
    const z = ATTACH.AIRVENT_Z;
    if (version === 'big_airvent') {
      // Large rounded turbine air intakes with glowing cyan suction rims
      const housing = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.24, 0.20, 0.96, 8), 0x3b82f6, 0.04, 51),
        pal.mat,
      );
      housing.rotation.x = Math.PI / 2;
      housing.position.set(x + side * 0.08, -0.02, z + 0.14);
      addSubtleTriEdges(housing, 0.22, 0x09131e);
      g.add(housing);
      const mouth = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 8), 0x0f172a, 0.02, 52),
        pal.darkMat,
      );
      mouth.rotation.x = Math.PI / 2;
      mouth.position.set(x + side * 0.08, -0.02, z - 0.34);
      g.add(mouth);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.21, 0.025, 4, 8),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      );
      ring.position.set(x + side * 0.08, -0.02, z - 0.35);
      g.add(ring);
    } else if (version === 'dynamic_airvent') {
      // Half-open angled variable-geometry intake flaps
      const box = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.32, 0.32, 0.88), 0x2563eb, 0.04, 53),
        pal.mat,
      );
      box.position.set(x, -0.02, z + 0.12);
      addSubtleTriEdges(box, 0.22, 0x09131e);
      g.add(box);
      // Angled half-open scoop flap
      const flap = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.34, 0.16, 0.26), 0x38bdf8, 0.03, 54),
        pal.metalMat,
      );
      flap.position.set(x, 0.09, z - 0.32);
      flap.rotation.x = 0.42;
      g.add(flap);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), pal.darkMat);
      hole.position.set(x, -0.08, z - 0.32);
      g.add(hole);
    } else if (version === 'armoured_airvent') {
      // Armored intakes with dense protective metal grill bars
      const box = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.34, 0.34, 0.92), 0x475569, 0.04, 55),
        pal.metalMat,
      );
      box.position.set(x, -0.02, z + 0.14);
      addSubtleTriEdges(box, 0.25, 0x09131e);
      g.add(box);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.05), pal.darkMat);
      hole.position.set(x, -0.02, z - 0.32);
      g.add(hole);
      for (let i = -2; i <= 2; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.05), pal.metalMat);
        bar.position.set(x, -0.02 + i * 0.055, z - 0.34);
        g.add(bar);
      }
      for (const gx of [-0.07, 0.07]) {
        const vbar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.26, 0.05), pal.metalMat);
        vbar.position.set(x + gx, -0.02, z - 0.34);
        g.add(vbar);
      }
    } else {
      // Standard sleek base intakes
      const box = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.28, 0.30, 0.84), 0x1e40af, 0.04, 56),
        pal.mat,
      );
      box.position.set(x - side * 0.02, -0.02, z + 0.14);
      addSubtleTriEdges(box, 0.18, 0x0b1724);
      g.add(box);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.21, 0.05), pal.darkMat);
      hole.position.set(x - side * 0.02, -0.02, z - 0.28);
      g.add(hole);
    }
  }
  return g;
}

// =========================================================================
// 4. HAUPTKÖRPER (BODY + WINGS) — spans z = -0.22 .. +1.34
// =========================================================================
function buildBody(version, pal, refs) {
  const g = new THREE.Group();
  const len = ATTACH.BODY_END_Z - ATTACH.COCKPIT_END_Z; // 1.56
  const midZ = (ATTACH.COCKPIT_END_Z + ATTACH.BODY_END_Z) * 0.5; // 0.56

  g.add(makeSeamRing(0.47, 0.24, ATTACH.COCKPIT_END_Z, 0x818cf8, pal.metalMat));
  g.add(makeSeamRing(0.47, 0.24, ATTACH.BODY_END_Z, 0x38bdf8, pal.metalMat));

  // Central fuselage block
  const bodyColor = version === 'bomber_body' ? 0x334155 : version === 'gunship' ? 0x475569 : pal.body;
  const midFuse = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.94, 0.46, len), bodyColor, 0.045, 61),
    pal.mat,
  );
  midFuse.position.set(0, 0.02, midZ);
  addSubtleTriEdges(midFuse, 0.16, 0x0b1724);
  g.add(midFuse);

  // Dorsal spine
  const spine = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(0.22, 0.30, len + 0.08, 5), pal.spine, 0.04, 62),
    pal.mat,
  );
  spine.rotation.x = Math.PI / 2;
  spine.scale.set(1.05, 0.62, 1.0);
  spine.position.set(0, 0.24, midZ + 0.04);
  g.add(spine);

  // Swept delta wings (matching Page 7 reference proportions, reaching tank mount at x = ±2.80)
  for (const side of [-1, 1]) {
    const s = side;
    const wing = makeSlab(
      [s * 0.47, -0.08],
      [s * 2.80, 0.72],
      [s * 2.80, 1.18],
      [s * 0.47, 1.24],
      0.03,
      -0.07,
      pal.wing,
      pal.mat,
      0.2,
      63 + side,
    );
    g.add(wing);

    // Leading edge accent stripe
    const trim = makeSlab(
      [s * 0.49, -0.06],
      [s * 2.74, 0.72],
      [s * 2.66, 0.84],
      [s * 0.55, 0.12],
      0.042,
      0.028,
      pal.trim,
      pal.mat,
      0.1,
      65 + side,
    );
    g.add(trim);

    // 2 Base wing-root autocannons (always installed on Level 0 jet!)
    const cannon = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.032, 0.04, 0.55, 5), 0x94a3b8, 0.02, 67),
      pal.metalMat,
    );
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(s * 0.72, -0.08, -0.10);
    g.add(cannon);

    // Muzzle flash cone for base cannons
    const mf = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.55, 5),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }),
    );
    mf.rotation.x = -Math.PI / 2;
    mf.position.set(s * 0.72, -0.08, -0.58);
    mf.visible = false;
    g.add(mf);
    refs.muzzleFlashes.push(mf);
  }

  if (version === 'bomber_body') {
    // Underside bomb bay + doors + low-poly skull emblem on dorsal fuselage!
    const bay = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.72, 0.18, 1.12), 0x1e293b, 0.03, 70),
      pal.darkMat,
    );
    bay.position.set(0, -0.24, midZ);
    g.add(bay);
    for (const s of [-1, 1]) {
      const door = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.28, 0.04, 1.06), 0xf59e0b, 0.02, 71),
        pal.mat,
      );
      door.position.set(s * 0.24, -0.34, midZ);
      door.rotation.z = s * 0.35;
      g.add(door);
    }
    // Stylized low-poly skull emblem on top of spine
    const skull = new THREE.Group();
    skull.position.set(0, 0.39, midZ + 0.05);
    const cranium = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.20, 0.16, 0.04, 6), 0xf8fafc, 0.02, 72),
      pal.mat,
    );
    skull.add(cranium);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.14), pal.mat);
    jaw.position.z = 0.14;
    skull.add(jaw);
    for (const ex of [-0.07, 0.07]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), pal.darkMat);
      eye.position.set(ex, 0.01, -0.02);
      skull.add(eye);
    }
    g.add(skull);
  } else if (version === 'energy_shield') {
    // Dorsal shield generator emitter + animated translucent hull shield shell
    const genBase = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.18, 0.24, 0.14, 6), 0x1e293b, 0.03, 74),
      pal.metalMat,
    );
    genBase.position.set(0, 0.36, midZ);
    g.add(genBase);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), coreMat);
    core.position.set(0, 0.48, midZ);
    g.add(core);

    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: false,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shieldGeo = new THREE.IcosahedronGeometry(1.0, 1);
    shieldGeo.scale(2.95, 0.85, 2.75);
    const shieldShell = new THREE.Mesh(shieldGeo, shieldMat);
    shieldShell.position.set(0, 0.05, 0.25);
    g.add(shieldShell);
    refs.energyShield = { shell: shieldShell, mat: shieldMat, coreMat };
  } else if (version === 'gunship') {
    // AC-130-style open-side cargo bay under wings with 2 howitzers, 2 gatlings & 4 tiny gunners!
    const cargoRoof = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(1.28, 0.10, 1.38), 0x334155, 0.03, 75),
      pal.mat,
    );
    cargoRoof.position.set(0, -0.18, midZ);
    g.add(cargoRoof);
    const cargoFloor = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(1.26, 0.09, 1.38), 0x1e293b, 0.03, 76),
      pal.darkMat,
    );
    cargoFloor.position.set(0, -0.58, midZ);
    g.add(cargoFloor);
    // Corner support pillars leaving both sides visibly open!
    for (const sx of [-0.58, 0.58]) {
      for (const sz of [-0.62, 0.62]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), pal.metalMat);
        post.position.set(sx, -0.38, midZ + sz);
        g.add(post);
      }
    }
    // On each open side: 1 heavy howitzer + 1 gatling + 2 tiny low-poly gunners!
    for (const s of [-1, 1]) {
      // Howitzer (front)
      const how = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.055, 0.075, 0.62, 6), 0x94a3b8, 0.02, 77),
        pal.metalMat,
      );
      how.rotation.z = s * 1.15;
      how.position.set(s * 0.68, -0.44, midZ - 0.26);
      g.add(how);
      // Gatling (rear)
      const gat = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.04, 0.05, 0.52, 6), 0x64748b, 0.02, 78),
        pal.metalMat,
      );
      gat.rotation.z = s * 1.12;
      gat.position.set(s * 0.65, -0.44, midZ + 0.26);
      g.add(gat);
      // 2 tiny gunners standing at the open bay doors
      for (const gz of [-0.26, 0.26]) {
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.16, 0.10), pal.mat);
        torso.position.set(s * 0.36, -0.43, midZ + gz);
        g.add(torso);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), pal.metalMat);
        head.position.set(s * 0.36, -0.30, midZ + gz);
        g.add(head);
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
  const len = ATTACH.TAIL_END_Z - ATTACH.BODY_END_Z; // 1.04
  const midZ = (ATTACH.BODY_END_Z + ATTACH.TAIL_END_Z) * 0.5; // 1.86

  const tailColor = version === 'stealth_thruster' ? 0x111827 : version === 'starship_thruster' ? 0xf1f5f9 : pal.body;
  const tailBody = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.92, 0.42, len * 0.78), tailColor, 0.04, 81),
    pal.mat,
  );
  tailBody.position.set(0, 0.01, ATTACH.BODY_END_Z + len * 0.39);
  addSubtleTriEdges(tailBody, 0.18, 0x09131e);
  g.add(tailBody);

  for (const s of [-1, 1]) {
    const nx = s * ATTACH.NOZZLE_X;
    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(nx, -0.01, ATTACH.TAIL_END_Z - 0.16);

    if (version === 'vektoring_thruster') {
      // Articulated gimballed thrust-vectoring exhaust petals (animated in renderer!)
      const gimbal = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.20, 0.15, 0.42, 8), 0x64748b, 0.04, 82),
        pal.metalMat,
      );
      gimbal.rotation.x = Math.PI / 2;
      gimbal.position.z = 0.14;
      addSubtleTriEdges(gimbal, 0.28, 0x38bdf8);
      nozzleGroup.add(gimbal);
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.18, 0.025, 4, 8),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      );
      collar.position.z = 0.34;
      nozzleGroup.add(collar);
      refs.vectoringNozzles.push(nozzleGroup);
    } else if (version === 'stealth_thruster') {
      // Extra-long dark angular sawtooth stealth exhaust shrouds
      const shroud = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.34, 0.24, 0.92), 0x0f172a, 0.03, 83),
        pal.darkMat,
      );
      shroud.position.z = 0.32;
      addSubtleTriEdges(shroud, 0.25, 0x334155);
      nozzleGroup.add(shroud);
    } else if (version === 'starship_thruster') {
      // Heavy bell-shaped space rocket thrusters with glowing inner throats
      const bell = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.16, 0.27, 0.56, 8), 0x334155, 0.04, 84),
        pal.metalMat,
      );
      bell.rotation.x = Math.PI / 2;
      bell.position.z = 0.22;
      addSubtleTriEdges(bell, 0.24, 0x09131e);
      nozzleGroup.add(bell);
      const glow = new THREE.Mesh(
        new THREE.CircleGeometry(0.20, 8),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide }),
      );
      glow.position.z = 0.49;
      nozzleGroup.add(glow);
    } else {
      // Standard fighter nozzles
      const noz = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.19, 0.15, 0.34, 7), 0x475569, 0.04, 85),
        pal.metalMat,
      );
      noz.rotation.x = Math.PI / 2;
      noz.position.z = 0.12;
      addSubtleTriEdges(noz, 0.2, 0x09131e);
      nozzleGroup.add(noz);
    }
    g.add(nozzleGroup);
  }
  return g;
}

// =========================================================================
// 6. NACHBRENNER (AFTERBURNER PLUMES) — attaches behind nozzles
// =========================================================================
function buildBooster(version, refs) {
  const g = new THREE.Group();
  const outerCol = version === 'plasma_booster'
    ? 0x38bdf8
    : version === 'warp_booster'
      ? 0xa855f7
      : version === 'time_booster'
        ? 0x22c55e
        : 0xf97316;
  const innerCol = version === 'plasma_booster'
    ? 0xe0f2fe
    : version === 'warp_booster'
      ? 0xf5d0fe
      : version === 'time_booster'
        ? 0xdcfce7
        : 0xfef08a;

  for (const s of [-1, 1]) {
    const fg = new THREE.Group();
    fg.position.set(s * ATTACH.NOZZLE_X, -0.01, ATTACH.TAIL_END_Z + 0.18);
    const outer = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 1.35, 6),
      new THREE.MeshBasicMaterial({ color: outerCol, transparent: true, opacity: 0.78 }),
    );
    outer.rotation.x = Math.PI / 2;
    outer.position.z = 0.65;
    fg.add(outer);

    const inner = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.85, 5),
      new THREE.MeshBasicMaterial({ color: innerCol, transparent: true, opacity: 0.92 }),
    );
    inner.rotation.x = Math.PI / 2;
    inner.position.z = 0.40;
    fg.add(inner);

    g.add(fg);
    refs.afterburners.push(fg);
  }
  return g;
}

// =========================================================================
// 7. HÖHENRUDER (PITCH RUDDER / HORIZONTAL STABILATORS)
// =========================================================================
function buildPitchRudder(version, pal) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    if (version === 'fast_pitchrudder') {
      // Smaller, razor-swept high-speed stabilators
      g.add(makeSlab(
        [s * 0.46, 1.62], [s * 1.18, 2.02], [s * 1.14, 2.26], [s * 0.46, 2.12],
        0.02, -0.04, 0x38bdf8, pal.mat, 0.2, 91 + s,
      ));
    } else if (version === 'efficient_pitchrudder') {
      // Slotted aerodynamic stabilators (small dark vents/slots inside)
      g.add(makeSlab(
        [s * 0.46, 1.54], [s * 1.48, 2.02], [s * 1.44, 2.34], [s * 0.46, 2.22],
        0.02, -0.04, pal.wing, pal.mat, 0.2, 92 + s,
      ));
      for (const frac of [0.35, 0.62]) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.07), pal.darkMat);
        slot.position.set(s * (0.58 + frac * 0.75), -0.01, 1.84 + frac * 0.28);
        slot.rotation.y = -s * 0.42;
        g.add(slot);
      }
    } else if (version === 'armoured_pitchrudder') {
      // Larger heavy stabilators with bolted armor plates
      g.add(makeSlab(
        [s * 0.46, 1.48], [s * 1.72, 1.98], [s * 1.68, 2.40], [s * 0.46, 2.30],
        0.035, -0.055, 0x475569, pal.metalMat, 0.24, 93 + s,
      ));
      const plate = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.65, 0.04, 0.32), 0x94a3b8, 0.03, 94),
        pal.metalMat,
      );
      plate.position.set(s * 1.05, 0.05, 2.02);
      plate.rotation.y = -s * 0.34;
      g.add(plate);
    } else {
      // Base stabilators
      g.add(makeSlab(
        [s * 0.46, 1.56], [s * 1.42, 2.02], [s * 1.38, 2.32], [s * 0.46, 2.22],
        0.02, -0.04, pal.wing, pal.mat, 0.18, 95 + s,
      ));
    }
  }
  return g;
}

// =========================================================================
// 8. SEITENRUDER (YAW RUDDER / TWIN VERTICAL TAIL FINS)
// =========================================================================
function buildYawRudder(version, pal) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const finGroup = new THREE.Group();
    finGroup.position.set(s * ATTACH.YAW_X, ATTACH.YAW_Y, ATTACH.YAW_Z);
    finGroup.rotation.z = -s * 0.24;

    if (version === 'fast_yawrudder') {
      // Smaller, sleek vertical fins
      const fin = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.05, 0.62, 0.62), 0x38bdf8, 0.03, 101),
        pal.mat,
      );
      fin.position.set(0, 0.30, 0.08);
      fin.rotation.x = -0.35;
      addSubtleTriEdges(fin, 0.22, 0x09131e);
      finGroup.add(fin);
    } else if (version === 'efficient_yawrudder') {
      // Medium fins with visible aerodynamic slots
      const fin = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.055, 0.86, 0.80), pal.spine, 0.03, 102),
        pal.mat,
      );
      fin.position.set(0, 0.42, 0.06);
      fin.rotation.x = -0.28;
      addSubtleTriEdges(fin, 0.22, 0x09131e);
      finGroup.add(fin);
      for (const yOff of [0.28, 0.54]) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.28), pal.darkMat);
        slot.position.set(0, yOff, 0.08);
        slot.rotation.x = -0.28;
        finGroup.add(slot);
      }
    } else if (version === 'armoured_yawrudder') {
      // Larger reinforced fins with armor plates
      const fin = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.08, 1.08, 0.94), 0x475569, 0.04, 103),
        pal.metalMat,
      );
      fin.position.set(0, 0.52, 0.04);
      fin.rotation.x = -0.22;
      addSubtleTriEdges(fin, 0.26, 0x09131e);
      finGroup.add(fin);
      const plate = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.11, 0.56, 0.44), 0x94a3b8, 0.03, 104),
        pal.metalMat,
      );
      plate.position.set(0, 0.44, 0.04);
      finGroup.add(plate);
    } else {
      // Base vertical fins
      const fin = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.055, 0.84, 0.78), pal.spine, 0.03, 105),
        pal.mat,
      );
      fin.position.set(0, 0.40, 0.06);
      fin.rotation.x = -0.28;
      addSubtleTriEdges(fin, 0.18, 0x09131e);
      finGroup.add(fin);
    }
    g.add(finGroup);
  }
  return g;
}

// =========================================================================
// 9. BEWAFFNUNG (3 PYLONS PER WING = 6 UNDER-WING WEAPON MOUNTS)
// =========================================================================
function buildWeapons(version, pal, refs) {
  const g = new THREE.Group();

  // Always show clean low-poly pylon brackets under both wings
  for (const s of [-1, 1]) {
    for (const p of ATTACH.PYLONS) {
      const pylon = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.06, 0.12, 0.44), 0x334155, 0.02, 110),
        pal.metalMat,
      );
      pylon.position.set(s * p.x, p.y + 0.05, p.z);
      g.add(pylon);
    }
  }

  if (version === 'gattling_reinforcement') {
    // 3 multi-barrel rotary Gatling Gunpods per wing (6 pods + 2 base cannons = 8 guns!)
    for (const s of [-1, 1]) {
      for (const p of ATTACH.PYLONS) {
        const pod = new THREE.Group();
        pod.position.set(s * p.x, p.y - 0.06, p.z);
        const housing = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.085, 0.09, 0.56, 6), 0x475569, 0.03, 111),
          pal.metalMat,
        );
        housing.rotation.x = Math.PI / 2;
        pod.add(housing);
        for (let b = 0; b < 3; b++) {
          const a = (b * Math.PI * 2) / 3;
          const barrel = new THREE.Mesh(
            facetize(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 4), 0xcbd5e1, 0.02, 112),
            pal.metalMat,
          );
          barrel.rotation.x = Math.PI / 2;
          barrel.position.set(Math.cos(a) * 0.038, Math.sin(a) * 0.038, -0.44);
          pod.add(barrel);
        }
        const mf = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.42, 5),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.88 }),
        );
        mf.rotation.x = -Math.PI / 2;
        mf.position.set(0, 0, -0.82);
        mf.visible = false;
        pod.add(mf);
        refs.muzzleFlashes.push(mf);
        g.add(pod);
      }
    }
  } else if (version === 'homing_missiles') {
    // Sleek white/red Homing Missiles mounted on inner & mid wing pylons
    for (const s of [-1, 1]) {
      for (const idx of [0, 1]) {
        const p = ATTACH.PYLONS[idx];
        const m = new THREE.Group();
        m.position.set(s * p.x, p.y - 0.06, p.z - 0.04);
        const body = new THREE.Mesh(
          facetize(new THREE.CylinderGeometry(0.055, 0.055, 1.10, 6), 0xf1f5f9, 0.03, 113),
          pal.mat,
        );
        body.rotation.x = Math.PI / 2;
        m.add(body);
        const tip = new THREE.Mesh(
          facetize(new THREE.ConeGeometry(0.058, 0.24, 6), 0xef4444, 0.03, 114),
          pal.mat,
        );
        tip.rotation.x = -Math.PI / 2;
        tip.position.z = -0.66;
        m.add(tip);
        for (const r of [0, Math.PI / 2]) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.16), pal.darkMat);
          fin.position.z = 0.42;
          fin.rotation.z = r;
          m.add(fin);
        }
        g.add(m);
      }
    }
  } else if (version === 'ant_missiles') {
    // Multi-tube Rocket Pods packed with many tiny red-tipped micro-rockets!
    for (const s of [-1, 1]) {
      for (const p of ATTACH.PYLONS) {
        const pod = new THREE.Group();
        pod.position.set(s * p.x, p.y - 0.07, p.z);
        const box = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.22, 0.19, 0.64), 0x334155, 0.03, 115),
          pal.metalMat,
        );
        addSubtleTriEdges(box, 0.22, 0x09131e);
        pod.add(box);
        // 6 visible mini rocket warheads peeking out the front of each pod
        for (const rx of [-0.06, 0, 0.06]) {
          for (const ry of [-0.04, 0.04]) {
            const tip = new THREE.Mesh(
              new THREE.ConeGeometry(0.024, 0.09, 4),
              new THREE.MeshBasicMaterial({ color: 0xf97316 }),
            );
            tip.rotation.x = -Math.PI / 2;
            tip.position.set(rx, ry, -0.35);
            pod.add(tip);
          }
        }
        g.add(pod);
      }
    }
  }

  return g;
}

// =========================================================================
// 10. KRAFTSTOFFKANISTER (WINGTIP FUEL TANKS) — at x = ±2.84, z = +0.96
// =========================================================================
function buildFuelTanks(version, pal) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const tx = s * ATTACH.TANK_X;
    const ty = ATTACH.TANK_Y;
    const tz = ATTACH.TANK_Z;

    // Wingtip rail bracket
    const rail = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.07, 0.06, 0.72), 0x334155, 0.02, 120),
      pal.metalMat,
    );
    rail.position.set(tx - s * 0.03, ty, tz);
    g.add(rail);

    if (version === 'converter_tank') {
      // Compact metallic tank with glowing green vertical sight-glass window!
      const tank = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.11, 0.11, 0.88, 6), 0x64748b, 0.03, 121),
        pal.metalMat,
      );
      tank.rotation.x = Math.PI / 2;
      tank.position.set(tx + s * 0.09, ty, tz);
      addSubtleTriEdges(tank, 0.22, 0x09131e);
      g.add(tank);
      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.07, 0.48),
        new THREE.MeshBasicMaterial({ color: 0x22c55e }),
      );
      win.position.set(tx + s * 0.09, ty + 0.04, tz);
      g.add(win);
      for (const cz of [-0.46, 0.46]) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.18, 6), pal.metalMat);
        cap.rotation.x = cz < 0 ? -Math.PI / 2 : Math.PI / 2;
        cap.position.set(tx + s * 0.09, ty, tz + cz);
        g.add(cap);
      }
    } else if (version === 'collector_tank') {
      // Tank with a big flared collector funnel scoop at the front!
      const tank = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.12, 0.11, 0.94, 6), 0x334155, 0.03, 122),
        pal.metalMat,
      );
      tank.rotation.x = Math.PI / 2;
      tank.position.set(tx + s * 0.10, ty, tz + 0.06);
      g.add(tank);
      const funnel = new THREE.Mesh(
        facetize(new THREE.ConeGeometry(0.24, 0.36, 7, 1, true), 0x22c55e, 0.03, 123),
        createFacetMaterial({ roughness: 0.3, metalness: 0.45, side: THREE.DoubleSide }),
      );
      funnel.rotation.x = Math.PI / 2;
      funnel.position.set(tx + s * 0.10, ty, tz - 0.56);
      addSubtleTriEdges(funnel, 0.28, 0x052e16);
      g.add(funnel);
      const core = new THREE.Mesh(
        new THREE.CircleGeometry(0.12, 6),
        new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide }),
      );
      core.position.set(tx + s * 0.10, ty, tz - 0.45);
      g.add(core);
    } else if (version === 'big_tank') {
      // Oversized heavy drop-tank pods on both wingtips!
      const tank = new THREE.Mesh(
        facetize(new THREE.CylinderGeometry(0.21, 0.21, 1.48, 8), 0x0ea5e9, 0.04, 124),
        pal.mat,
      );
      tank.rotation.x = Math.PI / 2;
      tank.position.set(tx + s * 0.16, ty, tz);
      addSubtleTriEdges(tank, 0.22, 0x09131e);
      g.add(tank);
      for (const cz of [-0.74, 0.74]) {
        const cap = new THREE.Mesh(
          facetize(new THREE.ConeGeometry(0.21, 0.36, 8), 0x334155, 0.03, 125),
          pal.metalMat,
        );
        cap.rotation.x = cz < 0 ? -Math.PI / 2 : Math.PI / 2;
        cap.position.set(tx + s * 0.16, ty, tz + cz);
        g.add(cap);
      }
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.16), pal.metalMat);
      band.position.set(tx + s * 0.16, ty, tz);
      g.add(band);
    } else {
      // Base wingtip nav lights
      const nav = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.06, 0.12),
        new THREE.MeshBasicMaterial({ color: s < 0 ? 0xef4444 : 0x22c55e }),
      );
      nav.position.set(tx + s * 0.03, ty, tz - 0.24);
      g.add(nav);
    }
  }
  return g;
}

/**
 * Builds the complete Modular Low-Poly Fighter Jet from a 10-slot loadout object.
 * Compatible with renderer.updateAfterburners() and exposes live animation handles in userData!
 */
export function createModularJetModel(loadout = {}, { teamColor = null } = {}) {
  const g = new THREE.Group();
  const pal = makePalette(teamColor);
  const refs = {
    afterburners: [],
    muzzleFlashes: [],
    vectoringNozzles: [],
    radarDish: null,
    davyNoseMissile: null,
    rearTurret: null,
    energyShield: null,
  };

  g.add(buildNose(loadout.nose || null, pal, refs));
  g.add(buildCockpit(loadout.cockpit || null, pal, refs));
  g.add(buildAirvents(loadout.airvent || null, pal));
  g.add(buildBody(loadout.body || null, pal, refs));
  g.add(buildThruster(loadout.thruster || null, pal, refs));
  g.add(buildBooster(loadout.booster || null, refs));
  g.add(buildPitchRudder(loadout.pitchRudder || null, pal));
  g.add(buildYawRudder(loadout.yawRudder || null, pal));
  g.add(buildWeapons(loadout.weapons || null, pal, refs));
  g.add(buildFuelTanks(loadout.fuelTank || null, pal));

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
 * Builds an isolated centered 3D mesh for a single part version — used by the built-in
 * 3D Part Studio (`?partStudio=1`) so we can capture crisp screenshots of every modeled part
 * and turn them into cohesive 2D UI icons!
 */
export function createIsolatedPartMesh(slot, partId) {
  const pal = makePalette(null);
  const refs = {
    afterburners: [],
    muzzleFlashes: [],
    vectoringNozzles: [],
    radarDish: null,
    davyNoseMissile: null,
    rearTurret: null,
    energyShield: null,
  };
  let group;
  switch (slot) {
    case 'nose':        group = buildNose(partId, pal, refs); break;
    case 'cockpit':     group = buildCockpit(partId, pal, refs); break;
    case 'airvent':     group = buildAirvents(partId, pal); break;
    case 'body':        group = buildBody(partId, pal, refs); break;
    case 'thruster':    group = buildThruster(partId, pal, refs); break;
    case 'booster': {
      group = new THREE.Group();
      group.add(buildThruster(null, pal, refs));
      group.add(buildBooster(partId, refs));
      break;
    }
    case 'pitchRudder': group = buildPitchRudder(partId, pal); break;
    case 'yawRudder':   group = buildYawRudder(partId, pal); break;
    case 'weapons':     group = buildWeapons(partId, pal, refs); break;
    case 'fuelTank':    group = buildFuelTanks(partId, pal); break;
    default:            group = createModularJetModel({}); break;
  }

  // Center & normalize bounding box to fit nicely in studio camera frame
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
