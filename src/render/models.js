// High-detail faceted triangulated low-poly 3D models ("Poly Bridge" meets modern fighter jet).
// Every part uses crisp flat-shaded triangular facets with subtle seam creases and mechanical detailing.
// Local orientation convention for ALL models:
//   -Z = forward (nose), +X = right wing, +Y = up.

import * as THREE from 'three';
import { addSubtleTriEdges, createFacetMaterial, facetize } from './lowpoly.js';

function makeTriMesh(verts, colorHex, mat, jitter = 0.055, seed = 1) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  facetize(geo, colorHex, jitter, seed);
  return new THREE.Mesh(geo, mat);
}

/** Creates a thick faceted airfoil wing/fin slab from 4 corner (x, z) points (top & bottom). */
function makeSlab(pFL, pFR, pBR, pBL, yTop, yBot, colorHex, mat, edgeOpacity = 0.18, seed = 1) {
  const [x1, z1] = pFL;
  const [x2, z2] = pFR;
  const [x3, z3] = pBR;
  const [x4, z4] = pBL;
  const verts = [
    // Top face
    x1, yTop, z1,  x4, yTop, z4,  x3, yTop, z3,
    x1, yTop, z1,  x3, yTop, z3,  x2, yTop, z2,
    // Bottom face
    x1, yBot, z1,  x3, yBot, z3,  x4, yBot, z4,
    x1, yBot, z1,  x2, yBot, z2,  x3, yBot, z3,
    // Leading edge
    x1, yTop, z1,  x2, yTop, z2,  x2, yBot, z2,
    x1, yTop, z1,  x2, yBot, z2,  x1, yBot, z1,
    // Trailing edge
    x4, yTop, z4,  x4, yBot, z4,  x3, yBot, z3,
    x4, yTop, z4,  x3, yBot, z3,  x3, yTop, z3,
    // Outer edge (FR -> BR)
    x2, yTop, z2,  x3, yTop, z3,  x3, yBot, z3,
    x2, yTop, z2,  x3, yBot, z3,  x2, yBot, z2,
    // Inner edge (FL -> BL)
    x1, yTop, z1,  x1, yBot, z1,  x4, yBot, z4,
    x1, yTop, z1,  x4, yBot, z4,  x4, yTop, z4,
  ];
  const m = makeTriMesh(verts, colorHex, mat, 0.045, seed);
  if (edgeOpacity > 0) addSubtleTriEdges(m, edgeOpacity, 0x0b1724);
  return m;
}

/** Creates a sleek faceted Sidewinder-style air-to-air missile for wingtip rails & pylons. */
function makeWingMissile(scale = 1.0, bodyHex = 0xeef5fc, tipHex = 0xef4444) {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.4, metalness: 0.22 });
  const body = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(0.055, 0.055, 1.05, 5), bodyHex, 0.04, 3),
    mat,
  );
  body.rotation.x = Math.PI / 2;
  g.add(body);

  const tip = new THREE.Mesh(
    facetize(new THREE.ConeGeometry(0.055, 0.22, 5), tipHex, 0.04, 5),
    mat,
  );
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -0.62;
  g.add(tip);

  for (const r of [0, Math.PI / 2]) {
    const fin = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.22, 0.018, 0.16), 0x334155, 0.04, 7),
      mat,
    );
    fin.position.z = 0.42;
    fin.rotation.z = r;
    g.add(fin);
  }
  g.scale.setScalar(scale);
  return g;
}

/**
 * Builds a detailed faceted fighter jet (player, fighter, or ace).
 * Features sculpted multi-stage nosecone, pitot probe, side air intakes with dark recessed ducts,
 * leading-edge extensions (LEX), framed glass canopy with pilot helmet inside, thick airfoil
 * delta wings with flap seams, wingtip rails & mounted missiles, nav lights, horizontal stabilators,
 * twin canted vertical tail fins with rudder accents, serrated twin exhaust petal rings,
 * and animated multi-stage afterburners (+ Mach shock disks on player).
 */
