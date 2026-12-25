// Pure headless game simulation for HyperFlightWEB.
// Zero DOM / Three.js imports so it can run identically on a future user-hosted multiplayer server.

import { BOSSES, CAMERA, ENEMIES, PLAYER, TILE_SIZE, TRICKS, WORLD } from '../core/constants.js';
import {
  clamp,
  distPointToSegment,
  orthonormalize,
  rotateAxis,
  vAdd,
  vCross,
  vDot,
  vLen,
  vLerp,
  vMul,
  vNorm,
  vSub,
} from '../core/math3d.js';
import { getIslandGroundHeight, getSurfaceType, getTileIsland } from '../core/terrain.js';
import { SimEventBus } from './audioEvents.js';
import {
  createBattleshipBoss,
  createEnemy,
  createEnemySAM,
  createExplosion,
  createFlare,
  createHomingMissile,
  createMushroomCloud,
  createParticle,
  createPlane,
  createProjectile,
  createWaterPlume,
  createZeppelinBoss,
  resetEntityIds,
} from './entities.js';

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

export class GameSimulation {
  constructor({ highScore = 0 } = {}) {
    this.highScore = highScore;
    this.events = new SimEventBus();
    this.aspect = 16 / 9;
    this.baseFovX = 1.0;
    this.fovX = 1.0;
    this.fovY = 0.48;
    this.updateViewport(1280, 720);
    this.reset();
  }

  updateViewport(width, height) {
    const w = Math.max(320, width);
    const h = Math.max(200, height);
    this.aspect = w / h;
    // Match original aspect-corrected projection feel for reticle aiming & FOV scaling
    this.baseFovX = 0.56 * 120.0;
    this.fovX = this.baseFovX;
    this.fovY = this.fovX * 0.48;
    this.refW = 120.0;
    this.refH = 120.0 * (1.0 / this.aspect);
  }

  reset() {
    resetEntityIds();
    this.plane = createPlane(1);

    this.camPos = [0.0, 34.0, -8.5];
    this.camRight = [1.0, 0.0, 0.0];
    this.camUp = [0.0, 1.0, 0.0];
    this.camFwd = [0.0, 0.0, 1.0];

    this.enemies = [];
    this.boss = null;
    this.zepLevel = 1;
    this.shipLevel = 1;
    this.nextBossType = 'zeppelin';
    this.nextBossWave = BOSSES.FIRST_WAVE;

    this.projectiles = [];
    this.missiles = [];
    this.enemySams = [];
    this.flares = [];
    this.explosions = [];
    this.mushroomClouds = [];
    this.waterPlumes = [];
    this.particles = [];
    this.clouds = [];
    for (let i = 0; i < WORLD.CLOUD_COUNT; i++) {
      this.clouds.push({
        id: i + 1,
        pos: [
          randRange(-160, 160),
          randRange(WORLD.CLOUD_MIN_Y, WORLD.CLOUD_MAX_Y),
          randRange(-160, 160),
        ],
        scale: randRange(0.75, 1.45),
        seed: Math.floor(Math.random() * 10000),
      });
    }

    // Edge-trigger memory for buttons
    this.prevToggleLock = false;
    this.prevMissileBtn = false;
    this.prevFlareBtn = false;
    this.prevPhotoBtn = false;
    this.prevHudBtn = false;

    this.lastTapTime = { up: -10.0, down: -10.0, left: -10.0, right: -10.0 };

    // Photo mode state
    this.photoMode = false;
    this.photoHideHud = false;
    this.photoYaw = 0.0;
    this.photoPitch = CAMERA.PHOTO_DEFAULT_PITCH;
    this.photoDist = 9.5;
    this.photoBaseFwd = [0.0, 0.0, 1.0];
    this.photoBaseRight = [1.0, 0.0, 0.0];
    this.photoBaseUp = [0.0, 1.0, 0.0];

    this.timeElapsed = 0.0;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0.0;
    this.wave = 1;
    this.kills = 0;
    this.spawnTimer = 0.5;
    this.gameOver = false;
    this.flashMsg = '';
    this.flashTimer = 0.0;
    this.hitShake = 0.0;
    this.events.drain();

    for (let i = 0; i < 6; i++) {
      this.spawnEnemy();
    }
  }

  showMsg(msg, duration = 1.5) {
    this.flashMsg = msg;
    this.flashTimer = duration;
  }

