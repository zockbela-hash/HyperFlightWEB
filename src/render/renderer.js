// Main Three.js renderer synchronizing cleanly with the headless GameSimulation.

import * as THREE from 'three';
import { CAMERA, SUN_DIR } from '../core/constants.js';
import { LowPolyIslands } from './islands.js';
import { applySimBasis, simToThreeVec3 } from './lowpoly.js';
import {
  createBattleshipBossModel,
  createBoatModel,
  createBunkerModel,
  createJetModel,
  createMissileModel,
  createSAMModel,
  createZeppelinBossModel,
} from './models.js';
import { LowPolyOcean } from './ocean.js';
import { LowPolyFX } from './particles.js';
import { LowPolySky } from './sky.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true, // needed for Photo Mode PNG screenshot export!
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xade0fa, 0.0024);

    this.camera = new THREE.PerspectiveCamera(CAMERA.BASE_FOV_DEG, 16 / 9, 0.5, 950);

    // Crisp sunlit hemisphere + key directional light matching SUN_DIR
    const hemi = new THREE.HemisphereLight(0xd9f4ff, 0x3b8ab0, 1.35);
    this.scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xfff5db, 2.15);
    sunLight.position.set(SUN_DIR[0] * 120, SUN_DIR[1] * 120, -SUN_DIR[2] * 120);
    this.scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x9ee5ff, 0.75);
    rimLight.position.set(-80, -10, 90);
    this.scene.add(rimLight);

    // World layers
    this.sky = new LowPolySky();
    this.scene.add(this.sky.group, this.sky.cloudsContainer);

    this.ocean = new LowPolyOcean();
    this.scene.add(this.ocean.mesh);

    this.islands = new LowPolyIslands();
    this.scene.add(this.islands.group);

    this.fx = new LowPolyFX();
    this.scene.add(this.fx.group);

    // Player jet
    this.playerMesh = createJetModel('player');
    this.scene.add(this.playerMesh);

    // Entity mesh maps
    this.enemyMeshes = new Map();
    this.remotePlayerMeshes = new Map();
    this.bossMesh = null;
    this.bossId = null;
    this.projMeshes = new Map();
    this.missileMeshes = new Map();
    this.samMeshes = new Map();
    this.flareMeshes = new Map();

    // Shared projectile geometries & materials (5 distinct silhouettes!)
    this.bulletGeo = new THREE.ConeGeometry(0.14, 1.85, 6);
    this.bulletGeo.rotateX(Math.PI / 2);
    this.bulletMat = new THREE.MeshBasicMaterial({ color: 0xffe066, fog: false });

    this.enemyPlaneGeo = new THREE.CylinderGeometry(0.12, 0.16, 2.35, 5);
    this.enemyPlaneGeo.rotateX(Math.PI / 2);
    this.enemyPlaneMat = new THREE.MeshBasicMaterial({ color: 0xff4d2e, fog: false });

    this.enemyShipGeo = new THREE.OctahedronGeometry(0.62, 0);
    this.enemyShipMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });

    this.bossGoliathGeo = new THREE.IcosahedronGeometry(0.92, 0);
    this.bossGoliathMat = new THREE.MeshBasicMaterial({ color: 0xff2bd6, fog: false });

    this.bossTitanGeo = new THREE.CylinderGeometry(0.45, 0.65, 2.6, 6);
    this.bossTitanGeo.rotateX(Math.PI / 2);
    this.bossTitanMat = new THREE.MeshBasicMaterial({ color: 0xff7711, fog: false });

    this.flareGeo = new THREE.OctahedronGeometry(0.52, 0);
    this.flareMat = new THREE.MeshBasicMaterial({ color: 0xfff3a1 });

    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();

    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width, height) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  projectSimPoint(simPt) {
    this._tmpVec.set(simPt[0], simPt[1], -simPt[2]);
    this._tmpVec.project(this.camera);
    if (this._tmpVec.z > 1.0 || this._tmpVec.z < -1.0) return null;
    return {
      x: (this._tmpVec.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-this._tmpVec.y * 0.5 + 0.5) * this.canvas.clientHeight,
      inView: Math.abs(this._tmpVec.x) <= 1.08 && Math.abs(this._tmpVec.y) <= 1.08,
    };
  }

  captureScreenshot() {
    return this.canvas.toDataURL('image/png');
  }

  syncCamera(sim) {
    const p = sim.plane;
    simToThreeVec3(sim.camPos, this.camera.position);

    // Gentle screen shake on damage / Titan detonation
    if (sim.hitShake > 0.01 && !sim.photoMode) {
      const s = sim.hitShake * 0.55;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }

    const tgtSim = [
      sim.camPos[0] + sim.camFwd[0] * 25.0,
      sim.camPos[1] + sim.camFwd[1] * 25.0,
      sim.camPos[2] + sim.camFwd[2] * 25.0,
    ];
    simToThreeVec3(tgtSim, this._camTarget);
    this.camera.up.set(sim.camUp[0], sim.camUp[1], -sim.camUp[2]);
    this.camera.lookAt(this._camTarget);

    // Dynamic FOV boost feel
    const targetFov = sim.photoMode
      ? CAMERA.BASE_FOV_DEG
      : CAMERA.BASE_FOV_DEG + Math.max(-4, (p.speed - 48.0) * 0.24);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateAfterburners(jetMesh, speed, isBoost, time) {
    const { afterburners, machDisks } = jetMesh.userData || {};
    if (!afterburners) return;
    const flicker = 0.88 + Math.sin(time * 42.0) * 0.12 + (Math.random() - 0.5) * 0.08;
    const lenScale = isBoost ? 2.15 * flicker : (0.55 + Math.max(0, speed - 18) / 80.0) * flicker;

    for (const ab of afterburners) {
      ab.outer.scale.set(isBoost ? 1.25 : 0.92, isBoost ? 1.25 : 0.92, lenScale);
      ab.outerMat.color.setHex(isBoost ? 0x38bdf8 : 0xff7a18);
      ab.innerMat.color.setHex(isBoost ? 0xffffff : 0xfff08a);
    }
    if (machDisks) {
      for (let i = 0; i < machDisks.length; i++) {
        machDisks[i].visible = isBoost;
        machDisks[i].scale.setScalar(0.85 + Math.sin(time * 36.0 + i) * 0.15);
      }
    }
  }

  syncEntities(sim) {
    const p = sim.plane;

    // Player jet + damage blink
    simToThreeVec3(p.pos, this.playerMesh.position);
    applySimBasis(this.playerMesh, p.right, p.up, p.fwd);
    this.playerMesh.visible = !(p.invuln > 0 && Math.floor(sim.timeElapsed * 14) % 2 === 0 && !sim.photoMode);
    this.updateAfterburners(this.playerMesh, p.speed, p.speed > 65.0 || p.boosting, sim.timeElapsed);
    if (this.playerMesh.userData.muzzleFlashes) {
      const showMf = (p.muzzleFlashTimer || 0) > 0;
      for (let i = 0; i < this.playerMesh.userData.muzzleFlashes.length; i++) {
        const mf = this.playerMesh.userData.muzzleFlashes[i];
        mf.visible = showMf;
        if (showMf) {
          const s = 0.78 + Math.random() * 0.58;
          mf.scale.set(s, s, 0.8 + Math.random() * 0.75);
          mf.rotation.z = Math.random() * Math.PI * 2;
        }
      }
    }

    // Enemies
    const activeEnemies = new Set();
    for (const e of sim.enemies) {
      activeEnemies.add(e.id);
      let m = this.enemyMeshes.get(e.id);
      if (m && m.userData.enemyKind !== e.kind) {
        this.scene.remove(m);
        m = null;
      }
      if (!m) {
        if (e.kind === 'fighter') m = createJetModel('fighter');
        else if (e.kind === 'ace') m = createJetModel('ace');
        else if (e.kind === 'boat') m = createBoatModel();
        else if (e.kind === 'sam') m = createSAMModel();
        else m = createBunkerModel();
        m.userData.enemyKind = e.kind;
        this.enemyMeshes.set(e.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(e.pos, m.position);
      if (e.kind === 'fighter' || e.kind === 'ace') {
        applySimBasis(m, e.right, e.up, e.fwd);
        this.updateAfterburners(m, e.speed, e.kind === 'ace', sim.timeElapsed + e.id);
      } else if (e.kind === 'boat') {
        applySimBasis(m, e.right, [0, 1, 0], e.fwd);
        if (m.userData.radarPivot) {
          m.userData.radarPivot.rotation.y = sim.timeElapsed * 2.4 + e.id;
        }
        if (m.userData.turret && e.turret) {
          const ts = e.turret;
          const tm = m.userData.turret;
          tm.yawPivot.rotation.y = -ts.yaw;
          tm.pitchPivot.rotation.x = ts.pitch;
          const recShift = (ts.recoil || 0) * 0.65;
          for (const bar of tm.barrels) {
            bar.position.z = tm.baseBarZ + recShift;
          }
          if (tm.muzzleFlash) {
            const on = (ts.flash || 0) > 0;
            tm.muzzleFlash.visible = on;
            if (on) {
              const s = 0.8 + Math.random() * 0.55;
              tm.muzzleFlash.scale.set(s, s, 0.9 + Math.random() * 0.5);
              tm.muzzleFlash.material.opacity = Math.min(1, ts.flash * 9);
            }
          }
        }
      } else if (e.kind === 'sam' && m.userData.radarPivot) {
        m.userData.radarPivot.rotation.y = sim.timeElapsed * 2.2 + e.id;
      } else if (e.kind === 'bunker' && m.userData.radarPivot) {
        m.userData.radarPivot.rotation.y = Math.sin(sim.timeElapsed * 0.9 + e.id) * 1.1;
      }

      // Hit flash visual feedback
      const flashOn = e.hitFlash > 0;
      m.traverse((child) => {
        if (child.isMesh && child.material && 'emissive' in child.material) {
          if (flashOn) {
            child.material.emissive.setHex(0xffffff);
            child.material.emissiveIntensity = 0.65;
          } else if (child.material.emissiveIntensity > 0.5 && e.kind !== 'fighter' && e.kind !== 'ace') {
            child.material.emissive.setHex(0x000000);
            child.material.emissiveIntensity = 0.0;
          }
        }
      });
    }
    for (const [id, m] of this.enemyMeshes.entries()) {
      if (!activeEnemies.has(id)) {
        this.scene.remove(m);
        this.enemyMeshes.delete(id);
      }
    }

    // Super-Boss
    if (sim.boss && sim.boss.alive) {
      const b = sim.boss;
      if (this.bossId !== b.id) {
        if (this.bossMesh) this.scene.remove(this.bossMesh);
        this.bossMesh = b.kind === 'zeppelin' ? createZeppelinBossModel() : createBattleshipBossModel();
        this.bossId = b.id;
        this.scene.add(this.bossMesh);
      }
      simToThreeVec3(b.pos, this.bossMesh.position);
      applySimBasis(this.bossMesh, b.right, [0, 1, 0], b.fwd);
      if (this.bossMesh.userData.mastBar) {
        this.bossMesh.userData.mastBar.rotation.y = sim.timeElapsed * 2.6;
      }
      if (this.bossMesh.userData.rotors) {
        for (const r of this.bossMesh.userData.rotors) {
          r.rotation.z = sim.timeElapsed * 14.0;
        }
      }
      // Articulated turret tracking, barrel recoil & muzzle flash!
      if (this.bossMesh.userData.turrets && b.turrets) {
        for (let i = 0; i < b.turrets.length; i++) {
          const ts = b.turrets[i];
          const tm = this.bossMesh.userData.turrets[i];
          if (!tm) continue;
          tm.yawPivot.rotation.y = -ts.yaw;
          tm.pitchPivot.rotation.x = ts.pitch;
          const recShift = (ts.recoil || 0) * (b.kind === 'battleship' ? 1.45 : 0.9);
          for (const bar of tm.barrels) {
            bar.position.z = tm.baseBarZ + recShift;
          }
          if (tm.muzzleFlash) {
            const on = (ts.flash || 0) > 0;
            tm.muzzleFlash.visible = on;
            if (on) {
              const s = 0.8 + Math.random() * 0.6;
              tm.muzzleFlash.scale.set(s, s, 0.9 + Math.random() * 0.6);
              tm.muzzleFlash.material.opacity = Math.min(1, ts.flash * 9);
            }
          }
        }
      }
      const bFlash = b.hitFlash > 0;
      this.bossMesh.traverse((child) => {
        if (child.isMesh && child.material && 'emissive' in child.material) {
          if (bFlash) {
            child.material.emissive.setHex(0xffeedd);
            child.material.emissiveIntensity = 0.7;
          } else {
            child.material.emissive.setHex(0x000000);
            child.material.emissiveIntensity = 0.0;
          }
        }
      });
    } else if (this.bossMesh) {
      this.scene.remove(this.bossMesh);
      this.bossMesh = null;
      this.bossId = null;
    }

    // Projectiles (5 distinct designs: bullets, enemy plane tracers, ship flak, Goliath plasma, Titan artillery)
    const activePr = new Set();
    for (const pr of sim.projectiles) {
      activePr.add(pr.id);
      let m = this.projMeshes.get(pr.id);
      if (!m) {
        const style = pr.style || (pr.owner === 'player' ? 'player_bullet' : 'enemy_plane');
        if (style === 'player_bullet') {
          m = new THREE.Mesh(this.bulletGeo, this.bulletMat);
        } else if (style === 'enemy_ship') {
          m = new THREE.Mesh(this.enemyShipGeo, this.enemyShipMat);
        } else if (style === 'boss_goliath') {
          m = new THREE.Mesh(this.bossGoliathGeo, this.bossGoliathMat);
        } else if (style === 'boss_titan') {
          m = new THREE.Mesh(this.bossTitanGeo, this.bossTitanMat);
        } else {
          m = new THREE.Mesh(this.enemyPlaneGeo, this.enemyPlaneMat);
        }
        m.userData.style = style;
        this.projMeshes.set(pr.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(pr.pos, m.position);
      const st = m.userData.style;
      if (st === 'player_bullet' || st === 'enemy_plane' || st === 'boss_titan') {
        this._tmpVec2.set(
          pr.pos[0] + pr.vel[0],
          pr.pos[1] + pr.vel[1],
          -(pr.pos[2] + pr.vel[2]),
        );
        m.lookAt(this._tmpVec2);
      } else if (st === 'boss_goliath') {
        const pulse = 0.85 + Math.sin(sim.timeElapsed * 28 + pr.id) * 0.25;
        m.scale.setScalar(pulse);
        m.rotation.set(sim.timeElapsed * 7, sim.timeElapsed * 9, 0);
      } else {
        m.rotation.set(sim.timeElapsed * 8, sim.timeElapsed * 6, 0);
      }
    }
    for (const [id, m] of this.projMeshes.entries()) {
      if (!activePr.has(id)) {
        this.scene.remove(m);
        this.projMeshes.delete(id);
      }
    }

    // Homing missiles
    const activeMs = new Set();
    for (const ms of sim.missiles) {
      activeMs.add(ms.id);
      let m = this.missileMeshes.get(ms.id);
      if (!m) {
        m = createMissileModel(false);
        this.missileMeshes.set(ms.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(ms.pos, m.position);
      this._tmpVec2.set(ms.pos[0] - ms.fwd[0] * 5, ms.pos[1] - ms.fwd[1] * 5, -(ms.pos[2] - ms.fwd[2] * 5));
      m.lookAt(this._tmpVec2); // local +Z faces tail -> nose points along fwd!
    }
    for (const [id, m] of this.missileMeshes.entries()) {
      if (!activeMs.has(id)) {
        this.scene.remove(m);
        this.missileMeshes.delete(id);
      }
    }

    // Enemy SAM missiles
    const activeSam = new Set();
    for (const sam of sim.enemySams) {
      activeSam.add(sam.id);
      let m = this.samMeshes.get(sam.id);
      if (!m) {
        m = createMissileModel(true);
        this.samMeshes.set(sam.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(sam.pos, m.position);
      this._tmpVec2.set(sam.pos[0] - sam.fwd[0] * 5, sam.pos[1] - sam.fwd[1] * 5, -(sam.pos[2] - sam.fwd[2] * 5));
      m.lookAt(this._tmpVec2);
    }
    for (const [id, m] of this.samMeshes.entries()) {
      if (!activeSam.has(id)) {
        this.scene.remove(m);
        this.samMeshes.delete(id);
      }
    }

    // Flares
    const activeFl = new Set();
    for (const fl of sim.flares) {
      activeFl.add(fl.id);
      let m = this.flareMeshes.get(fl.id);
      if (!m) {
        m = new THREE.Mesh(this.flareGeo, this.flareMat);
        this.flareMeshes.set(fl.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(fl.pos, m.position);
      m.scale.setScalar(0.8 + Math.random() * 0.45);
    }
    for (const [id, m] of this.flareMeshes.entries()) {
      if (!activeFl.has(id)) {
        this.scene.remove(m);
        this.flareMeshes.delete(id);
      }
    }
  }

  clearRemotePlayers() {
    for (const m of this.remotePlayerMeshes.values()) {
      this.scene.remove(m);
    }
    this.remotePlayerMeshes.clear();
  }

  clearDynamicEntities() {
    for (const map of [this.enemyMeshes, this.projMeshes, this.missileMeshes, this.samMeshes, this.flareMeshes]) {
      for (const m of map.values()) this.scene.remove(m);
      map.clear();
    }
    if (this.bossMesh) {
      this.scene.remove(this.bossMesh);
      this.bossMesh = null;
      this.bossId = null;
    }
  }

  renderVS(state, myId, clouds) {
    if (!state) return;
    const me = state.players.find((p) => p.id === myId) || state.players[0];
    if (!me) return;

    // Orient camera to local player's authoritative chase cam
    simToThreeVec3(me.camPos, this.camera.position);
    const tgtSim = [
      me.camPos[0] + me.camFwd[0] * 25.0,
      me.camPos[1] + me.camFwd[1] * 25.0,
      me.camPos[2] + me.camFwd[2] * 25.0,
    ];
    simToThreeVec3(tgtSim, this._camTarget);
    this.camera.up.set(me.camUp[0], me.camUp[1], -me.camUp[2]);
    this.camera.lookAt(this._camTarget);
    const targetFov = CAMERA.BASE_FOV_DEG + Math.max(-4, (me.speed - 48.0) * 0.24);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Update sky, ocean, islands around local player
    this.sky.update(this.camera.position, clouds);
    this.ocean.update(state.t, me.pos, this.camera.position);
    this.islands.update(me.pos);

    // Local player jet
    this.playerMesh.visible = me.alive && !(me.invuln > 0 && Math.floor(state.t * 12) % 2 === 0);
    if (me.alive) {
      simToThreeVec3(me.pos, this.playerMesh.position);
      applySimBasis(this.playerMesh, me.right, me.up, me.fwd);
      this.updateAfterburners(this.playerMesh, me.speed, me.speed > 65 || me.boosting, state.t);
    }

    // Remote players (rendered with full detailed jet models!)
    const activeRemote = new Set();
    for (const p of state.players) {
      if (p.id === me.id || !p.alive) continue;
      activeRemote.add(p.id);
      let m = this.remotePlayerMeshes.get(p.id);
      if (!m) {
        m = createJetModel(p.team === 'red' && state.rules.teamMode === 'teams' ? 'fighter' : 'player');
        this.remotePlayerMeshes.set(p.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(p.pos, m.position);
      applySimBasis(m, p.right, p.up, p.fwd);
      this.updateAfterburners(m, p.speed, p.speed > 65 || p.boosting, state.t + p.id);
    }
    for (const [id, m] of this.remotePlayerMeshes.entries()) {
      if (!activeRemote.has(id)) {
        this.scene.remove(m);
        this.remotePlayerMeshes.delete(id);
      }
    }

    // Sync AI / SAMs / projectiles / missiles / flares / explosions reusing existing syncEntities
    this.syncEntities({
      timeElapsed: state.t,
      photoMode: false,
      plane: { ...me, invuln: 0 },
      enemies: state.enemies || [],
      boss: null,
      projectiles: (state.projectiles || []).map((pr) => ({
        ...pr,
        owner: pr.owner === myId ? 'player' : 'enemy',
      })),
      missiles: state.missiles || [],
      enemySams: state.enemySams || [],
      flares: state.flares || [],
    });

    // Update explosions only (particles kept light over network)
    this.fx.update({ particles: [], explosions: state.explosions || [], mushroomClouds: [], waterPlumes: [] });
    // Restore local player visibility after syncEntities touched it
    this.playerMesh.visible = me.alive && !(me.invuln > 0 && Math.floor(state.t * 12) % 2 === 0);

    this.renderer.render(this.scene, this.camera);
  }

  render(sim) {
    this.clearRemotePlayers();
    this.syncCamera(sim);
    this.sky.update(this.camera.position, sim.clouds);
    this.ocean.update(sim.timeElapsed, sim.plane.pos, this.camera.position);
    this.islands.update(sim.plane.pos);
    this.syncEntities(sim);
    this.fx.update(sim);
    this.renderer.render(this.scene, this.camera);
  }
}
