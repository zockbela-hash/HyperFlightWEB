// Main Three.js renderer synchronizing cleanly with the headless GameSimulation.

import * as THREE from 'three';
import { CAMERA, SUN_DIR } from '../core/constants.js';
import { enemyHasVisibleWeakspot } from '../core/rogueliteCatalog.js';
import { getSurfaceType } from '../core/terrain.js';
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
import { createModularJetModel, getLoadoutSignature } from './modularJet.js';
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

    // Modular Low-Poly Player Jet (rebuilt dynamically when modules are installed!)
    this.playerMesh = createModularJetModel({});
    this.scene.add(this.playerMesh);

    // Entity mesh maps
    this.enemyMeshes = new Map();
    this.remotePlayerMeshes = new Map();
    this.bossMesh = null;
    this.bossId = null;
    this.projMeshes = new Map();
    this.missileMeshes = new Map();
    this.bombMeshes = new Map();
    this.xpOrbMeshes = new Map();
    this.wormholeMeshes = new Map();
    this.samMeshes = new Map();
    this.flareMeshes = new Map();

    // Shared projectile & Roguelite geometries/materials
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

    this.bombGeo = new THREE.CylinderGeometry(0.28, 0.36, 1.35, 6);
    this.bombMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, flatShading: true, metalness: 0.45, roughness: 0.4, emissive: 0xef4444, emissiveIntensity: 0.25 });

    this.xpOrbGeo = new THREE.OctahedronGeometry(1.0, 0);
    this.xpMatSmall = new THREE.MeshBasicMaterial({ color: 0x4ade80, fog: false });
    this.xpMatMed = new THREE.MeshBasicMaterial({ color: 0x38bdf8, fog: false });
    this.xpMatBig = new THREE.MeshBasicMaterial({ color: 0xfacc15, fog: false });

    this.weakspotMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, fog: false });

    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();

    // Smooth VS interpolation & zero-bandwidth client-side particles/water plumes
    this._vsSmooth = new Map();
    this._vsParticles = [];
    this._vsWaterPlumes = [];
    this._vsSeenExplosions = new Set();
    this._vsLastSnapT = -1;
    this._vsSnapAge = 0;

    this.perfMode = false;
    this.lastVsLocal = null;
    this._origEmissive = new WeakMap();

    this.resize(window.innerWidth, window.innerHeight);
  }

  /** Applies/restores emissive hit-flash safely per MATERIAL instance (fixes enemies getting stuck white!). */
  setEntityHitFlash(rootMesh, flashOn, flashHex = 0xffffff, flashIntensity = 0.65) {
    if (!rootMesh) return;
    if (!flashOn && !rootMesh.userData._flashing) return;
    rootMesh.userData._flashing = flashOn;
    rootMesh.traverse((child) => {
      if (!child.isMesh || !child.material || child.material === this.weakspotMat) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat || !('emissive' in mat)) continue;
        if (!this._origEmissive.has(mat)) {
          this._origEmissive.set(mat, {
            hex: mat.emissive.getHex(),
            intensity: mat.emissiveIntensity,
          });
        }
        if (flashOn) {
          mat.emissive.setHex(flashHex);
          mat.emissiveIntensity = flashIntensity;
        } else {
          const orig = this._origEmissive.get(mat);
          if (orig) {
            mat.emissive.setHex(orig.hex);
            mat.emissiveIntensity = orig.intensity;
          }
        }
      }
    });
  }

  setPerformanceMode(enabled) {
    this.perfMode = Boolean(enabled);
    const pr = this.perfMode ? 0.85 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.resize(window.innerWidth, window.innerHeight);
    this.ocean.setPerformanceMode(this.perfMode);
    this.islands.setPerformanceMode(this.perfMode);
    this.fx.setPerformanceMode(this.perfMode);
    if (this.perfMode && this._vsParticles.length > 140) {
      this._vsParticles.length = 140;
    }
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

    // Dynamic FOV boost + Warp-Booster charge/jump distortion punch
    let warpFov = 0;
    if ((p.warpChargeTimer || 0) > 0) {
      const cw = 1.0 - Math.max(0, p.warpChargeTimer / Math.max(0.05, p.warpChargeMax || 0.5));
      warpFov = cw * 18.0;
    } else if ((p.boosterActiveFlash || 0) > 0) {
      warpFov = Math.min(1, p.boosterActiveFlash) * 20.0;
    }
    const targetFov = sim.photoMode
      ? CAMERA.BASE_FOV_DEG
      : CAMERA.BASE_FOV_DEG + Math.max(-4, (p.speed - 48.0) * 0.24) + warpFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  disposeObject3D(root, skipMats = null) {
    if (!root) return;
    const disposedGeos = new Set();
    const disposedMats = new Set();
    root.traverse((obj) => {
      if (obj.userData?._origMat) {
        obj.material = obj.userData._origMat;
        delete obj.userData._origMat;
      }
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat || mat === this.weakspotMat || (skipMats && skipMats.has(mat)) || disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          mat.dispose?.();
        }
      }
    });
  }

  ensurePlayerJetMesh(loadout = {}, teamColor = null) {
    const sig = getLoadoutSignature(loadout, teamColor);
    if (this.playerMesh?.userData?.loadoutKey === sig) return;
    if (this.playerMesh) {
      this.scene.remove(this.playerMesh);
      this.disposeObject3D(this.playerMesh);
    }
    this.playerMesh = createModularJetModel(loadout, { teamColor });
    this.scene.add(this.playerMesh);
  }

  updateAfterburners(jetMesh, speed, isBoost, time) {
    const { afterburners, machDisks } = jetMesh.userData || {};
    if (!afterburners) return;
    const flicker = 0.88 + Math.sin(time * 42.0) * 0.12 + (Math.random() - 0.5) * 0.08;
    const lenScale = isBoost ? 2.15 * flicker : (0.55 + Math.max(0, speed - 18) / 80.0) * flicker;

    for (const ab of afterburners) {
      if (ab && ab.outer && ab.outerMat && ab.innerMat) {
        ab.outer.scale.set(isBoost ? 1.25 : 0.92, isBoost ? 1.25 : 0.92, lenScale);
        ab.outerMat.color.setHex(isBoost ? 0x38bdf8 : 0xff7a18);
        ab.innerMat.color.setHex(isBoost ? 0xffffff : 0xfff08a);
      } else if (ab && ab.scale) {
        ab.scale.set(isBoost ? 1.28 : 0.88, isBoost ? 1.28 : 0.88, lenScale);
      }
    }
    if (machDisks) {
      for (let i = 0; i < machDisks.length; i++) {
        machDisks[i].visible = isBoost;
        machDisks[i].scale.setScalar(0.85 + Math.sin(time * 36.0 + i) * 0.15);
      }
    }
  }

  updateModularJetFX(jetMesh, plane, time) {
    const ud = jetMesh?.userData;
    if (!ud) return;
    const prevT = ud._lastFxTime ?? time;
    const dt = Math.min(0.05, Math.max(0.001, time - prevT));
    ud._lastFxTime = time;

    // 1) Radar-Cone: 2-axis scanning gimbal + spin
    if (ud.radarDish) {
      ud.radarDish.rotation.z = time * 4.2;
      ud.radarDish.rotation.y = Math.sin(time * 2.4) * 0.16;
      ud.radarDish.rotation.x = Math.cos(time * 1.9) * 0.12;
    }

    // 2) Davy-Cone: hide missile during reload & flare blast jaws open!
    if (ud.davyNoseMissile) {
      const loading = (plane.davyCd || 0) > 0.4;
      ud.davyNoseMissile.visible = !loading;
      if (ud.davyJaws && ud.davyJaws.length > 0) {
        const openAng = loading ? 0.32 : 0.0;
        for (const jaw of ud.davyJaws) {
          jaw.rotation.x += (openAng - jaw.rotation.x) * Math.min(1, 10 * dt);
        }
      }
    }

    // 3) 2-Seated-Cockpit Animated Dorsal Rear Turret (live enemy tracking + patrol scan + recoil + muzzle flashes!)
    if (ud.rearTurret) {
      const rt = ud.rearTurret;
      const goalYaw = plane.rearTurretHasTarget
        ? (plane.rearTurretYaw || 0)
        : Math.sin(time * 1.35) * 0.55;
      const goalPitch = plane.rearTurretHasTarget
        ? -(plane.rearTurretPitch || 0)
        : -(0.12 + Math.sin(time * 2.1) * 0.08);
      rt.curYaw += (goalYaw - rt.curYaw) * Math.min(1, 11 * dt);
      rt.curPitch += (goalPitch - rt.curPitch) * Math.min(1, 11 * dt);
      rt.yawPivot.rotation.y = rt.curYaw;
      rt.pitchPivot.rotation.x = rt.curPitch;

      const flashOn = (plane.rearTurretFlash || 0) > 0;
      const recoilShift = flashOn ? -0.14 * Math.min(1, (plane.rearTurretFlash || 0) * 9) : 0;
      rt.barrelsGroup.position.z += (recoilShift - rt.barrelsGroup.position.z) * Math.min(1, 24 * dt);
      for (const fl of rt.flashes) {
        fl.visible = flashOn;
        if (flashOn) {
          const sc = 0.8 + Math.random() * 0.55;
          fl.scale.set(sc, sc, 0.85 + Math.random() * 0.6);
        }
      }
    }

    // 4) Gunship AC-130 Animated Side Turrets (2× 105mm Howitzers + 2× 6-Barrel Rotary Gatlings!)
    if (ud.gunshipTurrets && ud.gunshipTurrets.length > 0) {
      const flashOn = (plane.gunshipFlash || 0) > 0;
      const hasAim = Boolean(plane.gunshipHasTarget && plane.gunshipAimLocal);
      const aim = plane.gunshipAimLocal || [0, -1, 0];
      for (let i = 0; i < ud.gunshipTurrets.length; i++) {
        const gt = ud.gunshipTurrets[i];
        const s = gt.side;
        let goalYaw = Math.sin(time * 1.15 + i * 1.4) * 0.28;
        let goalPitch = -s * (0.58 + Math.sin(time * 1.7 + i) * 0.14);
        if (hasAim) {
          goalYaw = Math.max(-0.58, Math.min(0.58, -s * Math.atan2(aim[2], Math.max(0.25, Math.abs(aim[0]) + 0.35))));
          const depress = Math.max(0.22, Math.min(1.18, Math.atan2(Math.max(0.1, -aim[1]), Math.max(0.25, Math.abs(aim[0]) + 0.2))));
          goalPitch = -s * depress;
        }
        gt.curYaw += (goalYaw - gt.curYaw) * Math.min(1, 9 * dt);
        gt.curPitch += (goalPitch - gt.curPitch) * Math.min(1, 9 * dt);
        gt.yawPivot.rotation.y = gt.curYaw;
        gt.pitchPivot.rotation.z = gt.curPitch;

        // Howitzer heavy kick recoil vs Gatling rapid vibration
        const recTarget = flashOn ? -s * (gt.kind === 'howitzer' ? 0.18 : 0.05) : 0;
        gt.recoilGroup.position.x += (recTarget - gt.recoilGroup.position.x) * Math.min(1, 22 * dt);
        if (gt.flash) {
          gt.flash.visible = flashOn;
          if (flashOn) {
            const sc = 0.8 + Math.random() * 0.6;
            gt.flash.scale.set(sc, sc, 0.85 + Math.random() * 0.65);
          }
        }
      }
    }

    // 5) Spinning 6-barrel rotary Gatling clusters (wing pods + gunship gatlings!)
    if (ud.gatlingRotors && ud.gatlingRotors.length > 0) {
      const firing = (plane.muzzleFlashTimer || 0) > 0 || (plane.gunshipFlash || 0) > 0;
      const targetSpin = firing ? 28.0 : 1.4;
      ud._gatlingSpin = (ud._gatlingSpin ?? 1.4) + (targetSpin - (ud._gatlingSpin ?? 1.4)) * Math.min(1, 8 * dt);
      for (const rotor of ud.gatlingRotors) {
        rotor.rotation.z += ud._gatlingSpin * dt;
      }
    }

    // 6) Bomber-Body animated ventral bomb-bay doors
    if (ud.bomberDoors && ud.bomberDoors.length > 0) {
      const open = (plane.bomberDoorTimer || 0) > 0;
      for (const bd of ud.bomberDoors) {
        const goal = open ? -bd.side * 1.12 : bd.side * 0.22;
        bd.pivot.rotation.z += (goal - bd.pivot.rotation.z) * Math.min(1, 9 * dt);
      }
    }

    // 7) Big-Airvent spinning turbine blades & Collector-Tank magnetic core spin
    if (ud.intakeFans && ud.intakeFans.length > 0) {
      const fanSpeed = 5.0 + (plane.speed || 48) * 0.22;
      for (const fan of ud.intakeFans) {
        fan.rotation.z += fanSpeed * dt;
      }
    }

    // 8) Dynamic-Airvent speed-responsive inlet ramp louvers
    if (ud.dynamicFlaps && ud.dynamicFlaps.length > 0) {
      const spdNorm = Math.max(0, Math.min(1, ((plane.speed || 48) - 25) / 70));
      const goalAngle = 0.24 + spdNorm * 0.42;
      for (const fl of ud.dynamicFlaps) {
        fl.rotation.x += (goalAngle - fl.rotation.x) * Math.min(1, 8 * dt);
      }
    }

    // 9) Converter-Tank pulsing emerald sight-glass energy glow
    if (ud.converterCores && ud.converterCores.length > 0) {
      const pulse = 0.48 + Math.sin(time * 5.2) * 0.14;
      for (const mat of ud.converterCores) {
        mat.color.setHSL(0.39, 0.92, pulse);
      }
    }

    // 10) Vektoring-Thruster articulated gimbal nozzles + control surfaces (elevators, rudders, ailerons!)
    const tx = Math.max(-1, Math.min(1, plane.turnInputX ?? plane.retX ?? 0));
    const ty = Math.max(-1, Math.min(1, plane.turnInputY ?? plane.retY ?? 0));
    if (ud.vectoringNozzles && ud.vectoringNozzles.length > 0) {
      for (const noz of ud.vectoringNozzles) {
        noz.rotation.y = tx * 0.38;
        noz.rotation.x = -ty * 0.38;
      }
    }
    if (ud.pitchSurfaces && ud.pitchSurfaces.length > 0) {
      for (const ps of ud.pitchSurfaces) {
        ps.rotation.x += (-ty * 0.34 - ps.rotation.x) * Math.min(1, 12 * dt);
      }
    }
    if (ud.yawSurfaces && ud.yawSurfaces.length > 0) {
      for (const ys of ud.yawSurfaces) {
        ys.rotation.y += (tx * 0.34 - ys.rotation.y) * Math.min(1, 12 * dt);
      }
    }
    if (ud.ailerons && ud.ailerons.length > 0) {
      for (const al of ud.ailerons) {
        const goal = al.side * tx * 0.30 - ty * 0.14;
        al.pivot.rotation.x += (goal - al.pivot.rotation.x) * Math.min(1, 12 * dt);
      }
    }

    // 11) Warp / Time booster pulsing energy rings
    if (ud.boosterRings && ud.boosterRings.length > 0) {
      for (let i = 0; i < ud.boosterRings.length; i++) {
        const r = ud.boosterRings[i];
        r.rotation.z = time * 4.5 + i * Math.PI;
        const sc = 0.92 + Math.sin(time * 8.0 + i) * 0.14;
        r.scale.setScalar(sc);
      }
    }

    // 12) Energy-Shield animated blue -> amber -> red hull shimmer + spinning crystal core!
    if (ud.energyShield) {
      const es = ud.energyShield;
      if (es.core) {
        es.core.rotation.y = time * 3.2;
        es.core.rotation.x = time * 1.8;
      }
      if (es.halo) es.halo.rotation.z = -time * 2.6;
      const maxS = plane.shieldMaxHp || 0;
      const curS = plane.shieldHp || 0;
      const active = maxS > 0 && curS > 0.05;
      es.shell.visible = active;
      if (active) {
        const ratio = Math.max(0, Math.min(1, curS / maxS));
        const col = ratio > 0.55 ? 0x38bdf8 : ratio > 0.28 ? 0xf59e0b : 0xef4444;
        es.mat.color.setHex(col);
        es.coreMat.color.setHex(col);
        es.mat.opacity = 0.14 + Math.sin(time * 9.0) * 0.06 + (1 - ratio) * 0.08;
        es.shell.rotation.z = Math.sin(time * 2.2) * 0.05;
      } else {
        es.coreMat.color.setHex(0xef4444);
      }
    }
  }

  /** Highlights one deterministic random low-poly sub-mesh glowing cyan-blue when Super-HUD-Cockpit is active! */
  applyWeakspotHighlight(rootMesh, entity, weakspotTier, time) {
    if (!rootMesh || !entity) return;
    const show = Boolean(entity.weakspot) && enemyHasVisibleWeakspot(entity.kind, weakspotTier);
    if (!rootMesh.userData._wsSubMeshes) {
      const subs = [];
      rootMesh.traverse((c) => {
        if (c.isMesh && c.material && !c.userData?._isOutline) subs.push(c);
      });
      rootMesh.userData._wsSubMeshes = subs;
    }
    const subs = rootMesh.userData._wsSubMeshes;
    if (!subs.length) return;
    const idx = (entity.weakspot?.partSeed || 0) % subs.length;
    const targetMesh = subs[idx];

    if (show) {
      if (rootMesh.userData._wsActiveMesh && rootMesh.userData._wsActiveMesh !== targetMesh) {
        const old = rootMesh.userData._wsActiveMesh;
        if (old.userData._origMat) old.material = old.userData._origMat;
      }
      if (!targetMesh.userData._origMat) targetMesh.userData._origMat = targetMesh.material;
      targetMesh.material = this.weakspotMat;
      this.weakspotMat.color.setHSL(0.53, 1.0, 0.54 + Math.sin(time * 10.0) * 0.12);
      rootMesh.userData._wsActiveMesh = targetMesh;
    } else if (rootMesh.userData._wsActiveMesh) {
      const old = rootMesh.userData._wsActiveMesh;
      if (old.userData._origMat) old.material = old.userData._origMat;
      rootMesh.userData._wsActiveMesh = null;
    }
  }

  createWormholeMesh() {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(2.8, 16),
      new THREE.MeshBasicMaterial({ color: 0x03000a, side: THREE.DoubleSide, fog: false }),
    );
    g.add(core);
    const horizon = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.6, 18),
      new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.9, side: THREE.DoubleSide, fog: false }),
    );
    horizon.position.z = 0.04;
    g.add(horizon);
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(3.45, 0.34, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xa855f7, fog: false }),
    );
    g.add(ring1);
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(4.65, 0.22, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.85, fog: false }),
    );
    g.add(ring2);
    const ring3 = new THREE.Mesh(
      new THREE.TorusGeometry(5.65, 0.14, 5, 14),
      new THREE.MeshBasicMaterial({ color: 0x38f2ff, transparent: true, opacity: 0.72, fog: false }),
    );
    g.add(ring3);

    const shardGroup = new THREE.Group();
    const shardGeo = new THREE.OctahedronGeometry(0.45, 0);
    const shardMatA = new THREE.MeshBasicMaterial({ color: 0xe879f9, fog: false });
    const shardMatB = new THREE.MeshBasicMaterial({ color: 0x38f2ff, fog: false });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 4.2 + (i % 3) * 0.85;
      const s = new THREE.Mesh(shardGeo, i % 2 === 0 ? shardMatA : shardMatB);
      s.position.set(Math.cos(a) * r, Math.sin(a) * r, (i % 2 === 0 ? 0.35 : -0.35));
      s.scale.set(0.7, 1.5, 0.7);
      shardGroup.add(s);
    }
    g.add(shardGroup);

    g.userData = { horizon, ring1, ring2, ring3, shardGroup };
    return g;
  }

  syncEntities(sim) {
    const p = sim.plane;
    const loadout = sim.roguelite?.loadout || sim.loadout || {};
    const weakspotTier = sim.roguelite?.stats?.weakspotTier ?? (sim.weakspotTier ?? -1);

    // Hot-swap modular player jet if modules or team color changed!
    this.ensurePlayerJetMesh(loadout, sim.teamColor || null);

    // Player jet + damage blink + modular animations
    simToThreeVec3(p.pos, this.playerMesh.position);
    applySimBasis(this.playerMesh, p.right, p.up, p.fwd);
    this.playerMesh.visible = !(p.invuln > 0 && Math.floor(sim.timeElapsed * 14) % 2 === 0 && !sim.photoMode);
    const boosterOn = Boolean(p.boosting || (p.boosterActiveFlash || 0) > 0 || (p.timeFreezeTimer || 0) > 0 || p.speed > 65.0);
    this.updateAfterburners(this.playerMesh, p.speed, boosterOn, sim.timeElapsed);
    this.updateModularJetFX(this.playerMesh, p, sim.timeElapsed);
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

      // Super-HUD-Cockpit random 3D weakspot highlight
      this.applyWeakspotHighlight(m, e, weakspotTier, sim.timeElapsed);

      // Hit flash visual feedback (material-safe WeakMap prevents permanent white stuck state!)
      this.setEntityHitFlash(m, e.hitFlash > 0, 0xffffff, 0.65);
    }
    for (const [id, m] of this.enemyMeshes.entries()) {
      if (!activeEnemies.has(id)) {
        this.scene.remove(m);
        this.disposeObject3D(m);
        this.enemyMeshes.delete(id);
      }
    }

    // Super-Boss (also stays visible during Goliath's Hindenburg-style destruction sequence!)
    if (sim.boss && (sim.boss.alive || sim.boss.dying)) {
      const b = sim.boss;
      if (this.bossId !== b.id) {
        if (this.bossMesh) {
          this.scene.remove(this.bossMesh);
          this.disposeObject3D(this.bossMesh);
        }
        this.bossMesh = b.kind === 'zeppelin' ? createZeppelinBossModel() : createBattleshipBossModel();
        this.bossId = b.id;
        this.scene.add(this.bossMesh);
      }
      simToThreeVec3(b.pos, this.bossMesh.position);
      applySimBasis(this.bossMesh, b.right, [0, 1, 0], b.fwd);

      // Organic, irregular Hindenburg collapse: stern-to-bow fire/skin burn wave -> broken-back spine buckle -> asymmetric bay crumpling!
      if (b.kind === 'zeppelin' && b.dying) {
        const dp = Math.max(0, Math.min(1, (b.destroyTimer || 0) / Math.max(0.1, b.destroyDuration || 5.6)));
        const ud = this.bossMesh.userData;
        const bays = ud.bays || [];

        // Overall Hindenburg tail-down pitch as stern loses buoyancy first, then nose follows
        const tailDrop = Math.sin(Math.min(1, dp * 1.75) * Math.PI * 0.5) * 0.36;
        const noseCatchUp = dp > 0.55 ? Math.pow((dp - 0.55) / 0.45, 1.35) * 0.28 : 0;
        const rollWobble = Math.sin(sim.timeElapsed * 3.8) * 0.12 * dp + dp * 0.16;
        this.bossMesh.rotateX(-(tailDrop - noseCatchUp));
        this.bossMesh.rotateZ(rollWobble);

        if (ud.hullGroup) ud.hullGroup.visible = true;
        if (ud.skeletonGroup) ud.skeletonGroup.visible = true;

        // Per-bay staggered ignition, fabric burn-off, spine sag & irregular buckling deformation
        const bayCount = bays.length || 1;
        for (const bay of bays) {
          const bNorm = bay.idx / Math.max(1, bayCount - 1); // 0 = bow, 1 = stern
          const burnT = Math.max(0, Math.min(1, (dp - bay.burnDelay) / 0.30));
          const colT = Math.max(0, Math.min(1, (dp - 0.28 - bay.buckleDelay) / 0.52));
          const colEase = colT * colT * (3 - 2 * colT); // smooth buckle acceleration

          // Asymmetric broken-back sag wave: stern & mid-aft drop first into a jagged V-break
          const archBreak = Math.sin(bNorm * Math.PI) * 1.15;
          const localSag = colEase * (3.2 + archBreak * 4.8 * bay.sagMul + bNorm * 2.4);
          const localShiftX = colEase * bay.sideDir * (1.1 + bay.seed * 2.8);
          const localShiftZ = colEase * (bNorm - 0.5) * -3.6; // hull crumples inward lengthwise!

          // Unique asymmetric cross-section collapse per ring (some cave sideways, some crush vertically!)
          const sx = Math.max(0.28, 1.0 - colEase * (bay.pinchX * 0.58) + Math.sin(colEase * Math.PI) * bay.sideDir * 0.16);
          const sy = Math.max(0.24, 1.0 - colEase * (0.38 + bay.pinchY * 0.55));
          const sz = Math.max(0.45, 1.0 - colEase * (0.18 + bay.seed * 0.22));
          const tiltX = colEase * ((bay.idx - 4.2) * 0.09 + bay.twistMul * 0.24);
          const tiltY = colEase * bay.sideDir * (0.12 + bay.seed * 0.28);
          const tiltZ = colEase * (bay.twistMul * 0.52 + Math.sin(sim.timeElapsed * 2.6 + bay.idx) * 0.08);

          // Outer fabric skin peels & shrinks irregularly as fire consumes it stern-first
          const skinFade = Math.max(0, 1.0 - Math.pow(burnT, 1.15));
          bay.hullPart.visible = skinFade > 0.03;
          const wantTrans = skinFade < 0.99;
          if (bay.skinMat.transparent !== wantTrans) {
            bay.skinMat.transparent = wantTrans;
            bay.skinMat.depthWrite = !wantTrans;
            bay.skinMat.side = wantTrans ? THREE.DoubleSide : THREE.FrontSide;
            bay.skinMat.needsUpdate = true;
          }
          bay.skinMat.opacity = skinFade;
          bay.hullPart.position.set(localShiftX, -localSag, bay.baseZ + localShiftZ);
          bay.hullPart.rotation.set(tiltX, tiltY, tiltZ);
          const wrinkle = 1.0 + Math.sin(sim.timeElapsed * 11.0 + bay.idx * 2.1) * 0.06 * burnT;
          bay.hullPart.scale.set(
            sx * (1.0 - burnT * 0.14) * wrinkle,
            sy * (1.0 - burnT * 0.18),
            sz * (1.0 - burnT * 0.10),
          );

          // Slump cruciform tail fins dramatically sideways into the foam
          if (bay.tailFins) {
            bay.tailFins.rotation.set(colEase * 0.42, 0, colEase * 0.68);
            bay.tailFins.position.y = -colEase * 2.2;
          }

          // Exposed steel skeleton bay buckles, twists & shears out of alignment!
          bay.skelPart.position.set(localShiftX, -localSag, bay.baseZ + localShiftZ);
          bay.skelPart.rotation.set(tiltX, tiltY, tiltZ);
          bay.skelPart.scale.set(sx, sy, sz);

          // Individual axial girders twist/snap slightly apart
          for (const gd of bay.girders) {
            const snapT = Math.max(0, (colT - gd.bendSeed * 0.35) / 0.65);
            gd.mesh.rotation.set(
              gd.baseRot.x + snapT * (gd.bendSeed - 0.5) * 0.72,
              gd.baseRot.y + snapT * (0.5 - gd.bendSeed) * 0.55,
              gd.baseRot.z,
            );
            const bowIn = snapT * (gd.bendSeed > 0.4 ? -0.95 : 0.45);
            gd.mesh.position.x = gd.baseX + Math.cos(gd.ang) * bowIn;
            gd.mesh.position.y = gd.baseY + Math.sin(gd.ang) * bowIn;
          }

          // Hot orange-red steel glow peaking right as each bay burns through
          const glowWave = Math.sin(Math.min(1, burnT * 0.85 + colT * 0.35) * Math.PI);
          bay.girderMat.emissive.setHex(colT > 0.65 ? 0x9a3412 : 0xff4500);
          bay.girderMat.emissiveIntensity = Math.min(1.5, 0.25 + glowWave * 1.15 + Math.sin(sim.timeElapsed * 15.0 + bay.idx * 1.7) * 0.2);

          // Flickering internal fire pocket per bay
          const firePeak = burnT > 0.04 && colT < 0.92
            ? Math.sin(Math.min(1, burnT * 1.35) * Math.PI * 0.7) * (1.0 - colT * 0.72)
            : 0;
          bay.fireMat.opacity = Math.max(0, firePeak * (0.48 + Math.sin(sim.timeElapsed * 20.0 + bay.idx * 3.1) * 0.24));
          const fPulse = 0.75 + Math.sin(sim.timeElapsed * 16.0 + bay.idx * 2.3) * 0.28;
          bay.fireMesh.scale.set(fPulse, fPulse * (1.0 + colEase * 0.2), fPulse);
        }

        // 4 Engine nacelles droop & twist unevenly as outrigger struts buckle
        for (const nc of (ud.nacelles || [])) {
          const nt = Math.max(0, Math.min(1, (dp - 0.18 - nc.seed * 0.22) / 0.55));
          const ne = nt * nt;
          nc.group.position.set(
            nc.baseX + nc.side * ne * 1.4,
            nc.baseY - ne * (3.2 + nc.seed * 4.5),
            nc.baseZ + ne * (nc.seed - 0.4) * 2.6,
          );
          nc.group.rotation.set(ne * (0.4 + nc.seed * 0.5), ne * nc.side * 0.35, -nc.side * ne * (0.55 + nc.seed * 0.65));
        }

        // Command gondola tilts & separates slightly beneath the collapsing keel
        if (ud.gondolaGroup) {
          const gt = Math.max(0, Math.min(1, (dp - 0.25) / 0.65));
          ud.gondolaGroup.position.set(Math.sin(sim.timeElapsed * 3.1) * gt * 0.9, -10.8 - gt * gt * 3.4, -3.5);
          ud.gondolaGroup.rotation.set(gt * 0.26, gt * 0.14, gt * 0.32);
        }
      } else if (b.kind === 'zeppelin' && this.bossMesh.userData.bays) {
        // Pre-death battle damage: expose only scorched aft bays instead of making entire hull transparent!
        const ud = this.bossMesh.userData;
        const damaged = b.hp < b.maxHp * 0.55;
        const critDmg = b.hp < b.maxHp * 0.32;
        ud.skeletonGroup.visible = damaged;
        for (const bay of ud.bays) {
          const isScorched = (damaged && bay.idx >= 6) || (critDmg && bay.idx >= 4);
          bay.hullPart.visible = true;
          bay.hullPart.position.set(0, 0, bay.baseZ);
          bay.hullPart.rotation.set(0, 0, 0);
          bay.hullPart.scale.set(1, 1, 1);
          bay.skelPart.position.set(0, 0, bay.baseZ);
          bay.skelPart.rotation.set(0, 0, 0);
          bay.skelPart.scale.set(1, 1, 1);
          const wantTrans = isScorched;
          if (bay.skinMat.transparent !== wantTrans) {
            bay.skinMat.transparent = wantTrans;
            bay.skinMat.depthWrite = !wantTrans;
            bay.skinMat.side = wantTrans ? THREE.DoubleSide : THREE.FrontSide;
            bay.skinMat.needsUpdate = true;
          }
          bay.skinMat.opacity = isScorched ? (critDmg && bay.idx >= 6 ? 0.58 : 0.78) : 1.0;
          bay.girderMat.emissiveIntensity = isScorched ? 0.45 : 0.0;
          bay.fireMat.opacity = isScorched ? (0.20 + Math.sin(sim.timeElapsed * 14.0 + bay.idx) * 0.08) : 0.0;
          if (bay.tailFins) {
            bay.tailFins.rotation.set(0, 0, 0);
            bay.tailFins.position.y = 0;
          }
          for (const gd of bay.girders) {
            gd.mesh.position.x = gd.baseX;
            gd.mesh.position.y = gd.baseY;
            gd.mesh.rotation.copy(gd.baseRot);
          }
        }
        for (const nc of (ud.nacelles || [])) {
          nc.group.position.set(nc.baseX, nc.baseY, nc.baseZ);
          nc.group.rotation.set(0, 0, 0);
        }
        if (ud.gondolaGroup) {
          ud.gondolaGroup.position.set(0, -10.8, -3.5);
          ud.gondolaGroup.rotation.set(0, 0, 0);
        }
      }

      if (this.bossMesh.userData.mastBar) {
        this.bossMesh.userData.mastBar.rotation.y = sim.timeElapsed * 2.6;
      }
      if (this.bossMesh.userData.rotors) {
        const propSpd = b.dying ? 14.0 * Math.max(0.05, 1 - (b.destroyTimer || 0) / 3.0) : 14.0;
        for (const r of this.bossMesh.userData.rotors) {
          r.rotation.z = sim.timeElapsed * propSpd;
        }
      }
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
      this.setEntityHitFlash(this.bossMesh, !b.dying && b.hitFlash > 0, 0xffeedd, 0.7);
      this.applyWeakspotHighlight(this.bossMesh, b, b.dying ? -1 : weakspotTier, sim.timeElapsed);
    } else if (this.bossMesh) {
      this.scene.remove(this.bossMesh);
      this.disposeObject3D(this.bossMesh);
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

    // Player Missiles (Homing, Ant-Swarm mini-missiles, Davy giant nuclear rocket!)
    const activeMs = new Set();
    for (const ms of sim.missiles) {
      activeMs.add(ms.id);
      let m = this.missileMeshes.get(ms.id);
      if (!m) {
        m = createMissileModel(ms.kind === 'davy');
        if (ms.kind === 'davy') m.scale.setScalar(2.65);
        else if (ms.kind === 'ant') m.scale.setScalar(0.58);
        this.missileMeshes.set(ms.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(ms.pos, m.position);
      this._tmpVec2.set(ms.pos[0] - ms.fwd[0] * 5, ms.pos[1] - ms.fwd[1] * 5, -(ms.pos[2] - ms.fwd[2] * 5));
      m.lookAt(this._tmpVec2);
    }
    for (const [id, m] of this.missileMeshes.entries()) {
      if (!activeMs.has(id)) {
        this.scene.remove(m);
        this.missileMeshes.delete(id);
      }
    }

    // Bomber-Body falling bombs
    const activeBm = new Set();
    for (const bm of (sim.bombs || [])) {
      activeBm.add(bm.id);
      let m = this.bombMeshes.get(bm.id);
      if (!m) {
        m = new THREE.Mesh(this.bombGeo, this.bombMat);
        this.bombMeshes.set(bm.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(bm.pos, m.position);
      m.rotation.z = sim.timeElapsed * 4.0;
    }
    for (const [id, m] of this.bombMeshes.entries()) {
      if (!activeBm.has(id)) {
        this.scene.remove(m);
        this.bombMeshes.delete(id);
      }
    }

    // Slowly falling Minecraft-merged 3D XP Orbs
    const activeXp = new Set();
    for (const orb of (sim.xpOrbs || [])) {
      activeXp.add(orb.id);
      let m = this.xpOrbMeshes.get(orb.id);
      if (!m) {
        m = new THREE.Mesh(this.xpOrbGeo, this.xpMatSmall);
        this.xpOrbMeshes.set(orb.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(orb.pos, m.position);
      const val = orb.value || 10;
      m.material = val >= 60 ? this.xpMatBig : val >= 25 ? this.xpMatMed : this.xpMatSmall;
      const sc = Math.min(2.8, 0.72 + Math.log10(Math.max(10, val)) * 0.65);
      m.scale.setScalar(sc * (0.92 + Math.sin(sim.timeElapsed * 6.0 + orb.id) * 0.1));
      m.rotation.set(sim.timeElapsed * 2.2 + orb.id, sim.timeElapsed * 3.1, 0);
    }
    for (const [id, m] of this.xpOrbMeshes.entries()) {
      if (!activeXp.has(id)) {
        this.scene.remove(m);
        this.xpOrbMeshes.delete(id);
      }
    }

    // Warp-Booster black/violet 3D Wormhole Portals
    const activeWh = new Set();
    for (const wh of (sim.wormholes || [])) {
      activeWh.add(wh.id);
      let m = this.wormholeMeshes.get(wh.id);
      if (!m) {
        m = this.createWormholeMesh();
        this.wormholeMeshes.set(wh.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(wh.pos, m.position);
      this._tmpVec2.set(wh.pos[0] + wh.fwd[0] * 10, wh.pos[1] + wh.fwd[1] * 10, -(wh.pos[2] + wh.fwd[2] * 10));
      m.lookAt(this._tmpVec2);
      const u = Math.max(0, Math.min(1, wh.timer / Math.max(0.01, wh.maxTimer)));
      let sc;
      let spin;
      if (wh.charging) {
        // Charging portal opens smoothly from tiny rift -> massive swirling vortex!
        const open = 1.0 - u;
        sc = 0.15 + Math.pow(open, 0.65) * 1.48;
        spin = 6.0 + open * 16.0;
      } else if (wh.exiting) {
        // Exit portal snaps WIDE OPEN around the jet, then implodes gracefully behind it!
        const prog = 1.0 - u;
        const burst = prog < 0.16 ? 0.8 + (prog / 0.16) * 1.45 : Math.pow(Math.max(0, 1.0 - (prog - 0.16) / 0.84), 0.72) * 2.25;
        sc = Math.max(0.04, burst);
        spin = 24.0 * Math.max(0.35, u) + 6.0;
      } else {
        sc = Math.sin(u * Math.PI) * 1.65 + 0.12;
        spin = 12.0;
      }
      m.scale.setScalar(sc);
      if (m.userData.ring1) m.userData.ring1.rotation.z = sim.timeElapsed * spin;
      if (m.userData.ring2) {
        m.userData.ring2.rotation.z = -sim.timeElapsed * (spin * 0.72);
        m.userData.ring2.rotation.x = Math.sin(sim.timeElapsed * 5.0 + wh.id) * 0.25;
      }
      if (m.userData.ring3) {
        m.userData.ring3.rotation.z = sim.timeElapsed * (spin * 1.25);
        m.userData.ring3.rotation.y = Math.cos(sim.timeElapsed * 4.5 + wh.id) * 0.35;
      }
      if (m.userData.shardGroup) m.userData.shardGroup.rotation.z = -sim.timeElapsed * (spin * 1.1);
      if (m.userData.horizon) {
        m.userData.horizon.scale.setScalar(0.92 + Math.sin(sim.timeElapsed * 22.0) * 0.14);
      }
    }
    for (const [id, m] of this.wormholeMeshes.entries()) {
      if (!activeWh.has(id)) {
        this.scene.remove(m);
        this.disposeObject3D(m);
        this.wormholeMeshes.delete(id);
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
      this.disposeObject3D(m);
    }
    this.remotePlayerMeshes.clear();
    this._vsSmooth.clear();
    this._vsParticles = [];
    this._vsWaterPlumes = [];
    this._vsSeenExplosions.clear();
    this._vsLastSnapT = -1;
    this._vsSnapAge = 0;
  }

  clearDynamicEntities() {
    for (const map of [this.enemyMeshes, this.wormholeMeshes]) {
      for (const m of map.values()) {
        this.scene.remove(m);
        this.disposeObject3D(m);
      }
      map.clear();
    }
    for (const map of [
      this.projMeshes,
      this.missileMeshes,
      this.bombMeshes,
      this.xpOrbMeshes,
      this.samMeshes,
      this.flareMeshes,
    ]) {
      for (const m of map.values()) this.scene.remove(m);
      map.clear();
    }
    if (this.bossMesh) {
      this.scene.remove(this.bossMesh);
      this.disposeObject3D(this.bossMesh);
      this.bossMesh = null;
      this.bossId = null;
    }
    this._vsSmooth.clear();
    this._vsParticles = [];
    this._vsWaterPlumes = [];
    this._vsSeenExplosions.clear();
  }

  _addVsParticle(pos, vel, kind, life) {
    const cap = this.perfMode ? 140 : 480;
    if (this._vsParticles.length < cap) {
      this._vsParticles.push({
        id: Math.random(),
        pos: [pos[0], pos[1], pos[2]],
        vel: [vel[0], vel[1], vel[2]],
        kind,
        life,
        maxLife: life,
      });
    }
  }

  _smoothVec3(entry, key, target, rate, dt, snapDist = 30.0) {
    const cur = entry[key];
    if (!cur) {
      entry[key] = [target[0], target[1], target[2]];
      return entry[key];
    }
    const dx = target[0] - cur[0];
    const dy = target[1] - cur[1];
    const dz = target[2] - cur[2];
    if (dx * dx + dy * dy + dz * dz > snapDist * snapDist) {
      cur[0] = target[0];
      cur[1] = target[1];
      cur[2] = target[2];
      return cur;
    }
    const k = 1.0 - Math.exp(-rate * dt);
    cur[0] += dx * k;
    cur[1] += dy * k;
    cur[2] += dz * k;
    return cur;
  }

  _smoothBasis(entry, key, target, rate, dt) {
    const cur = entry[key];
    if (!cur) {
      entry[key] = [target[0], target[1], target[2]];
      return entry[key];
    }
    const k = 1.0 - Math.exp(-rate * dt);
    const nx = cur[0] + (target[0] - cur[0]) * k;
    const ny = cur[1] + (target[1] - cur[1]) * k;
    const nz = cur[2] + (target[2] - cur[2]) * k;
    const len = Math.hypot(nx, ny, nz) || 1.0;
    cur[0] = nx / len;
    cur[1] = ny / len;
    cur[2] = nz / len;
    return cur;
  }

  renderVS(state, myId, clouds, dt = 0.016) {
    if (!state) return;
    const frameDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    if (state.t !== this._vsLastSnapT) {
      this._vsLastSnapT = state.t;
      this._vsSnapAge = 0;
    } else {
      this._vsSnapAge = Math.min(0.12, this._vsSnapAge + frameDt);
    }

    const rawMe = state.players.find((p) => p.id === myId) || state.players[0];
    if (!rawMe) return;

    const activeSmooth = new Set();
    const smoothEntity = (key, rawPos, fwd, right, up, speed = 0, velVec = null, rate = 18.0) => {
      activeSmooth.add(key);
      let s = this._vsSmooth.get(key);
      if (!s) {
        s = {};
        this._vsSmooth.set(key, s);
      }
      const age = this._vsSnapAge;
      const goal = velVec
        ? [rawPos[0] + velVec[0] * age, rawPos[1] + velVec[1] * age, rawPos[2] + velVec[2] * age]
        : [rawPos[0] + fwd[0] * speed * age, rawPos[1] + fwd[1] * speed * age, rawPos[2] + fwd[2] * speed * age];
      const pos = this._smoothVec3(s, 'pos', goal, rate, frameDt);
      const sf = this._smoothBasis(s, 'fwd', fwd, rate, frameDt);
      const sr = this._smoothBasis(s, 'right', right, rate, frameDt);
      const su = this._smoothBasis(s, 'up', up, rate, frameDt);
      return { pos, fwd: sf, right: sr, up: su, entry: s };
    };

    // Smooth local player & chase camera
    const meS = smoothEntity(`p:${rawMe.id}`, rawMe.pos, rawMe.fwd, rawMe.right, rawMe.up, rawMe.alive ? rawMe.speed : 0, null, 22.0);
    const camGoal = rawMe.alive
      ? [rawMe.camPos[0] + rawMe.fwd[0] * rawMe.speed * this._vsSnapAge, rawMe.camPos[1] + rawMe.fwd[1] * rawMe.speed * this._vsSnapAge, rawMe.camPos[2] + rawMe.fwd[2] * rawMe.speed * this._vsSnapAge]
      : rawMe.camPos;
    const camPos = this._smoothVec3(meS.entry, 'camPos', camGoal, 20.0, frameDt);
    const camFwd = this._smoothBasis(meS.entry, 'camFwd', rawMe.camFwd, 20.0, frameDt);
    const camUp = this._smoothBasis(meS.entry, 'camUp', rawMe.camUp, 20.0, frameDt);
    const chaseDir = rawMe.chaseDir
      ? this._smoothBasis(meS.entry, 'chaseDir', rawMe.chaseDir, 24.0, frameDt)
      : rawMe.chaseDir;
    const me = {
      ...rawMe,
      pos: meS.pos,
      fwd: meS.fwd,
      right: meS.right,
      up: meS.up,
      camPos,
      camFwd,
      camUp,
      chaseDir,
    };

    // Orient camera to smoothed local player chase cam
    simToThreeVec3(me.camPos, this.camera.position);
    const tgtSim = [
      me.camPos[0] + me.camFwd[0] * 25.0,
      me.camPos[1] + me.camFwd[1] * 25.0,
      me.camPos[2] + me.camFwd[2] * 25.0,
    ];
    simToThreeVec3(tgtSim, this._camTarget);
    this.camera.up.set(me.camUp[0], me.camUp[1], -me.camUp[2]);
    this.camera.lookAt(this._camTarget);
    let targetFov = CAMERA.BASE_FOV_DEG + Math.max(-4, (me.speed - 48.0) * 0.24);
    const hasWarpVs = Boolean(me.loadout?.booster === 'warp_booster');
    if (hasWarpVs && (me.warpChargeTimer || 0) > 0) {
      const chargeProg = 1.0 - Math.max(0, Math.min(1, me.warpChargeTimer / (me.warpChargeMax || 0.5)));
      targetFov += chargeProg * 18.0;
    } else if (hasWarpVs && (me.boosterActiveFlash || 0) > 0) {
      targetFov += Math.min(1, me.boosterActiveFlash / 0.85) * 26.0;
    }
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const renderTime = state.t + this._vsSnapAge;
    const contrailRate = this.perfMode ? 0.14 : 0.45;
    const enemyContrailRate = this.perfMode ? 0.12 : 0.35;

    // Update sky (with Stratosphere fog transition!), ocean, islands around smoothed local player
    this.sky.update(this.camera.position, clouds, this.scene);
    this.ocean.update(renderTime, me.pos, this.camera.position);
    this.islands.update(me.pos);

    // Local player jet color & wingtip contrails / damage smoke (syncEntities handles mesh build & transform ONCE!)
    const localTeamCol = state.rules.teamMode === 'teams' ? (me.team === 'red' ? '#ef4444' : '#38bdf8') : (me.color || null);
    if (me.alive) {
      if (me.speed > 56 && Math.random() < contrailRate) {
        for (const side of [-2.2, 2.2]) {
          this._addVsParticle(
            [me.pos[0] + me.right[0] * side - me.fwd[0] * 1.1, me.pos[1] + me.right[1] * side - me.fwd[1] * 1.1, me.pos[2] + me.right[2] * side - me.fwd[2] * 1.1],
            [0, 0, 0],
            'contrail',
            0.55,
          );
        }
      }
      if (me.hp <= 2 && Math.random() < 0.4) {
        this._addVsParticle(me.pos, [(Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2], 'smoke', 0.9);
      }
    }

    // Remote players (modular jets + afterburners + muzzle flash + weakspots + contrails!)
    const myWsTier = me.weakspotTier ?? -1;
    const activeRemote = new Set();
    for (const rp of state.players) {
      if (rp.id === me.id || !rp.alive) continue;
      activeRemote.add(rp.id);
      const rs = smoothEntity(`p:${rp.id}`, rp.pos, rp.fwd, rp.right, rp.up, rp.speed, null, 15.0);
      const teamCol = state.rules.teamMode === 'teams' ? (rp.team === 'red' ? '#ef4444' : '#38bdf8') : (rp.color || null);
      const wantSig = getLoadoutSignature(rp.loadout || {}, teamCol);
      let m = this.remotePlayerMeshes.get(rp.id);
      if (!m || m.userData?.loadoutKey !== wantSig) {
        if (m) {
          this.scene.remove(m);
          this.disposeObject3D(m);
        }
        m = createModularJetModel(rp.loadout || {}, { teamColor: teamCol });
        this.remotePlayerMeshes.set(rp.id, m);
        this.scene.add(m);
      }
      simToThreeVec3(rs.pos, m.position);
      applySimBasis(m, rs.right, rs.up, rs.fwd);
      this.updateAfterburners(m, rp.speed, rp.speed > 65 || rp.boosting || (rp.timeFreezeTimer || 0) > 0, renderTime + rp.id);
      this.updateModularJetFX(m, rp, renderTime + rp.id);
      this.applyWeakspotHighlight(m, { kind: 'player', weakspot: rp.weakspot }, myWsTier, renderTime);
      if (m.userData.muzzleFlashes) {
        const showMf = (rp.muzzleFlashTimer || 0) > 0;
        for (const mf of m.userData.muzzleFlashes) {
          mf.visible = showMf;
          if (showMf) {
            const sc = 0.78 + Math.random() * 0.55;
            mf.scale.set(sc, sc, 0.8 + Math.random() * 0.7);
          }
        }
      }
      if (rp.speed > 54 && Math.random() < contrailRate) {
        for (const side of [-2.2, 2.2]) {
          this._addVsParticle(
            [rs.pos[0] + rs.right[0] * side - rs.fwd[0] * 1.1, rs.pos[1] + rs.right[1] * side - rs.fwd[1] * 1.1, rs.pos[2] + rs.right[2] * side - rs.fwd[2] * 1.1],
            [0, 0, 0],
            'contrail',
            0.55,
          );
        }
      }
      if (rp.hp <= 2 && Math.random() < 0.4) {
        this._addVsParticle(rs.pos, [(Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2], 'smoke', 0.9);
      }
    }
    for (const [id, m] of this.remotePlayerMeshes.entries()) {
      if (!activeRemote.has(id)) {
        this.scene.remove(m);
        this.disposeObject3D(m);
        this.remotePlayerMeshes.delete(id);
      }
    }

    // Smooth enemies, projectiles, missiles, SAMs & flares (extrapolated for silky 60-120fps motion!)
    const age = this._vsSnapAge;
    const smoothEnemies = (state.enemies || []).map((e) => {
      const es = smoothEntity(`e:${e.id}`, e.pos, e.fwd, e.right, e.up, e.speed || 0, null, 15.0);
      if ((e.kind === 'fighter' || e.kind === 'ace') && Math.random() < enemyContrailRate) {
        this._addVsParticle(
          [es.pos[0] - es.fwd[0] * 1.3, es.pos[1], es.pos[2] - es.fwd[2] * 1.3],
          [0, 0, 0],
          'contrail',
          0.48,
        );
      }
      return { ...e, pos: es.pos, fwd: es.fwd, right: es.right, up: es.up };
    });

    const smoothProjs = (state.projectiles || []).map((pr) => ({
      id: pr.id,
      owner: pr.owner === myId ? 'player' : 'enemy',
      style: pr.style,
      vel: pr.vel,
      pos: [pr.pos[0] + pr.vel[0] * age, pr.pos[1] + pr.vel[1] * age, pr.pos[2] + pr.vel[2] * age],
    }));

    const smoothMissiles = (state.missiles || []).map((ms) => {
      const spd = ms.kind === 'davy' ? 88.0 : ms.kind === 'ant' ? 112.0 : 126.0;
      const p = [ms.pos[0] + ms.fwd[0] * spd * age, ms.pos[1] + ms.fwd[1] * spd * age, ms.pos[2] + ms.fwd[2] * spd * age];
      this._addVsParticle([p[0] - ms.fwd[0] * 1.6, p[1] - ms.fwd[1] * 1.6, p[2] - ms.fwd[2] * 1.6], [(Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 1.8 + 0.6, (Math.random() - 0.5) * 1.8], 'smoke', 0.95);
      if (Math.random() < 0.7) {
        this._addVsParticle([p[0] - ms.fwd[0] * 1.2, p[1] - ms.fwd[1] * 1.2, p[2] - ms.fwd[2] * 1.2], [-ms.fwd[0] * 12, -ms.fwd[1] * 12, -ms.fwd[2] * 12], 'fire', 0.22);
      }
      return { ...ms, pos: p };
    });

    const smoothSams = (state.enemySams || []).map((s) => {
      const p = [s.pos[0] + s.fwd[0] * 64.0 * age, s.pos[1] + s.fwd[1] * 64.0 * age, s.pos[2] + s.fwd[2] * 64.0 * age];
      this._addVsParticle([p[0] - s.fwd[0] * 1.4, p[1] - s.fwd[1] * 1.4, p[2] - s.fwd[2] * 1.4], [(Math.random() - 0.5) * 1.5, 1.0, (Math.random() - 0.5) * 1.5], 'smoke', 0.85);
      return { ...s, pos: p };
    });

    const smoothFlares = (state.flares || []).map((f) => {
      if (Math.random() < 0.75) {
        this._addVsParticle(f.pos, [(Math.random() - 0.5) * 1.2, 1.2, (Math.random() - 0.5) * 1.2], 'smoke', 0.65);
      }
      return f;
    });

    for (const k of this._vsSmooth.keys()) {
      if (!activeSmooth.has(k)) this._vsSmooth.delete(k);
    }

    for (const ex of (state.explosions || [])) {
      if (!this._vsSeenExplosions.has(ex.id)) {
        this._vsSeenExplosions.add(ex.id);
        const isSamDirt = ex.style === 'sam_dirt';
        const isBomb = ex.style === 'bomb_blast';
        if (isSamDirt) {
          for (let i = 0; i < 30; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 2.5 + Math.random() * 17;
            this._addVsParticle(ex.pos, [Math.cos(ang) * spd, 18 + Math.random() * 24, Math.sin(ang) * spd], 'dirt', 1.1 + Math.random() * 1.1);
          }
          for (let i = 0; i < 26; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 11;
            this._addVsParticle(
              [ex.pos[0] + (Math.random() - 0.5) * 5, ex.pos[1] + 0.8 + Math.random() * 3.5, ex.pos[2] + (Math.random() - 0.5) * 5],
              [Math.cos(ang) * spd, 4.0 + Math.random() * 10.5, Math.sin(ang) * spd],
              'dust',
              3.2 + Math.random() * 2.6,
            );
          }
          for (let i = 0; i < 14; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 4 + Math.random() * 16;
            this._addVsParticle(ex.pos, [Math.cos(ang) * spd, 8 + Math.random() * 20, Math.sin(ang) * spd], i % 2 === 0 ? 'fire' : 'debris', 0.65 + Math.random() * 1.1);
          }
        } else {
          const cnt = Math.min(26, Math.floor(8 * (ex.radius || 2.4)));
          for (let i = 0; i < cnt; i++) {
            const ang = Math.random() * Math.PI * 2;
            const el = (Math.random() - 0.35) * Math.PI * 0.7;
            const spd = 8 + Math.random() * 22;
            const r = Math.random();
            const kind = isBomb
              ? (r < 0.38 ? 'fire' : r < 0.78 ? 'smoke' : 'debris')
              : (r < 0.45 ? 'fire' : r < 0.78 ? 'smoke' : 'debris');
            this._addVsParticle(
              ex.pos,
              [Math.cos(ang) * Math.cos(el) * spd, Math.sin(el) * spd + 4, Math.sin(ang) * Math.cos(el) * spd],
              kind,
              0.55 + Math.random() * 0.85,
            );
          }
        }
        if (ex.pos[1] < 6.0 && !isSamDirt) {
          const surf = getSurfaceType(ex.pos[0], ex.pos[2]);
          if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
            this._vsWaterPlumes.push({
              id: `wp:${ex.id}`,
              pos: [ex.pos[0], 0, ex.pos[2]],
              scale: isBomb ? 1.95 : ex.radius > 4 ? 1.15 : 0.75,
              timer: isBomb ? 3.0 : 2.0,
              maxTimer: isBomb ? 3.0 : 2.0,
            });
          }
        }
      }
    }
    if (this._vsSeenExplosions.size > 120) this._vsSeenExplosions.clear();

    for (const pt of this._vsParticles) {
      pt.life -= frameDt;
      if (pt.kind === 'splash' || pt.kind === 'debris' || pt.kind === 'dirt') {
        pt.vel[1] -= 25.0 * frameDt;
      } else if (pt.kind === 'dust') {
        const drag = Math.max(0, 1.0 - 1.65 * frameDt);
        pt.vel[0] *= drag;
        pt.vel[1] = pt.vel[1] * Math.max(0, 1.0 - 1.35 * frameDt) + 1.15 * frameDt;
        pt.vel[2] *= drag;
      } else if (pt.kind === 'smoke') {
        pt.vel[0] *= 0.96;
        pt.vel[1] += 2.2 * frameDt;
        pt.vel[2] *= 0.96;
      }
      pt.pos[0] += pt.vel[0] * frameDt;
      pt.pos[1] += pt.vel[1] * frameDt;
      pt.pos[2] += pt.vel[2] * frameDt;
      if (pt.pos[1] < 0.1) pt.life = 0;
    }
    this._vsParticles = this._vsParticles.filter((pt) => pt.life > 0);

    for (const wp of this._vsWaterPlumes) wp.timer -= frameDt;
    this._vsWaterPlumes = this._vsWaterPlumes.filter((wp) => wp.timer > 0);

    // Sync entities using smoothed positions & client-side FX
    this.syncEntities({
      timeElapsed: renderTime,
      photoMode: false,
      loadout: me.loadout || {},
      teamColor: localTeamCol,
      weakspotTier: myWsTier,
      plane: { ...me, invuln: 0 },
      enemies: smoothEnemies,
      boss: null,
      projectiles: smoothProjs,
      missiles: smoothMissiles,
      bombs: state.bombs || [],
      wormholes: state.wormholes || [],
      xpOrbs: [],
      enemySams: smoothSams,
      flares: smoothFlares,
    });

    this.fx.update({
      particles: this._vsParticles,
      explosions: state.explosions || [],
      mushroomClouds: [],
      waterPlumes: this._vsWaterPlumes,
    });
    this.playerMesh.visible = me.alive && !(me.invuln > 0 && Math.floor(renderTime * 12) % 2 === 0);

    this.renderer.render(this.scene, this.camera);

    const crx = me.camUp[1] * me.camFwd[2] - me.camUp[2] * me.camFwd[1];
    const cry = me.camUp[2] * me.camFwd[0] - me.camUp[0] * me.camFwd[2];
    const crz = me.camUp[0] * me.camFwd[1] - me.camUp[1] * me.camFwd[0];
    const crLen = Math.hypot(crx, cry, crz) || 1;
    me.camRight = [crx / crLen, cry / crLen, crz / crLen];
    this.lastVsLocal = me;
    return me;
  }

  render(sim) {
    this.clearRemotePlayers();
    this.syncCamera(sim);
    this.sky.update(this.camera.position, sim.clouds, this.scene);
    this.ocean.update(sim.timeElapsed, sim.plane.pos, this.camera.position);
    this.islands.update(sim.plane.pos);
    this.syncEntities(sim);
    this.fx.update(sim);
    this.renderer.render(this.scene, this.camera);
  }
}