export function createJetModel(variant = 'player') {
  const g = new THREE.Group();
  const isPlayer = variant === 'player';
  const isAce = variant === 'ace';
  const scale = isPlayer ? 1.0 : isAce ? 1.52 : 1.28;

  // Color palettes — crisp military/arcade contrast
  const bodyCol   = isPlayer ? 0xe6eff8 : isAce ? 0x3b1f47 : 0x8f2424;
  const spineCol  = isPlayer ? 0x305882 : isAce ? 0x7e22ce : 0xc0392b;
  const wingCol   = isPlayer ? 0x1e5da0 : isAce ? 0xa21caf : 0xd6453a;
  const flapCol   = isPlayer ? 0x0f3b6e : isAce ? 0x581c87 : 0x6e1a1a;
  const trimCol   = isPlayer ? 0x38bdf8 : isAce ? 0xf0abfc : 0xfca5a5;
  const noseCol   = isPlayer ? 0x334155 : isAce ? 0x1f2937 : 0x2b1818;
  const darkCol   = 0x141d29;
  const canopyCol = isPlayer ? 0x38f2ff : isAce ? 0xfacc15 : 0xffb703;
  const frameCol  = isPlayer ? 0x1e293b : isAce ? 0x1c1026 : 0x2c1212;

  const mat = createFacetMaterial({ roughness: 0.36, metalness: 0.24 });
  const darkMat = createFacetMaterial({ roughness: 0.52, metalness: 0.35 });
  const metalMat = createFacetMaterial({ roughness: 0.28, metalness: 0.58 });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: canopyCol,
    flatShading: true,
    roughness: 0.1,
    metalness: 0.42,
    emissive: canopyCol,
    emissiveIntensity: isPlayer ? 0.32 : 0.22,
    transparent: true,
    opacity: 0.84,
  });

  // 1) Pitot probe needle
  const pitot = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(0.012, 0.025, 0.52, 4), 0xcbd5e1, 0.03, 1),
    metalMat,
  );
  pitot.rotation.x = Math.PI / 2;
  pitot.position.set(0, 0.01, -2.56);
  g.add(pitot);

  // 2) Radome nosecone (dark charcoal anti-glare tip)
  const radomeGeo = new THREE.ConeGeometry(0.28, 1.05, 8);
  radomeGeo.rotateX(-Math.PI / 2);
  radomeGeo.scale(1.0, 0.72, 1.0);
  facetize(radomeGeo, noseCol, 0.04, 2);
  const radome = new THREE.Mesh(radomeGeo, mat);
  radome.position.set(0, 0.01, -1.85);
  addSubtleTriEdges(radome, 0.2, 0x09131e);
  g.add(radome);

  // 3) Forward cockpit fuselage section (octagonal loft)
  const fwdFuseGeo = new THREE.CylinderGeometry(0.28, 0.48, 1.42, 8);
  fwdFuseGeo.rotateX(Math.PI / 2);
  fwdFuseGeo.scale(1.06, 0.68, 1.0);
  facetize(fwdFuseGeo, bodyCol, 0.045, 5);
  const fwdFuse = new THREE.Mesh(fwdFuseGeo, mat);
  fwdFuse.position.set(0, 0.02, -0.65);
  addSubtleTriEdges(fwdFuse, 0.16, 0x0b1724);
  g.add(fwdFuse);

  // 4) Central main fuselage body & rear blending deck
  const midFuseGeo = new THREE.BoxGeometry(0.98, 0.48, 1.72);
  facetize(midFuseGeo, bodyCol, 0.05, 8);
  const midFuse = new THREE.Mesh(midFuseGeo, mat);
  midFuse.position.set(0, 0.02, 0.58);
  addSubtleTriEdges(midFuse, 0.16, 0x0b1724);
  g.add(midFuse);

  // Dorsal spine fairing running from canopy back to tail
  const spineGeo = new THREE.CylinderGeometry(0.22, 0.34, 1.85, 5);
  spineGeo.rotateX(Math.PI / 2);
  spineGeo.scale(1.05, 0.65, 1.0);
  facetize(spineGeo, spineCol, 0.05, 12);
  const spine = new THREE.Mesh(spineGeo, mat);
  spine.position.set(0, 0.24, 0.55);
  addSubtleTriEdges(spine, 0.16, 0x0b1724);
  g.add(spine);

  // Cockpit recessed tub + pilot helmet + HUD glass pane
  const tub = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.42, 0.18, 0.92), darkCol, 0.03, 14),
    darkMat,
  );
  tub.position.set(0, 0.22, -0.58);
  g.add(tub);

  const pilotSeat = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(0.22, 0.26, 0.14), 0x334155, 0.04, 15),
    darkMat,
  );
  pilotSeat.position.set(0, 0.28, -0.34);
  g.add(pilotSeat);

  const helmet = new THREE.Mesh(
    facetize(new THREE.IcosahedronGeometry(0.11, 0), isPlayer ? 0xf8fafc : 0xfde047, 0.03, 16),
    mat,
  );
  helmet.position.set(0, 0.36, -0.49);
  g.add(helmet);

  const hudGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.13, 0.02),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.72 }),
  );
  hudGlass.position.set(0, 0.33, -0.84);
  hudGlass.rotation.x = -0.35;
  g.add(hudGlass);

  // Multi-faceted bubble canopy + armored bow frame arcs
  const canGeo = new THREE.IcosahedronGeometry(0.32, 1);
  canGeo.scale(0.84, 0.62, 2.02);
  const canopy = new THREE.Mesh(canGeo, canopyMat);
  canopy.position.set(0, 0.26, -0.52);
  g.add(canopy);

  for (const [fz, rScale] of [[-0.84, 0.78], [-0.30, 0.86]]) {
    const arcGeo = new THREE.TorusGeometry(0.27 * rScale, 0.028, 4, 7, Math.PI);
    facetize(arcGeo, frameCol, 0.03, 17);
    const arc = new THREE.Mesh(arcGeo, darkMat);
    arc.position.set(0, 0.22, fz);
    g.add(arc);
  }

  // 5) Twin Side Air Intakes with recessed dark ducts & chamfered splitter lips
  for (const side of [-1, 1]) {
    const housingGeo = new THREE.BoxGeometry(0.42, 0.38, 1.85);
    facetize(housingGeo, side < 0 ? bodyCol : bodyCol, 0.05, side < 0 ? 20 : 21);
    const housing = new THREE.Mesh(housingGeo, mat);
    housing.position.set(side * 0.56, -0.02, 0.32);
    addSubtleTriEdges(housing, 0.2, 0x0b1724);
    g.add(housing);

    // Angled top intake cowl lip
    const cowl = makeSlab(
      [side * 0.34, -0.68], [side * 0.78, -0.58],
      [side * 0.78, -0.22], [side * 0.34, -0.22],
      0.20, 0.14,
      spineCol, mat, 0.2, 23 + side,
    );
    g.add(cowl);

    // Dark recessed intake aperture
    const duct = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.32, 0.26, 0.12), 0x070d16, 0.02, 24),
      darkMat,
    );
    duct.position.set(side * 0.56, -0.03, -0.59);
    g.add(duct);

    // Intake highlight stripe
    const lipTrim = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.06, 0.28, 0.12), trimCol, 0.03, 25),
      mat,
    );
    lipTrim.position.set(side * 0.76, -0.02, -0.58);
    g.add(lipTrim);
  }

  // 6) Leading-Edge Extensions (LEX / Strakes) blending forward fuselage into main wings
  for (const side of [-1, 1]) {
    const lex = makeSlab(
      [side * 0.30, -1.25], [side * 0.56, -0.65],
      [side * 0.88, -0.18], [side * 0.36, -0.18],
      0.08, -0.02,
      spineCol, mat, 0.18, 28 + side,
    );
    g.add(lex);
  }

  // 7) Sculpted Main Delta Wings with aileron/flap trailing panels, wingtip rails & missiles
  for (const side of [-1, 1]) {
    const xRoot = side * 0.52;
    const xTip = side * 2.15;
    const wing = isAce
      ? makeSlab(
          [xRoot, -0.28], [xTip, -0.08], // forward-swept aggressive Ace silhouette
          [xTip * 0.92, 0.62], [xRoot, 1.05],
          0.07, -0.05,
          wingCol, mat, 0.2, 30 + side,
        )
      : makeSlab(
          [xRoot, -0.35], [xTip, 0.78],
          [xTip, 1.24], [xRoot, 1.18],
          0.07, -0.05,
          wingCol, mat, 0.2, 30 + side,
        );
    g.add(wing);

    // Trailing-edge flap / aileron trim panel
    const zFlapRoot = isAce ? 0.92 : 1.08;
    const zFlapTip = isAce ? 0.54 : 1.14;
    const flap = makeSlab(
      [side * 0.62, zFlapRoot - 0.18], [side * 1.92, zFlapTip - 0.16],
      [side * 1.92, zFlapTip + 0.12], [side * 0.62, zFlapRoot + 0.14],
      0.075, -0.04,
      flapCol, mat, 0.16, 33 + side,
    );
    g.add(flap);

    // Wing decal / accent stripe
    const stripe = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.16, 0.03, isAce ? 0.72 : 1.38), trimCol, 0.03, 35 + side),
      mat,
    );
    stripe.position.set(side * 1.30, 0.085, isAce ? 0.28 : 0.56);
    stripe.rotation.y = isAce ? side * -0.18 : side * -0.64;
    g.add(stripe);

    // Wingtip launcher rail
    const tipZ = isAce ? 0.26 : 1.02;
    const rail = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.10, 0.10, 0.95), 0x334155, 0.04, 38 + side),
      darkMat,
    );
    rail.position.set(side * 2.16, 0.01, tipZ);
    g.add(rail);

    // Wingtip missile
    const msl = makeWingMissile(isPlayer ? 0.92 : 0.78, isPlayer ? 0xeef5fc : 0xe2e8f0, isPlayer ? 0x38bdf8 : 0xef4444);
    msl.position.set(side * 2.22, -0.04, tipZ - 0.05);
    g.add(msl);

    // Underwing ordnance pylon + drop tank / missile (player & ace)
    if (isPlayer || isAce) {
      const pylon = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.08, 0.24, 0.55), 0x334155, 0.04, 41 + side),
        darkMat,
      );
      pylon.position.set(side * 1.18, -0.14, isAce ? 0.24 : 0.62);
      g.add(pylon);
      const subMsl = makeWingMissile(0.86, 0xf8fafc, isPlayer ? 0xf59e0b : 0xf43f5e);
      subMsl.position.set(side * 1.18, -0.28, isAce ? 0.18 : 0.56);
      g.add(subMsl);
    }

    // Navigation light (red port / green starboard)
    const nav = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff3b3b : 0x22c55e }),
    );
    nav.position.set(side * 2.18, 0.08, isAce ? -0.06 : 0.80);
    g.add(nav);
  }

  // Forward canards on Ace interceptors
  if (isAce) {
    for (const side of [-1, 1]) {
      const can = makeSlab(
        [side * 0.32, -1.32], [side * 1.05, -0.92],
        [side * 0.96, -0.68], [side * 0.34, -0.84],
        0.06, -0.01,
        trimCol, mat, 0.18, 45 + side,
      );
      g.add(can);
    }
  }

  // 8) Horizontal Stabilators (rear elevators)
  for (const side of [-1, 1]) {
    const stab = makeSlab(
      [side * 0.45, 1.24], [side * 1.28, 1.56],
      [side * 1.22, 1.92], [side * 0.45, 1.72],
      0.03, -0.03,
      wingCol, mat, 0.18, 50 + side,
    );
    g.add(stab);
  }

  // 9) Twin Canted Vertical Stabilizers with angled rudder trim tabs
  const finMat = createFacetMaterial({ roughness: 0.4, metalness: 0.22, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const finGroup = new THREE.Group();
    finGroup.position.set(side * 0.46, 0.16, 1.08);
    finGroup.rotation.z = side * -0.34; // canted outward!

    const finVerts = [
      // Right/outer face
      0.025, 0.0, -0.36,   0.025, 0.94, 0.56,   0.025, 0.0, 0.62,
      0.025, 0.0, -0.36,   0.025, 0.94, 0.22,   0.025, 0.94, 0.56,
      // Left/inner face
      -0.025, 0.0, -0.36,  -0.025, 0.0, 0.62,   -0.025, 0.94, 0.56,
      -0.025, 0.0, -0.36,  -0.025, 0.94, 0.56,  -0.025, 0.94, 0.22,
      // Leading edge
      -0.025, 0.0, -0.36,  0.025, 0.0, -0.36,   0.025, 0.94, 0.22,
      -0.025, 0.0, -0.36,  0.025, 0.94, 0.22,   -0.025, 0.94, 0.22,
      // Top cap
      -0.025, 0.94, 0.22,  0.025, 0.94, 0.22,   0.025, 0.94, 0.56,
      -0.025, 0.94, 0.22,  0.025, 0.94, 0.56,   -0.025, 0.94, 0.56,
      // Trailing edge
      -0.025, 0.0, 0.62,   0.025, 0.0, 0.62,    0.025, 0.94, 0.56,
      -0.025, 0.0, 0.62,   0.025, 0.94, 0.56,   -0.025, 0.94, 0.56,
    ];
    const finMesh = makeTriMesh(finVerts, spineCol, finMat, 0.045, 60 + side);
    addSubtleTriEdges(finMesh, 0.2, 0x0b1724);
    finGroup.add(finMesh);

    // Accent tip stripe on tail fin
    const finTip = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.075, 0.14, 0.36), trimCol, 0.03, 64 + side),
      mat,
    );
    finTip.position.set(0, 0.87, 0.39);
    finGroup.add(finTip);

    // Tail strobe beacon (white)
    if (side === 1) {
      const strobe = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      );
      strobe.position.set(0, 0.97, 0.48);
      finGroup.add(strobe);
    }

    g.add(finGroup);
  }

  // 10) Dual Engine Nacelles + Serrated Petal Exhaust Nozzles + Afterburners
  const afterburners = [];
  const machDisks = [];
  for (const side of [-1, 1]) {
    const sx = side * 0.36;

    const nacelle = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.26, 0.29, 0.72, 8), 0x475569, 0.05, 70 + side),
      metalMat,
    );
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(sx, 0.01, 1.38);
    addSubtleTriEdges(nacelle, 0.2, 0x0f172a);
    g.add(nacelle);

    const ring = new THREE.Mesh(
      facetize(new THREE.CylinderGeometry(0.21, 0.25, 0.28, 8), 0x1e293b, 0.05, 72 + side),
      metalMat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(sx, 0.01, 1.78);
    g.add(ring);

    // Serrated exhaust petals
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI * 2) / 8;
      const petal = new THREE.Mesh(
        facetize(new THREE.BoxGeometry(0.11, 0.03, 0.24), k % 2 === 0 ? 0x334155 : 0x1e293b, 0.03, 74 + k),
        metalMat,
      );
      petal.position.set(sx + Math.cos(ang) * 0.22, 0.01 + Math.sin(ang) * 0.22, 1.84);
      petal.rotation.z = ang + Math.PI / 2;
      g.add(petal);
    }

    // Glowing inner burner core ring
    const coreDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.17, 8),
      new THREE.MeshBasicMaterial({ color: isPlayer ? 0x7dd3fc : 0xff9a3d }),
    );
    coreDisc.position.set(sx, 0.01, 1.91);
    g.add(coreDisc);

    // Multi-stage animated Afterburner plume
    const outerGeo = new THREE.ConeGeometry(0.22, 1.85, 6);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.translate(0, 0, 0.92);
    const outerMat = new THREE.MeshBasicMaterial({
      color: isPlayer ? 0xff7b00 : 0xff4d00,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.position.set(sx, 0.01, 1.88);

    const innerGeo = new THREE.ConeGeometry(0.125, 1.25, 6);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.translate(0, 0, 0.62);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xfff7c2,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    outer.add(inner);

    if (isPlayer) {
      for (let d = 0; d < 3; d++) {
        const disk = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.14 - d * 0.025, 0),
          new THREE.MeshBasicMaterial({
            color: 0xe0faff,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        disk.scale.set(1.0, 1.0, 0.42);
        disk.position.set(0, 0, 0.45 + d * 0.50);
        outer.add(disk);
        machDisks.push(disk);
      }
    }

    g.add(outer);
    afterburners.push({ outer, outerMat, inner, innerMat });
  }

  // Twin Autocannon Muzzle Flashes (additive faceted cones + white-hot core)
  const muzzleFlashes = [];
  for (const side of [-1.45, 1.45]) {
    const mf = new THREE.Group();
    mf.position.set(side, -0.05, -2.05);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 1.65, 6),
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.8;
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.52, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    mf.add(cone, star);
    mf.visible = false;
    g.add(mf);
    muzzleFlashes.push(mf);
  }

  g.scale.setScalar(scale);
  g.userData = { afterburners, machDisks, muzzleFlashes, bodyMeshes: [fwdFuse, midFuse, spine], originalMat: mat };
  return g;
}