  getTargetById(id) {
    if (id === null || id === undefined) return null;
    if (this.boss && this.boss.alive && this.boss.id === id) return this.boss;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.alive && e.id === id) return e;
    }
    return null;
  }

  addScore(pts) {
    const gained = pts * this.combo;
    this.score += gained;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.events.emit('new_highscore', { highScore: this.highScore });
    }
    this.combo = Math.min(5, this.combo + 1);
    this.comboTimer = 4.5;
    this.kills += 1;
    const newWave = 1 + Math.floor(this.kills / ENEMIES.KILLS_PER_WAVE);
    if (newWave > this.wave) {
      this.wave = newWave;
      if (this.wave >= this.nextBossWave && this.boss === null) {
        this.spawnBoss();
      } else {
        this.showMsg(`WELLE ${this.wave}!`, 2.0);
        this.events.emit('wave_up', { wave: this.wave });
      }
    }
    return gained;
  }

  // -----------------------------------------------------
  // Effects / particles
  // -----------------------------------------------------
  addParticle(pos, vel, kind, life) {
    if (this.particles.length < WORLD.MAX_PARTICLES) {
      this.particles.push(createParticle(pos, vel, kind, life));
    }
  }

  spawnWaterSplash(pos, big = false, huge = false) {
    const [bx, , bz] = pos;
    this.addParticle(
      [bx, 0.3, bz],
      [0.0, 0.0, 0.0],
      'ring',
      huge ? 0.85 : big ? 0.55 : 0.35,
    );
    const count = huge ? 28 : big ? 18 : 6;
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(2.0, huge ? 18.0 : big ? 14.0 : 6.0);
      const vy = randRange(huge ? 18.0 : big ? 14.0 : 7.0, huge ? 38.0 : big ? 30.0 : 16.0);
      this.addParticle(
        [bx + randRange(-2.0, 2.0), 0.4, bz + randRange(-2.0, 2.0)],
        [Math.cos(ang) * spdH, vy, Math.sin(ang) * spdH],
        'splash',
        randRange(0.6, huge ? 1.35 : big ? 1.1 : 0.65),
      );
    }
    this.events.emit('water_splash', { pos, big, huge });
  }

  spawnLandImpact(pos, big = false) {
    const [bx, , bz] = pos;
    const count = big ? 16 : 5;
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(3.0, big ? 15.0 : 7.0);
      const vy = randRange(big ? 10.0 : 5.0, big ? 24.0 : 12.0);
      const kind = Math.random() < 0.45 ? 'fire' : 'dirt';
      this.addParticle([bx, 0.6, bz], [Math.cos(ang) * spdH, vy, Math.sin(ang) * spdH], kind, randRange(0.45, 0.95));
    }
    this.events.emit('land_impact', { pos, big });
  }

  spawnExplosionFx(pos, scale = 1.0, duration = 0.65) {
    this.explosions.push(createExplosion(pos, 2.4 * scale, duration));
    const count = Math.min(40, Math.floor(13 * scale));
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const el = randRange(-0.7, 1.2);
      const spd = randRange(8.0, 28.0 * Math.min(2.2, scale));
      const vx = Math.cos(ang) * Math.cos(el) * spd;
      const vy = Math.sin(el) * spd + 5.0;
      const vz = Math.sin(ang) * Math.cos(el) * spd;
      const r = Math.random();
      const kind = r < 0.45 ? 'fire' : r < 0.78 ? 'smoke' : 'debris';
      this.addParticle(pos, [vx, vy, vz], kind, randRange(0.55, 1.45));
    }
    if (scale >= 1.2 && this.plane?.pos) {
      const dx = pos[0] - this.plane.pos[0];
      const dy = pos[1] - this.plane.pos[1];
      const dz = pos[2] - this.plane.pos[2];
      const dist = Math.hypot(dx, dy, dz);
      const shake = Math.max(0, Math.min(0.85, (1 - dist / 145) * scale * 0.28));
      if (shake > 0.04) this.hitShake = Math.max(this.hitShake, shake);
    }
    this.events.emit('explosion', { pos, scale });
  }

  spawnShipDestructionFx(ship) {
    this.spawnWaterSplash(ship.pos, false, true);
    this.waterPlumes.push(createWaterPlume(ship.pos, 1.55, 3.0));
    for (let i = 0; i < 20; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(1.5, 11.0);
      this.addParticle(
        [ship.pos[0] + randRange(-3.5, 3.5), randRange(1.0, 6.0), ship.pos[2] + randRange(-3.5, 3.5)],
        [Math.cos(ang) * spdH, randRange(24.0, 44.0), Math.sin(ang) * spdH],
        'splash',
        randRange(0.95, 1.75),
      );
    }
    for (const u of [-8.0, 0.0, 8.0]) {
      const epos = vAdd(ship.pos, vMul(ship.fwd, u));
      this.spawnExplosionFx([epos[0], epos[1] + randRange(1.5, 4.5), epos[2]], 2.4, 1.05);
    }
    for (let i = 0; i < 18; i++) {
      this.addParticle(
        [ship.pos[0] + randRange(-4, 4), 3.0, ship.pos[2] + randRange(-4, 4)],
        [randRange(-3, 3), randRange(10, 22), randRange(-3, 3)],
        'smoke',
        randRange(1.2, 2.1),
      );
    }
  }

  // -----------------------------------------------------
  // Tricks
  // -----------------------------------------------------
  startTrick(kind) {
    const p = this.plane;
    p.trick = kind;
    p.trickTimer = 0.0;
    p.trickBaseFwd = [...p.fwd];
    p.trickBaseRight = [...p.right];
    p.trickBaseUp = [...p.up];
    p.retX = 0.0;
    p.retY = 0.0;

    if (kind === 'roll_left' || kind === 'roll_right') {
      p.trickDuration = TRICKS.ROLL_DURATION;
      p.trickCd = TRICKS.ROLL_CD;
      p.dodgeInvuln = TRICKS.ROLL_DODGE_INVULN;
      this.showMsg('AUSWEICHROLLE! (UNTREFFBAR)', 0.9);
    } else if (kind === 'cobra') {
      p.trickDuration = TRICKS.COBRA_DURATION;
      p.trickCd = TRICKS.COBRA_CD;
      p.driftVec = [...p.fwd];
      p.cobraAngle = 0.0;
      p.cobraRoll = 0.0;
      p.cobraRecovering = false;
      p.sinkVel = 0.0;
      p.dodgeInvuln = TRICKS.COBRA_DODGE_INVULN;
      this.showMsg('KVOCHUR’S BELL! (S HALTEN = DAUERDRIFT)', 1.3);
    } else if (kind === 'turn180') {
      p.trickDuration = TRICKS.TURN180_DURATION;
      p.trickCd = TRICKS.TURN180_CD;
      p.dodgeInvuln = TRICKS.TURN180_DODGE_INVULN;
      this.showMsg('180°-SCHNELLWENDE!', 0.9);
    }
    this.events.emit('trick', { kind });
  }

  // -----------------------------------------------------
  // Spawning
  // -----------------------------------------------------
  spawnBoss() {
    const p = this.plane;
    let horizFwd = vNorm([p.fwd[0], 0.0, p.fwd[2]]);
    if (vLen(horizFwd) < 0.1) horizFwd = [0.0, 0.0, 1.0];

    if (this.nextBossType === 'zeppelin') {
      const bPos = [
        p.pos[0] + horizFwd[0] * 145.0,
        BOSSES.ZEPPELIN.alt,
        p.pos[2] + horizFwd[2] * 145.0,
      ];
      this.boss = createZeppelinBoss(bPos, this.zepLevel);
      this.boss.fwd = vMul(horizFwd, -1.0);
      this.boss.right = vNorm(vCross([0.0, 1.0, 0.0], this.boss.fwd));
      this.zepLevel += 1;
      this.nextBossType = 'battleship';
    } else {
      let bestPos = [p.pos[0] + horizFwd[0] * 140.0, 0.0, p.pos[2] + horizFwd[2] * 140.0];
      const offsets = [0.0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3];
      for (const angOff of offsets) {
        const d = rotateAxis(horizFwd, [0.0, 1.0, 0.0], angOff);
        const cx = p.pos[0] + d[0] * 135.0;
        const cz = p.pos[2] + d[2] * 135.0;
        if (
          getSurfaceType(cx, cz) === 'water' &&
          getSurfaceType(cx + 28, cz) === 'water' &&
          getSurfaceType(cx - 28, cz) === 'water'
        ) {
          bestPos = [cx, 0.0, cz];
          break;
        }
      }
      this.boss = createBattleshipBoss(bestPos, this.shipLevel);
      this.boss.fwd = vNorm(vCross([0.0, 1.0, 0.0], horizFwd));
      this.boss.right = vNorm(vCross([0.0, 1.0, 0.0], this.boss.fwd));
      this.shipLevel += 1;
      this.nextBossType = 'zeppelin';
    }

    this.nextBossWave = this.wave + 1;
    this.showMsg(`ACHTUNG: ${this.boss.name}!`, 3.0);
    this.events.emit('boss_spawn', { boss: this.boss.kind, level: this.boss.level, name: this.boss.name });
  }

  spawnEnemy() {
    const p = this.plane;
    const angle = randRange(-1.35, 1.35);
    const dist = randRange(95.0, 175.0);
    let horizFwd = vNorm([p.fwd[0], 0.0, p.fwd[2]]);
    if (vLen(horizFwd) < 0.1) horizFwd = [0.0, 0.0, 1.0];

    const spawnDir = rotateAxis(horizFwd, [0.0, 1.0, 0.0], angle);
    const ex = p.pos[0] + spawnDir[0] * dist;
    const ez = p.pos[2] + spawnDir[2] * dist;

    const surf = getSurfaceType(ex, ez);
    const roll = Math.random();

    if ((surf === 'forest' || surf === 'peak' || surf === 'beach') && roll < 0.65) {
      if (Math.random() < 0.62) {
        this.enemies.push(createEnemy('sam', [ex, 1.2, ez]));
      } else {
        this.enemies.push(createEnemy('bunker', [ex, 1.2, ez]));
      }
      return;
    }

    if (roll < 0.25) {
      const pix = Math.floor(p.pos[0] / TILE_SIZE);
      const piz = Math.floor(p.pos[2] / TILE_SIZE);
      for (let i = 0; i < 4; i++) {
        const ox = Math.floor(Math.random() * 3) - 1;
        const oz = Math.floor(Math.random() * 3) - 1;
        const isl = getTileIsland(pix + ox, piz + oz);
        if (isl) {
          const tx = isl.cx + randRange(-isl.rad * 0.45, isl.rad * 0.45);
          const tz = isl.cz + randRange(-isl.rad * 0.45, isl.rad * 0.45);
          const dp = Math.hypot(tx - p.pos[0], tz - p.pos[2]);
          const ts = getSurfaceType(tx, tz);
          if (dp > 80.0 && dp < 190.0 && (ts === 'forest' || ts === 'peak' || ts === 'beach')) {
            this.enemies.push(createEnemy('sam', [tx, 1.2, tz]));
            return;
          }
        }
      }
    }

    if (surf === 'water' && roll < 0.42) {
      this.enemies.push(createEnemy('boat', [ex, 0.0, ez]));
    } else if (roll < 0.78) {
      this.enemies.push(createEnemy('fighter', [ex, randRange(16.0, 56.0), ez]));
    } else {
      this.enemies.push(createEnemy('ace', [ex, randRange(20.0, 62.0), ez]));
    }
  }

  getAimDir() {
    const p = this.plane;
    const dxScr = p.retX * (this.refW * PLAYER.RETICLE_SPAN_X);
    const dyScr = p.retY * (this.refW * 0.48 * PLAYER.RETICLE_SPAN_Y);
    return vNorm(
      vAdd(
        this.camFwd,
        vAdd(
          vMul(this.camRight, dxScr / this.fovX),
          vMul(this.camUp, dyScr / this.fovY),
        ),
      ),
    );
  }

  // -----------------------------------------------------
  // Photo Mode
  // -----------------------------------------------------
  enterPhotoMode() {
    const p = this.plane;
    this.photoMode = true;
    this.photoHideHud = false;
    this.photoBaseFwd = [...this.camFwd];
    this.photoBaseRight = [...this.camRight];
    this.photoBaseUp = [...this.camUp];
    this.photoYaw = 0.0;
    this.photoPitch = CAMERA.PHOTO_DEFAULT_PITCH;
    this.photoDist = Math.max(5.0, vLen(vSub(this.camPos, p.pos)));
    this.events.emit('photo_mode', { active: true });
  }

  exitPhotoMode() {
    const p = this.plane;
    this.photoMode = false;
    this.photoHideHud = false;
    this.fovX = this.baseFovX * (1.0 - (p.speed - 48.0) * 0.0022);
    this.fovY = this.fovX * 0.48;
    this.camFwd = [...p.fwd];
    this.camUp = [...p.up];
    this.camRight = [...p.right];
    const camDist = CAMERA.BASE_DIST + Math.max(0.0, p.speed - 48.0) * 0.042;
    const desiredCam = vAdd(vSub(p.pos, vMul(this.camFwd, camDist)), vMul(this.camUp, CAMERA.HEIGHT_OFFSET));
    if (desiredCam[1] < CAMERA.MIN_Y) desiredCam[1] = CAMERA.MIN_Y;
    this.camPos = desiredCam;
    this.events.emit('photo_mode', { active: false });
  }

  updatePhotoMode(dt, inp) {
    const p = this.plane;
    if (inp.hideHud && !this.prevHudBtn) {
      this.photoHideHud = !this.photoHideHud;
    }
    this.prevHudBtn = Boolean(inp.hideHud);

    if (inp.left) this.photoYaw -= 1.9 * dt;
    if (inp.right) this.photoYaw += 1.9 * dt;
    if (inp.up) this.photoPitch = Math.min(1.38, this.photoPitch + 1.5 * dt);
    if (inp.down) this.photoPitch = Math.max(-1.38, this.photoPitch - 1.5 * dt);

    // Also allow drag/pointer deltas in mouse/touch photo mode
    if (inp.photoDragX) this.photoYaw += inp.photoDragX * 0.007;
    if (inp.photoDragY) this.photoPitch = clamp(this.photoPitch + inp.photoDragY * 0.006, -1.38, 1.38);
    if (inp.photoZoomDelta) {
      this.photoDist = clamp(this.photoDist + inp.photoZoomDelta * 0.025, CAMERA.PHOTO_MIN_DIST, CAMERA.PHOTO_MAX_DIST);
    }

    if (inp.rollR) this.photoDist = Math.max(CAMERA.PHOTO_MIN_DIST, this.photoDist - 12.0 * dt);
    if (inp.rollL) this.photoDist = Math.min(CAMERA.PHOTO_MAX_DIST, this.photoDist + 12.0 * dt);

    this.fovX = this.baseFovX;
    this.fovY = this.fovX * 0.48;

    const backDir = vMul(this.photoBaseFwd, -1.0);
    const horizDir = rotateAxis(backDir, this.photoBaseUp, this.photoYaw);
    const orbitRight = vNorm(vCross(this.photoBaseUp, vMul(horizDir, -1.0)));
    const orbitDir = rotateAxis(horizDir, orbitRight, this.photoPitch);

    const desiredCam = vAdd(p.pos, vMul(orbitDir, this.photoDist));
    if (desiredCam[1] < CAMERA.MIN_Y) desiredCam[1] = CAMERA.MIN_Y;
    this.camPos = desiredCam;
    this.camFwd = vNorm(vSub(p.pos, this.camPos));
    this.camRight = vNorm(vCross(this.photoBaseUp, this.camFwd));
    this.camUp = vCross(this.camFwd, this.camRight);
  }

  // -----------------------------------------------------
  // Controls + Simulation Step
  // -----------------------------------------------------
  handleControls(inp, dt) {
    if (inp.photo && !this.prevPhotoBtn) {
      if (!this.photoMode) this.enterPhotoMode();
      else this.exitPhotoMode();
    }
    this.prevPhotoBtn = Boolean(inp.photo);

    if (this.photoMode) {
      this.updatePhotoMode(dt, inp);
      return;
    }

    const p = this.plane;
    const now = this.timeElapsed;

    // Explicit trick trigger (used by Touch UI buttons)
    if (inp.triggerTrick && p.trick === null && p.trickCd <= 0.0) {
      this.startTrick(inp.triggerTrick);
    }

    // Double-tap detection for tricks (WASD / Arrow keys)
    if (p.trick === null && p.trickCd <= 0.0 && inp.taps && inp.taps.length > 0) {
      for (const d of inp.taps) {
        if (d !== 'left' && d !== 'right' && d !== 'up' && d !== 'down') continue;
        if (now - this.lastTapTime[d] <= PLAYER.DOUBLE_TAP_WINDOW) {
          this.lastTapTime[d] = -10.0;
          if (d === 'left') this.startTrick('roll_left');
          else if (d === 'right') this.startTrick('roll_right');
          else if (d === 'down') this.startTrick('cobra');
          else if (d === 'up') this.startTrick('turn180');
          break;
        } else {
          this.lastTapTime[d] = now;
        }
      }
    }

    const prevStyle = p.controlStyle;
    p.controlStyle = inp.flightControlStyle === 'chase' ? 'chase' : 'classic';

    if (p.controlStyle === 'chase' && prevStyle !== 'chase') {
      // Seed persistent 3D target circle smoothly ahead of current nose when switching into chase mode
      p.chaseYaw = Math.atan2(p.fwd[0], p.fwd[2]);
      p.chasePitch = Math.asin(clamp(p.fwd[1], -0.92, 0.92));
      const cp = Math.cos(p.chasePitch);
      p.chaseDir = [Math.sin(p.chaseYaw) * cp, Math.sin(p.chasePitch), Math.cos(p.chaseYaw) * cp];
    }

    if (p.trick === null) {
      if (p.controlStyle === 'chase') {
        const mode = inp.inputMode || (inp.useDirectAim ? 'mouse' : 'keyboard');
        if (mode === 'mouse') {
          // Mouse mode: cursor stays where you put it on screen, directly steering the red target circle
          const aimBlend = 1.0 - Math.exp(-22.0 * dt);
          p.chaseX += (clamp(inp.aimX, -0.95, 0.95) - p.chaseX) * aimBlend;
          p.chaseY += (clamp(inp.aimY, -0.88, 0.88) - p.chaseY) * aimBlend;
          const dxScr = p.chaseX * (this.refW * PLAYER.RETICLE_SPAN_X);
          const dyScr = p.chaseY * (this.refW * 0.48 * PLAYER.RETICLE_SPAN_Y);
          p.chaseDir = vNorm(
            vAdd(
              this.camFwd,
              vAdd(vMul(this.camRight, dxScr / this.fovX), vMul(this.camUp, dyScr / this.fovY)),
            ),
          );
          p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
          p.chasePitch = Math.asin(clamp(p.chaseDir[1], -0.92, 0.92));
        } else {
          // Controller / Touch / Keyboard: TRUE TANK-TURRET / WAR THUNDER AIM!
          // Joystick/keys rotate persistent 3D (chaseYaw, chasePitch).
          // Releasing the stick leaves the red circle LOCKED at that exact 3D direction in the sky!
          const inX = inp.useDirectAim
            ? (Math.abs(inp.aimX) > 0.04 ? clamp(inp.aimX, -1.0, 1.0) : 0.0)
            : ((inp.right ? 1.0 : 0.0) - (inp.left ? 1.0 : 0.0));
          const rawY = inp.useDirectAim
            ? (Math.abs(inp.aimY) > 0.04 ? clamp(inp.aimY, -1.0, 1.0) : 0.0)
            : ((inp.up ? 1.0 : 0.0) - (inp.down ? 1.0 : 0.0));
          const inY = (!inp.useDirectAim && inp.kbInvertY) ? -rawY : rawY;

          const yawSpd = 2.05 * (inp.reticleSpeedScale || 1.0);
          const pitchSpd = 1.65 * (inp.reticleSpeedScale || 1.0);
          p.chaseYaw = (p.chaseYaw || 0) + inX * yawSpd * dt;
          p.chasePitch = clamp((p.chasePitch || 0) + inY * pitchSpd * dt, -1.18, 1.18);
          const cp = Math.cos(p.chasePitch);
          p.chaseDir = vNorm([
            Math.sin(p.chaseYaw) * cp,
            Math.sin(p.chasePitch),
            Math.cos(p.chaseYaw) * cp,
          ]);
        }
        p.retX = p.chaseX;
        p.retY = p.chaseY;
      } else if (inp.useDirectAim) {
        // Classic Mouse / Touch / Gamepad: direct reticle target with gentle smoothing
        const aimBlend = 1.0 - Math.exp(-16.0 * dt);
        p.retX += (clamp(inp.aimX, -1.0, 1.0) - p.retX) * aimBlend;
        p.retY += (clamp(inp.aimY, -1.0, 1.0) - p.retY) * aimBlend;
        p.chaseX = p.retX;
        p.chaseY = p.retY;
      } else {
        // Pure keyboard mode (exact original spring-back behavior + configurable sensitivity)
        const inX = (inp.right ? 1.0 : 0.0) - (inp.left ? 1.0 : 0.0);
        const rawY = (inp.up ? 1.0 : 0.0) - (inp.down ? 1.0 : 0.0);
        const inY = inp.kbInvertY ? -rawY : rawY;
        const retSpd = PLAYER.RETICLE_SPEED * (inp.reticleSpeedScale || 1.0);

        if (inX !== 0.0) {
          p.retX = clamp(p.retX + inX * retSpd * dt, -1.0, 1.0);
        } else {
          p.retX *= Math.exp(-PLAYER.RETICLE_RETURN_RATE * dt);
          if (Math.abs(p.retX) < 0.01) p.retX = 0.0;
        }

        if (inY !== 0.0) {
          p.retY = clamp(p.retY + inY * retSpd * dt, -1.0, 1.0);
        } else {
          p.retY *= Math.exp(-PLAYER.RETICLE_RETURN_RATE * dt);
          if (Math.abs(p.retY) < 0.01) p.retY = 0.0;
        }
        p.chaseX = p.retX;
        p.chaseY = p.retY;
      }

      if (inp.rollL) {
        const ang = 2.8 * dt;
        p.up = rotateAxis(p.up, p.fwd, ang);
        p.right = rotateAxis(p.right, p.fwd, ang);
      }
      if (inp.rollR) {
        const ang = -2.8 * dt;
        p.up = rotateAxis(p.up, p.fwd, ang);
        p.right = rotateAxis(p.right, p.fwd, ang);
      }
      if (inp.level) {
        const horiz = vNorm([p.fwd[0], 0.0, p.fwd[2]]);
        p.fwd = horiz;
        p.right = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
        p.up = vCross(p.fwd, p.right);
        p.retX = 0.0;
        p.retY = 0.0;
        p.chaseX = 0.0;
        p.chaseY = 0.0;
        p.chaseYaw = Math.atan2(horiz[0], horiz[2]);
        p.chasePitch = 0.0;
        p.chaseDir = [...horiz];
        this.showMsg('STABILISIERT', 0.8);
      }
    }

    p.boosting = Boolean(inp.boost && !inp.brake);
    p.braking = Boolean(inp.brake && !inp.boost);
    p.firing = Boolean(inp.shoot);

    // Throttle outside active Cobra drift
    if (p.trick !== 'cobra') {
      let targetSpd = PLAYER.SPEED_CRUISE;
      if (p.boosting) targetSpd = PLAYER.SPEED_BOOST;
      else if (p.braking) targetSpd = PLAYER.SPEED_BRAKE;
      p.speed += (targetSpd - p.speed) * Math.min(1.0, 5.0 * dt);
    }

    this.fovX = this.baseFovX * (1.0 - (p.speed - 48.0) * 0.0022);
    this.fovY = this.fovX * 0.48;

    // Twin Autocannon Bullets with Muzzle Flash & subtle sparse gunsmoke wisps
    if (inp.shoot && p.shootCd <= 0.0) {
      // In 'chase' mode, fire straight from the aircraft's nose (real green crosshair!)
      const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir();
      const aimTarget = vAdd(p.pos, vMul(aimDir, 95.0));
      const bulletSpeed = p.speed + 205.0;

      for (const side of [-1.45, 1.45]) {
        const muzzle = vAdd(vAdd(p.pos, vMul(p.right, side)), vMul(p.fwd, 1.85));
        const rawDir = vNorm(vSub(aimTarget, muzzle));
        const spread = vAdd(
          rawDir,
          vAdd(vMul(p.right, randRange(-0.011, 0.011)), vMul(p.up, randRange(-0.011, 0.011))),
        );
        const vel = vMul(vNorm(spread), bulletSpeed);
        this.projectiles.push(createProjectile('player', muzzle, vel, 2.1, 'player_bullet'));
        if (Math.random() < 0.42) {
          this.addParticle(muzzle, vAdd(vMul(p.fwd, p.speed * 0.55 + 4.0), [randRange(-1, 1), randRange(-0.5, 0.8), randRange(-1, 1)]), 'gunsmoke', 0.14);
        }
      }
      p.muzzleFlashTimer = 0.075;
      p.muzzleSide = p.muzzleSide ? 0 : 1;
      p.shootCd = Math.max(0.085, PLAYER.SHOOT_CD * 0.85);
      this.events.emit('bullet', { pos: p.pos });
    }

    // Manual Lock-On Toggle (T)
    if (inp.toggleLock && !this.prevToggleLock) {
      p.lockEnabled = !p.lockEnabled;
      p.lockedTargetId = null;
      p.lockTimer = 0.0;
      this.showMsg(p.lockEnabled ? 'ZIELERFASSUNG AN!' : 'ZIELERFASSUNG AUS', 1.1);
      this.events.emit('lock_toggle', { enabled: p.lockEnabled });
    }
    this.prevToggleLock = Boolean(inp.toggleLock);

    // Homing Missile (B)
    if (inp.missile && !this.prevMissileBtn) {
      if (p.missiles > 0 && p.missileCd <= 0.0) {
        p.missiles -= 1;
        p.missileCd = PLAYER.MISSILE_CD;
        const aimDir = p.trick !== null ? p.fwd : this.getAimDir();
        const launchPos = vSub(p.pos, vMul(p.up, 0.7));
        const tgt = p.lockEnabled ? this.getTargetById(p.lockedTargetId) : null;
        if (tgt && p.lockTimer >= PLAYER.LOCK_TIME) {
          this.missiles.push(createHomingMissile(launchPos, aimDir, tgt.id));
          this.showMsg('RAKETE ABGEFEUERT! (ZIEL ERFASST)', 1.0);
          this.events.emit('missile_launch', { locked: true });
        } else {
          this.missiles.push(createHomingMissile(launchPos, aimDir, null));
          this.showMsg('UNGELENKTE RAKETE ABGEFEUERT!', 1.0);
          this.events.emit('missile_launch', { locked: false });
        }
      } else if (p.missiles === 0) {
        this.showMsg('KEINE RAKETEN! LÄDT NACH...', 0.9);
      }
    }
    this.prevMissileBtn = Boolean(inp.missile);

    // Flares (G)
    if (inp.flare && !this.prevFlareBtn) {
      if (p.flareCd <= 0.0) {
        p.flareCd = PLAYER.FLARE_CD;
        this.deployFlares();
      }
    }
    this.prevFlareBtn = Boolean(inp.flare);
  }

  deployFlares() {
    const p = this.plane;
    for (const side of [-1.0, 1.0]) {
      for (let i = 0; i < 3; i++) {
        const vel = vAdd(
          vMul(p.fwd, p.speed * 0.35),
          vAdd(
            vMul(p.right, side * randRange(10.0, 22.0)),
            vMul(p.up, randRange(-14.0, -4.0)),
          ),
        );
        this.flares.push(createFlare(vSub(p.pos, vMul(p.up, 0.8)), vel));
      }
    }

    let diverted = 0;
    const latestFlarePos = this.flares[this.flares.length - 1].pos;
    for (const sam of this.enemySams) {
      if (sam.alive && !sam.distracted) {
        if (vLen(vSub(sam.pos, p.pos)) < PLAYER.FLARE_DEFLECT_RADIUS) {
          sam.distracted = true;
          sam.flarePos = [...latestFlarePos];
          sam.distractTimer = randRange(0.55, 0.95);
          diverted += 1;
        }
      }
    }
    if (diverted > 0) {
      this.showMsg(`FLARES! ${diverted}x RAKETE ABGEWEHRT!`, 1.4);
    } else {
      this.showMsg('FLARES ABGEWORFEN!', 0.8);
    }
    this.events.emit('flare_deploy', { diverted });
  }

  step(dt, inp) {
    if (this.gameOver) return;
    this.handleControls(inp, dt);
    if (this.photoMode) return;

    const p = this.plane;
    this.timeElapsed += dt;

    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.hitShake > 0) this.hitShake = Math.max(0, this.hitShake - dt * 3.5);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    if (p.shootCd > 0) p.shootCd -= dt;
    if (p.muzzleFlashTimer > 0) p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    if (p.missileCd > 0) p.missileCd -= dt;
    if (p.flareCd > 0) p.flareCd -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.dodgeInvuln > 0) p.dodgeInvuln -= dt;
    if (p.trickCd > 0) p.trickCd -= dt;

    if (p.missiles < p.maxMissiles) {
      p.missileRecharge += dt;
      if (p.missileRecharge >= PLAYER.MISSILE_RECHARGE_TIME) {
        p.missileRecharge = 0.0;
        p.missiles += 1;
        this.showMsg('RAKETE NACHGELADEN!', 1.2);
        this.events.emit('missile_recharged', { missiles: p.missiles });
      }
    } else {
      p.missileRecharge = 0.0;
    }

    // -----------------------------------------------------
    // 1. Aircraft movement & tricks
    // -----------------------------------------------------
    if (p.trick !== null) {
      p.trickTimer += dt;

      if (p.trick === 'roll_left' || p.trick === 'roll_right') {
        const u = Math.min(1.0, p.trickTimer / p.trickDuration);
        const direction = p.trick === 'roll_left' ? -1.0 : 1.0;
        const rollAng = -direction * (2.0 * Math.PI * u);
        p.fwd = [...p.trickBaseFwd];
        p.up = rotateAxis(p.trickBaseUp, p.fwd, rollAng);
        p.right = rotateAxis(p.trickBaseRight, p.fwd, rollAng);

        const strafeSpd = TRICKS.ROLL_STRAFE_SPD * Math.sin(Math.PI * u);
        const moveVec = vAdd(
          vMul(p.fwd, p.speed),
          vMul(p.trickBaseRight, direction * strafeSpd),
        );
        p.pos = vAdd(p.pos, vMul(moveVec, dt));

        for (const side of [-1.9, 1.9]) {
          const wp = vAdd(p.pos, vAdd(vMul(p.right, side), vMul(p.fwd, -1.0)));
          this.addParticle(wp, [0.0, 0.0, 0.0], 'contrail', 0.55);
        }

        const camLerp = 1.0 - Math.exp(-10.0 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, p.trickBaseFwd, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, p.trickBaseUp, camLerp));
        if (u >= 1.0) p.trick = null;
      } else if (p.trick === 'cobra') {
        const holdingDrift = Boolean(inp.down || inp.cobraHold);
        if (!p.cobraRecovering) {
          if (holdingDrift || p.trickTimer < 0.55) {
            // Brief initial Cobra nose-up kick (~38 deg) so tapping Cobra feels dramatic without vertical gimbal lock
            if (p.trickTimer < 0.28) {
              const kickAng = -2.35 * dt;
              p.fwd = rotateAxis(p.fwd, p.right, kickAng);
              p.up = rotateAxis(p.up, p.right, kickAng);
            }

            const bleedRate = !inp.boost ? 15.0 : 8.5;
            p.speed = Math.max(PLAYER.SPEED_STALL_MIN, p.speed - bleedRate * dt);

            // TRUE INDEPENDENT LOCAL 3-AXIS CONTROL (Pitch around p.right, Yaw around p.up, Roll around p.fwd):
            // 1) PITCH (Up/Down or Stick Y) — note: on pure keyboard, holding S keeps drift active without diving
            const pitchIn = inp.useDirectAim
              ? (Math.abs(inp.aimY) > 0.12 ? clamp(inp.aimY, -1.0, 1.0) : 0.0)
              : (inp.up ? 1.0 : 0.0);
            if (pitchIn !== 0.0) {
              const pitchAng = -pitchIn * 2.5 * dt;
              p.fwd = rotateAxis(p.fwd, p.right, pitchAng);
              p.up = rotateAxis(p.up, p.right, pitchAng);
            }

            // 2) YAW (Left/Right or Stick X) — ALWAYS swings nose left/right across the wings (local p.up!)
            const yawIn = inp.useDirectAim
              ? (Math.abs(inp.aimX) > 0.12 ? clamp(inp.aimX, -1.0, 1.0) : 0.0)
              : ((inp.right ? 1.0 : 0.0) - (inp.left ? 1.0 : 0.0));
            if (yawIn !== 0.0) {
              const yawAng = yawIn * 2.35 * dt;
              p.fwd = rotateAxis(p.fwd, p.up, yawAng);
              p.right = rotateAxis(p.right, p.up, yawAng);
            }

            // 3) ROLL (Q/E or R-Stick / L3/R3) — ALWAYS banks wings around fuselage (local p.fwd!)
            const rollIn = (inp.rollL ? 1.0 : 0.0) - (inp.rollR ? 1.0 : 0.0);
            if (rollIn !== 0.0) {
              const rollAng = rollIn * 3.1 * dt;
              p.up = rotateAxis(p.up, p.fwd, rollAng);
              p.right = rotateAxis(p.right, p.fwd, rollAng);
            }

            orthonormalize(p);

            const liftRatio = Math.min(1.0, p.speed / 28.0);
            const gravityPull = (1.0 - liftRatio) * 16.0;
            p.sinkVel = Math.min(22.0, p.sinkVel + gravityPull * dt);
            if (liftRatio >= 0.99) p.sinkVel *= Math.exp(-4.0 * dt);

            const driftMove = vSub(vMul(p.driftVec, p.speed), [0.0, p.sinkVel, 0.0]);
            p.pos = vAdd(p.pos, vMul(driftMove, dt));

            if (Math.random() < 0.7) {
              for (const side of [-1.7, 1.7]) {
                const wp = vAdd(p.pos, vMul(p.right, side));
                this.addParticle(wp, [randRange(-1, 1), randRange(0, 2), randRange(-1, 1)], 'contrail', 0.65);
              }
            }
          } else {
            p.cobraRecovering = true;
            p.trickTimer = 0.0;
          }
        } else {
          // Smoothly blend momentum vector into wherever the pilot aimed the nose during the drift!
          const blend = 1.0 - Math.exp(-6.5 * dt);
          p.driftVec = vNorm(vLerp(p.driftVec, p.fwd, blend));
          p.sinkVel *= Math.exp(-7.0 * dt);
          p.speed = Math.min(PLAYER.SPEED_CRUISE, p.speed + 38.0 * dt);
          const driftMove = vSub(vMul(p.driftVec, p.speed), [0.0, p.sinkVel, 0.0]);
          p.pos = vAdd(p.pos, vMul(driftMove, dt));
          if (vDot(p.driftVec, p.fwd) > 0.96 || p.trickTimer > 0.55) {
            p.sinkVel = 0.0;
            p.cobraRoll = 0.0;
            p.cobraAngle = 0.0;
            p.trick = null;
          }
        }

        // Keep persistent chase target circle aligned with nose during/after drift
        const df = vNorm(p.fwd);
        p.chaseDir = [...df];
        p.chaseYaw = Math.atan2(df[0], df[2]);
        p.chasePitch = Math.asin(clamp(df[1], -0.92, 0.92));
        p.chaseX = 0.0;
        p.chaseY = 0.0;
        p.retX = 0.0;
        p.retY = 0.0;

        const camTargetFwd = vNorm(vLerp(p.driftVec, p.fwd, 0.45));
        const camLerp = 1.0 - Math.exp(-7.5 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, camTargetFwd, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, p.trickBaseUp, camLerp));
      } else if (p.trick === 'turn180') {
        const u = Math.min(1.0, p.trickTimer / p.trickDuration);
        if (u < 0.65) {
          const alpha = Math.PI * (u / 0.65);
          p.fwd = rotateAxis(p.trickBaseFwd, p.trickBaseRight, -alpha);
          p.up = rotateAxis(p.trickBaseUp, p.trickBaseRight, -alpha);
          p.right = [...p.trickBaseRight];
        } else {
          const beta = Math.PI * ((u - 0.65) / 0.35);
          const invFwd = vMul(p.trickBaseFwd, -1.0);
          const invUp = vMul(p.trickBaseUp, -1.0);
          const invRight = [...p.trickBaseRight];
          p.fwd = invFwd;
          p.up = rotateAxis(invUp, invFwd, -beta);
          p.right = rotateAxis(invRight, invFwd, -beta);
        }

        p.pos = vAdd(p.pos, vMul(p.fwd, p.speed * 0.72 * dt));
        // Rotate persistent chase target circle 180° with the aircraft so it never snaps back!
        const tf = vNorm(p.fwd);
        p.chaseDir = [...tf];
        p.chaseYaw = Math.atan2(tf[0], tf[2]);
        p.chasePitch = Math.asin(clamp(tf[1], -0.92, 0.92));
        p.chaseX = 0.0;
        p.chaseY = 0.0;
        p.retX = 0.0;
        p.retY = 0.0;
        const camLerp = 1.0 - Math.exp(-15.0 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, p.fwd, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, p.up, camLerp));
        if (u >= 1.0) p.trick = null;
      }

      orthonormalize(p);
    } else {
      if (p.controlStyle === 'chase') {
        // Autonomous War Thunder / Turret Instructor: fly aircraft straight toward persistent 3D p.chaseDir!
        const desiredDir = p.chaseDir ? vNorm(p.chaseDir) : [...p.fwd];
        const localX = vDot(desiredDir, p.right);
        const localY = vDot(desiredDir, p.up);

        // Agile pitch & yaw rates chasing the red target circle
        const pitchRate = clamp(localY * 5.8, -3.5, 3.5);
        const yawRate = clamp(localX * 4.4, -2.7, 2.7);

        if (Math.abs(pitchRate) > 1e-4) {
          const ang = -pitchRate * dt;
          p.fwd = rotateAxis(p.fwd, p.right, ang);
          p.up = rotateAxis(p.up, p.right, ang);
        }
        if (Math.abs(yawRate) > 1e-4) {
          const ang = yawRate * dt;
          p.fwd = rotateAxis(p.fwd, p.up, ang);
          p.right = rotateAxis(p.right, p.up, ang);
        }

        // Authentic War Thunder auto-bank: roll wings into the turn, level out smoothly once aligned
        if (!inp.rollL && !inp.rollR && Math.abs(p.fwd[1]) < 0.88) {
          const horizRight = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
          const horizUp = vCross(p.fwd, horizRight);
          const turnErrX = vDot(desiredDir, horizRight);
          const bankAngle = clamp(turnErrX * 2.2, -1.15, 1.15);
          const desiredUp = vAdd(
            vMul(horizUp, Math.cos(bankAngle)),
            vMul(horizRight, Math.sin(bankAngle)),
          );
          const rollBlend = 1.0 - Math.exp(-6.0 * dt);
          p.up = vNorm(vLerp(p.up, desiredUp, rollBlend));
        }
      } else {
        const aimDir = this.getAimDir();
        const localX = vDot(aimDir, p.right);
        const localY = vDot(aimDir, p.up);

        const pitchRate = localY * 4.8;
        const yawRate = localX * 3.8;

        if (Math.abs(pitchRate) > 1e-4) {
          const ang = -pitchRate * dt;
          p.fwd = rotateAxis(p.fwd, p.right, ang);
          p.up = rotateAxis(p.up, p.right, ang);
        }

        if (Math.abs(yawRate) > 1e-4) {
          const ang = yawRate * dt;
          p.fwd = rotateAxis(p.fwd, p.up, ang);
          p.right = rotateAxis(p.right, p.up, ang);
        }

        if (!inp.rollL && !inp.rollR) {
          const isLooping = Math.abs(p.retY) > 0.25;
          if (!isLooping && Math.abs(p.fwd[1]) < 0.88) {
            const horizRight = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
            const horizUp = vCross(p.fwd, horizRight);
            const bankAngle = p.retX * 0.85;
            const desiredUp = vAdd(
              vMul(horizUp, Math.cos(bankAngle)),
              vMul(horizRight, Math.sin(bankAngle)),
            );
            const rollBlend = 1.0 - Math.exp(-4.5 * dt);
            p.up = vNorm(vLerp(p.up, desiredUp, rollBlend));
          }
        }
      }

      orthonormalize(p);

      // Gentle sink when very slow (airbrake)
      if (p.speed < PLAYER.SPEED_SINK_THRESH) {
        p.sinkVel = Math.min(10.0, p.sinkVel + (PLAYER.SPEED_SINK_THRESH - p.speed) * 0.6 * dt);
      } else {
        p.sinkVel *= Math.exp(-6.0 * dt);
      }

      p.pos = vAdd(p.pos, vSub(vMul(p.fwd, p.speed * dt), [0.0, p.sinkVel * dt, 0.0]));

      // High-speed wingtip contrails
      if (p.speed > 72.0 && Math.random() < 0.65) {
        for (const side of [-1.9, 1.9]) {
          const wingP = vAdd(p.pos, vAdd(vMul(p.right, side), vMul(p.fwd, -1.0)));
          this.addParticle(wingP, [0.0, 0.0, 0.0], 'contrail', 0.55);
        }
      }

      if (p.controlStyle === 'chase') {
        // War Thunder / Tank-Turret Camera: camera looks smoothly at the persistent red target circle with level horizon!
        const camGoal = p.chaseDir ? vNorm(vLerp(p.fwd, p.chaseDir, 0.72)) : p.fwd;
        const camLerp = 1.0 - Math.exp(-10.0 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, camGoal, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, [0.0, 1.0, 0.0], 1.0 - Math.exp(-8.0 * dt)));
      } else {
        const camLerp = 1.0 - Math.exp(-9.0 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, p.fwd, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, p.up, camLerp));
      }
    }

    // Finalize chase camera
    this.camRight = vNorm(vCross(this.camUp, this.camFwd));
    this.camUp = vCross(this.camFwd, this.camRight);
    const extraDist = p.trick === 'cobra' ? 2.4 : 0.0;
    const camDist = CAMERA.BASE_DIST + Math.max(0.0, p.speed - 48.0) * 0.042 + extraDist;
    const desiredCam = vAdd(vSub(p.pos, vMul(this.camFwd, camDist)), vMul(this.camUp, CAMERA.HEIGHT_OFFSET));
    if (desiredCam[1] < CAMERA.MIN_Y) desiredCam[1] = CAMERA.MIN_Y;
    this.camPos = desiredCam;

    // Solid island collision (swept check so fast jets cannot tunnel through peaks; sea stays safe!)
    const prevX = p.pos[0] - p.fwd[0] * p.speed * dt;
    const prevY = p.pos[1] - p.fwd[1] * p.speed * dt;
    const prevZ = p.pos[2] - p.fwd[2] * p.speed * dt;
    let islandHit = false;
    for (const f of [0.0, 0.5, 1.0]) {
      const sx = prevX + (p.pos[0] - prevX) * f;
      const sy = prevY + (p.pos[1] - prevY) * f;
      const sz = prevZ + (p.pos[2] - prevZ) * f;
      const gY = getIslandGroundHeight(sx, sz);
      if (gY !== null && sy <= gY + 1.4) {
        islandHit = true;
        break;
      }
    }
    if (islandHit) {
      this.spawnLandImpact(p.pos, true);
      this.spawnExplosionFx(p.pos, 2.8, 1.05);
      this.damagePlayer('INSEL-KOLLISION!', true);
      return;
    }

    // Water contact: NO crash damage, splashes + soft recovery
    if (p.pos[1] < PLAYER.MIN_ALT) {
      const surf = getSurfaceType(p.pos[0], p.pos[2]);
      if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
        if (p.sinkVel > 6.0 || p.fwd[1] < -0.35) {
          this.spawnWaterSplash(p.pos, p.sinkVel > 12.0, false);
        }
      }
      p.sinkVel = 0.0;
      if (p.trick !== 'cobra') {
        p.fwd = vNorm([p.fwd[0], Math.max(0.18, Math.abs(p.fwd[1])), p.fwd[2]]);
        p.right = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
        p.up = vCross(p.fwd, p.right);
        if (p.controlStyle === 'chase') {
          p.chasePitch = Math.max(0.18, p.chasePitch || 0);
          const cp = Math.cos(p.chasePitch);
          p.chaseDir = vNorm([Math.sin(p.chaseYaw || 0) * cp, Math.sin(p.chasePitch), Math.cos(p.chaseYaw || 0) * cp]);
          if (p.chaseY < 0) p.chaseY = 0;
        }
      }
      p.pos[1] = PLAYER.MIN_ALT;
    } else if (p.pos[1] > PLAYER.MAX_ALT) {
      p.pos[1] = PLAYER.MAX_ALT;
    }

    // -----------------------------------------------------
    // 3. Manual Target Lock-On
    // -----------------------------------------------------
    if (p.lockEnabled) {
      const aimDir = this.getAimDir();
      const candidates = [];
      for (const e of this.enemies) {
        if (e.alive && !e.crashing) candidates.push(e);
      }
      if (this.boss && this.boss.alive) candidates.push(this.boss);

      let best = null;
      let bestDot = PLAYER.LOCK_MIN_DOT;
      for (const cand of candidates) {
        const rel = vSub(cand.pos, p.pos);
        const d = vLen(rel);
        if (d > PLAYER.LOCK_MIN_DIST && d < PLAYER.LOCK_MAX_DIST) {
          const dtVal = vDot(vNorm(rel), aimDir);
          if (dtVal > bestDot) {
            bestDot = dtVal;
            best = cand;
          }
        }
      }

      if (!best) {
        p.lockedTargetId = null;
        p.lockTimer = 0.0;
      } else if (best.id === p.lockedTargetId) {
        const prev = p.lockTimer;
        p.lockTimer = Math.min(1.0, p.lockTimer + dt);
        if (prev < PLAYER.LOCK_TIME && p.lockTimer >= PLAYER.LOCK_TIME) {
          this.events.emit('lock_acquired', { targetId: best.id });
        }
      } else {
        p.lockedTargetId = best.id;
        p.lockTimer = 0.05;
      }
    } else {
      p.lockedTargetId = null;
      p.lockTimer = 0.0;
    }

    // -----------------------------------------------------
    // 4. Wrap clouds around player
    // -----------------------------------------------------
    const px = p.pos[0];
    const pz = p.pos[2];
    const span = WORLD.CLOUD_HALF_SPAN;
    const span2 = span * 2.0;
    for (const c of this.clouds) {
      if (c.pos[0] - px > span) c.pos[0] -= span2;
      else if (c.pos[0] - px < -span) c.pos[0] += span2;
      if (c.pos[2] - pz > span) c.pos[2] -= span2;
      else if (c.pos[2] - pz < -span) c.pos[2] += span2;
    }

    // -----------------------------------------------------
    // 5. Boss Update
    // -----------------------------------------------------
    if (this.boss && this.boss.alive) {
      const b = this.boss;
      b.age += dt;
      if (b.hitFlash > 0) b.hitFlash -= dt;
      b.shootTimer -= dt;
      b.spawnEscortTimer -= dt;

      if (b.hp < b.maxHp * 0.55 && Math.random() < 0.35) {
        const smokeP = vAdd(b.pos, vMul(b.fwd, randRange(-b.halfLen * 0.6, b.halfLen * 0.6)));
        smokeP[1] += 5.0;
        this.addParticle(smokeP, [randRange(-2, 2), randRange(6, 12), randRange(-2, 2)], 'smoke', 1.2);
      }

      const updateBossTurrets = (shotSpd, barrelLen, style, baseCd) => {
        if (!b.turrets) return;
        for (const t of b.turrets) {
          t.cd -= dt;
          if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 3.8);
          if (t.flash > 0) t.flash = Math.max(0, t.flash - dt);

          const basePos = vAdd(b.pos, vAdd(vMul(b.fwd, t.zOff), vMul(b.up, t.yOff)));
          const distT = vLen(vSub(p.pos, basePos));
          const lead = vAdd(p.pos, vMul(p.fwd, p.speed * (distT / shotSpd) * 0.52));
          const toT = vNorm(vSub(lead, basePos));

          const lx = vDot(toT, b.right);
          const ly = vDot(toT, b.up);
          const lz = vDot(toT, b.fwd);
          const desiredYaw = Math.atan2(lx, lz);
          const desiredPitch = clamp(
            Math.asin(clamp(ly, -0.95, 0.95)),
            b.kind === 'zeppelin' ? -1.25 : 0.04,
            b.kind === 'zeppelin' ? 0.25 : 1.15,
          );

          let dyaw = desiredYaw - t.yaw;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          t.yaw += clamp(dyaw, -2.2 * dt, 2.2 * dt);
          t.pitch += clamp(desiredPitch - t.pitch, -1.6 * dt, 1.6 * dt);

          const maxRange = b.kind === 'zeppelin' ? 195.0 : 225.0;
          if (t.cd <= 0 && distT < maxRange && Math.abs(dyaw) < 0.75) {
            t.cd = baseCd + Math.random() * 0.55;
            t.recoil = 1.0;
            t.flash = 0.14;
            const cp = Math.cos(t.pitch);
            const tDir = vNorm(vAdd(
              vAdd(vMul(b.right, Math.sin(t.yaw) * cp), vMul(b.up, Math.sin(t.pitch))),
              vMul(b.fwd, Math.cos(t.yaw) * cp),
            ));
            const muzzlePos = vAdd(basePos, vMul(tDir, barrelLen));
            this.projectiles.push(createProjectile('enemy', muzzlePos, vMul(tDir, shotSpd), b.kind === 'zeppelin' ? 3.8 : 4.1, style));
            this.addParticle(muzzlePos, vMul(tDir, 8.0), 'smoke', 0.45);
            this.events.emit('boss_cannon', { kind: b.kind, pos: muzzlePos });
          }
        }
      };

      if (b.kind === 'zeppelin') {
        const toP = vSub([p.pos[0], b.pos[1], p.pos[2]], b.pos);
        const dHoriz = vLen(toP);
        if (dHoriz > 115.0) b.fwd = vNorm(vLerp(b.fwd, vNorm(toP), 0.35 * dt));
        else b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 0.18 * dt);
        b.right = vNorm(vCross([0.0, 1.0, 0.0], b.fwd));
        b.pos = vAdd(b.pos, vMul(b.fwd, b.speed * dt));

        updateBossTurrets(80.0, 4.6, 'boss_goliath', Math.max(1.2, 2.2 - this.zepLevel * 0.1));

        if (b.spawnEscortTimer <= 0 && this.enemies.length < 5) {
          b.spawnEscortTimer = 8.0;
          this.enemies.push(createEnemy('fighter', vSub(b.pos, [0.0, 12.0, 0.0])));
        }

        const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
        const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
        if (distPointToSegment(p.pos, segA, segB) < b.radius + 1.8) {
          this.damagePlayer('ZEPPELIN-KOLLISION!');
          const push = vNorm(vSub(p.pos, b.pos));
          p.pos = vAdd(p.pos, vMul(push, 8.0));
        }
      } else {
        const ahead = vAdd(b.pos, vMul(b.fwd, 48.0));
        const aheadSurf = getSurfaceType(ahead[0], ahead[2]);
        if (aheadSurf !== 'water' && aheadSurf !== 'lagoon') {
          b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 1.4 * dt);
        } else {
          const toP = vSub([p.pos[0], 0.0, p.pos[2]], b.pos);
          const dHoriz = vLen(toP);
          if (dHoriz > 140.0) b.fwd = vNorm(vLerp(b.fwd, vNorm(toP), 0.28 * dt));
          else b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 0.14 * dt);
        }
        b.right = vNorm(vCross([0.0, 1.0, 0.0], b.fwd));
        b.pos = vAdd(b.pos, vMul(b.fwd, b.speed * dt));

        updateBossTurrets(86.0, 6.8, 'boss_titan', Math.max(1.35, 2.4 - this.shipLevel * 0.12));

        if (b.spawnEscortTimer <= 0 && this.enemies.length < 5) {
          b.spawnEscortTimer = 8.5;
          this.enemies.push(createEnemy('fighter', [b.pos[0], 24.0, b.pos[2]]));
        }

        const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
        const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
        if (p.pos[1] < 13.5 && distPointToSegment([p.pos[0], 0.0, p.pos[2]], segA, segB) < b.halfW + 2.5) {
          this.damagePlayer('SCHIFFS-KOLLISION!');
          p.pos[1] = 17.0;
        }
      }
    }

    // -----------------------------------------------------
    // 6. Regular Enemies
    // -----------------------------------------------------
    this.spawnTimer -= dt;
    const maxEnemies = this.boss ? 5 : Math.min(13, 6 + this.wave * 2);
    if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies) {
      this.spawnEnemy();
      this.spawnTimer = Math.max(0.7, 2.0 - this.wave * 0.1);
    }

    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.age += dt;
      e.shootTimer -= dt;
      if (e.hitFlash > 0) e.hitFlash -= dt;

      const toPlayer = vSub(p.pos, e.pos);
      const dist = vLen(toPlayer);

      if (dist > ENEMIES.DESPAWN_DIST) {
        e.alive = false;
        continue;
      }

      if (e.kind === 'fighter' || e.kind === 'ace') {
        if (e.crashing) {
          const rollAng = 6.8 * dt;
          e.up = rotateAxis(e.up, e.fwd, rollAng);
          e.right = rotateAxis(e.right, e.fwd, rollAng);
          const diveDir = vNorm([e.fwd[0] * 0.65, -0.95, e.fwd[2] * 0.65]);
          e.fwd = vNorm(vLerp(e.fwd, diveDir, Math.min(1.0, 1.9 * dt)));
          orthonormalize(e);
          e.speed = Math.min(56.0, e.speed + 15.0 * dt);
          e.pos = vAdd(e.pos, vMul(e.fwd, e.speed * dt));

          e.crashFxTimer -= dt;
          if (e.crashFxTimer <= 0) {
            e.crashFxTimer = 0.04;
            this.addParticle(e.pos, [randRange(-2, 2), randRange(2, 6), randRange(-2, 2)], 'smoke', 1.3);
            this.addParticle(e.pos, [randRange(-3, 3), randRange(1, 4), randRange(-3, 3)], 'fire', 0.45);
          }

          if (e.pos[1] <= 0.6) {
            e.alive = false;
            const impactP = [e.pos[0], 0.4, e.pos[2]];
            const surf = getSurfaceType(impactP[0], impactP[2]);
            if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
              this.spawnWaterSplash(impactP, true, false);
              this.waterPlumes.push(createWaterPlume(impactP, 0.72, 1.9));
              for (let k = 0; k < 10; k++) {
                const ang = randRange(0, Math.PI * 2);
                const spdH = randRange(1.0, 7.5);
                this.addParticle(
                  [impactP[0] + randRange(-1.5, 1.5), randRange(0.8, 3.0), impactP[2] + randRange(-1.5, 1.5)],
                  [Math.cos(ang) * spdH, randRange(14.0, 26.0), Math.sin(ang) * spdH],
                  'splash',
                  randRange(0.65, 1.2),
                );
              }
            } else {
              this.spawnLandImpact(impactP, true);
            }
            this.spawnExplosionFx(impactP, 1.9);
          }
          continue;
        }

        const oldFwd = e.fwd;
        if (e.evadeCooldown > 0) e.evadeCooldown -= dt;

        // Randomized last-second evasion state machine (no more head-on kamikaze ramming!)
        if (e.aiState === 'approach') {
          if (dist < (e.evadeDist || 40) && e.evadeCooldown <= 0) {
            e.aiState = 'evade';
            e.evadeTimer = randRange(0.95, 1.65);
            const away = vNorm(vSub(e.pos, p.pos));
            const sideSign = Math.random() < 0.5 ? -1.0 : 1.0;
            const sideVec = vNorm(vCross([0.0, 1.0, 0.0], away));
            const climb = randRange(0.28, 0.72) * (Math.random() < 0.25 && e.pos[1] > 28 ? -0.5 : 1.0);
            e.evadeDir = vNorm(vAdd(vAdd(vMul(sideVec, sideSign * randRange(0.8, 1.35)), [0, climb, 0]), vMul(away, 0.35)));
          }
        } else if (e.aiState === 'evade') {
          e.evadeTimer -= dt;
          if (e.evadeTimer <= 0 || dist > 95.0) {
            e.aiState = 'reposition';
            e.evadeTimer = randRange(0.8, 1.5);
          }
        } else if (e.aiState === 'reposition') {
          e.evadeTimer -= dt;
          if (e.evadeTimer <= 0 || dist > 110.0) {
            e.aiState = 'approach';
            e.evadeCooldown = randRange(1.8, 3.6);
            e.evadeDist = e.kind === 'ace' ? randRange(36, 82) : randRange(26, 68);
          }
        }

        if (dist > 1.0) {
          let targetDir = vNorm(toPlayer);
          let turnRate = e.kind === 'fighter' ? ENEMIES.FIGHTER.turnRate : ENEMIES.ACE.turnRate;
          if (e.aiState === 'evade') {
            targetDir = e.evadeDir;
            turnRate *= 2.4;
          } else if (e.aiState === 'reposition') {
            targetDir = vNorm(vAdd(vMul(vNorm(toPlayer), -0.5), [e.evadeDir[0] * 0.8, 0.25, e.evadeDir[2] * 0.8]));
            turnRate *= 1.15;
          }
          e.fwd = vNorm(vLerp(e.fwd, targetDir, Math.min(1.0, turnRate * dt)));
        }
        const turnLat = vDot(vSub(e.fwd, oldFwd), e.right);
        const horizR = vNorm(vCross([0.0, 1.0, 0.0], e.fwd));
        const horizU = vCross(e.fwd, horizR);
        const bank = clamp(turnLat * 18.0, -0.95, 0.95);
        const desiredU = vAdd(vMul(horizU, Math.cos(bank)), vMul(horizR, Math.sin(bank)));
        e.up = vNorm(vLerp(e.up, desiredU, Math.min(1.0, 5.5 * dt)));
        orthonormalize(e);

        e.pos = vAdd(e.pos, vMul(e.fwd, e.speed * (e.aiState === 'evade' ? 1.14 : 1.0) * dt));
        if (e.pos[1] < 9.0) e.pos[1] = 9.0;

        e.contrailTimer -= dt;
        if (e.contrailTimer <= 0 && dist < 190.0) {
          e.contrailTimer = 0.065;
          const span = e.kind === 'ace' ? 2.6 : 2.1;
          for (const side of [-span, span]) {
            const tipP = vAdd(e.pos, vAdd(vMul(e.right, side), vMul(e.fwd, -1.2)));
            this.addParticle(tipP, [0.0, 0.0, 0.0], 'contrail', 1.05);
          }
        }
      } else if (e.kind === 'boat') {
        if (e.age < 0.1) {
          const ang = randRange(0, Math.PI * 2);
          e.fwd = [Math.cos(ang), 0.0, Math.sin(ang)];
        }
        const nxt = vAdd(e.pos, vMul(e.fwd, e.speed * dt));
        const ahead = vAdd(e.pos, vMul(e.fwd, 16.0));
        const aheadSurf = getSurfaceType(ahead[0], ahead[2]);
        if (aheadSurf !== 'water' && aheadSurf !== 'lagoon') {
          e.fwd = rotateAxis(e.fwd, [0.0, 1.0, 0.0], 1.8 * dt);
        } else {
          e.pos = nxt;
        }
        e.right = vNorm(vCross([0.0, 1.0, 0.0], e.fwd));

        // Update destroyer's articulated forward twin gun turret
        if (!e.turret) {
          e.turret = { zOff: 6.2, yOff: 3.25, yaw: 0.0, pitch: 0.25, recoil: 0.0, flash: 0.0 };
        }
        const t = e.turret;
        if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 4.2);
        if (t.flash > 0) t.flash = Math.max(0, t.flash - dt);

        const basePos = vAdd(e.pos, vAdd(vMul(e.fwd, t.zOff), [0.0, t.yOff, 0.0]));
        const shotSpd = 70.0;
        const distT = vLen(vSub(p.pos, basePos));
        const leadPos = vAdd(p.pos, vMul(p.fwd, p.speed * (distT / shotSpd) * 0.55));
        const toT = vNorm(vSub(leadPos, basePos));

        const lx = vDot(toT, e.right);
        const ly = toT[1];
        const lz = vDot(toT, e.fwd);
        const desiredYaw = Math.atan2(lx, lz);
        const desiredPitch = clamp(Math.asin(clamp(ly, -0.95, 0.95)), 0.06, 1.25);

        let dyaw = desiredYaw - t.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        const dpitch = desiredPitch - t.pitch;
        t.yaw += clamp(dyaw, -2.8 * dt, 2.8 * dt);
        t.pitch += clamp(dpitch, -2.2 * dt, 2.2 * dt);

        if (e.shootTimer <= 0 && distT > 18.0 && distT < 155.0 && Math.abs(dyaw) < 0.35 && Math.abs(dpitch) < 0.35) {
          e.shootTimer = Math.max(1.25, 2.9 - this.wave * 0.1) + randRange(0.0, 0.9);
          t.recoil = 1.0;
          t.flash = 0.14;
          const cp = Math.cos(t.pitch);
          const tDir = vNorm(vAdd(
            vAdd(vMul(e.right, Math.sin(t.yaw) * cp), [0.0, Math.sin(t.pitch), 0.0]),
            vMul(e.fwd, Math.cos(t.yaw) * cp),
          ));
          const muzzlePos = vAdd(basePos, vMul(tDir, 3.3));
          this.projectiles.push(createProjectile('enemy', muzzlePos, vMul(tDir, shotSpd), 3.4, 'enemy_ship'));
          this.addParticle(muzzlePos, vMul(tDir, 6.0), 'gunsmoke', 0.32);
        }
      }

      if (e.kind === 'sam') {
        if (
          e.shootTimer <= 0 &&
          dist > ENEMIES.SAM_MIN_RANGE &&
          dist < ENEMIES.SAM_MAX_RANGE &&
          this.enemySams.length < ENEMIES.MAX_ACTIVE_SAMS
        ) {
          e.shootTimer = Math.max(3.2, 4.8 - this.wave * 0.15);
          const launchP = [e.pos[0], e.pos[1] + 2.5, e.pos[2]];
          const launchDir = vNorm(vAdd(vNorm(toPlayer), [0.0, 0.45, 0.0]));
          this.enemySams.push(createEnemySAM(launchP, launchDir));
          this.addParticle(launchP, [0.0, 4.0, 0.0], 'smoke', 0.9);
          this.events.emit('sam_launch', { pos: launchP });
        }
      } else if (e.kind === 'bunker' && e.shootTimer <= 0 && dist > 18.0 && dist < 155.0) {
        e.shootTimer = Math.max(1.1, 2.8 - this.wave * 0.1) + randRange(0.0, 1.0);
        const shotSpd = 70.0;
        const firePos = [e.pos[0], e.pos[1] + 2.2, e.pos[2]];
        const leadPos = vAdd(p.pos, vMul(p.fwd, p.speed * (dist / shotSpd) * 0.6));
        const shotDir = vNorm(vSub(leadPos, firePos));
        this.projectiles.push(createProjectile('enemy', firePos, vMul(shotDir, shotSpd), 3.4, 'enemy_ship'));
      } else if ((e.kind === 'fighter' || e.kind === 'ace') && e.shootTimer <= 0 && e.aiState === 'approach' && dist > 18.0 && dist < 155.0) {
        const shotSpd = 80.0;
        const firePos = vAdd(e.pos, vMul(e.fwd, 2.8));
        const leadPos = vAdd(p.pos, vMul(p.fwd, p.speed * (dist / shotSpd) * 0.55));
        const aimDir = vNorm(vSub(leadPos, firePos));
        // Only shoot when the enemy aircraft's nose is genuinely pointed at the player (~21.5° cone)
        if (vDot(e.fwd, aimDir) >= 0.93) {
          e.shootTimer = Math.max(1.1, 2.8 - this.wave * 0.1) + randRange(0.0, 1.0);
          this.projectiles.push(createProjectile('enemy', firePos, vMul(aimDir, shotSpd), 3.4, 'enemy_plane'));
        }
      }

      if (dist < (e.kind === 'boat' ? 6.5 : 4.5)) {
        e.alive = false;
        if (e.kind === 'boat') this.spawnShipDestructionFx(e);
        else this.spawnExplosionFx(e.pos, 1.6);
        this.damagePlayer('KOLLISION!');
      }
    }

    // -----------------------------------------------------
    // 7. Projectiles
    // -----------------------------------------------------
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.life -= dt;
      if (pr.life <= 0) {
        pr.alive = false;
        continue;
      }
      pr.prevPos = [...pr.pos];
      pr.pos = vAdd(pr.pos, vMul(pr.vel, dt));

      if (pr.pos[1] <= 0.1) {
        pr.alive = false;
        const surf = getSurfaceType(pr.pos[0], pr.pos[2]);
        if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
          this.spawnWaterSplash(pr.pos, false, false);
        } else {
          this.spawnLandImpact(pr.pos, false);
        }
        continue;
      }

      if (pr.owner === 'player') {
        if (this.boss && this.boss.alive) {
          const b = this.boss;
          const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
          const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
          const hitR = b.kind === 'zeppelin' ? b.radius + 1.5 : b.halfW + 3.0;
          if (distPointToSegment(pr.pos, segA, segB) < hitR) {
            pr.alive = false;
            b.hp -= 1;
            b.hitFlash = 0.08;
            this.spawnExplosionFx(pr.pos, 0.55);
            if (b.hp <= 0) this.destroyBoss();
            continue;
          }
        }

        for (const e of this.enemies) {
          if (!e.alive) continue;
          let hit = false;
          if (e.kind === 'boat') {
            const segA = vSub(e.pos, vMul(e.fwd, e.halfLen));
            const segB = vAdd(e.pos, vMul(e.fwd, e.halfLen));
            hit = pr.pos[1] < 5.5 && distPointToSegment([pr.pos[0], 0.0, pr.pos[2]], segA, segB) < e.halfW + 2.0;
          } else {
            hit = distPointToSegment(e.pos, pr.prevPos, pr.pos) < 5.2;
          }

          if (hit) {
            pr.alive = false;
            if (e.crashing) {
              e.alive = false;
              this.spawnExplosionFx(e.pos, 1.5);
              break;
            }
            e.hp -= 1;
            e.hitFlash = 0.1;
            if (e.hp <= 0) {
              this.addScore(e.points);
              if (e.kind === 'boat') {
                e.alive = false;
                this.spawnShipDestructionFx(e);
              } else if ((e.kind === 'fighter' || e.kind === 'ace') && e.pos[1] > 10.0) {
                e.crashing = true;
                this.spawnExplosionFx(e.pos, 0.9);
              } else {
                e.alive = false;
                this.spawnExplosionFx(e.pos, 1.35);
              }
            } else {
              this.spawnExplosionFx(pr.pos, 0.45);
              this.events.emit('hit', { pos: pr.pos });
            }
            break;
          }
        }
      } else {
        if (vLen(vSub(pr.pos, p.pos)) < 3.0) {
          pr.alive = false;
          if (p.dodgeInvuln > 0) {
            this.showMsg('AUSGEWICHEN!', 0.7);
            this.events.emit('dodge', {});
          } else {
            this.damagePlayer('TREFFER!');
          }
        }
      }
    }

    // -----------------------------------------------------
    // 8. Player Homing Missiles
    // -----------------------------------------------------
    for (const m of this.missiles) {
      if (!m.alive) continue;
      m.life -= dt;
      if (m.life <= 0) {
        m.alive = false;
        this.spawnExplosionFx(m.pos, 1.5);
        continue;
      }

      const target = this.getTargetById(m.targetId);
      if (target) {
        const tPos = target.kind === 'battleship' ? [target.pos[0], 3.5, target.pos[2]] : target.pos;
        const desired = vNorm(vSub(tPos, m.pos));
        m.fwd = vNorm(vLerp(m.fwd, desired, Math.min(1.0, 4.2 * dt)));
      }

      m.prevPos = [...m.pos];
      m.pos = vAdd(m.pos, vMul(m.fwd, m.speed * dt));
      m.smokeTimer -= dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = 0.03;
        this.addParticle(m.pos, [randRange(-1, 1), randRange(-1, 1), randRange(-1, 1)], 'smoke', 0.65);
      }

      if (m.pos[1] <= 0.2) {
        m.alive = false;
        const surf = getSurfaceType(m.pos[0], m.pos[2]);
        if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
          this.spawnWaterSplash(m.pos, true, false);
        } else {
          this.spawnLandImpact(m.pos, true);
        }
        this.spawnExplosionFx(m.pos, 2.0);
        continue;
      }

      if (this.boss && this.boss.alive) {
        const zb = this.boss;
        const segA = vSub(zb.pos, vMul(zb.fwd, zb.halfLen));
        const segB = vAdd(zb.pos, vMul(zb.fwd, zb.halfLen));
        const hitR = zb.kind === 'zeppelin' ? zb.radius + 3.0 : zb.halfW + 4.5;
        if (distPointToSegment(m.pos, segA, segB) < hitR) {
          m.alive = false;
          zb.hp -= BOSSES.MISSILE_DAMAGE;
          zb.hitFlash = 0.28;
          this.spawnExplosionFx(m.pos, 2.8, 0.95);
          this.showMsg(`RAKETENTREFFER AUF BOSS! (-${BOSSES.MISSILE_DAMAGE} HP)`, 1.4);
          if (zb.hp <= 0) this.destroyBoss();
          continue;
        }
      }

      for (const e of this.enemies) {
        if (!e.alive) continue;
        let hit = false;
        if (e.kind === 'boat') {
          const segA = vSub(e.pos, vMul(e.fwd, e.halfLen));
          const segB = vAdd(e.pos, vMul(e.fwd, e.halfLen));
          hit = distPointToSegment(m.pos, segA, segB) < e.halfW + 3.5;
        } else {
          hit = distPointToSegment(e.pos, m.prevPos, m.pos) < 5.5;
        }
        if (hit) {
          m.alive = false;
          if (!e.crashing) this.addScore(e.points);
          e.alive = false;
          if (e.kind === 'boat') this.spawnShipDestructionFx(e);
          else this.spawnExplosionFx(e.pos, 1.9);
          break;
        }
      }
    }

    // -----------------------------------------------------
    // 9. Enemy SAM Missiles
    // -----------------------------------------------------
    for (const sam of this.enemySams) {
      if (!sam.alive) continue;
      sam.life -= dt;
      if (sam.life <= 0) {
        sam.alive = false;
        this.spawnExplosionFx(sam.pos, 1.0);
        continue;
      }

      if (sam.distracted) {
        sam.distractTimer -= dt;
        if (sam.flarePos) {
          const desired = vNorm(vSub(sam.flarePos, sam.pos));
          sam.fwd = vNorm(vLerp(sam.fwd, desired, Math.min(1.0, 5.0 * dt)));
        }
        if (sam.distractTimer <= 0) {
          sam.alive = false;
          this.spawnExplosionFx(sam.pos, 1.2);
          continue;
        }
      } else {
        const desired = vNorm(vSub(p.pos, sam.pos));
        sam.fwd = vNorm(vLerp(sam.fwd, desired, Math.min(1.0, 2.3 * dt)));
      }

      sam.pos = vAdd(sam.pos, vMul(sam.fwd, sam.speed * dt));
      sam.smokeTimer -= dt;
      if (sam.smokeTimer <= 0) {
        sam.smokeTimer = 0.04;
        this.addParticle(sam.pos, [0.0, 1.0, 0.0], 'smoke', 0.7);
      }

      if (!sam.distracted && vLen(vSub(sam.pos, p.pos)) < 3.6) {
        sam.alive = false;
        if (p.dodgeInvuln > 0) {
          this.spawnExplosionFx(sam.pos, 1.2);
          this.showMsg('SAM AUSGEWICHEN!', 0.9);
          this.events.emit('dodge', { sam: true });
        } else {
          this.spawnExplosionFx(p.pos, 1.5);
          this.damagePlayer('SAM-RAKETENTREFFER!');
        }
      }
    }

    // -----------------------------------------------------
    // 10. Flares
    // -----------------------------------------------------
    for (const fl of this.flares) {
      fl.life -= dt;
      fl.vel[0] *= 0.96;
      fl.vel[1] -= 12.0 * dt;
      fl.vel[2] *= 0.96;
      fl.pos = vAdd(fl.pos, vMul(fl.vel, dt));
      fl.smokeTimer -= dt;
      if (fl.smokeTimer <= 0) {
        fl.smokeTimer = 0.06;
        this.addParticle(fl.pos, [0.0, 1.0, 0.0], 'smoke', 0.65);
      }
    }
    this.flares = this.flares.filter((fl) => fl.life > 0 && fl.pos[1] > 0.2);

    // -----------------------------------------------------
    // 11. Particles, Explosions & Mushroom Clouds
    // -----------------------------------------------------
    for (const ex of this.explosions) ex.timer -= dt;
    this.explosions = this.explosions.filter((ex) => ex.timer > 0);

    for (const mc of this.mushroomClouds) {
      mc.timer -= dt;
      if (mc.timer > 1.5 && Math.random() < 0.6) {
        const prog = 1.0 - mc.timer / mc.maxTimer;
        const capY = 6.0 + Math.min(1.0, prog * 2.2) * 38.0;
        this.addParticle(
          [mc.pos[0] + randRange(-16, 16), capY + randRange(-4, 6), mc.pos[2] + randRange(-16, 16)],
          [randRange(-4, 4), randRange(4, 12), randRange(-4, 4)],
          prog < 0.55 ? 'fire' : 'smoke',
          randRange(0.9, 1.8),
        );
      }
    }
    this.mushroomClouds = this.mushroomClouds.filter((mc) => mc.timer > 0);

    for (const wp of this.waterPlumes) {
      wp.timer -= dt;
      const prog = 1.0 - wp.timer / Math.max(0.01, wp.maxTimer);
      if (prog < 0.72 && Math.random() < (wp.scale > 1.0 ? 0.85 : 0.45)) {
        const ang = randRange(0, Math.PI * 2);
        const sc = wp.scale || 1.0;
        const r = randRange(0.5, 4.2) * sc;
        const y = randRange(2.0, 20.0 * Math.min(1.0, prog * 2.0)) * sc;
        this.addParticle(
          [wp.pos[0] + Math.cos(ang) * r, y, wp.pos[2] + Math.sin(ang) * r],
          [Math.cos(ang) * randRange(2.0, 9.0) * sc, randRange(6.0, 18.0) * sc, Math.sin(ang) * randRange(2.0, 9.0) * sc],
          'splash',
          randRange(0.55, 1.15),
        );
      }
    }
    this.waterPlumes = this.waterPlumes.filter((wp) => wp.timer > 0);

    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.kind === 'splash' || pt.kind === 'dirt' || pt.kind === 'debris') {
        pt.vel[0] *= 1.0 - 0.8 * dt;
        pt.vel[1] -= 26.0 * dt;
        pt.vel[2] *= 1.0 - 0.8 * dt;
      } else if (pt.kind === 'smoke') {
        pt.vel[0] *= 0.96;
        pt.vel[1] += 2.5 * dt;
        pt.vel[2] *= 0.96;
      }
      pt.pos = vAdd(pt.pos, vMul(pt.vel, dt));
      if (pt.pos[1] < 0.1 && pt.kind !== 'ring') pt.life = 0.0;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);

    this.enemies = this.enemies.filter((e) => e.alive);
    this.projectiles = this.projectiles.filter((pr) => pr.alive);
    this.missiles = this.missiles.filter((m) => m.alive);
    this.enemySams = this.enemySams.filter((s) => s.alive);
  }

  destroyBoss() {
    const b = this.boss;
    b.alive = false;
    const gained = this.addScore(b.points);
    this.plane.hp = Math.min(this.plane.maxHp, this.plane.hp + BOSSES.HEAL_ON_KILL);
    this.hitShake = 0.9;

    if (b.kind === 'battleship') {
      this.mushroomClouds.push(createMushroomCloud(b.pos));
      this.spawnWaterSplash(b.pos, false, true);
      for (let u = -30; u <= 30; u += 10) {
        const epos = vAdd(b.pos, vMul(b.fwd, u));
        this.spawnExplosionFx([epos[0], 4.0, epos[2]], 2.8, 1.2);
      }
      this.showMsg(`ATOMARE DETONATION! „TITAN“ VERSENKT! +${gained} (+2 HP)`, 3.8);
      this.events.emit('mushroom_cloud', { pos: b.pos });
    } else {
      for (let u = -22; u <= 22; u += 7) {
        const epos = vAdd(b.pos, vMul(b.fwd, u));
        this.spawnExplosionFx([epos[0], epos[1] + randRange(0.0, 5.0), epos[2]], 2.5, 1.1);
      }
      this.showMsg(`ZEPPELIN ZERSTÖRT! +${gained} (+2 HP)`, 3.2);
    }
    this.events.emit('boss_destroy', { kind: b.kind, gained });
    this.boss = null;
  }

  damagePlayer(reason = 'TREFFER!', fatal = false) {
    const p = this.plane;
    if (!fatal && (p.invuln > 0 || p.dodgeInvuln > 0)) return;
    p.hp = fatal ? 0 : p.hp - 1;
    p.invuln = PLAYER.INVULN_TIME;
    this.combo = 1;
    this.hitShake = fatal ? 1.0 : 0.6;
    this.showMsg(reason, fatal ? 2.0 : 1.2);
    this.events.emit('player_damage', { reason, hp: p.hp });
    if (p.hp <= 0) {
      this.gameOver = true;
      this.events.emit('game_over', { score: this.score, wave: this.wave, kills: this.kills, reason });
    }
  }

  /** Serializable snapshot hook for future authoritative multiplayer server sync. */
  getSnapshot() {
    return {
      t: this.timeElapsed,
      wave: this.wave,
      kills: this.kills,
      score: this.score,
      combo: this.combo,
      comboTimer: this.comboTimer,
      gameOver: this.gameOver,
      plane: this.plane,
      enemies: this.enemies,
      boss: this.boss,
      projectiles: this.projectiles,
      missiles: this.missiles,
      enemySams: this.enemySams,
      flares: this.flares,
      waterPlumes: this.waterPlumes,
    };
  }
}
