// High-impact faceted low-poly VFX system:
//   • Blinding fog-free additive flash core + expanding shockwave flash shell
//   • Flat-shaded 3D-lit billowing fireball lobes cooling White -> Yellow -> Orange -> Crimson -> Dark Smoke
//   • Twin staggered 3D shockwave torus rings expanding with aerial-combat punch
//   • Dynamic pooled PointLight flash shifting warm-white -> orange onto ocean/islands/jet wings
//   • Velocity-aligned glowing spark / ember streaks arcing under gravity
//   • Tumbling angular metallic debris shards spinning outward
//   • Volumetric rising dark low-poly smoke plumes
//   • Monumental 6.5s TITAN Mushroom Cloud with cached shared geometries & Wilson condensation ring

import * as THREE from 'three';

const PARTICLE_COLORS = {
  fire: new THREE.Color(0xff8c1a),
  smoke: new THREE.Color(0x64748b),
  debris: new THREE.Color(0x334155),
  splash: new THREE.Color(0xe6f9ff),
  dirt: new THREE.Color(0x6b4a2b),
  dust: new THREE.Color(0xc4ad8e),
  contrail: new THREE.Color(0xf8fbff),
};

function seededUnit(seed) {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export class LowPolyFX {
  constructor(maxParticles = 760) {
    this.group = new THREE.Group();
    this.maxParticles = maxParticles;

    // Instanced faceted puffs for smoke/fire/debris/splash/contrail
    const geo = new THREE.IcosahedronGeometry(0.82, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.inst = new THREE.InstancedMesh(geo, mat, maxParticles);
    this.inst.frustumCulled = false;
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.count = 0;
    this.group.add(this.inst);

    // Dynamic explosion flash point light (pooled single light moving to strongest active blast!)
    this.flashLight = new THREE.PointLight(0xffd28a, 0, 175, 1.45);
    this.group.add(this.flashLight);

    // Shared geometries (never disposed per-explosion!)
    this.lobeGeo = new THREE.IcosahedronGeometry(1.0, 1);
    this.coreGeo = new THREE.IcosahedronGeometry(1.0, 0);
    this.shellGeo = new THREE.IcosahedronGeometry(1.0, 1);
    this.ringGeo = new THREE.RingGeometry(0.72, 1.0, 22);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.shockTorusGeo = new THREE.TorusGeometry(1.0, 0.085, 6, 22);
    this.sparkGeo = new THREE.BoxGeometry(0.16, 0.16, 2.3);
    this.shardGeo = new THREE.TetrahedronGeometry(0.55, 0);

    // Shared Mushroom Cloud geometries
    this.mcRingGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    this.mcRingGeo.rotateX(-Math.PI / 2);
    this.mcWilsonGeo = new THREE.TorusGeometry(1.0, 0.12, 6, 24);
    this.mcWilsonGeo.rotateX(Math.PI / 2);
    this.mcFlashGeo = new THREE.IcosahedronGeometry(1.0, 2);
    this.mcStemGeo = new THREE.CylinderGeometry(0.92, 1.22, 1.9, 8);

    // Shared Water Plume (Wassersäule) geometries
    this.plumeColGeo = new THREE.CylinderGeometry(0.46, 1.18, 1.0, 9);
    this.plumeColGeo.translate(0, 0.5, 0);
    this.plumeFinGeo = new THREE.ConeGeometry(0.55, 1.0, 5);
    this.plumeFinGeo.translate(0, 0.5, 0);
    this.plumeCrownGeo = new THREE.IcosahedronGeometry(1.0, 0);
    this.plumeRingGeo = new THREE.RingGeometry(0.58, 1.0, 24);
    this.plumeRingGeo.rotateX(-Math.PI / 2);

    this.ringMeshes = [];
    this.explosionMeshes = new Map();
    this.mushroomMeshes = new Map();
    this.plumeMeshes = new Map();

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._tmpVec = new THREE.Vector3();
    this._tmpLightCol = new THREE.Color();

    this._colWhite = new THREE.Color(0xfffff5);
    this._colYellow = new THREE.Color(0xffe14d);
    this._colOrange = new THREE.Color(0xff6b00);
    this._colCrimson = new THREE.Color(0xb91c1c);
    this._colEmber = new THREE.Color(0x7c2d12);
    this._colSmoke = new THREE.Color(0x283548);
    this._colSmokeLight = new THREE.Color(0x94a3b8);
    this._colFlashWarm = new THREE.Color(0xfff1c1);
    this._colFlashHot = new THREE.Color(0xff6a00);

    // Style-specific palettes (crit crimson, bomb_blast heavy incendiary, sam_dirt soil eruption)
    this._colCritCore = new THREE.Color(0xffe4e6);
    this._colCritBright = new THREE.Color(0xff1744);
    this._colCritDeep = new THREE.Color(0x881337);
    this._colCritDark = new THREE.Color(0x3b0712);
    this._colBombGold = new THREE.Color(0xfbbf24);
    this._colBombChar = new THREE.Color(0x1f2937);
    this._colDirtBright = new THREE.Color(0xb45309);
    this._colDirtMid = new THREE.Color(0x78350f);
    this._colDirtDust = new THREE.Color(0xa8a29e);
  }

  getRingMesh(idx) {
    if (!this.ringMeshes[idx]) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe6faff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.ringGeo, mat);
      this.group.add(m);
      this.ringMeshes[idx] = m;
    }
    return this.ringMeshes[idx];
  }

  buildExplosionGroup(id, radius, style = 'normal') {
    if (style === 'sam_dirt') return this.buildSamDustGroup(id, radius);
    const g = new THREE.Group();
    const isBig = radius > 3.5;
    const isCrit = style === 'crit';
    const isBomb = style === 'bomb_blast';
    const isSamDirt = false;

    // 1) Blinding fog-free flash core
    const core = new THREE.Mesh(
      this.coreGeo,
      new THREE.MeshBasicMaterial({
        color: isCrit ? 0xff4d6d : isBomb ? 0xffd166 : isSamDirt ? 0xf59e0b : 0xffffff,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    g.add(core);

    // 1b) Additive fiery blast halo shell (punches through sky haze)
    const halo = new THREE.Mesh(
      this.shellGeo,
      new THREE.MeshBasicMaterial({
        color: isCrit ? 0xff1744 : isBomb ? 0xff5a00 : isSamDirt ? 0xa16207 : 0xffa833,
        transparent: true,
        opacity: isCrit ? 0.85 : 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    g.add(halo);

    // 2) Billowing flat-shaded 3D-lit fireball lobes cooling from plasma -> smoke
    const lobeCount = isBig || isBomb ? 11 : 8;
    const lobes = [];
    for (let i = 0; i < lobeCount; i++) {
      const a1 = seededUnit(id * 31 + i * 7) * Math.PI * 2;
      const a2 = (seededUnit(id * 17 + i * 13) - 0.5) * Math.PI * 0.92;
      const dir = new THREE.Vector3(
        Math.cos(a1) * Math.cos(a2),
        isSamDirt ? Math.abs(Math.sin(a2)) * 1.15 + 0.35 : Math.sin(a2) + 0.16,
        Math.sin(a1) * Math.cos(a2),
      ).normalize();
      const mat = new THREE.MeshStandardMaterial({
        color: isCrit ? 0xff1744 : isSamDirt ? 0x92400e : 0xffe14d,
        emissive: isCrit ? 0xe11d48 : isBomb ? 0xd97706 : isSamDirt ? 0x78350f : 0xffaa00,
        emissiveIntensity: isCrit ? 1.8 : isSamDirt ? 0.85 : 1.5,
        flatShading: true,
        roughness: 0.92,
        metalness: 0.0,
        transparent: true,
        opacity: 0.98,
      });
      const mesh = new THREE.Mesh(this.lobeGeo, mat);
      g.add(mesh);
      lobes.push({
        mesh,
        mat,
        dir,
        sizeMul: 0.52 + seededUnit(id + i * 29) * 0.58,
        speedMul: 0.48 + seededUnit(id * 5 + i * 19) * 0.98,
        spin: (seededUnit(id + i * 41) - 0.5) * 4.2,
      });
    }

    // 3) Twin staggered 3D shockwave torus rings
    const shockMat = new THREE.MeshBasicMaterial({
      color: isCrit ? 0xff4d6d : isBomb ? 0xfde047 : isSamDirt ? 0xd6a674 : 0xfff5d6,
      transparent: true,
      opacity: 0.92,
      blending: isSamDirt ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const shock = new THREE.Mesh(this.shockTorusGeo, shockMat);
    shock.rotation.set(
      isBomb || isSamDirt ? Math.PI * 0.5 : Math.PI * 0.5 + (seededUnit(id * 3) - 0.5) * 0.45,
      seededUnit(id * 9) * Math.PI,
      0,
    );
    g.add(shock);

    const shock2Mat = new THREE.MeshBasicMaterial({
      color: isCrit ? 0xe11d48 : isBomb ? 0xf97316 : isSamDirt ? 0x92400e : 0xffaa44,
      transparent: true,
      opacity: 0.72,
      blending: isSamDirt ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const shock2 = new THREE.Mesh(this.shockTorusGeo, shock2Mat);
    shock2.rotation.set(
      Math.PI * 0.5 + (seededUnit(id * 11) - 0.5) * 0.75,
      seededUnit(id * 19) * Math.PI,
      0.35,
    );
    g.add(shock2);

    // 4) Radiating glowing spark / ember streaks
    const sparkCount = isBig || isBomb ? 20 : 12;
    const sparks = [];
    for (let i = 0; i < sparkCount; i++) {
      const a = seededUnit(id * 53 + i * 11) * Math.PI * 2;
      const el = isSamDirt
        ? Math.abs(seededUnit(id * 23 + i * 37)) * Math.PI * 0.44 + 0.12
        : (seededUnit(id * 23 + i * 37) - 0.3) * Math.PI * 0.92;
      const dir = new THREE.Vector3(
        Math.cos(a) * Math.cos(el),
        Math.sin(el),
        Math.sin(a) * Math.cos(el),
      ).normalize();
      const sCol = isCrit
        ? (i % 3 === 0 ? 0xffe4e6 : i % 2 === 0 ? 0xff1744 : 0xbe123c)
        : isBomb
          ? (i % 3 === 0 ? 0xfef08a : i % 2 === 0 ? 0xff9900 : 0xdc2626)
          : isSamDirt
            ? (i % 2 === 0 ? 0x92400e : 0xd97706)
            : (i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xffdd55 : 0xff7711);
      const sMat = new THREE.MeshBasicMaterial({
        color: sCol,
        transparent: true,
        opacity: 1.0,
        blending: isSamDirt ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sm = new THREE.Mesh(this.sparkGeo, sMat);
      g.add(sm);
      sparks.push({
        mesh: sm,
        mat: sMat,
        dir,
        speedMul: 1.7 + seededUnit(id * 7 + i * 43) * 2.1,
        dropMul: 0.45 + seededUnit(id + i * 17) * 0.65,
      });
    }

    // 5) Tumbling angular low-poly metallic debris / earth clods
    const shardCount = isSamDirt ? 14 : isBig || isBomb ? 8 : 4;
    const shards = [];
    for (let i = 0; i < shardCount; i++) {
      const a = seededUnit(id * 41 + i * 17) * Math.PI * 2;
      const el = isSamDirt
        ? (0.28 + seededUnit(id * 29 + i * 13) * 0.58) * Math.PI * 0.65
        : (seededUnit(id * 29 + i * 13) - 0.15) * Math.PI * 0.85;
      const dir = new THREE.Vector3(
        Math.cos(a) * Math.cos(el),
        Math.sin(el) + (isSamDirt ? 0.55 : 0.25),
        Math.sin(a) * Math.cos(el),
      ).normalize();
      const shMat = new THREE.MeshStandardMaterial({
        color: isSamDirt ? (i % 2 === 0 ? 0x5c3a21 : 0x854d0e) : isCrit ? 0x881337 : (i % 2 === 0 ? 0x1e293b : 0x334155),
        emissive: isSamDirt ? 0x000000 : isCrit ? 0xff1744 : 0xff5500,
        emissiveIntensity: isSamDirt ? 0.0 : 0.9,
        flatShading: true,
        roughness: 0.55,
        metalness: 0.65,
        transparent: true,
        opacity: 1.0,
      });
      const sh = new THREE.Mesh(this.shardGeo, shMat);
      g.add(sh);
      shards.push({
        mesh: sh,
        mat: shMat,
        dir,
        speedMul: 1.2 + seededUnit(id * 13 + i * 31) * 1.4,
        dropMul: 0.75 + seededUnit(id + i * 23) * 0.75,
        spinX: (seededUnit(id + i * 7) - 0.5) * 12.0,
        spinY: (seededUnit(id + i * 11) - 0.5) * 12.0,
        scale: 0.45 + seededUnit(id + i * 19) * 0.55,
      });
    }

    // 6) Lingering rising volumetric smoke / dust puffs
    const smokeCount = isBomb ? 10 : isBig || isSamDirt ? 8 : 5;
    const smokePuffs = [];
    for (let i = 0; i < smokeCount; i++) {
      const a = (i * Math.PI * 2) / smokeCount + seededUnit(id + i * 3) * 0.7;
      const smCol = isCrit
        ? (i % 2 === 0 ? 0x4c0519 : 0x881337)
        : isBomb
          ? (i % 2 === 0 ? 0x0f172a : 0x1e293b)
          : isSamDirt
            ? (i % 2 === 0 ? 0x78553a : 0xa8927b)
            : (i % 2 === 0 ? 0x263244 : 0x475569);
      const mat = new THREE.MeshStandardMaterial({
        color: smCol,
        flatShading: true,
        roughness: 0.98,
        transparent: true,
        opacity: 0.0,
      });
      const sm = new THREE.Mesh(this.lobeGeo, mat);
      g.add(sm);
      smokePuffs.push({
        mesh: sm,
        mat,
        dir: new THREE.Vector3(
          Math.cos(a) * (0.45 + seededUnit(id + i * 9) * 0.35),
          0.72 + i * 0.14,
          Math.sin(a) * (0.45 + seededUnit(id + i * 15) * 0.35),
        ),
        sizeMul: (isBomb ? 0.92 : 0.68) + seededUnit(id + i * 21) * 0.52,
      });
    }

    g.userData = { style, core, halo, lobes, shock, shockMat, shock2, shock2Mat, sparks, shards, smokePuffs };
    return g;
  }

  /** Multi-second SAM ground detonation dust cloud: brief bright flash, sandy shockwaves, wide skirt, towering sunlit billowing dust column, soil clods & hot sparks (NO brown sphere!). */
  buildSamDustGroup(id, radius) {
    const g = new THREE.Group();

    // 1) Sharp brief white-orange ground detonation flash (vanishes fast!)
    const core = new THREE.Mesh(
      this.coreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    g.add(core);

    const halo = new THREE.Mesh(
      this.shellGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff8c1a,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    g.add(halo);

    // 2) Twin sandy ground-hugging shockwave dust rings
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xdcc7ab,
      transparent: true,
      opacity: 0.85,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const shock = new THREE.Mesh(this.shockTorusGeo, shockMat);
    shock.rotation.x = Math.PI * 0.5;
    shock.position.y = 0.6;
    g.add(shock);

    const shock2Mat = new THREE.MeshBasicMaterial({
      color: 0xb79b78,
      transparent: true,
      opacity: 0.68,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const shock2 = new THREE.Mesh(this.shockTorusGeo, shock2Mat);
    shock2.rotation.x = Math.PI * 0.5;
    shock2.position.y = 1.1;
    g.add(shock2);

    // 3) Wide expanding radial ground dust skirt (16 overlapping low-poly puffs hugging the soil)
    const skirtPalette = [0xd8c7ad, 0xc7b193, 0xb29876, 0x9b8264];
    const skirtPuffs = [];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + (seededUnit(id * 7 + i * 19) - 0.5) * 0.35;
      const mat = new THREE.MeshStandardMaterial({
        color: skirtPalette[i % skirtPalette.length],
        flatShading: true,
        roughness: 0.99,
        metalness: 0.0,
        transparent: true,
        opacity: 0.0,
      });
      const m = new THREE.Mesh(this.lobeGeo, mat);
      g.add(m);
      skirtPuffs.push({
        mesh: m,
        mat,
        ang,
        distMul: 0.42 + seededUnit(id + i * 23) * 0.92,
        sizeMul: 0.58 + seededUnit(id * 3 + i * 11) * 0.48,
        liftMul: 0.25 + seededUnit(id * 5 + i * 17) * 0.75,
        delay: seededUnit(id + i * 31) * 0.04,
        spin: (seededUnit(id + i * 43) - 0.5) * 1.4,
      });
    }

    // 4) Continuous, grounded, billowing dust plume (30 sunlit sand/khaki/taupe puffs — NO air gap!)
    const dustPalette = [0xe0d2bc, 0xd1be9f, 0xbca584, 0xa38b6b, 0x8b765c];
    const columnPuffs = [];
    for (let i = 0; i < 30; i++) {
      const frac = i / 29; // 0 = crater floor, 0.5 = thick stem, 1 = billowing crown
      const ang = seededUnit(id * 19 + i * 37) * Math.PI * 2;
      const isCrown = frac > 0.68;
      const mat = new THREE.MeshStandardMaterial({
        color: dustPalette[i % dustPalette.length],
        flatShading: true,
        roughness: 0.99,
        metalness: 0.0,
        transparent: true,
        opacity: 0.0,
      });
      const m = new THREE.Mesh(this.lobeGeo, mat);
      g.add(m);
      columnPuffs.push({
        mesh: m,
        mat,
        ang,
        frac,
        isCrown,
        radialMul: isCrown
          ? (0.42 + seededUnit(id * 11 + i * 7) * 0.95)
          : (0.12 + seededUnit(id * 13 + i * 11) * 0.52),
        riseMul: 0.16 + frac * 1.15 + seededUnit(id * 7 + i * 29) * 0.18,
        sizeMul: (isCrown ? 0.78 : 0.56 + (1 - frac) * 0.26) + seededUnit(id + i * 41) * 0.42,
        delay: frac * 0.10 + seededUnit(id * 3 + i * 17) * 0.04,
        driftX: (seededUnit(id + i * 53) - 0.35) * 1.4,
        driftZ: (seededUnit(id + i * 59) - 0.45) * 1.2,
        spin: (seededUnit(id + i * 47) - 0.5) * 1.6,
      });
    }

    // 5) Hot propellant & launcher explosion spark streaks blasting outward fast
    const sparks = [];
    for (let i = 0; i < 20; i++) {
      const a = seededUnit(id * 53 + i * 11) * Math.PI * 2;
      const el = 0.22 + seededUnit(id * 23 + i * 37) * 1.05;
      const dir = new THREE.Vector3(
        Math.cos(a) * Math.cos(el),
        Math.sin(el),
        Math.sin(a) * Math.cos(el),
      ).normalize();
      const sMat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xfef08a : i % 2 === 0 ? 0xff8c1a : 0xff5500,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sm = new THREE.Mesh(this.sparkGeo, sMat);
      g.add(sm);
      sparks.push({
        mesh: sm,
        mat: sMat,
        dir,
        speedMul: 2.0 + seededUnit(id * 7 + i * 43) * 2.5,
        dropMul: 0.75 + seededUnit(id + i * 17) * 0.9,
      });
    }

    // 6) Dense angular dark soil clods, rocks & launcher shrapnel arcing high above the column
    const shards = [];
    for (let i = 0; i < 26; i++) {
      const a = seededUnit(id * 41 + i * 17) * Math.PI * 2;
      const el = 0.42 + seededUnit(id * 29 + i * 13) * 0.92;
      const dir = new THREE.Vector3(
        Math.cos(a) * Math.cos(el),
        Math.sin(el),
        Math.sin(a) * Math.cos(el),
      ).normalize();
      const isMetal = i % 5 === 0;
      const shMat = new THREE.MeshStandardMaterial({
        color: isMetal ? 0x334155 : (i % 3 === 0 ? 0x4b321d : i % 2 === 0 ? 0x6b4728 : 0x57534e),
        emissive: isMetal ? 0xff6b00 : 0x000000,
        emissiveIntensity: isMetal ? 0.65 : 0.0,
        flatShading: true,
        roughness: isMetal ? 0.45 : 0.95,
        metalness: isMetal ? 0.65 : 0.0,
        transparent: true,
        opacity: 1.0,
      });
      const sh = new THREE.Mesh(this.shardGeo, shMat);
      g.add(sh);
      shards.push({
        mesh: sh,
        mat: shMat,
        dir,
        speedMul: 1.6 + seededUnit(id * 13 + i * 31) * 2.3,
        dropMul: 1.0 + seededUnit(id + i * 23) * 1.1,
        spinX: (seededUnit(id + i * 7) - 0.5) * 14.0,
        spinY: (seededUnit(id + i * 11) - 0.5) * 14.0,
        scale: (isMetal ? 0.55 : 0.35) + seededUnit(id + i * 19) * 0.65,
      });
    }

    g.userData = {
      style: 'sam_dirt',
      core,
      halo,
      shock,
      shockMat,
      shock2,
      shock2Mat,
      skirtPuffs,
      columnPuffs,
      sparks,
      shards,
    };
    return g;
  }

  buildMushroomGroup() {
    const g = new THREE.Group();

    // Expanding thermal water shockwave disc
    const ring = new THREE.Mesh(
      this.mcRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xe6fbff,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.position.y = 0.7;
    g.add(ring);

    // Mid-column Wilson condensation vapor ring
    const wilsonRing = new THREE.Mesh(
      this.mcWilsonGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf4faff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    g.add(wilsonRing);

    // Initial blinding white thermal flash dome (fog-free!)
    const flashDome = new THREE.Mesh(
      this.mcFlashGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfffff0,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    g.add(flashDome);

    // Towering turbulent stem segments
    const stemParts = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(
        this.mcStemGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffaa33,
          flatShading: true,
          emissive: 0xff5500,
          emissiveIntensity: 0.78,
          transparent: true,
          opacity: 0.96,
        }),
      );
      g.add(m);
      stemParts.push(m);
    }

    // Multi-tier billowing toroidal mushroom cap with inner glowing ring
    const capDefs = [
      { dy: -5.5, baseR: 20.0, baseRy: 4.5, count: 6 },
      { dy: -1.0, baseR: 30.0, baseRy: 7.2, count: 8 },
      { dy: 5.5,  baseR: 24.0, baseRy: 6.2, count: 6 },
      { dy: 11.0, baseR: 15.0, baseRy: 4.5, count: 1 },
    ];
    const capParts = [];
    for (let ti = 0; ti < capDefs.length; ti++) {
      const def = capDefs[ti];
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffd066,
        flatShading: true,
        emissive: 0xff6600,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.97,
      });
      if (def.count === 1) {
        const m = new THREE.Mesh(this.lobeGeo, mat);
        g.add(m);
        capParts.push({ mesh: m, mat, tier: ti, dy: def.dy, baseR: def.baseR, baseRy: def.baseRy, ang: 0, ringOff: 0 });
      } else {
        for (let k = 0; k < def.count; k++) {
          const ang = (k * Math.PI * 2) / def.count + ti * 0.4;
          const m = new THREE.Mesh(this.lobeGeo, mat);
          g.add(m);
          capParts.push({ mesh: m, mat, tier: ti, dy: def.dy, baseR: def.baseR * 0.48, baseRy: def.baseRy * 1.3, ang, ringOff: def.baseR * 0.52 });
        }
      }
    }

    g.userData = { ring, wilsonRing, flashDome, stemParts, capParts };
    return g;
  }

  buildWaterPlumeGroup() {
    const g = new THREE.Group();

    // Expanding double surf foam ring at sea level
    const ringOuter = new THREE.Mesh(
      this.plumeRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xe8fbff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ringOuter.position.y = 0.35;
    g.add(ringOuter);

    const ringInner = new THREE.Mesh(
      this.plumeRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ringInner.position.y = 0.42;
    g.add(ringInner);

    // 3 stacked tapered low-poly water shaft segments (seafoam white -> turquoise base)
    const shaftParts = [];
    const shaftCols = [0x38bdf8, 0xa5f3fc, 0xf0fcff];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: shaftCols[i],
        emissive: 0xbae6fd,
        emissiveIntensity: 0.16 + i * 0.08,
        flatShading: true,
        roughness: 0.32,
        metalness: 0.05,
        transparent: true,
        opacity: 0.92,
      });
      const m = new THREE.Mesh(this.plumeColGeo, mat);
      g.add(m);
      shaftParts.push({ mesh: m, mat, idx: i });
    }

    // Explosive angled base skirt jets radiating outward from impact
    const skirtJets = [];
    const jetCount = 6;
    for (let i = 0; i < jetCount; i++) {
      const ang = (i * Math.PI * 2) / jetCount + 0.25;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xdffaff,
        emissive: 0x7dd3fc,
        emissiveIntensity: 0.18,
        flatShading: true,
        roughness: 0.38,
        transparent: true,
        opacity: 0.88,
      });
      const m = new THREE.Mesh(this.plumeFinGeo, mat);
      g.add(m);
      skirtJets.push({ mesh: m, mat, ang, tilt: 0.42 + (i % 2) * 0.14 });
    }

    // Billowing faceted foam crown lobes erupting at the apex and cascading down
    const crownParts = [];
    for (let i = 0; i < 7; i++) {
      const ang = (i * Math.PI * 2) / 6;
      const isTop = i === 6;
      const mat = new THREE.MeshStandardMaterial({
        color: isTop ? 0xffffff : 0xe0f8ff,
        emissive: 0xbae6fd,
        emissiveIntensity: 0.22,
        flatShading: true,
        roughness: 0.45,
        transparent: true,
        opacity: 0.95,
      });
      const m = new THREE.Mesh(this.plumeCrownGeo, mat);
      g.add(m);
      crownParts.push({ mesh: m, mat, ang, isTop, size: isTop ? 1.35 : 0.85 + (i % 2) * 0.25 });
    }

    g.userData = { ringOuter, ringInner, shaftParts, skirtJets, crownParts };
    return g;
  }

  disposeExplosionGroup(g) {
    // Only dispose unique materials; geometries are shared across the pool.
    const seen = new Set();
    g.traverse((obj) => {
      if (obj.isMesh && obj.material && !seen.has(obj.material)) {
        seen.add(obj.material);
        obj.material.dispose();
      }
    });
    this.group.remove(g);
  }

  update(sim) {
    let instIdx = 0;
    let ringIdx = 0;

    for (const pt of sim.particles) {
      const ratio = Math.max(0, pt.life / Math.max(0.01, pt.maxLife));
      const ageFrac = 1.0 - ratio;

      if (pt.kind === 'ring') {
        const rm = this.getRingMesh(ringIdx++);
        rm.visible = true;
        rm.position.set(pt.pos[0], 0.35, -pt.pos[2]);
        const radius = 1.8 + ageFrac * (pt.maxLife > 0.7 ? 26.0 : pt.maxLife > 0.45 ? 14.0 : 6.0);
        rm.scale.set(radius, 1, radius);
        rm.material.opacity = ratio * 0.85;
        continue;
      }

      if (instIdx >= this.maxParticles) continue;

      this._dummy.position.set(pt.pos[0], pt.pos[1], -pt.pos[2]);
      let scale = 0.7;
      if (pt.kind === 'smoke') {
        scale = 0.75 + ageFrac * 2.55;
        this._color.copy(this._colSmoke).lerp(this._colSmokeLight, ageFrac * 0.5);
      } else if (pt.kind === 'dust') {
        scale = 0.95 + ageFrac * 3.85;
        this._color.copy(this._colDirtMid).lerp(this._colDirtDust, Math.min(1, 0.35 + ageFrac * 0.75));
      } else if (pt.kind === 'gunsmoke') {
        scale = 0.12 + ageFrac * 0.18;
        this._color.copy(this._colSmokeLight).multiplyScalar(0.85 + ratio * 0.15);
      } else if (pt.kind === 'fire') {
        scale = 0.72 + (1.0 - Math.abs(ageFrac - 0.25)) * 1.3;
        if (ageFrac < 0.25) this._color.copy(this._colWhite).lerp(this._colYellow, ageFrac / 0.25);
        else if (ageFrac < 0.60) this._color.copy(this._colYellow).lerp(this._colOrange, (ageFrac - 0.25) / 0.35);
        else this._color.copy(this._colOrange).lerp(this._colCrimson, (ageFrac - 0.60) / 0.40);
      } else if (pt.kind === 'contrail') {
        scale = 0.3 + ageFrac * 0.58;
        this._color.copy(PARTICLE_COLORS.contrail).multiplyScalar(0.7 + ratio * 0.3);
      } else if (pt.kind === 'splash') {
        scale = 0.5 + ratio * 0.82;
        this._color.copy(PARTICLE_COLORS.splash);
      } else {
        scale = 0.42 + ratio * 0.55;
        this._color.copy(PARTICLE_COLORS[pt.kind] || PARTICLE_COLORS.debris);
      }

      this._dummy.scale.setScalar(scale * Math.max(0.22, ratio + 0.14));
      this._dummy.rotation.set(ageFrac * 3.4, ageFrac * 2.5, (pt.id || 0) * 0.7);
      this._dummy.updateMatrix();
      this.inst.setMatrixAt(instIdx, this._dummy.matrix);
      this.inst.setColorAt(instIdx, this._color);
      instIdx++;
    }

    this.inst.count = instIdx;
    this.inst.instanceMatrix.needsUpdate = true;
    if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;

    for (let i = ringIdx; i < this.ringMeshes.length; i++) {
      this.ringMeshes[i].visible = false;
    }

    // Track strongest active blast for dynamic point-light flash
    let bestFlash = 0;
    let bestPos = null;
    let bestProg = 0;
    let bestStyle = 'normal';

    // Multi-layered cinematic low-poly Explosions
    const activeExp = new Set();
    for (const ex of sim.explosions) {
      activeExp.add(ex.id);
      const exStyle = ex.style || 'normal';
      let g = this.explosionMeshes.get(ex.id);
      if (!g) {
        g = this.buildExplosionGroup(ex.id, ex.radius, exStyle);
        this.explosionMeshes.set(ex.id, g);
        this.group.add(g);
      }
      g.position.set(ex.pos[0], ex.pos[1], -ex.pos[2]);

      const prog = Math.max(0, Math.min(1, 1.0 - ex.timer / Math.max(0.01, ex.maxTimer)));
      const easeOut = 1.0 - Math.pow(1.0 - prog, 2.75);
      const R = ex.radius;
      const isCrit = exStyle === 'crit';
      const isBomb = exStyle === 'bomb_blast';
      const isSamDirt = exStyle === 'sam_dirt';

      if (isSamDirt && g.userData.columnPuffs) {
        const { core, halo, shock, shockMat, shock2, shock2Mat, skirtPuffs, columnPuffs, sparks, shards } = g.userData;
        const flashP = Math.min(1, prog / 0.085); // ~0.5s sharp ground flash
        const shockP = Math.min(1, prog / 0.20);  // ~1.15s expanding sandy ground wave
        const sparkP = Math.min(1, prog / 0.24);  // ~1.4s arcing propellant sparks
        const clodP = Math.min(1, prog / 0.42);   // ~2.4s ballistic soil clods & shrapnel
        const flashEase = 1.0 - Math.pow(1.0 - flashP, 2.5);
        const shockEase = 1.0 - Math.pow(1.0 - shockP, 2.6);
        const sparkEase = 1.0 - Math.pow(1.0 - sparkP, 2.4);
        const clodEase = 1.0 - Math.pow(1.0 - clodP, 2.2);

        const flashVal = (1.0 - flashP) * R * 26.0;
        if (flashVal > bestFlash) {
          bestFlash = flashVal;
          bestPos = ex.pos;
          bestProg = flashP;
          bestStyle = 'normal';
        }

        // 1) Brief base detonation flash (no lingering brown sphere!)
        core.visible = flashP < 1;
        halo.visible = flashP < 1;
        if (core.visible) {
          core.scale.setScalar(R * (0.35 + flashEase * 1.15));
          core.material.opacity = Math.max(0, 1.0 - flashP);
          halo.scale.setScalar(R * (0.55 + flashEase * 1.75));
          halo.material.opacity = Math.max(0, (1.0 - flashP) * 0.72);
        }

        // 2) Expanding sandy ground shockwave rings
        shock.visible = shockP < 1;
        shock2.visible = shockP > 0.12 && shockP < 1;
        if (shock.visible) {
          const s1 = R * (0.7 + shockEase * 4.4);
          shock.scale.set(s1, s1, Math.max(0.2, 1.0 - shockP * 0.72));
          shockMat.opacity = Math.max(0, (1.0 - shockP) * 0.76);
        }
        if (shock2.visible) {
          const sp2 = Math.min(1, (shockP - 0.12) / 0.88);
          const s2 = R * (0.5 + (1.0 - Math.pow(1.0 - sp2, 2.2)) * 3.1);
          shock2.scale.set(s2, s2, Math.max(0.2, 1.0 - sp2 * 0.68));
          shock2Mat.opacity = Math.max(0, (1.0 - sp2) * 0.58);
        }

        // 3) Wide radial ground dust skirt hugging the crater & billowing outward
        for (const sk of skirtPuffs) {
          const lt = Math.max(0, Math.min(1, (prog - sk.delay) / Math.max(0.1, 1.0 - sk.delay)));
          const spread = (1.0 - Math.pow(1.0 - lt, 3.0)) * R * 3.4 * sk.distMul;
          const rise = Math.sin(Math.min(1, lt * 1.5) * Math.PI * 0.5) * R * 1.45 * sk.liftMul;
          sk.mesh.position.set(
            Math.cos(sk.ang) * spread + lt * R * 0.45,
            rise + 0.35,
            Math.sin(sk.ang) * spread + lt * R * 0.3,
          );
          const sc = R * sk.sizeMul * (0.35 + Math.pow(lt, 0.55) * 1.65);
          sk.mesh.scale.set(sc * 1.25, sc * 0.72, sc * 1.25);
          sk.mesh.rotation.set(lt * sk.spin, sk.ang + lt * 0.6, 0);
          const fadeIn = Math.min(1, lt / 0.08);
          const fadeOut = lt < 0.52 ? 1.0 : Math.max(0, 1.0 - (lt - 0.52) / 0.48);
          sk.mat.opacity = fadeIn * fadeOut * 0.84;
        }

        // 4) Towering multi-second billowing sunlit dust column anchored continuously to crater floor (hangs ~5-6s!)
        for (const cp of columnPuffs) {
          const lt = Math.max(0, Math.min(1, (prog - cp.delay) / Math.max(0.1, 1.0 - cp.delay)));
          const riseEase = 1.0 - Math.pow(1.0 - Math.min(1, lt * 1.35), 2.5);
          const spread = R * cp.radialMul * (0.35 + Math.pow(lt, 0.65) * (cp.isCrown ? 2.2 : 1.35));
          const y = riseEase * R * 3.15 * cp.riseMul + lt * R * (cp.isCrown ? 0.85 : 0.45) + 0.45;
          const windX = lt * lt * R * 0.95 * cp.driftX;
          const windZ = lt * lt * R * 0.8 * cp.driftZ;
          cp.mesh.position.set(
            Math.cos(cp.ang + lt * 0.35) * spread + windX,
            y,
            Math.sin(cp.ang + lt * 0.35) * spread + windZ,
          );
          const puffSc = R * cp.sizeMul * (0.34 + Math.pow(lt, 0.45) * (cp.isCrown ? 1.55 : 1.15));
          cp.mesh.scale.set(puffSc * 1.1, puffSc * 0.84, puffSc * 1.1);
          cp.mesh.rotation.set(lt * cp.spin, cp.ang + lt * 0.7, lt * cp.spin * 0.5);
          const fadeIn = Math.min(1, lt / 0.06);
          const fadeOut = lt < 0.62 ? 1.0 : Math.max(0, 1.0 - Math.pow((lt - 0.62) / 0.38, 1.3));
          cp.mat.opacity = fadeIn * fadeOut * (cp.isCrown ? 0.88 : 0.92);
        }

        // 5) Fast arcing propellant sparks
        for (const sp of sparks) {
          sp.mesh.visible = sparkP < 1;
          if (!sp.mesh.visible) continue;
          const d = sparkEase * R * 3.6 * sp.speedMul;
          const drop = sparkP * sparkP * R * 2.3 * sp.dropMul;
          const px = sp.dir.x * d;
          const py = sp.dir.y * d - drop + 0.6;
          const pz = sp.dir.z * d;
          sp.mesh.position.set(px, py, pz);
          const vx = sp.dir.x * sp.speedMul * (1.0 - sparkP * 0.55);
          const vy = sp.dir.y * sp.speedMul * (1.0 - sparkP * 0.55) - sparkP * 2.4 * sp.dropMul;
          const vz = sp.dir.z * sp.speedMul * (1.0 - sparkP * 0.55);
          this._tmpVec.set(px + vx, py + vy, pz + vz);
          sp.mesh.lookAt(g.position.x + this._tmpVec.x, g.position.y + this._tmpVec.y, g.position.z + this._tmpVec.z);
          sp.mesh.scale.set(1.0, 1.0, Math.max(0.25, (1.0 - sparkP * 0.75) * (0.9 + R * 0.25)));
          sp.mat.opacity = Math.max(0, 1.0 - sparkP * 1.15);
        }

        // 6) Tumbling dark soil clods, rocks & metal shrapnel raining down from above
        for (const sh of shards) {
          sh.mesh.visible = clodP < 1;
          if (!sh.mesh.visible) continue;
          const d = clodEase * R * 2.65 * sh.speedMul;
          const py = sh.dir.y * d - clodP * clodP * R * 4.8 * sh.dropMul + 1.0;
          sh.mesh.position.set(sh.dir.x * d, py, sh.dir.z * d);
          sh.mesh.rotation.set(clodP * sh.spinX, clodP * sh.spinY, clodP * 5.2);
          sh.mesh.scale.setScalar(R * 0.25 * sh.scale);
          sh.mat.emissiveIntensity = Math.max(0, (1.0 - clodP * 2.2) * 0.8);
          sh.mat.opacity = py < -0.5 ? 0 : Math.max(0, 1.0 - Math.max(0, clodP - 0.62) / 0.38);
        }
        continue;
      }

      const { core, halo, lobes, shock, shockMat, shock2, shock2Mat, sparks, shards, smokePuffs } = g.userData;

      // Dynamic flash contribution
      const flashVal = (1.0 - Math.min(1, prog * 2.3)) * R * (isCrit ? 30.0 : isBomb ? 32.0 : 24.0);
      if (flashVal > bestFlash) {
        bestFlash = flashVal;
        bestPos = ex.pos;
        bestProg = prog;
        bestStyle = exStyle;
      }

      // 1) Blinding flash core
      const coreScale = R * (0.45 + easeOut * (isCrit ? 1.48 : 1.25));
      core.scale.setScalar(coreScale);
      core.material.opacity = Math.max(0, 1.0 - prog * 2.8);

      // 1b) Expanding additive halo shell
      const haloScale = R * (0.75 + easeOut * (isBomb ? 2.45 : isCrit ? 2.25 : 2.05));
      halo.scale.setScalar(haloScale);
      halo.material.opacity = Math.max(0, (1.0 - prog * 2.1) * (isCrit ? 0.86 : 0.72));

      // 2) Billowing flat-shaded fireball lobes with unique color ramps per style
      for (const lb of lobes) {
        const dist = easeOut * R * (isBomb ? 1.72 : 1.42) * lb.speedMul;
        lb.mesh.position.set(
          lb.dir.x * dist,
          lb.dir.y * dist + prog * R * (isSamDirt ? 1.35 : 0.65),
          lb.dir.z * dist,
        );
        const s = R * lb.sizeMul * (0.32 + Math.sin(Math.min(1, prog * 1.3) * Math.PI * 0.65) * 0.92);
        lb.mesh.scale.setScalar(s);
        lb.mesh.rotation.set(prog * lb.spin, prog * lb.spin * 0.75, 0);

        if (isCrit) {
          if (prog < 0.18) {
            lb.mat.color.copy(this._colCritCore).lerp(this._colCritBright, prog / 0.18);
            lb.mat.emissive.copy(this._colCritBright);
            lb.mat.emissiveIntensity = 2.0;
          } else if (prog < 0.55) {
            const t = (prog - 0.18) / 0.37;
            lb.mat.color.copy(this._colCritBright).lerp(this._colCritDeep, t);
            lb.mat.emissive.copy(this._colCritBright);
            lb.mat.emissiveIntensity = 1.65 * (1.0 - t * 0.55);
          } else {
            const t = (prog - 0.55) / 0.45;
            lb.mat.color.copy(this._colCritDeep).lerp(this._colCritDark, t);
            lb.mat.emissive.copy(this._colCritDeep);
            lb.mat.emissiveIntensity = 0.5 * (1.0 - t);
          }
        } else if (isBomb) {
          if (prog < 0.18) {
            lb.mat.color.copy(this._colBombGold).lerp(this._colOrange, prog / 0.18);
            lb.mat.emissive.copy(this._colBombGold);
            lb.mat.emissiveIntensity = 2.1;
          } else if (prog < 0.48) {
            const t = (prog - 0.18) / 0.30;
            lb.mat.color.copy(this._colOrange).lerp(this._colEmber, t);
            lb.mat.emissive.copy(this._colOrange);
            lb.mat.emissiveIntensity = 1.35 * (1.0 - t * 0.5);
          } else {
            const t = (prog - 0.48) / 0.52;
            lb.mat.color.copy(this._colEmber).lerp(this._colBombChar, t);
            lb.mat.emissive.setHex(0x000000);
            lb.mat.emissiveIntensity = 0;
          }
        } else if (isSamDirt) {
          if (prog < 0.22) {
            lb.mat.color.copy(this._colOrange).lerp(this._colDirtBright, prog / 0.22);
            lb.mat.emissive.copy(this._colDirtBright);
            lb.mat.emissiveIntensity = 0.9 * (1.0 - prog * 2.5);
          } else if (prog < 0.62) {
            const t = (prog - 0.22) / 0.40;
            lb.mat.color.copy(this._colDirtBright).lerp(this._colDirtMid, t);
            lb.mat.emissive.setHex(0x000000);
            lb.mat.emissiveIntensity = 0;
          } else {
            const t = (prog - 0.62) / 0.38;
            lb.mat.color.copy(this._colDirtMid).lerp(this._colDirtDust, t);
            lb.mat.emissive.setHex(0x000000);
            lb.mat.emissiveIntensity = 0;
          }
        } else {
          if (prog < 0.14) {
            lb.mat.color.copy(this._colWhite).lerp(this._colYellow, prog / 0.14);
            lb.mat.emissive.copy(this._colYellow);
            lb.mat.emissiveIntensity = 1.85;
          } else if (prog < 0.38) {
            const t = (prog - 0.14) / 0.24;
            lb.mat.color.copy(this._colYellow).lerp(this._colOrange, t);
            lb.mat.emissive.copy(this._colOrange);
            lb.mat.emissiveIntensity = 1.45 - t * 0.45;
          } else if (prog < 0.68) {
            const t = (prog - 0.38) / 0.30;
            lb.mat.color.copy(this._colOrange).lerp(this._colCrimson, t);
            lb.mat.emissive.copy(this._colEmber);
            lb.mat.emissiveIntensity = 0.85 * (1.0 - t);
          } else {
            const t = (prog - 0.68) / 0.32;
            lb.mat.color.copy(this._colCrimson).lerp(this._colSmoke, t);
            lb.mat.emissive.setHex(0x000000);
            lb.mat.emissiveIntensity = 0;
          }
        }

        lb.mat.opacity = Math.max(0, 1.0 - Math.pow(prog, 1.75));
      }

      // 3) Twin staggered 3D shockwave torus rings
      const shockScale = R * (0.65 + easeOut * (isBomb ? 4.45 : isCrit ? 3.85 : 3.35));
      shock.scale.set(shockScale, shockScale, Math.max(0.18, 1.0 - prog * 0.72));
      shockMat.opacity = Math.max(0, (1.0 - prog * 1.7) * 0.92);

      const p2 = Math.max(0, (prog - 0.08) / 0.92);
      const shock2Scale = R * (0.45 + (1.0 - Math.pow(1.0 - p2, 2.2)) * 2.55);
      shock2.visible = p2 > 0;
      shock2.scale.set(shock2Scale, shock2Scale, Math.max(0.2, 1.0 - p2 * 0.65));
      shock2Mat.opacity = Math.max(0, (1.0 - p2 * 1.55) * 0.74);

      // 4) Arcing velocity-aligned hot ember/spark streaks
      for (const sp of sparks) {
        const d = easeOut * R * 2.75 * sp.speedMul;
        const drop = prog * prog * R * 1.75 * sp.dropMul;
        const px = sp.dir.x * d;
        const py = sp.dir.y * d - drop;
        const pz = sp.dir.z * d;
        sp.mesh.position.set(px, py, pz);

        // Aim streak along instantaneous velocity tangent
        const vx = sp.dir.x * sp.speedMul * (1.0 - prog * 0.6);
        const vy = sp.dir.y * sp.speedMul * (1.0 - prog * 0.6) - prog * 2.2 * sp.dropMul;
        const vz = sp.dir.z * sp.speedMul * (1.0 - prog * 0.6);
        this._tmpVec.set(px + vx, py + vy, pz + vz);
        sp.mesh.lookAt(g.position.x + this._tmpVec.x, g.position.y + this._tmpVec.y, g.position.z + this._tmpVec.z);

        const len = Math.max(0.22, (1.0 - prog * 0.85) * (0.75 + R * 0.25));
        sp.mesh.scale.set(1.0, 1.0, len);
        sp.mat.opacity = Math.max(0, 1.0 - prog * 1.18);
      }

      // 5) Tumbling angular low-poly metallic debris shards
      for (const sh of shards) {
        const d = easeOut * R * 2.15 * sh.speedMul;
        sh.mesh.position.set(
          sh.dir.x * d,
          sh.dir.y * d - prog * prog * R * 2.4 * sh.dropMul,
          sh.dir.z * d,
        );
        sh.mesh.rotation.set(prog * sh.spinX, prog * sh.spinY, prog * 4.5);
        sh.mesh.scale.setScalar(R * 0.16 * sh.scale);
        sh.mat.emissiveIntensity = Math.max(0, (1.0 - prog * 1.8) * 1.1);
        sh.mat.opacity = Math.max(0, 1.0 - Math.max(0, prog - 0.55) / 0.45);
      }

      // 6) Lingering rising volumetric dark smoke puffs
      for (const sp of smokePuffs) {
        const spProg = Math.max(0, (prog - 0.15) / 0.85);
        sp.mesh.position.set(
          sp.dir.x * R * (0.35 + spProg * 1.55),
          sp.dir.y * R * (0.28 + spProg * 2.15),
          sp.dir.z * R * (0.35 + spProg * 1.55),
        );
        sp.mesh.scale.setScalar(R * sp.sizeMul * (0.38 + spProg * 1.28));
        sp.mesh.rotation.y = prog * 1.25;
        sp.mat.opacity = spProg > 0 ? Math.sin(Math.min(1, spProg) * Math.PI) * 0.72 : 0;
      }
    }

    for (const [id, g] of this.explosionMeshes.entries()) {
      if (!activeExp.has(id)) {
        this.disposeExplosionGroup(g);
        this.explosionMeshes.delete(id);
      }
    }

    // Spectacular 6.5s TITAN Mushroom Cloud
    const activeMc = new Set();
    for (const mc of sim.mushroomClouds) {
      activeMc.add(mc.id);
      let g = this.mushroomMeshes.get(mc.id);
      if (!g) {
        g = this.buildMushroomGroup();
        this.mushroomMeshes.set(mc.id, g);
        this.group.add(g);
      }
      g.position.set(mc.pos[0], 0, -mc.pos[2]);
      const prog = 1.0 - mc.timer / mc.maxTimer;
      const grow = Math.min(1.0, prog * 2.5);
      const stemTop = 5.0 + grow * 42.0 + prog * 12.0;
      const fade = Math.max(0.0, (prog - 0.70) / 0.30);

      // Massive flash illumination from the detonation
      const mcFlash = (1.0 - Math.min(1, prog * 2.6)) * 320.0;
      if (mcFlash > bestFlash) {
        bestFlash = mcFlash;
        bestPos = [mc.pos[0], 22.0, mc.pos[2]];
        bestProg = prog;
      }

      const { ring, wilsonRing, flashDome, stemParts, capParts } = g.userData;
      if (prog < 0.55) {
        ring.visible = true;
        const rr = 14.0 + prog * 145.0;
        ring.scale.set(rr, rr, 1);
        ring.material.opacity = (1.0 - prog / 0.55) * 0.92;
      } else {
        ring.visible = false;
      }

      if (prog > 0.06 && prog < 0.62) {
        wilsonRing.visible = true;
        const wp = (prog - 0.06) / 0.56;
        wilsonRing.position.y = stemTop * 0.55;
        const wr = 12.0 + wp * 38.0;
        wilsonRing.scale.set(wr, wr, 1.0);
        wilsonRing.material.opacity = Math.sin(wp * Math.PI) * 0.78;
      } else {
        wilsonRing.visible = false;
      }

      if (prog < 0.24) {
        flashDome.visible = true;
        const fp = prog / 0.24;
        const fr = 10.0 + fp * 46.0;
        flashDome.position.y = 8.0 + fp * 16.0;
        flashDome.scale.setScalar(fr);
        flashDome.material.opacity = (1.0 - fp) * 0.95;
      } else {
        flashDome.visible = false;
      }

      for (let i = 0; i < stemParts.length; i++) {
        const sm = stemParts[i];
        const frac = i / (stemParts.length - 1);
        const sy = 2.5 + (stemTop - 4.0) * frac;
        const sr = (i === 0 ? 11.5 : 5.8 + (1 - Math.abs(frac - 0.5)) * 1.4) + prog * 4.0;
        sm.position.set(0, sy, 0);
        sm.scale.set(sr, 5.2, sr);
        sm.rotation.y = prog * (i % 2 === 0 ? 0.9 : -0.7);
        if (prog < 0.22) {
          sm.material.color.setHex(0xffffd6);
          sm.material.emissive.setHex(0xffaa00);
          sm.material.emissiveIntensity = 1.05;
        } else if (fade < 0.45) {
          sm.material.color.setHex(0xea580c);
          sm.material.emissive.setHex(0xc2410c);
          sm.material.emissiveIntensity = 0.52;
        } else {
          sm.material.color.setHex(0x475569);
          sm.material.emissive.setHex(0x1e293b);
          sm.material.emissiveIntensity = 0.08;
        }
        sm.material.opacity = Math.max(0, 1.0 - fade * 0.92);
      }

      for (const cp of capParts) {
        const ringR = cp.ringOff * (0.45 + grow * 0.6 + prog * 0.35);
        cp.mesh.position.set(
          Math.cos(cp.ang + prog * 0.45) * ringR,
          stemTop + cp.dy + Math.sin(prog * 5 + cp.ang) * 1.2,
          Math.sin(cp.ang + prog * 0.45) * ringR,
        );
        const rw = cp.baseR * (0.48 + grow * 0.62 + prog * 0.3);
        const ryw = cp.baseRy * (0.55 + grow * 0.55);
        cp.mesh.scale.set(rw, ryw, rw);
        cp.mesh.rotation.set(prog * 0.5, cp.ang + prog * 0.8, 0);

        if (prog < 0.20) {
          cp.mat.color.setHex(0xffffcc);
          cp.mat.emissive.setHex(0xffb703);
          cp.mat.emissiveIntensity = 1.05;
        } else if (prog < 0.62) {
          cp.mat.color.setHex(cp.tier === 0 ? 0x991b1b : cp.tier === 3 ? 0xfef08a : 0xff6b00);
          cp.mat.emissive.setHex(cp.tier === 0 ? 0x7c2d12 : 0xea580c);
          cp.mat.emissiveIntensity = cp.tier === 0 ? 0.35 : 0.78;
        } else {
          cp.mat.color.setHex(cp.tier % 2 === 0 ? 0x475569 : 0x94a3b8);
          cp.mat.emissive.setHex(0x9a3412);
          cp.mat.emissiveIntensity = Math.max(0, (1.0 - prog) * 0.55);
        }
        cp.mat.opacity = Math.max(0, 1.0 - fade * 0.88);
      }
    }
    for (const [id, g] of this.mushroomMeshes.entries()) {
      if (!activeMc.has(id)) {
        this.disposeExplosionGroup(g);
        this.mushroomMeshes.delete(id);
      }
    }

    // Dynamic low-poly 3D Water Plumes (Wassersäulen for destroyed ships & crashing aircraft)
    const activeWp = new Set();
    for (const wp of (sim.waterPlumes || [])) {
      activeWp.add(wp.id);
      let g = this.plumeMeshes.get(wp.id);
      if (!g) {
        g = this.buildWaterPlumeGroup();
        this.plumeMeshes.set(wp.id, g);
        this.group.add(g);
      }
      g.position.set(wp.pos[0], 0, -wp.pos[2]);
      const sc = wp.scale || 1.0;
      const prog = Math.min(1, Math.max(0, 1.0 - wp.timer / Math.max(0.01, wp.maxTimer)));
      const rise = Math.sin(Math.min(1.0, prog * 1.65) * Math.PI * 0.5);
      const fall = prog > 0.38 ? Math.pow((prog - 0.38) / 0.62, 1.55) : 0;
      const peakH = Math.max(1.2, 26.5 * sc * rise * (1.0 - fall * 0.68));
      const baseR = (3.4 + prog * 2.2) * sc;
      const fade = prog < 0.62 ? 1.0 : Math.max(0.0, 1.0 - (prog - 0.62) / 0.38);

      const { ringOuter, ringInner, shaftParts, skirtJets, crownParts } = g.userData;
      ringOuter.scale.setScalar((4.5 + prog * 24.0) * sc);
      ringOuter.material.opacity = fade * 0.88 * (1.0 - prog * 0.35);
      ringInner.scale.setScalar((2.4 + prog * 14.5) * sc);
      ringInner.material.opacity = fade * 0.72 * (1.0 - prog * 0.45);

      for (const sp of shaftParts) {
        const frac = sp.idx / shaftParts.length;
        const segY = peakH * frac * 0.76;
        const segH = peakH * (0.44 + (sp.idx === 0 ? 0.14 : 0.06));
        const widen = (1.0 + prog * 0.55) * (1.0 - frac * 0.32);
        sp.mesh.position.set(0, segY, 0);
        sp.mesh.scale.set(baseR * widen, segH, baseR * widen);
        sp.mesh.rotation.y = prog * (sp.idx % 2 === 0 ? 0.9 : -0.75) + sp.idx * 0.8;
        sp.mat.opacity = fade * (0.86 - sp.idx * 0.05);
      }

      for (const sj of skirtJets) {
        const outR = (1.8 + prog * 5.2) * sc;
        const jetH = (11.5 * sc) * Math.sin(Math.min(1, prog * 1.45) * Math.PI * 0.5) * (1.0 - fall * 0.75);
        sj.mesh.position.set(Math.cos(sj.ang) * outR, 0.2, Math.sin(sj.ang) * outR);
        sj.mesh.rotation.set(Math.sin(sj.ang) * sj.tilt, -sj.ang, -Math.cos(sj.ang) * sj.tilt);
        sj.mesh.scale.set(2.3 * sc * (1.0 + prog * 0.5), Math.max(0.5, jetH), 2.3 * sc * (1.0 + prog * 0.5));
        sj.mat.opacity = fade * 0.84;
      }

      for (const cp of crownParts) {
        const spread = (cp.isTop ? 0.4 : (2.6 + prog * 6.8)) * sc;
        const dropY = peakH * (cp.isTop ? 0.98 : 0.82) - fall * 7.5 * sc;
        cp.mesh.position.set(
          Math.cos(cp.ang + prog * 0.35) * spread,
          Math.max(0.8, dropY),
          Math.sin(cp.ang + prog * 0.35) * spread,
        );
        const lobeSc = cp.size * sc * (1.6 + rise * 2.1 + prog * 1.4);
        cp.mesh.scale.set(lobeSc, lobeSc * 0.82, lobeSc);
        cp.mesh.rotation.set(prog * 1.4, cp.ang + prog * 0.9, 0);
        cp.mat.opacity = fade * 0.94;
      }
    }
    for (const [id, g] of this.plumeMeshes.entries()) {
      if (!activeWp.has(id)) {
        this.disposeExplosionGroup(g);
        this.plumeMeshes.delete(id);
      }
    }

    // Apply pooled dynamic explosion point light shifting warm-white -> fiery orange (or vivid crimson for CRIT!)
    if (!this.perfMode && bestFlash > 0.5 && bestPos) {
      this.flashLight.position.set(bestPos[0], bestPos[1] + 2.5, -bestPos[2]);
      if (bestStyle === 'crit') {
        this._tmpLightCol.copy(this._colCritBright).lerp(this._colCritDeep, Math.min(1, bestProg * 1.8));
      } else if (bestStyle === 'sam_dirt') {
        this._tmpLightCol.copy(this._colDirtBright).lerp(this._colDirtMid, Math.min(1, bestProg * 1.8));
      } else {
        this._tmpLightCol.copy(this._colFlashWarm).lerp(this._colFlashHot, Math.min(1, bestProg * 2.2));
      }
      this.flashLight.color.copy(this._tmpLightCol);
      this.flashLight.intensity = Math.min(95, bestFlash);
    } else {
      this.flashLight.intensity = 0;
    }
  }

  setPerformanceMode(enabled) {
    this.perfMode = Boolean(enabled);
    if (this.perfMode) this.flashLight.intensity = 0;
  }
}