/** Detailed faceted Destroyer Ship (boat): flared bow, dual funnels, bridge windows, turrets, radar, helipad. */
export function createBoatModel() {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.62, metalness: 0.28 });
  const darkMat = createFacetMaterial({ roughness: 0.45, metalness: 0.4 });

  // Red waterline hull
  const redGeo = new THREE.BoxGeometry(5.0, 1.1, 21.5);
  facetize(redGeo, 0xb91c1c, 0.05, 1);
  const redHull = new THREE.Mesh(redGeo, mat);
  redHull.position.y = 0.5;
  g.add(redHull);

  // Main armored steel hull
  const hullGeo = new THREE.BoxGeometry(5.4, 2.0, 20.0);
  facetize(hullGeo, 0x64748b, 0.06, 2);
  const hull = new THREE.Mesh(hullGeo, mat);
  hull.position.y = 1.65;
  addSubtleTriEdges(hull, 0.18, 0x0f172a);
  g.add(hull);

  // Flared pointed bow wedge (-Z)
  const bowGeo = new THREE.ConeGeometry(3.85, 7.6, 4);
  bowGeo.rotateX(-Math.PI / 2);
  bowGeo.rotateZ(Math.PI / 4);
  bowGeo.scale(1.0, 0.62, 1.0);
  facetize(bowGeo, 0x768699, 0.06, 3);
  const bow = new THREE.Mesh(bowGeo, mat);
  bow.position.set(0, 1.65, -13.6);
  addSubtleTriEdges(bow, 0.18, 0x0f172a);
  g.add(bow);

  // Stern helipad deck (+Z)
  const pad = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(4.6, 0.16, 4.8), 0x334155, 0.04, 4),
    darkMat,
  );
  pad.position.set(0, 2.72, 7.4);
  g.add(pad);
  const hRing = new THREE.Mesh(
    new THREE.RingGeometry(1.1, 1.45, 10),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide }),
  );
  hRing.rotation.x = -Math.PI / 2;
  hRing.position.set(0, 2.82, 7.4);
  g.add(hRing);

  // Multi-deck bridge superstructure + dark wrap-around glass
  const brLow = new THREE.Mesh(facetize(new THREE.BoxGeometry(3.8, 1.7, 6.2), 0x94a3b8, 0.05, 5), mat);
  brLow.position.set(0, 3.45, -0.4);
  addSubtleTriEdges(brLow, 0.18, 0x1e293b);
  g.add(brLow);

  const brHigh = new THREE.Mesh(facetize(new THREE.BoxGeometry(3.0, 1.4, 3.8), 0xcbd5e1, 0.05, 6), mat);
  brHigh.position.set(0, 4.9, -1.0);
  addSubtleTriEdges(brHigh, 0.18, 0x1e293b);
  g.add(brHigh);

  const windows = new THREE.Mesh(
    new THREE.BoxGeometry(3.08, 0.42, 2.2),
    new THREE.MeshBasicMaterial({ color: 0x0f172a }),
  );
  windows.position.set(0, 5.15, -1.7);
  g.add(windows);

  // Angled exhaust funnels
  for (const fz of [1.8, 3.8]) {
    const fun = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.52, 0.68, 2.6, 6), 0x475569, 0.05, 7), mat);
    fun.position.set(0, 4.3, fz);
    fun.rotation.x = 0.16;
    const cap = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.54, 0.54, 0.35, 6), 0x1e293b, 0.03, 8), darkMat);
    cap.position.set(0, 5.55, fz + 0.2);
    cap.rotation.x = 0.16;
    g.add(fun, cap);
  }

  // Side lifeboat pods
  for (const side of [-1, 1]) {
    const life = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.28, 0.28, 1.8, 5), 0xf97316, 0.05, 9), mat);
    life.rotation.x = Math.PI / 2;
    life.position.set(side * 2.4, 2.85, 2.0);
    g.add(life);
  }

  // Mast + rotating radar bar
  const mast = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.14, 0.28, 3.8, 5), 0x334155, 0.04, 10), darkMat);
  mast.position.set(0, 7.2, -0.8);
  g.add(mast);

  const radarPivot = new THREE.Group();
  radarPivot.position.set(0, 8.8, -0.8);
  const bar = new THREE.Mesh(facetize(new THREE.BoxGeometry(2.6, 0.28, 0.36), 0xfbbf24, 0.04, 11), mat);
  radarPivot.add(bar);
  g.add(radarPivot);

  // Articulated Twin-Barrel Forward Gun Turret (matches sim turret at zOff=+6.2, yOff=3.25 -> mirrored Z=-6.2)
  const yawPivot = new THREE.Group();
  yawPivot.position.set(0, 3.25, -6.2);

  const turBase = new THREE.Mesh(facetize(new THREE.BoxGeometry(2.1, 1.1, 2.3), 0x475569, 0.05, 12), mat);
  addSubtleTriEdges(turBase, 0.2, 0x0f172a);
  yawPivot.add(turBase);

  const pitchPivot = new THREE.Group();
  pitchPivot.position.set(0, 0.35, -0.7);
  const barrels = [];
  for (const bx of [-0.42, 0.42]) {
    const barrel = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.12, 0.16, 2.9, 6), 0xe2e8f0, 0.04, 13), darkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0, -1.35);
    pitchPivot.add(barrel);
    barrels.push(barrel);
  }
  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.7, 1.9, 6),
    new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0, -3.1);
  pitchPivot.add(muzzleFlash);

  yawPivot.add(pitchPivot);
  g.add(yawPivot);
  const turret = { yawPivot, pitchPivot, barrels, baseBarZ: -1.35, muzzleFlash };

  // Foam wake triangle (+Z)
  const wakeGeo = new THREE.ConeGeometry(3.8, 13.0, 3);
  wakeGeo.rotateX(Math.PI / 2);
  wakeGeo.scale(1.2, 0.05, 1.0);
  const wake = new THREE.Mesh(
    wakeGeo,
    new THREE.MeshBasicMaterial({ color: 0xe6faff, transparent: true, opacity: 0.68 }),
  );
  wake.position.set(0, 0.35, 16.5);
  g.add(wake);

  g.userData = { hitMeshes: [hull, bow, brLow, brHigh], radarPivot, turret };
  return g;
}

