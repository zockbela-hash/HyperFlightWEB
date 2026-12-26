// Battlefield-style First-Person Aircraft Carrier Catapult Launch Intro (Low-Poly Faceted 3D).
// Builds its own self-contained carrier + animated deck crew + 3D cockpit + steam puffs
// inside the active Three.js scene while active, then cleanly disposes/hides on finish/skip.

import * as THREE from 'three';
import { createFacetMaterial, facetize } from './lowpoly.js';
import { createJetModel } from './models.js';

function makeHudGlassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.strokeStyle = 'rgba(82, 255, 168, 0.92)';
  ctx.fillStyle = 'rgba(82, 255, 168, 0.92)';
  ctx.lineWidth = 3;

  // Pitch ladder lines
  for (const y of [46, 76, 106, 136]) {
    ctx.beginPath();
    ctx.moveTo(68, y);
    ctx.lineTo(106, y);
    ctx.moveTo(150, y);
    ctx.lineTo(188, y);
    ctx.stroke();
  }
  // Center flight path marker
  ctx.beginPath();
  ctx.arc(128, 96, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(104, 96); ctx.lineTo(116, 96);
  ctx.moveTo(140, 96); ctx.lineTo(152, 96);
  ctx.moveTo(128, 84); ctx.lineTo(128, 76);
  ctx.stroke();

  ctx.font = 'bold 14px monospace';
  ctx.fillText('CAT-1', 16, 26);
  ctx.fillText('SPD', 16, 174);
  ctx.fillText('AB RDY', 180, 26);
  ctx.fillText('ALT 14', 176, 174);

  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function createCrewMember(vestColor = 0xfacc15, helmetColor = 0xfacc15) {
  const g = new THREE.Group();
  const mat = createFacetMaterial({ roughness: 0.65 });

  // Torso
  const torso = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.68, 0.85, 0.4), vestColor, 0.04, 1), mat);
  torso.position.y = 1.25;
  g.add(torso);

  // Legs
  const legs = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.58, 0.85, 0.34), 0x1e293b, 0.04, 2), mat);
  legs.position.y = 0.42;
  g.add(legs);

  // Helmeted head
  const head = new THREE.Mesh(facetize(new THREE.IcosahedronGeometry(0.28, 0), helmetColor, 0.04, 3), mat);
  head.position.y = 1.92;
  g.add(head);

  // Articulated arms with glowing wands
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.46, 1.55, 0);
  const lArm = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.22, 0.72, 0.22), vestColor, 0.04, 4), mat);
  lArm.position.y = -0.32;
  const lWand = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.46, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xffe066 }),
  );
  lWand.position.y = -0.78;
  leftArmPivot.add(lArm, lWand);
  g.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.46, 1.55, 0);
  const rArm = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.22, 0.72, 0.22), vestColor, 0.04, 5), mat);
  rArm.position.y = -0.32;
  const rWand = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.46, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xffe066 }),
  );
  rWand.position.y = -0.78;
  rightArmPivot.add(rArm, rWand);
  g.add(rightArmPivot);

  g.userData = { leftArmPivot, rightArmPivot, torso, head, legs };
  return g;
}

export class CarrierLaunchIntro {
  constructor(renderer, sound) {
    this.renderer = renderer;
    this.sound = sound;
    this.active = false;
    this.t = 0;
    this.duration = 5.9;
    this.onDone = null;
    this.onStatus = null;

    this.firedSpool = false;
    this.firedLaunch = false;
    this.firedCue = false;

    this.root = new THREE.Group();
    this.root.visible = false;
    this.renderer.scene.add(this.root);

    this.cockpit = new THREE.Group();
    this.cockpit.visible = false;
    this.renderer.scene.add(this.cockpit);

    this.steamPuffs = [];
    this.buildCarrierScene();
    this.buildCockpitRig();
  }

  buildCarrierScene() {
    const mat = createFacetMaterial({ roughness: 0.62, metalness: 0.22 });
    const darkMat = createFacetMaterial({ roughness: 0.52, metalness: 0.35 });

    // Carrier Hull sitting right on ocean surface y=0 (deck top at y=11.0, facing -Z)
    const lowerHull = new THREE.Mesh(facetize(new THREE.BoxGeometry(28, 7, 136), 0x7f1d1d, 0.04, 1), mat);
    lowerHull.position.set(0, 1.8, -10);
    this.root.add(lowerHull);

    const upperHull = new THREE.Mesh(facetize(new THREE.BoxGeometry(31, 6.2, 130), 0x334155, 0.05, 2), mat);
    upperHull.position.set(0, 7.2, -10);
    this.root.add(upperHull);

    // Wide Flight Deck slab
    const deck = new THREE.Mesh(facetize(new THREE.BoxGeometry(36, 1.2, 138), 0x475569, 0.04, 3), mat);
    deck.position.set(0, 10.6, -12);
    this.root.add(deck);

    // Yellow deck edge stripes
    for (const sx of [-16.5, 16.5]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 134), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
      edge.position.set(sx, 11.25, -12);
      this.root.add(edge);
    }