/** Detailed Island Bunker with berm, stepped concrete casemate, dual flak barrels & antenna. */
export function createBunkerModel() {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.9, metalness: 0.1 });
  const darkMat = createFacetMaterial({ roughness: 0.55, metalness: 0.35 });

  const berm = new THREE.Mesh(facetize(new THREE.CylinderGeometry(4.4, 5.6, 1.2, 7), 0x5c6b53, 0.08, 1), mat);
  berm.position.y = 0.5;
  g.add(berm);

  const base = new THREE.Mesh(facetize(new THREE.CylinderGeometry(3.4, 4.2, 2.6, 6), 0x8d959e, 0.08, 2), mat);
  base.position.y = 1.6;
  addSubtleTriEdges(base, 0.2, 0x1e293b);
  g.add(base);

  const slit = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(3.52, 3.52, 0.45, 6), 0x0f172a, 0.03, 3),
    darkMat,
  );
  slit.position.y = 2.25;
  g.add(slit);

  const turretBase = new THREE.Mesh(facetize(new THREE.CylinderGeometry(1.6, 2.0, 1.1, 6), 0x475569, 0.07, 4), mat);
  turretBase.position.y = 3.25;
  g.add(turretBase);

  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 3.7, 0);
  for (const bx of [-0.4, 0.4]) {
    const barrel = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.12, 0.16, 2.8, 5), 0xcbd5e1, 0.04, 5), darkMat);
    barrel.rotation.x = 0.65;
    barrel.position.set(bx, 0.6, -1.0);
    turretPivot.add(barrel);
  }
  g.add(turretPivot);

  g.userData = { radarPivot: turretPivot };
  return g;
}

/** Detailed Island SAM Battery with armored chassis, 4 missile canisters, hazard strip & rotating dish. */
export function createSAMModel() {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.68, metalness: 0.24 });
  const darkMat = createFacetMaterial({ roughness: 0.5, metalness: 0.38 });

  const pad = new THREE.Mesh(facetize(new THREE.CylinderGeometry(3.9, 4.8, 1.2, 8), 0x475569, 0.07, 1), darkMat);
  pad.position.y = 0.6;
  addSubtleTriEdges(pad, 0.18, 0xfbbf24);
  g.add(pad);

  const body = new THREE.Mesh(facetize(new THREE.BoxGeometry(3.6, 1.7, 3.8), 0xb91c1c, 0.06, 2), mat);
  body.position.y = 1.95;
  addSubtleTriEdges(body, 0.22, 0xffffff);
  g.add(body);

  // Hazard collar strip
  const stripe = new THREE.Mesh(
    facetize(new THREE.BoxGeometry(3.75, 0.32, 3.95), 0xfbbf24, 0.04, 3),
    mat,
  );
  stripe.position.y = 1.35;
  g.add(stripe);

  // 4-pack angled missile canisters with red nose caps
  for (const sx of [-1.05, 1.05]) {
    for (const sy of [2.95, 3.62]) {
      const tube = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.28, 0.32, 3.5, 6), 0xf1f5f9, 0.05, 4), mat);
      tube.position.set(sx, sy, -0.35);
      tube.rotation.x = 0.68;
      g.add(tube);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.55, 6),
        new THREE.MeshBasicMaterial({ color: 0xff3b3b }),
      );
      cap.position.set(sx, sy + 1.38, -1.62);
      cap.rotation.x = -0.89;
      g.add(cap);
    }
  }

  // Rotating triangulated parabolic radar dish
  const radarPivot = new THREE.Group();
  radarPivot.position.set(0, 3.05, 1.0);
  const stalk = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.18, 0.28, 1.2, 5), 0x334155, 0.04, 6), darkMat);
  stalk.position.y = 0.5;
  radarPivot.add(stalk);

  const dish = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(1.55, 0.45, 0.55, 8), 0xfbbf24, 0.06, 7),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.32,
      emissive: 0xb45309,
      emissiveIntensity: 0.4,
    }),
  );
  dish.position.y = 1.45;
  dish.rotation.x = Math.PI * 0.42;
  radarPivot.add(dish);
  g.add(radarPivot);

  g.userData = { radarPivot };
  return g;
}