    // White centerline & catapult slot markings
    const catRail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 92), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
    catRail.position.set(0, 11.24, -28);
    this.root.add(catRail);
    for (let z = 14; z >= -72; z -= 9) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 4.4), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
      dash.position.set(0, 11.26, z);
      this.root.add(dash);
    }

    // Jet Blast Deflector raised behind starting spot
    const jbd = new THREE.Mesh(facetize(new THREE.BoxGeometry(8.8, 3.6, 0.6), 0x1e293b, 0.04, 8), darkMat);
    jbd.position.set(0, 12.2, 22);
    jbd.rotation.x = 0.45;
    this.root.add(jbd);

    // Starboard Island Superstructure with bridge & spinning radar
    const island = new THREE.Mesh(facetize(new THREE.BoxGeometry(7.2, 11.0, 26), 0x64748b, 0.05, 9), mat);
    island.position.set(14.5, 16.5, -6);
    this.root.add(island);

    const bridge = new THREE.Mesh(facetize(new THREE.BoxGeometry(8.0, 3.2, 14), 0x94a3b8, 0.05, 10), mat);
    bridge.position.set(14.2, 23.0, -8);
    this.root.add(bridge);

    const bWin = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.0, 11.5), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
    bWin.position.set(14.2, 23.2, -8.5);
    this.root.add(bWin);

    const mast = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.35, 0.65, 9, 5), 0x334155, 0.04, 11), darkMat);
    mast.position.set(14.5, 29.0, -6);
    this.root.add(mast);

    this.radarBar = new THREE.Mesh(facetize(new THREE.BoxGeometry(7.2, 0.7, 0.7), 0xfbbf24, 0.04, 12), mat);
    this.radarBar.position.set(14.5, 33.2, -6);
    this.root.add(this.radarBar);

    // Bow launch edge warning beacons
    for (let x = -12; x <= 12; x += 6) {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.55, 0.55),
        new THREE.MeshBasicMaterial({ color: x === 0 ? 0x22c55e : 0xfacc15 }),
      );
      lamp.position.set(x, 11.45, -79.5);
      this.root.add(lamp);
    }

    // 2 Parked Escort Fighter Jets along deck side
    for (const [px, pz, ry] of [[-11.8, -14, -0.35], [9.5, 12, 0.45]]) {
      const jet = createJetModel('player');
      jet.scale.setScalar(0.95);
      jet.position.set(px, 12.6, pz);
      jet.rotation.y = ry;
      this.root.add(jet);
    }

    // Animated Deck Crew (Yellow Shooter, White Safety, Green Catapult Crew)
    this.shooter = createCrewMember(0xfacc15, 0xfacc15);
    this.shooter.position.set(-4.8, 11.2, -16.0);
    this.shooter.rotation.y = Math.PI * 0.25;
    this.root.add(this.shooter);

    this.safety = createCrewMember(0xf8fafc, 0xf8fafc);
    this.safety.position.set(5.6, 11.2, -26.0);
    this.safety.rotation.y = -Math.PI * 0.35;
    this.root.add(this.safety);

    this.catCrew = createCrewMember(0x22c55e, 0x22c55e);
    this.catCrew.position.set(-3.2, 11.2, 2.0);
    this.catCrew.rotation.y = Math.PI * 0.4;
    this.root.add(this.catCrew);

    // Catapult steam puffs sliding across deck
    const sGeo = new THREE.IcosahedronGeometry(1.1, 0);
    for (let i = 0; i < 24; i++) {
      const sMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.0, depthWrite: false });
      const puff = new THREE.Mesh(sGeo, sMat);
      this.root.add(puff);
      this.steamPuffs.push({ mesh: puff, mat: sMat, baseZ: -6 - i * 2.8, side: (i % 2 === 0 ? -1 : 1) * (1.2 + (i % 3) * 1.1) });
    }
  }

  buildCockpitRig() {
    const frameMat = createFacetMaterial({ roughness: 0.45, metalness: 0.55 });

    // Lower dashboard glare shield
    const dash = new THREE.Mesh(facetize(new THREE.BoxGeometry(2.3, 0.52, 0.72), 0x1e293b, 0.03, 2), frameMat);
    dash.position.set(0, -0.58, -1.05);
    this.cockpit.add(dash);

    // Glowing cockpit MFD screens
    const mfdGeo = new THREE.PlaneGeometry(0.42, 0.28);
    for (const mx of [-0.52, 0.52]) {
      const mfd = new THREE.Mesh(mfdGeo, new THREE.MeshBasicMaterial({ color: mx < 0 ? 0x0ea5e9 : 0x22c55e }));
      mfd.position.set(mx, -0.46, -0.68);
      mfd.rotation.x = -0.22;
      this.cockpit.add(mfd);
    }

    // Canopy left/right curved-style angled frame struts
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.08, 1.35, 0.09), 0x0f172a, 0.02, 5), frameMat);
      strut.position.set(side * 0.88, 0.16, -0.82);
      strut.rotation.z = side * 0.28;
      strut.rotation.x = -0.22;
      this.cockpit.add(strut);
    }
    const topArch = new THREE.Mesh(facetize(new THREE.BoxGeometry(1.48, 0.09, 0.09), 0x0f172a, 0.02, 6), frameMat);
    topArch.position.set(0, 0.74, -0.66);
    this.cockpit.add(topArch);

    // Transparent Green HUD Combiner Glass
    const hudTex = makeHudGlassTexture();
    const hudGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.52),
      new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    hudGlass.position.set(0, -0.02, -0.92);
    this.cockpit.add(hudGlass);

    // Animated Control Stick (moves back on liftoff)
    this.stickPivot = new THREE.Group();
    this.stickPivot.position.set(0.0, -0.68, -0.78);
    const stick = new THREE.Mesh(facetize(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 6), 0x334155, 0.02, 8), frameMat);
    stick.position.y = 0.17;
    const grip = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.09, 0.12, 0.08), 0x0f172a, 0.02, 9), frameMat);
    grip.position.y = 0.34;
    this.stickPivot.add(stick, grip);
    this.cockpit.add(this.stickPivot);

    // Animated Left Throttle Lever (slams forward on ignition!)
    this.throttlePivot = new THREE.Group();
    this.throttlePivot.position.set(-0.66, -0.62, -0.76);
    const thrArm = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.06, 0.28, 0.06), 0x475569, 0.02, 10), frameMat);
    thrArm.position.y = 0.12;
    const thrGrip = new THREE.Mesh(facetize(new THREE.BoxGeometry(0.18, 0.08, 0.12), 0x0f172a, 0.02, 11), frameMat);
    thrGrip.position.y = 0.26;
    this.throttlePivot.add(thrArm, thrGrip);
    this.cockpit.add(this.throttlePivot);
  }

  start({ onDone, onStatus }) {
    this.active = true;
    this.t = 0;
    this.onDone = onDone;
    this.onStatus = onStatus;
    this.firedCue = false;
    this.firedSpool = false;
    this.firedLaunch = false;

    this.root.visible = true;
    this.cockpit.visible = true;
    this.renderer.playerMesh.visible = false;
    this.renderer.islands.group.visible = false;
    this.renderer.camera.near = 0.15;
    this.renderer.camera.updateProjectionMatrix();
    this.sound?.playCarrierDeckCue();
    this.onStatus?.('TRIEBWERKE HOCHFAHREN…');
  }

  skip() {
    if (!this.active) return;
    this.finish();
  }

  cancel() {
    this.onDone = null;
    if (!this.active) return;
    this.finish();
  }

  finish() {
    this.active = false;
    this.root.visible = false;
    this.cockpit.visible = false;
    this.renderer.playerMesh.visible = true;
    this.renderer.islands.group.visible = true;
    this.renderer.camera.near = 0.5;
    this.renderer.camera.rotation.order = 'XYZ';
    this.renderer.camera.fov = 62;
    this.renderer.camera.updateProjectionMatrix();
    const cb = this.onDone;
    this.onDone = null;
    if (cb) cb();
  }

  update(dt, sim) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;

    // Spin carrier radar
    this.radarBar.rotation.y = t * 3.0;

    // Crew choreography
    if (t < 2.1) {
      // Deck crew signals readiness
      const wave = Math.sin(t * 7.5) * 0.55;
      this.shooter.userData.leftArmPivot.rotation.x = -2.4 + wave;
      this.shooter.userData.rightArmPivot.rotation.x = -2.4 - wave;
      this.shooter.position.y = 11.2;
      this.safety.userData.leftArmPivot.rotation.x = -1.8 + wave * 0.8;
      this.safety.userData.rightArmPivot.rotation.x = -1.8 + wave * 0.8;
    } else {
      // Iconic Carrier "SHOOTER" kneeling point-forward LAUNCH pose!
      if (!this.firedSpool) {
        this.firedSpool = true;
        this.sound?.playCarrierSpool();
        this.onStatus?.('NACHBRENNER ZÜNDUNG — FREIGABE!');
      }
      const crouch = Math.min(1, (t - 2.1) * 2.5);
      this.shooter.position.y = 11.2 - crouch * 0.42;
      this.shooter.userData.leftArmPivot.rotation.x = -1.5;
      this.shooter.userData.rightArmPivot.rotation.x = -1.55;
      this.shooter.userData.rightArmPivot.rotation.z = -0.3;
    }

    // Launch timeline positions
    let camZ = 14.0;
    let camY = 13.7;
    let pitch = 0.02;
    let shake = 0.015;
    let fov = 62;

    if (t < 2.1) {
      // Subtle pre-flight look around on deck
      shake = 0.012;
      this.throttlePivot.rotation.x = 0.35;
      this.stickPivot.rotation.x = 0.0;
    } else if (t < 3.2) {
      // Afterburner spool-up! Throttle slams forward!
      const p = (t - 2.1) / 1.1;
      shake = 0.03 + p * 0.075;
      this.throttlePivot.rotation.x = 0.35 - p * 0.85;
      this.stickPivot.rotation.x = 0.08 * Math.sin(t * 14);
      fov = 62 + p * 3.5;
    } else if (t < 4.75) {
      // CATAPULT SHOT!
      if (!this.firedLaunch) {
        this.firedLaunch = true;
        this.sound?.playCatapultLaunch();
        this.onStatus?.('KATAPULT-START!');
      }
      const p = (t - 3.2) / 1.55;
      const accel = p * p * 1.15;
      camZ = 14.0 - accel * 112.0;
      camY = 13.7 + Math.max(0, p - 0.72) * 18.0;
      pitch = 0.02 + Math.max(0, p - 0.70) * 0.65;
      shake = (1.0 - p * 0.4) * 0.14;
      fov = 65.5 + p * 14.0;
      this.throttlePivot.rotation.x = -0.5;
      this.stickPivot.rotation.x = Math.max(0, p - 0.68) * 0.75;
    } else {
      // Climb out over ocean toward active combat zone!
      if (!this.firedCue) {
        this.firedCue = true;
        this.onStatus?.('STEIGFLUG — EINSATZBEREIT!');
      }
      const p = Math.min(1, (t - 4.75) / (this.duration - 4.75));
      camZ = -114.8 - p * 68.0;
      camY = 18.6 + p * 22.0;
      pitch = 0.24 + (1 - p) * 0.08;
      shake = (1.0 - p) * 0.05;
      fov = 79.5 - p * 15.0;
      this.stickPivot.rotation.x = 0.2 * (1 - p);
    }

    // Catapult steam effect across deck during spool-up and shot
    const steamActive = t > 1.8 && t < 5.0;
    for (let i = 0; i < this.steamPuffs.length; i++) {
      const sp = this.steamPuffs[i];
      if (!steamActive) {
        sp.mat.opacity = 0;
        continue;
      }
      const age = ((t - 1.8) * 1.6 + i * 0.13) % 1.0;
      sp.mesh.position.set(
        sp.side * (0.9 + age * 2.2),
        11.5 + age * 2.4,
        sp.baseZ + Math.sin(t * 2 + i) * 1.5,
      );
      sp.mesh.scale.setScalar(0.8 + age * 2.6);
      sp.mat.opacity = Math.sin(age * Math.PI) * (t > 3.2 ? 0.55 : 0.34);
    }

    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;
    const lookYaw = t < 2.1 ? Math.sin(t * 1.5) * 0.14 : 0;

    const cam = this.renderer.camera;
    cam.position.set(sx, camY + sy, camZ);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(pitch, lookYaw, t > 4.6 ? Math.sin((t - 4.6) * 2) * 0.04 : 0);
    cam.fov = fov;
    cam.updateProjectionMatrix();

    // Update ocean & sky correctly using real wrapper APIs!
    sim.timeElapsed += dt;
    this.renderer.sky.update(cam.position, sim.clouds, this.renderer.scene);
    this.renderer.ocean.update(sim.timeElapsed, [0, camY, -camZ], cam.position);

    // Lock 3D cockpit directly to camera frame
    this.cockpit.position.copy(cam.position);
    this.cockpit.quaternion.copy(cam.quaternion);

    this.renderer.renderer.render(this.renderer.scene, cam);

    if (t >= this.duration) {
      this.finish();
    }
  }
}