/** Boss 1: Kampf-Zeppelin "GOLIATH" — 9 independent buckling bays with steel ribs, cross-bracing, per-bay skin panels & fire pockets for organic Hindenburg collapse. */
export function createZeppelinBossModel() {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.52, metalness: 0.2 });
  const darkMat = createFacetMaterial({ roughness: 0.45, metalness: 0.4 });

  const hullGroup = new THREE.Group();
  const skeletonGroup = new THREE.Group();
  skeletonGroup.visible = false;

  const girderMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.0,
    flatShading: true,
    roughness: 0.52,
    metalness: 0.76,
  });

  // 9 axial structural bays from bow (bay 0) to stern (bay 8)
  const BAY_COUNT = 9;
  const HALF_LEN = 26.0;
  const MAX_R = 9.5;
  const zStations = [];
  for (let i = 0; i <= BAY_COUNT; i++) {
    zStations.push(-23.5 + (i / BAY_COUNT) * 47.0);
  }
  const radiusAt = (z) => {
    const u = Math.max(-0.985, Math.min(0.985, z / HALF_LEN));
    return Math.max(1.4, MAX_R * Math.sqrt(Math.max(0.03, 1.0 - u * u)));
  };

  const bays = [];
  const hitMeshes = [];
  let repSkinMat = null;
  let repFireMat = null;
  let repFireMesh = null;

  for (let i = 0; i < BAY_COUNT; i++) {
    const z0 = zStations[i];
    const z1 = zStations[i + 1];
    const zm = (z0 + z1) * 0.5;
    const dz = z1 - z0;
    const r0 = radiusAt(z0);
    const r1 = radiusAt(z1);
    const rm = (r0 + r1) * 0.5;
    const isRed = i === 2 || i === 6;
    const isStripe = i === 4;
    const isBow = i === 0;
    const isTail = i === BAY_COUNT - 1;

    // Deterministic irregular collapse traits per bay
    const s1 = Math.sin((i + 1) * 12.9898) * 43758.5453;
    const s2 = Math.sin((i + 1) * 78.233) * 19341.123;
    const s3 = Math.sin((i + 1) * 39.425) * 28471.719;
    const rnd1 = s1 - Math.floor(s1);
    const rnd2 = s2 - Math.floor(s2);
    const rnd3 = s3 - Math.floor(s3);

    // Outer fabric skin section — OPAQUE & FrontSide when intact (prevents WebGL depth-sorting glitches!)
    // Switches to transparent/DoubleSide dynamically in renderer.js only while burning/fading.
    const hullPart = new THREE.Group();
    hullPart.position.set(0, 0, zm);
    const baySkinMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.14,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    if (!repSkinMat) repSkinMat = baySkinMat;

    // NOTE: After rotateX(+PI/2), CylinderGeometry radiusTop (+Y) maps to +Z (r1) and radiusBottom (-Y) maps to -Z (r0)!
    const rawSegGeo = new THREE.CylinderGeometry(r1, r0, dz + 0.04, 14, 1, true);
    rawSegGeo.rotateX(Math.PI / 2);
    const skinColor = isRed ? 0xdc2626 : isStripe ? 0x94a3b8 : 0xd8dee9;
    const segGeo = facetize(rawSegGeo, skinColor, 0.045, 10 + i * 7);
    const segMesh = new THREE.Mesh(segGeo, baySkinMat);
    addSubtleTriEdges(segMesh, 0.14, 0x1e293b);
    hullPart.add(segMesh);
    hitMeshes.push(segMesh);

    // Tapered open-ended rib seam band hugging the outer hull curvature cleanly (no internal disc caps!)
    const bandHalf = isRed ? 0.9 : 0.34;
    const br0 = radiusAt(zm - bandHalf) + 0.12;
    const br1 = radiusAt(zm + bandHalf) + 0.12;
    const rawBandGeo = new THREE.CylinderGeometry(br1, br0, bandHalf * 2, 14, 1, true);
    rawBandGeo.rotateX(Math.PI / 2);
    const bandGeo = facetize(rawBandGeo, isRed ? 0xb91c1c : 0x64748b, 0.035, 50 + i);
    const band = new THREE.Mesh(bandGeo, baySkinMat);
    hullPart.add(band);

    // Rounded bow cap + mooring spire attached flush to bay 0 (-dz/2 = z0)
    if (isBow) {
      const capLen = 3.2;
      const rawCapGeo = new THREE.CylinderGeometry(r0, 0.55, capLen, 14, 2, false);
      rawCapGeo.rotateX(Math.PI / 2);
      // Slight rounded dome profile along cap vertices
      const cp = rawCapGeo.attributes.position;
      for (let vi = 0; vi < cp.count; vi++) {
        const vz = cp.getZ(vi);
        const t = (vz + capLen * 0.5) / capLen; // 0 = tip (-z), 1 = seam (+z)
        const scaleR = t < 0.01 ? 1.0 : (Math.sqrt(Math.max(0.02, 1 - (1 - t) * (1 - t))) * r0) / Math.max(0.05, Math.hypot(cp.getX(vi), cp.getY(vi)));
        if (t > 0.01 && t < 0.99) {
          cp.setX(vi, cp.getX(vi) * scaleR);
          cp.setY(vi, cp.getY(vi) * scaleR);
        }
      }
      rawCapGeo.computeVertexNormals();
      const capGeo = facetize(rawCapGeo, 0xcbd5e1, 0.04, 21);
      const bowCap = new THREE.Mesh(capGeo, baySkinMat);
      bowCap.position.z = -dz * 0.5 - capLen * 0.5 + 0.02;
      addSubtleTriEdges(bowCap, 0.14, 0x1e293b);
      hullPart.add(bowCap);

      const spire = new THREE.Mesh(facetize(new THREE.ConeGeometry(0.95, 2.8, 6), 0xfbbf24, 0.05, 22), mat);
      spire.rotation.x = -Math.PI / 2;
      spire.position.z = -dz * 0.5 - capLen - 1.1;
      hullPart.add(spire);
    }

    // Tapered tail cone + cruciform red tail fins attached flush to stern bay (bay 8)
    let tailFins = null;
    if (isTail) {
      const tCapLen = 3.6;
      const rawTCapGeo = new THREE.CylinderGeometry(0.45, r1, tCapLen, 14, 2, false);
      rawTCapGeo.rotateX(Math.PI / 2);
      const tp = rawTCapGeo.attributes.position;
      for (let vi = 0; vi < tp.count; vi++) {
        const vz = tp.getZ(vi);
        const t = (tCapLen * 0.5 - vz) / tCapLen; // 0 = rear tip (+z), 1 = seam (-z)
        if (t > 0.01 && t < 0.99) {
          const targetR = Math.sqrt(Math.max(0.02, 1 - (1 - t) * (1 - t))) * r1;
          const curR = Math.max(0.05, Math.hypot(tp.getX(vi), tp.getY(vi)));
          tp.setX(vi, tp.getX(vi) * (targetR / curR));
          tp.setY(vi, tp.getY(vi) * (targetR / curR));
        }
      }
      rawTCapGeo.computeVertexNormals();
      const tCapGeo = facetize(rawTCapGeo, 0xcbd5e1, 0.04, 33);
      const sternCap = new THREE.Mesh(tCapGeo, baySkinMat);
      sternCap.position.z = dz * 0.5 + tCapLen * 0.5 - 0.02;
      addSubtleTriEdges(sternCap, 0.14, 0x1e293b);
      hullPart.add(sternCap);

      tailFins = new THREE.Group();
      tailFins.position.set(0, 0, -1.6);
      const finH = new THREE.Mesh(facetize(new THREE.BoxGeometry(22.0, 0.85, 9.6), 0xb91c1c, 0.05, 31), baySkinMat);
      const finV = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.85, 22.0, 9.6), 0xb91c1c, 0.05, 32), baySkinMat);
      addSubtleTriEdges(finH, 0.18, 0xffffff);
      addSubtleTriEdges(finV, 0.18, 0xffffff);
      tailFins.add(finH, finV);
      hullPart.add(tailFins);
    }
    hullGroup.add(hullPart);

    // Internal steel rigid skeleton bay (ring frame + spoked cross-bracing + 10 girder struts + fire pocket)
    const skelPart = new THREE.Group();
    skelPart.position.set(0, 0, zm);

    // Individual ring frame slightly darkened/scorched variety
    const bayGirderMat = girderMat.clone();
    const ringR = Math.max(1.8, rm * 0.95);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.28, 5, 11), bayGirderMat);
    skelPart.add(ring);

    // Secondary thinner aft ring for crisp lattice silhouette
    const ringBack = new THREE.Mesh(new THREE.TorusGeometry(Math.max(1.5, r1 * 0.92), 0.18, 4, 10), bayGirderMat);
    ringBack.position.z = dz * 0.48;
    skelPart.add(ringBack);

    // Internal radial cross-brace struts (spoked Zeppelin bulkhead)
    const spokeCount = i % 2 === 0 ? 4 : 3;
    for (let k = 0; k < spokeCount; k++) {
      const ang = (k / spokeCount) * Math.PI + (rnd1 * 0.25);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, ringR * 1.92, 0.18), bayGirderMat);
      spoke.rotation.z = ang;
      skelPart.add(spoke);
    }

    // 10 axial longitudinal girder segments spanning this bay (can shear & bend independently!)
    const girders = [];
    for (let j = 0; j < 10; j++) {
      const ang = (j / 10) * Math.PI * 2;
      const gLen = Math.hypot(dz + 0.5, r1 - r0);
      const gMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, gLen), bayGirderMat);
      gMesh.position.set(Math.cos(ang) * rm * 0.94, Math.sin(ang) * rm * 0.94, 0);
      const slope = Math.atan2(r1 - r0, dz);
      gMesh.rotation.set(
        -Math.sin(ang) * slope,
        Math.cos(ang) * slope,
        ang,
      );
      skelPart.add(gMesh);
      girders.push({
        mesh: gMesh,
        baseX: gMesh.position.x,
        baseY: gMesh.position.y,
        baseRot: gMesh.rotation.clone(),
        ang,
        bendSeed: Math.sin((i * 13 + j * 7) * 9.73) * 0.5 + 0.5,
      });
    }

    // Individual internal fire pocket inside this bay
    const fireMat = new THREE.MeshBasicMaterial({
      color: i >= 5 ? 0xff7b00 : 0xff4d00,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const fireGeo = new THREE.IcosahedronGeometry(ringR * 0.54, 1);
    fireGeo.scale(1.0, 0.92, dz * 0.14 + 0.55);
    const fireMesh = new THREE.Mesh(fireGeo, fireMat);
    skelPart.add(fireMesh);
    if (!repFireMat) {
      repFireMat = fireMat;
      repFireMesh = fireMesh;
    }

    skeletonGroup.add(skelPart);

    bays.push({
      idx: i,
      hullPart,
      skelPart,
      tailFins,
      skinMat: baySkinMat,
      girderMat: bayGirderMat,
      fireMesh,
      fireMat,
      girders,
      baseZ: zm,
      radius: rm,
      isBow,
      isTail,
      seed: rnd1,
      sideDir: rnd2 > 0.5 ? 1 : -1,
      twistMul: (rnd3 - 0.5) * 1.45,
      pinchX: 0.25 + rnd1 * 0.55,
      pinchY: 0.14 + rnd2 * 0.42,
      sagMul: 0.65 + rnd3 * 0.85,
      burnDelay: (BAY_COUNT - 1 - i) * 0.055 + (rnd2 - 0.5) * 0.04,
      buckleDelay: (i >= 5 ? (i - 5) * 0.04 : (5 - i) * 0.075) + rnd1 * 0.08,
    });
  }

  g.add(hullGroup);
  g.add(skeletonGroup);

  // 4 Side engine nacelles with spinning propellers (wrapped so they tilt/tear loose during collapse)
  const rotors = [];
  const nacelles = [];
  for (const side of [-1, 1]) {
    for (const pz of [-5.5, 7.5]) {
      const nacGroup = new THREE.Group();
      nacGroup.position.set(side * 9.6, -2.5, pz);

      const strut = new THREE.Mesh(facetize(new THREE.BoxGeometry(3.4, 0.7, 1.2), 0x475569, 0.04, 24), darkMat);
      nacGroup.add(strut);

      const pod = new THREE.Mesh(facetize(new THREE.CylinderGeometry(1.1, 1.2, 4.6, 7), 0x334155, 0.05, 25), darkMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 1.8, 0, 0);
      nacGroup.add(pod);

      const prop = new THREE.Group();
      prop.position.set(side * 1.8, 0, -2.45);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(
          facetize(new THREE.BoxGeometry(0.42, 3.6, 0.14), 0xfbbf24, 0.04, 27),
          mat,
        );
        blade.rotation.z = (b * Math.PI * 2) / 3;
        prop.add(blade);
      }
      nacGroup.add(prop);
      g.add(nacGroup);
      rotors.push(prop);
      nacelles.push({
        group: nacGroup,
        side,
        baseX: side * 9.6,
        baseY: -2.5,
        baseZ: pz,
        seed: (side + 2) * 0.37 + (pz + 10) * 0.05,
      });
    }
  }

  // Armored command gondola underneath with glowing windows (separate group for crash tilt)
  const gondolaGroup = new THREE.Group();
  gondolaGroup.position.set(0, -10.8, -3.5);
  const gondola = new THREE.Mesh(facetize(new THREE.BoxGeometry(4.6, 3.4, 14.0), 0x334155, 0.06, 40), darkMat);
  addSubtleTriEdges(gondola, 0.25, 0xfbbf24);
  gondolaGroup.add(gondola);
  hitMeshes.push(gondola);

  const win = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 1.0, 9.2),
    new THREE.MeshBasicMaterial({ color: 0xffe066 }),
  );
  win.position.set(0, 0.4, -1.5);
  gondolaGroup.add(win);
  g.add(gondolaGroup);

  // 3 Articulated Under-Hull Flak Turrets matching sim offsets (-10.5, -2.0, 7.5 -> mirrored Z)
  const turretDefs = [
    { zOff: -10.5, yOff: -9.8 },
    { zOff: -2.0, yOff: -12.6 },
    { zOff: 7.5, yOff: -9.8 },
  ];
  const turrets = [];
  for (let i = 0; i < turretDefs.length; i++) {
    const td = turretDefs[i];
    const yawPivot = new THREE.Group();
    yawPivot.position.set(0, td.yOff, -td.zOff);
    const housing = new THREE.Mesh(facetize(new THREE.CylinderGeometry(1.5, 1.9, 1.6, 6), 0x334155, 0.05, 50 + i), darkMat);
    yawPivot.add(housing);

    const pitchPivot = new THREE.Group();
    pitchPivot.position.set(0, -0.35, 0);
    const barrels = [];
    for (const bx of [-0.55, 0.55]) {
      const bar = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.18, 0.24, 4.4, 6), 0xfbbf24, 0.04, 55 + i), mat);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(bx, 0, -2.1);
      pitchPivot.add(bar);
      barrels.push(bar);
    }
    const muzzleFlash = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 3.0, 6),
      new THREE.MeshBasicMaterial({ color: 0xff66cc, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    muzzleFlash.rotation.x = -Math.PI / 2;
    muzzleFlash.position.set(0, 0, -4.8);
    pitchPivot.add(muzzleFlash);

    yawPivot.add(pitchPivot);
    g.add(yawPivot);
    turrets.push({ yawPivot, pitchPivot, barrels, baseBarZ: -2.1, muzzleFlash });
  }

  g.userData = {
    hitMeshes,
    hullGroup,
    skinMat: repSkinMat,
    skeletonGroup,
    girderMat,
    fireCore: repFireMesh,
    fireCoreMat: repFireMat,
    bays,
    nacelles,
    gondolaGroup,
    rotors,
    turrets,
  };
  return g;
}

/** Boss 2: Battleship "TITAN" — pagoda bridge, twin armored funnels, helipad, 4 articulated twin turrets & radar mast. */
export function createBattleshipBossModel() {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.54, metalness: 0.34 });
  const darkMat = createFacetMaterial({ roughness: 0.45, metalness: 0.42 });

  const lower = new THREE.Mesh(facetize(new THREE.BoxGeometry(14.0, 2.6, 72.0), 0x991b1b, 0.04, 1), mat);
  lower.position.y = 0.8;
  g.add(lower);

  const upper = new THREE.Mesh(facetize(new THREE.BoxGeometry(13.6, 4.4, 66.0), 0x475569, 0.06, 2), mat);
  upper.position.y = 3.8;
  addSubtleTriEdges(upper, 0.18, 0x0f172a);
  g.add(upper);

  // Armored deck stripe
  const deck = new THREE.Mesh(facetize(new THREE.BoxGeometry(11.4, 0.35, 62.0), 0x64748b, 0.05, 3), mat);
  deck.position.y = 6.1;
  g.add(deck);

  // Flared bow wedge
  const bowGeo = new THREE.ConeGeometry(9.6, 15.5, 4);
  bowGeo.rotateX(-Math.PI / 2);
  bowGeo.rotateZ(Math.PI / 4);
  bowGeo.scale(1.0, 0.52, 1.0);
  const bow = new THREE.Mesh(facetize(bowGeo, 0x64748b, 0.06, 4), mat);
  bow.position.set(0, 3.6, -40.2);
  addSubtleTriEdges(bow, 0.18, 0x0f172a);
  g.add(bow);

  // Multi-tier pagoda command superstructure with windows
  const t1 = new THREE.Mesh(facetize(new THREE.BoxGeometry(9.2, 4.4, 18.0), 0x94a3b8, 0.05, 5), mat);
  t1.position.set(0, 8.2, 0.5);
  const t2 = new THREE.Mesh(facetize(new THREE.BoxGeometry(6.8, 3.8, 11.5), 0xcbd5e1, 0.05, 6), mat);
  t2.position.set(0, 12.1, -0.5);
  const t3 = new THREE.Mesh(facetize(new THREE.BoxGeometry(4.6, 2.6, 6.2), 0xe2e8f0, 0.05, 7), mat);
  t3.position.set(0, 15.1, -1.2);
  addSubtleTriEdges(t1, 0.16, 0x1e293b);
  addSubtleTriEdges(t2, 0.18, 0x1e293b);
  addSubtleTriEdges(t3, 0.18, 0x1e293b);
  g.add(t1, t2, t3);

  const bWin = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 0.85, 3.8),
    new THREE.MeshBasicMaterial({ color: 0x0f172a }),
  );
  bWin.position.set(0, 15.6, -2.5);
  g.add(bWin);

  // Twin heavy armored funnels
  for (const fz of [5.5, 11.0]) {
    const fun = new THREE.Mesh(facetize(new THREE.CylinderGeometry(1.6, 2.1, 6.2, 6), 0x334155, 0.05, 9), darkMat);
    fun.position.set(0, 10.6, fz);
    fun.rotation.x = 0.14;
    g.add(fun);
  }

  // Radar mast & spinning crossbar
  const mast = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.32, 0.65, 8.2, 5), 0x334155, 0.05, 10), darkMat);
  mast.position.set(0, 19.8, -1.0);
  const crossbar = new THREE.Mesh(facetize(new THREE.BoxGeometry(6.8, 0.65, 0.72), 0xfbbf24, 0.05, 11), mat);
  crossbar.position.set(0, 22.8, -1.0);
  g.add(mast, crossbar);

  // 4 Articulated Heavy Twin Turrets matching exact sim offsets (24, 13, -13, -24 -> mirrored Z)
  const turrets = [];
  for (const zOff of [24.0, 13.0, -13.0, -24.0]) {
    const yawPivot = new THREE.Group();
    yawPivot.position.set(0, 7.6, -zOff);

    const turBase = new THREE.Mesh(facetize(new THREE.BoxGeometry(5.6, 2.5, 5.8), 0x334155, 0.05, 12 + zOff), darkMat);
    addSubtleTriEdges(turBase, 0.2, 0xfbbf24);
    yawPivot.add(turBase);

    const pitchPivot = new THREE.Group();
    pitchPivot.position.set(0, 0.55, -1.6);
    const barrels = [];
    for (const bx of [-1.05, 1.05]) {
      const barrel = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.28, 0.36, 6.8, 6), 0xfbbf24, 0.04, 15), mat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, 0, -3.2);
      pitchPivot.add(barrel);
      barrels.push(barrel);
    }
    const muzzleFlash = new THREE.Mesh(
      new THREE.ConeGeometry(1.7, 4.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    muzzleFlash.rotation.x = -Math.PI / 2;
    muzzleFlash.position.set(0, 0, -7.2);
    pitchPivot.add(muzzleFlash);

    yawPivot.add(pitchPivot);
    g.add(yawPivot);
    turrets.push({ yawPivot, pitchPivot, barrels, baseBarZ: -3.2, muzzleFlash });
  }

  // Side AA gun sponsons
  for (const side of [-1, 1]) {
    for (const az of [-6.0, 3.0]) {
      const aa = new THREE.Mesh(facetize(new THREE.CylinderGeometry(1.1, 1.25, 1.4, 6), 0x334155, 0.05, 18), darkMat);
      aa.position.set(side * 6.8, 6.3, az);
      g.add(aa);
    }
  }

  // Long white sea wake
  const wakeGeo = new THREE.ConeGeometry(9.6, 28.0, 3);
  wakeGeo.rotateX(Math.PI / 2);
  wakeGeo.scale(1.2, 0.05, 1.0);
  const wake = new THREE.Mesh(
    wakeGeo,
    new THREE.MeshBasicMaterial({ color: 0xe6faff, transparent: true, opacity: 0.72 }),
  );
  wake.position.set(0, 0.4, 49.0);
  g.add(wake);

  g.userData = { hitMeshes: [upper, t1, t2, t3], mastBar: crossbar, turrets };
  return g;
}

/** Homing Missile or Enemy SAM rocket mesh with 4 cruciform fins. */
export function createMissileModel(isEnemy = false) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    facetize(new THREE.CylinderGeometry(0.18, 0.22, 2.4, 6), isEnemy ? 0xfca5a5 : 0xf8fafc, 0.04, 1),
    createFacetMaterial({ roughness: 0.3, emissive: isEnemy ? 0x7f1d1d : 0x0c4a6e, emissiveIntensity: 0.35 }),
  );
  body.rotation.x = Math.PI / 2;
  g.add(body);

  for (const r of [0, Math.PI / 2]) {
    const fin = new THREE.Mesh(
      facetize(new THREE.BoxGeometry(0.82, 0.05, 0.48), isEnemy ? 0xb91c1c : 0x0284c7, 0.04, 2),
      createFacetMaterial({ roughness: 0.4 }),
    );
    fin.position.z = 0.92;
    fin.rotation.z = r;
    g.add(fin);
  }

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.72, 6),
    new THREE.MeshBasicMaterial({ color: isEnemy ? 0xff3b3b : 0x38bdf8 }),
  );
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -1.45;
  g.add(tip);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 1.5, 5),
    new THREE.MeshBasicMaterial({ color: isEnemy ? 0xff6b00 : 0xffe066 }),
  );
  flame.rotation.x = Math.PI / 2;
  flame.position.z = 1.65;
  g.add(flame);

  return g;
}
