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
import {
  SECONDARY_META,
  XP_REWARDS,
  enemyHasVisibleWeakspot,
} from '../core/rogueliteCatalog.js';
import { getIslandGroundHeight, getSurfaceType, getTileIsland } from '../core/terrain.js';
import { SimEventBus } from './audioEvents.js';
import {
  createBattleshipBoss,
  createBomb,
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
  createWormhole,
  createXpOrb,
  createZeppelinBoss,
  resetEntityIds,
} from './entities.js';
import { RogueliteState } from './rogueliteState.js';

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

/** Swept 5-sample terrain check so fast projectiles/missiles cannot tunnel through mountains. */
function hitsTerrainSwept(a, b, pad = 0.35) {
  for (const f of [0.2, 0.4, 0.6, 0.8, 1.0]) {
    const sx = a[0] + (b[0] - a[0]) * f;
    const sy = a[1] + (b[1] - a[1]) * f;
    const sz = a[2] + (b[2] - a[2]) * f;
    const gY = getIslandGroundHeight(sx, sz);
    if (gY !== null && sy <= gY + pad) return [sx, gY + pad, sz];
  }
  return null;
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
    this.roguelite = new RogueliteState();
    this._heavyInitialized = false;
    this._homingInitialized = false;
    this.plane = createPlane(1);
    this.syncRogueliteToPlane({ init: true });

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
    this.bombs = [];
    this.xpOrbs = [];
    this.wormholes = [];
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
    this.prevBoostBtn = false;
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

  /** Synchronizes computed Roguelite stats & loadout flags onto this.plane cleanly. */
  syncRogueliteToPlane({ init = false, onLevelUp = false } = {}) {
    const p = this.plane;
    const st = this.roguelite.stats;
    const prevMaxHp = p.maxHp || PLAYER.MAX_HP;
    p.maxHp = st.maxHp;
    if (init) {
      p.hp = st.maxHp;
    } else if (st.maxHp > prevMaxHp) {
      p.hp = Math.min(p.maxHp, p.hp + (st.maxHp - prevMaxHp));
    }
    if (onLevelUp && st.hasBigTank) {
      const heal = Math.max(25, Math.round(p.maxHp * 0.35));
      p.hp = Math.min(p.maxHp, p.hp + heal);
      this.showMsg(`BIG-TANK LEVEL-HEILUNG (+${heal} HP)!`, 1.4);
    }

    const prevShieldMax = p.shieldMaxHp || 0;
    p.shieldMaxHp = st.shieldMaxHp;
    if (st.hasEnergyShield && st.shieldMaxHp > prevShieldMax) {
      p.shieldHp = Math.min(st.shieldMaxHp, (p.shieldHp || 0) + (st.shieldMaxHp - prevShieldMax));
    } else if (!st.hasEnergyShield) {
      p.shieldHp = 0;
    }

    if (st.hasHeavyCockpit) {
      if (p.heavyCharges === 0 && !this._heavyInitialized) {
        p.heavyCharges = st.deathSaves;
        this._heavyInitialized = true;
      } else {
        p.heavyCharges = Math.min(st.deathSaves, p.heavyCharges);
      }
    } else {
      p.heavyCharges = 0;
      this._heavyInitialized = false;
    }

    // Radar-Cone makes Lock-On permanently active (cannot be turned off once equipped!)
    p.lockEnabled = Boolean(st.hasRadarCone);
    if (!p.lockEnabled) {
      p.lockedTargetId = null;
      p.lockTimer = 0;
    }
    p.maxMissiles = st.hasHoming ? PLAYER.MAX_MISSILES : 0;
    if (st.hasHoming && p.missiles === 0 && !this._homingInitialized) {
      p.missiles = PLAYER.MAX_MISSILES;
      this._homingInitialized = true;
    } else if (!st.hasHoming) {
      p.missiles = 0;
      this._homingInitialized = false;
    }
    p.selectedSecondary = this.roguelite.selectedSecondary;
  }

  /** Drops slowly falling XP orbs with Minecraft-style proximity merging so huge drops never lag. */
  spawnXpDrop(pos, kind, bossLevel = 1) {
    const baseXp = XP_REWARDS[kind] || 10;
    const totalXp = (kind === 'zeppelin' || kind === 'battleship')
      ? Math.round(baseXp * (1 + (bossLevel - 1) * 0.35))
      : baseXp;

    // Split large drops into at most 3-4 chunky orbs, never dozens of tiny ones
    const chunks = totalXp >= 100 ? 4 : totalXp >= 35 ? 2 : 1;
    const perOrb = Math.round(totalXp / chunks);

    for (let i = 0; i < chunks; i++) {
      const ox = pos[0] + randRange(-2.5, 2.5);
      const oy = Math.max(3.5, pos[1] + randRange(0.5, 3.0));
      const oz = pos[2] + randRange(-2.5, 2.5);

      // Minecraft-style merge into any nearby existing orb (< 18m)
      let merged = false;
      for (const orb of this.xpOrbs) {
        if (!orb.alive) continue;
        const d = Math.hypot(orb.pos[0] - ox, orb.pos[1] - oy, orb.pos[2] - oz);
        if (d < 18.0) {
          orb.value += perOrb;
          orb.life = Math.max(orb.life, 40.0);
          merged = true;
          break;
        }
      }
      if (!merged) {
        if (this.xpOrbs.length >= 42) {
          // Hard cap: fold into nearest existing orb to guarantee 0 lag
          this.xpOrbs[0].value += perOrb;
        } else {
          this.xpOrbs.push(createXpOrb([ox, oy, oz], perOrb));
        }
      }
    }
  }

  updateXpOrbs(dt) {
    const p = this.plane;
    const st = this.roguelite.stats;
    const magnetR = st.xpPickupRadius || 16;

    for (const orb of this.xpOrbs) {
      if (!orb.alive) continue;
      orb.age += dt;
      orb.life -= dt;
      if (orb.life <= 0) {
        orb.alive = false;
        continue;
      }

      // Slow fall toward sea level, gently hovering just above water
      orb.vel[0] *= Math.max(0, 1 - 2.0 * dt);
      orb.vel[2] *= Math.max(0, 1 - 2.0 * dt);
      if (orb.pos[1] > 4.0) {
        orb.vel[1] = Math.max(-4.5, orb.vel[1] - 4.8 * dt);
      } else {
        orb.vel[1] = Math.sin(orb.age * 3.0) * 0.6;
        orb.pos[1] = Math.max(3.2, orb.pos[1]);
      }

      const toP = vSub(p.pos, orb.pos);
      const dist = vLen(toP);
      if (dist < 6.8) {
        orb.alive = false;
        const res = this.roguelite.addXp(orb.value);
        this.events.emit('xp_pickup', { amount: res.gain, totalXp: this.roguelite.xp });
        if (res.triggered) {
          this.events.emit('level_up', { picks: this.roguelite.pendingPicks });
        }
        continue;
      }
      if (dist < magnetR) {
        const pullSpd = p.speed + 42.0 + (1.0 - dist / magnetR) * 65.0;
        const dir = vNorm(toP);
        orb.pos = vAdd(orb.pos, vMul(dir, pullSpd * dt));
      } else {
        orb.pos = vAdd(orb.pos, vMul(orb.vel, dt));
      }
    }

    // Periodic Minecraft-style merge of close orbs while falling
    for (let i = 0; i < this.xpOrbs.length; i++) {
      const a = this.xpOrbs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.xpOrbs.length; j++) {
        const b = this.xpOrbs[j];
        if (!b.alive) continue;
        if (vLen(vSub(a.pos, b.pos)) < 8.5) {
          a.value += b.value;
          b.alive = false;
        }
      }
    }
    this.xpOrbs = this.xpOrbs.filter((o) => o.alive);
  }

  /** Computes world position of an enemy/boss random 3D weakspot. */
  getWeakspotWorldPos(target) {
    const ws = target.weakspot;
    if (!ws) return target.pos;
    const [lx, ly, lz] = ws.local;
    const right = target.right || [1, 0, 0];
    const up = target.up || [0, 1, 0];
    const fwd = target.fwd || [0, 0, 1];
    return [
      target.pos[0] + right[0] * lx + up[0] * ly + fwd[0] * lz,
      target.pos[1] + right[1] * lx + up[1] * ly + fwd[1] * lz,
      target.pos[2] + right[2] * lx + up[2] * ly + fwd[2] * lz,
    ];
  }

  /** Applies Super-HUD-Cockpit CRIT bonus if hit segment lands inside the target's glowing weakspot. */
  computeWeakspotDamage(target, hitPos, baseDamage, prevPos = null) {
    const st = this.roguelite.stats;
    if (!st.hasSuperHud || !target.weakspot) return { dmg: baseDamage, crit: false };
    if (!enemyHasVisibleWeakspot(target.kind, st.weakspotTier)) return { dmg: baseDamage, crit: false };
    const wsPos = this.getWeakspotWorldPos(target);
    const dist = prevPos ? distPointToSegment(wsPos, prevPos, hitPos) : vLen(vSub(hitPos, wsPos));
    if (dist <= target.weakspot.radius + 1.8) {
      return { dmg: baseDamage * st.critMultiplier, crit: true };
    }
    return { dmg: baseDamage, crit: false };
  }

  onEnemyKilled(e) {
    const st = this.roguelite.stats;
    this.addScore(e.points);
    this.spawnXpDrop(e.pos, e.kind, 1);
    if (st.hasCollectorTank && st.hpPerKill > 0) {
      this.plane.hp = Math.min(this.plane.maxHp, this.plane.hp + st.hpPerKill);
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
      // armoured-airvent: +30% compound interest on banked XP every new wave!
      const interestRes = this.roguelite.onWaveAdvance();
      if (interestRes.interest > 0) {
        this.showMsg(`WELLE ${this.wave}! ARMOURED-AIRVENT +${interestRes.interest} XP!`, 2.2);
      }
      if (interestRes.triggered) {
        this.events.emit('level_up', { picks: this.roguelite.pendingPicks });
      }
      if (this.wave >= this.nextBossWave && this.boss === null) {
        this.spawnBoss();
      } else {
        if (interestRes.interest <= 0) this.showMsg(`WELLE ${this.wave}!`, 2.0);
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

  spawnExplosionFx(pos, scale = 1.0, duration = 0.65, style = 'normal') {
    this.explosions.push(createExplosion(pos, 2.4 * scale, duration, style));
    const count = Math.min(40, Math.floor(13 * scale));
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const el = randRange(-0.7, 1.2);
      const spd = randRange(8.0, 28.0 * Math.min(2.2, scale));
      const vx = Math.cos(ang) * Math.cos(el) * spd;
      const vy = Math.sin(el) * spd + 5.0;
      const vz = Math.sin(ang) * Math.cos(el) * spd;
      const r = Math.random();
      const kind = style === 'sam_dirt'
        ? (r < 0.65 ? 'dirt' : r < 0.85 ? 'smoke' : 'fire')
        : r < 0.45 ? 'fire' : r < 0.78 ? 'smoke' : 'debris';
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
    this.events.emit('explosion', { pos, scale, style });
  }

  spawnSamDestructionFx(pos) {
    this.spawnExplosionFx(pos, 2.25, 5.8, 'sam_dirt');
    // Heavy soil clods arcing steep upward & raining back down
    for (let i = 0; i < 38; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(2.5, 19.0);
      this.addParticle(
        [pos[0] + randRange(-3.2, 3.2), pos[1] + randRange(0.2, 2.0), pos[2] + randRange(-3.2, 3.2)],
        [Math.cos(ang) * spdH, randRange(18.0, 44.0), Math.sin(ang) * spdH],
        'dirt',
        randRange(1.1, 2.2),
      );
    }
    // Long-lived floating khaki dust cloud puffs lingering 3.5-5.8s in the air
    for (let i = 0; i < 28; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(1.8, 12.5);
      this.addParticle(
        [pos[0] + randRange(-3.5, 3.5), pos[1] + randRange(0.8, 4.5), pos[2] + randRange(-3.5, 3.5)],
        [Math.cos(ang) * spdH, randRange(4.0, 14.5), Math.sin(ang) * spdH],
        'dust',
        randRange(3.2, 5.8),
      );
    }
    // Hot launcher debris chunks
    for (let i = 0; i < 16; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(5.0, 20.0);
      this.addParticle(
        [pos[0], pos[1] + 0.8, pos[2]],
        [Math.cos(ang) * spdH, randRange(15.0, 32.0), Math.sin(ang) * spdH],
        'debris',
        randRange(1.0, 1.9),
      );
    }
    // Brief fiery propellant eruption bursts
    for (let i = 0; i < 18; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spdH = randRange(3.5, 16.0);
      this.addParticle(
        [pos[0] + randRange(-1.8, 1.8), pos[1] + randRange(0.6, 2.5), pos[2] + randRange(-1.8, 1.8)],
        [Math.cos(ang) * spdH, randRange(6.0, 20.0), Math.sin(ang) * spdH],
        'fire',
        randRange(0.55, 1.25),
      );
    }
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
    const st = this.roguelite.stats;

    if ((kind === 'roll_left' || kind === 'roll_right') && !st.hasBarrelRoll) {
      this.showMsg('SEITENRUDER-MODUL BENÖTIGT (ROLLE)', 0.9);
      return;
    }
    if (kind === 'cobra' && !st.hasDrift) {
      this.showMsg('VEKTORING-THRUSTER BENÖTIGT (DRIFT)', 0.9);
      return;
    }
    if (kind === 'turn180' && !st.hasTurn180) {
      this.showMsg('HÖHENRUDER-MODUL BENÖTIGT (180°)', 0.9);
      return;
    }

    p.trick = kind;
    p.trickTimer = 0.0;
    p.trickBaseFwd = [...p.fwd];
    p.trickBaseRight = [...p.right];
    p.trickBaseUp = [...p.up];
    p.retX = 0.0;
    p.retY = 0.0;

    if (kind === 'roll_left' || kind === 'roll_right') {
      p.trickDuration = st.rollDuration;
      p.trickCd = st.rollCd;
      p.dodgeInvuln = st.rollInvuln;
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
      this.showMsg('COBRA-DRIFT AKTIV!', 1.1);
    } else if (kind === 'turn180') {
      p.trickDuration = st.turn180Duration;
      p.trickCd = st.turn180Cd;
      p.dodgeInvuln = st.turn180Invuln;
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
      const gY = getIslandGroundHeight(ex, ez);
      const sy = gY !== null ? gY + 0.15 : 1.2;
      if (Math.random() < 0.62) {
        this.enemies.push(createEnemy('sam', [ex, sy, ez]));
      } else {
        this.enemies.push(createEnemy('bunker', [ex, sy, ez]));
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
            const gY = getIslandGroundHeight(tx, tz);
            const sy = gY !== null ? gY + 0.15 : 1.2;
            this.enemies.push(createEnemy('sam', [tx, sy, tz]));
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
      // Seed full 3D persistent target basis (no Euler pitch clamp!) ahead of current nose
      p.chaseDir = vNorm([...p.fwd]);
      p.chaseUp = vNorm([...p.up]);
      p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
      p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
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
          p.chaseUp = vNorm([...this.camUp]);
          p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
          p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
        } else {
          // Controller / Touch / Keyboard: FULL 3D gimbal-free target basis (allows ±90° & 360° loops!)
          const inX = inp.useDirectAim
            ? (Math.abs(inp.aimX) > 0.04 ? clamp(inp.aimX, -1.0, 1.0) : 0.0)
            : ((inp.right ? 1.0 : 0.0) - (inp.left ? 1.0 : 0.0));
          const rawY = inp.useDirectAim
            ? (Math.abs(inp.aimY) > 0.04 ? clamp(inp.aimY, -1.0, 1.0) : 0.0)
            : ((inp.up ? 1.0 : 0.0) - (inp.down ? 1.0 : 0.0));
          const inY = (!inp.useDirectAim && inp.kbInvertY) ? -rawY : rawY;

          let cd = p.chaseDir ? vNorm(p.chaseDir) : vNorm([...p.fwd]);
          let cu = p.chaseUp ? vNorm(p.chaseUp) : vNorm([...p.up]);
          let cr = vCross(cu, cd);
          if (vLen(cr) < 1e-4) cr = vNorm([...p.right]);
          else cr = vNorm(cr);
          cu = vNorm(vCross(cd, cr));

          const yawSpd = 2.15 * (inp.reticleSpeedScale || 1.0);
          const pitchSpd = 2.15 * (inp.reticleSpeedScale || 1.0);
          if (Math.abs(inY) > 1e-4) {
            const pAng = -inY * pitchSpd * dt;
            cd = vNorm(rotateAxis(cd, cr, pAng));
            cu = vNorm(rotateAxis(cu, cr, pAng));
          }
          if (Math.abs(inX) > 1e-4) {
            const yAng = inX * yawSpd * dt;
            cd = vNorm(rotateAxis(cd, cu, yAng));
            cr = vNorm(rotateAxis(cr, cu, yAng));
          }
          // Re-orthonormalize & gently roll back upright around cd ONLY when stick is released & near horizontal
          cu = vNorm(vCross(cd, cr));
          if (Math.abs(inY) < 0.08 && Math.abs(inX) < 0.08 && !inp.rollL && !inp.rollR && Math.abs(cd[1]) < 0.62) {
            const hr = vCross([0, 1, 0], cd);
            if (vLen(hr) > 1e-4) {
              const hru = vNorm(hr);
              const huu = vNorm(vCross(cd, hru));
              // Signed angle from current cu to upright huu around forward axis cd
              const rollErr = Math.atan2(vDot(hru, cu), vDot(huu, cu));
              const step = clamp(rollErr, -1.8 * dt, 1.8 * dt);
              cu = vNorm(rotateAxis(cu, cd, step));
            }
          }
          p.chaseDir = cd;
          p.chaseUp = cu;
          p.chaseYaw = Math.atan2(cd[0], cd[2]);
          p.chasePitch = Math.asin(clamp(cd[1], -1, 1));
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
        if (p.controlStyle === 'chase') p.chaseUp = vNorm([...p.up]);
      }
      if (inp.rollR) {
        const ang = -2.8 * dt;
        p.up = rotateAxis(p.up, p.fwd, ang);
        p.right = rotateAxis(p.right, p.fwd, ang);
        if (p.controlStyle === 'chase') p.chaseUp = vNorm([...p.up]);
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
        p.chaseUp = [...p.up];
        this.showMsg('STABILISIERT', 0.8);
      }
    }

    const st = this.roguelite.stats;
    const boostPressed = Boolean(inp.boost && !inp.brake);
    const boostJust = boostPressed && !this.prevBoostBtn;
    this.prevBoostBtn = boostPressed;

    p.boosting = Boolean(boostPressed && st.hasPlasmaBooster);
    p.braking = Boolean(inp.brake && !inp.boost);
    p.firing = Boolean(inp.shoot);

    // Warp-Booster (0.5s charge-up with opening wormhole!) & Time-Booster trigger on Boost key press!
    if (boostJust && st.hasWarpBooster) {
      if ((p.warpChargeTimer || 0) <= 0 && p.warpCd <= 0) {
        p.warpChargeMax = 0.5;
        p.warpChargeTimer = 0.5;
        const chargeWh = createWormhole(vAdd(p.pos, vMul(p.fwd, 8.5)), p.fwd, 0.52, true);
        p.warpChargeId = chargeWh.id;
        this.wormholes.push(chargeWh);
        this.showMsg('WARP-WURMLOCH ÖFFNET…', 0.55);
      } else if (p.warpCd > 0) {
        this.showMsg(`WARP LÄDT (${p.warpCd.toFixed(1)}s)`, 0.7);
      }
    } else if (boostJust && st.hasTimeBooster) {
      if (p.timeFreezeCd <= 0) {
        p.timeFreezeTimer = st.timeDuration;
        p.timeFreezeCd = st.timeCd;
        p.boosterActiveFlash = st.timeDuration;
        this.showMsg(`ZEITSTOPP AKTIV (${st.timeDuration.toFixed(1)}s)!`, 1.4);
        this.events.emit('time_freeze', { active: true, duration: st.timeDuration });
      } else {
        this.showMsg(`ZEIT-BOOST LÄDT (${p.timeFreezeCd.toFixed(1)}s)`, 0.7);
      }
    }

    // Advance active Warp-Booster 0.5s charge-up & vortex particles
    if ((p.warpChargeTimer || 0) > 0) {
      p.warpChargeTimer = Math.max(0, p.warpChargeTimer - dt);
      const portalPos = vAdd(p.pos, vMul(p.fwd, 8.5));
      const wh = this.wormholes.find((w) => w.id === p.warpChargeId);
      if (wh) {
        wh.pos = portalPos;
        wh.fwd = [...p.fwd];
        wh.timer = Math.max(0.02, p.warpChargeTimer);
      }
      for (let i = 0; i < 3; i++) {
        const ang = randRange(0, Math.PI * 2);
        const rad = randRange(4.0, 9.5);
        const sp = vAdd(
          portalPos,
          vAdd(vMul(p.right, Math.cos(ang) * rad), vMul(p.up, Math.sin(ang) * rad)),
        );
        this.addParticle(sp, vMul(vSub(portalPos, sp), 3.6), 'fire', 0.25);
      }
      if (p.warpChargeTimer <= 0) {
        this.triggerWarpBooster();
      }
    }

    // Throttle outside active Cobra drift
    if (p.trick !== 'cobra') {
      let targetSpd = st.cruiseSpeed;
      if (p.boosting) targetSpd = st.boostMaxSpeed;
      else if (p.braking) targetSpd = st.brakeSpeed;
      const accelRate = p.boosting ? 5.0 * st.boostAccelScale : 5.0;
      p.speed += (targetSpd - p.speed) * Math.min(1.0, accelRate * dt);
    }

    this.fovX = this.baseFovX * (1.0 - (p.speed - 48.0) * 0.0022);
    this.fovY = this.fovX * 0.48;

    // Autocannon (2 base barrels, or 8 barrels with Gattling-reinforcement!)
    if (inp.shoot && p.shootCd <= 0.0) {
      const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir();
      const aimTarget = vAdd(p.pos, vMul(aimDir, 95.0));
      const bulletSpeed = (p.speed + 205.0) * st.bulletSpeedScale;
      const barrels = st.hasGatling
        ? [-2.24, -1.68, -1.12, -0.72, 0.72, 1.12, 1.68, 2.24]
        : [-0.72, 0.72];

      for (const side of barrels) {
        const muzzle = vAdd(vAdd(p.pos, vMul(p.right, side)), vMul(p.fwd, 1.65));
        const rawDir = vNorm(vSub(aimTarget, muzzle));
        const spreadAmt = st.hasGatling ? 0.018 : 0.011;
        const spread = vAdd(
          rawDir,
          vAdd(vMul(p.right, randRange(-spreadAmt, spreadAmt)), vMul(p.up, randRange(-spreadAmt, spreadAmt))),
        );
        const vel = vMul(vNorm(spread), bulletSpeed);
        this.projectiles.push(createProjectile('player', muzzle, vel, 2.2, 'player_bullet', st.gunDamage));
      }
      if (Math.random() < 0.35) {
        const mPos = vAdd(p.pos, vMul(p.fwd, 1.8));
        this.addParticle(mPos, vAdd(vMul(p.fwd, p.speed * 0.55 + 4.0), [randRange(-1, 1), randRange(-0.5, 0.8), randRange(-1, 1)]), 'gunsmoke', 0.14);
      }
      p.muzzleFlashTimer = 0.075;
      p.muzzleSide = p.muzzleSide ? 0 : 1;
      p.shootCd = Math.max(0.085, PLAYER.SHOOT_CD * 0.85);
      this.events.emit('bullet', { pos: p.pos });
    }

    // Secondary Weapon Cycling (Y on Controller / T on Keyboard / Touch button)
    // Includes neutral 'none' position; Radar-Cone keeps Lock-On permanently ON once installed!
    p.lockEnabled = Boolean(st.hasRadarCone);
    if (inp.toggleLock && !this.prevToggleLock) {
      const nextSec = this.roguelite.cycleSecondary();
      p.selectedSecondary = nextSec;
      const label = SECONDARY_META[nextSec]?.label || nextSec.toUpperCase();
      this.showMsg(`SEKUNDÄRWAFFE: ${label}`, 1.0);
      this.events.emit('lock_toggle', { enabled: nextSec !== 'none', weapon: nextSec });
    }
    this.prevToggleLock = Boolean(inp.toggleLock);

    // Fire currently selected Secondary Weapon (RMB / B / R1 / Touch)
    if (inp.missile && !this.prevMissileBtn) {
      this.fireSecondaryWeapon();
    }
    this.prevMissileBtn = Boolean(inp.missile);

    // Flares (G) — always available on Level 0 base jet
    if (inp.flare && !this.prevFlareBtn) {
      if (p.flareCd <= 0.0) {
        p.flareCd = st.flareCd;
        this.deployFlares();
      }
    }
    this.prevFlareBtn = Boolean(inp.flare);
  }

  triggerWarpBooster() {
    const p = this.plane;
    const st = this.roguelite.stats;
    const startPos = [...p.pos];
    p.warpChargeId = null;
    p.warpChargeTimer = 0;
    this.wormholes.push(createWormhole(vAdd(startPos, vMul(p.fwd, 5.0)), p.fwd, 1.15, false));

    // Dramatic burst at entry portal
    for (let i = 0; i < 20; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spd = randRange(12, 34);
      this.addParticle(startPos, [Math.cos(ang) * spd, randRange(-12, 16), Math.sin(ang) * spd], i % 2 === 0 ? 'fire' : 'debris', 0.45);
    }

    // Step forward safely, keeping clear of island peaks & sea floor
    const dest = vAdd(p.pos, vMul(p.fwd, st.warpDist));
    const groundY = getIslandGroundHeight(dest[0], dest[2]);
    const minY = groundY !== null ? groundY + 12.0 : PLAYER.MIN_ALT + 4.0;
    dest[1] = Math.max(minY, dest[1]);
    if (Number.isFinite(st.maxAlt)) dest[1] = Math.min(st.maxAlt, dest[1]);

    p.pos = dest;
    this.camPos = vSub(dest, vMul(this.camFwd, CAMERA.BASE_DIST));
    p.dodgeInvuln = Math.max(p.dodgeInvuln, 0.85);
    p.warpCd = st.warpCd;
    p.boosterActiveFlash = 0.85;
    this.hitShake = Math.max(this.hitShake, 0.55);
    this.wormholes.push(createWormhole(dest, p.fwd, 0.95, false, true));
    for (let i = 0; i < 28; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spd = randRange(16, 44);
      const backPush = vMul(p.fwd, randRange(-26, -6));
      this.addParticle(
        dest,
        [Math.cos(ang) * spd + backPush[0], randRange(-14, 18) + backPush[1], Math.sin(ang) * spd + backPush[2]],
        i % 3 === 0 ? 'fire' : i % 3 === 1 ? 'debris' : 'smoke',
        randRange(0.45, 0.85),
      );
    }
    this.showMsg(`WARP-SPRUNG (${Math.round(st.warpDist)}m)!`, 1.0);
    this.events.emit('warp_jump', { pos: dest });
  }

  fireSecondaryWeapon() {
    const p = this.plane;
    const st = this.roguelite.stats;
    const sec = p.selectedSecondary || 'none';
    if (sec === 'none') return;

    const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir();

    if (sec === 'homing' && st.hasHoming) {
      if (p.missiles > 0 && p.missileCd <= 0.0) {
        p.missiles -= 1;
        p.missileCd = PLAYER.MISSILE_CD;
        const launchPos = vSub(p.pos, vMul(p.up, 0.7));
        const tgt = (st.hasRadarCone && p.lockEnabled) ? this.getTargetById(p.lockedTargetId) : null;
        const locked = Boolean(tgt && p.lockTimer >= PLAYER.LOCK_TIME);
        this.missiles.push(createHomingMissile(launchPos, aimDir, locked ? tgt.id : null, 122.0, {
          kind: 'homing',
          damage: st.homingDamage,
          turnRate: 4.6,
        }));
        this.showMsg(locked ? 'HOMING-RAKETE! (LOCK)' : 'HOMING START! (KEIN LOCK)', 1.0);
        this.events.emit('missile_launch', { locked });
      } else if (p.missiles <= 0) {
        this.showMsg('HOMING-RAKETEN LADEN NACH...', 0.8);
      }
      return;
    }

    if (sec === 'ant' && st.hasAntMissiles) {
      if (p.antCd > 0) {
        this.showMsg(`ANT-SCHWARM LÄDT (${p.antCd.toFixed(1)}s)`, 0.8);
        return;
      }
      p.antCd = st.antReload;
      const count = st.antCount;
      const antDmg = 2.5;

      // Smart Anti-Overkill Allocation: sort living targets by distance, assign just enough missiles to cover HP!
      const candidates = [];
      for (const e of this.enemies) {
        if (e.alive && !e.crashing) {
          candidates.push({ id: e.id, dist: vLen(vSub(e.pos, p.pos)), remHp: e.hp });
        }
      }
      if (this.boss && this.boss.alive) {
        candidates.push({ id: this.boss.id, dist: vLen(vSub(this.boss.pos, p.pos)), remHp: this.boss.hp });
      }
      candidates.sort((a, b) => a.dist - b.dist);

      for (let i = 0; i < count; i++) {
        let targetId = null;
        for (const c of candidates) {
          if (c.remHp > 0) {
            targetId = c.id;
            c.remHp -= antDmg;
            break;
          }
        }
        // If all visible enemies already have lethal missiles assigned, spread remaining onto nearest living target
        if (targetId === null && candidates.length > 0) {
          targetId = candidates[i % candidates.length].id;
        }
        const side = (i % 2 === 0 ? -1 : 1) * (1.1 + (i % 3) * 0.55);
        const launchPos = vAdd(p.pos, vAdd(vMul(p.right, side), vMul(p.up, -0.35)));
        const spreadDir = vNorm(vAdd(
          aimDir,
          vAdd(vMul(p.right, randRange(-0.28, 0.28)), vMul(p.up, randRange(-0.18, 0.24))),
        ));
        this.missiles.push(createHomingMissile(launchPos, spreadDir, targetId, 112.0, {
          kind: 'ant',
          damage: antDmg,
          turnRate: 6.4,
          life: 6.0,
        }));
      }
      this.showMsg(`ANT-SCHWARM GESTARTET (${count}× RAKETEN)!`, 1.2);
      this.events.emit('missile_launch', { locked: true, swarm: true });
      return;
    }

    if (sec === 'davy' && st.hasDavyCone) {
      if (p.davyCd > 0) {
        this.showMsg(`DAVY-RAKETE LÄDT (${p.davyCd.toFixed(1)}s)`, 0.8);
        return;
      }
      p.davyCd = st.davyCd;
      const launchPos = vAdd(p.pos, vMul(p.fwd, 2.8));
      const tgt = (st.hasRadarCone && p.lockEnabled && p.lockTimer >= PLAYER.LOCK_TIME) ? this.getTargetById(p.lockedTargetId) : null;
      this.missiles.push(createHomingMissile(launchPos, aimDir, tgt ? tgt.id : null, 88.0, {
        kind: 'davy',
        damage: st.davyDamage,
        splashRadius: st.davyRadius,
        turnRate: 2.2,
        life: 7.0,
      }));
      this.showMsg('DAVY-RIESENRAKETE ABGEFEUERT!', 1.3);
      this.events.emit('davy_launch', { pos: launchPos });
      return;
    }

    if (sec === 'bomber' && st.hasBomberBody) {
      if (p.bombCd > 0) {
        this.showMsg(`BOMBENKLAPPE LÄDT (${p.bombCd.toFixed(1)}s)`, 0.8);
        return;
      }
      p.bombCd = st.bombCd;
      p.bombQueue = st.bombCount;
      p.bombDropTimer = 0.0;
      this.showMsg(`BOMBING RUN (${st.bombCount}× BOMBEN)!`, 1.2);
      this.events.emit('bomb_drop', { count: st.bombCount });
    }
  }

  /** Updates passive & automatic module systems (shields, tanks, bomb-run drops, 2-Seated turret, AC-130 Gunship). */
  updateAutoSystems(dt, worldDt) {
    const p = this.plane;
    const st = this.roguelite.stats;

    if (p.warpCd > 0) p.warpCd = Math.max(0, p.warpCd - dt);
    if (p.timeFreezeCd > 0) p.timeFreezeCd = Math.max(0, p.timeFreezeCd - dt);
    if (p.timeFreezeTimer > 0) {
      p.timeFreezeTimer = Math.max(0, p.timeFreezeTimer - dt);
      if (p.timeFreezeTimer <= 0) this.events.emit('time_freeze', { active: false });
    }
    if (p.davyCd > 0) p.davyCd = Math.max(0, p.davyCd - dt);
    if (p.bombCd > 0) p.bombCd = Math.max(0, p.bombCd - dt);
    if (p.antCd > 0) p.antCd = Math.max(0, p.antCd - dt);
    if (p.boosterActiveFlash > 0) p.boosterActiveFlash = Math.max(0, p.boosterActiveFlash - dt);
    if ((p.rearTurretFlash || 0) > 0) p.rearTurretFlash = Math.max(0, p.rearTurretFlash - dt);
    if ((p.gunshipFlash || 0) > 0) p.gunshipFlash = Math.max(0, p.gunshipFlash - dt);
    if ((p.bomberDoorTimer || 0) > 0) p.bomberDoorTimer = Math.max(0, p.bomberDoorTimer - dt);

    // Converter-tank passive HP regeneration
    if (st.hasConverterTank && st.hpRegenPerSec > 0 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + st.hpRegenPerSec * dt);
    }

    // Energy-Shield regeneration
    if (st.hasEnergyShield && p.shieldMaxHp > 0) {
      if (p.shieldRegenDelay > 0) {
        p.shieldRegenDelay = Math.max(0, p.shieldRegenDelay - dt);
      } else if (p.shieldHp < p.shieldMaxHp) {
        p.shieldHp = Math.min(p.shieldMaxHp, p.shieldHp + st.shieldRegen * dt);
      }
    }

    // Heavy-Cockpit death-save charge recovery
    if (st.hasHeavyCockpit && p.heavyCharges < st.deathSaves) {
      p.heavyReloadTimer += dt;
      if (p.heavyReloadTimer >= st.heavyReload) {
        p.heavyReloadTimer = 0;
        p.heavyCharges += 1;
        this.showMsg('HEAVY-COCKPIT SCHUTZ BEREIT!', 1.1);
      }
    } else {
      p.heavyReloadTimer = 0;
    }

    // Bomber-Body sequential bomb drops + animated bay doors
    if (p.bombQueue > 0) {
      p.bomberDoorTimer = Math.max(p.bomberDoorTimer || 0, 1.15);
      p.bombDropTimer -= dt;
      if (p.bombDropTimer <= 0) {
        p.bombDropTimer = 0.14;
        p.bombQueue -= 1;
        const dropPos = vSub(p.pos, vMul(p.up, 1.3));
        const vel = vAdd(vMul(p.fwd, p.speed * 0.72), [randRange(-2, 2), -8.0, randRange(-2, 2)]);
        this.bombs.push(createBomb('player', dropPos, vel, 12.0, 20.0));
        this.events.emit('bomb_drop', { single: true });
      }
    }

    // 2-Seated-Cockpit automated rear defensive turret (tracks & fires at enemy planes behind!)
    if (st.hasTwoSeated) {
      p.rearTurretCd = Math.max(0, p.rearTurretCd - dt);
      let best = null;
      let bestD = 135.0;
      for (const e of this.enemies) {
        if (!e.alive || e.crashing) continue;
        if (e.kind !== 'fighter' && e.kind !== 'ace') continue;
        const rel = vSub(e.pos, p.pos);
        const d = vLen(rel);
        if (d < bestD && vDot(vNorm(rel), p.fwd) < 0.35) {
          bestD = d;
          best = e;
        }
      }
      if (best) {
        const origin = vAdd(p.pos, vAdd(vMul(p.up, 0.55), vMul(p.fwd, -0.5)));
        const dir = vNorm(vSub(best.pos, origin));
        // Project world aim direction into jet-local space (-Z fwd, +Z rear, +X right, +Y up)
        const lx = vDot(dir, p.right);
        const ly = vDot(dir, p.up);
        const lz = -vDot(dir, p.fwd);
        p.rearTurretHasTarget = true;
        p.rearTurretYaw = Math.atan2(lx, Math.max(0.05, lz));
        p.rearTurretPitch = clamp(Math.atan2(ly, Math.hypot(lx, lz)), -0.15, 1.05);
        if (p.rearTurretCd <= 0 && bestD <= 125.0) {
          p.rearTurretCd = st.rearTurretCd;
          p.rearTurretFlash = 0.14;
          this.projectiles.push(createProjectile('player', origin, vMul(dir, 170.0), 1.6, 'player_bullet', st.rearTurretDmg));
        }
      } else {
        p.rearTurretHasTarget = false;
      }
    }

    // Gunship AC-130 automated side howitzers + gatlings tracking & firing downward!
    if (st.hasGunship) {
      p.gunshipCd = Math.max(0, p.gunshipCd - dt);
      const groundTargets = [];
      for (const e of this.enemies) {
        if (!e.alive || e.crashing) continue;
        if (e.pos[1] < p.pos[1] + 6.0) {
          const d = vLen(vSub(e.pos, p.pos));
          if (d < 165.0) groundTargets.push({ target: e, dist: d });
        }
      }
      if (this.boss && this.boss.alive && this.boss.pos[1] < p.pos[1] + 20.0) {
        const d = vLen(vSub(this.boss.pos, p.pos));
        if (d < 190.0) groundTargets.push({ target: this.boss, dist: d });
      }
      if (groundTargets.length > 0) {
        groundTargets.sort((a, b) => a.dist - b.dist);
        const primary = groundTargets[0].target;
        const rel = vNorm(vSub(primary.pos, p.pos));
        const lx = vDot(rel, p.right);
        const ly = vDot(rel, p.up);
        const lz = -vDot(rel, p.fwd);
        p.gunshipHasTarget = true;
        p.gunshipAimLocal = [lx, ly, lz];

        if (p.gunshipCd <= 0) {
          p.gunshipCd = st.gunshipCd;
          p.gunshipFlash = 0.18;
          for (let i = 0; i < 4; i++) {
            const pick = groundTargets[i % groundTargets.length].target;
            const side = i % 2 === 0 ? -1.0 : 1.0;
            const isHowitzer = i < 2;
            const origin = vAdd(p.pos, vAdd(vMul(p.right, side * 1.1), vMul(p.up, -0.75)));
            const dir = vNorm(vSub(pick.pos, origin));
            const spd = isHowitzer ? 125.0 : 175.0;
            const dmg = isHowitzer ? st.gunshipDmg * 1.25 : st.gunshipDmg * 0.45;
            this.projectiles.push(createProjectile('player', origin, vMul(dir, spd), 2.4, isHowitzer ? 'boss_titan' : 'player_bullet', dmg));
          }
          this.events.emit('gunship_fire', { pos: p.pos });
        }
      } else {
        p.gunshipHasTarget = false;
      }
    }

    // Update falling bombs
    for (const bm of this.bombs) {
      if (!bm.alive) continue;
      bm.life -= dt;
      if (bm.life <= 0) {
        bm.alive = false;
        continue;
      }
      bm.prevPos = [...bm.pos];
      bm.vel[1] -= 34.0 * dt;
      bm.pos = vAdd(bm.pos, vMul(bm.vel, dt));

      const gY = getIslandGroundHeight(bm.pos[0], bm.pos[2]);
      const floorY = gY !== null ? gY : 0.3;
      let detonate = bm.pos[1] <= floorY;
      if (!detonate && this.boss && this.boss.alive) {
        const b = this.boss;
        const segA = vSub(b.pos, vMul(b.fwd, b.halfLen || 0));
        const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen || 0));
        const hitR = b.kind === 'battleship' ? (b.halfW + 4.0) : ((b.radius || 12) + 4.0);
        if (distPointToSegment(bm.pos, segA, segB) < hitR) {
          detonate = true;
        }
      }
      if (!detonate) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (e.kind === 'boat') {
            const segA = vSub(e.pos, vMul(e.fwd, e.halfLen || 8));
            const segB = vAdd(e.pos, vMul(e.fwd, e.halfLen || 8));
            if (bm.pos[1] < (e.height || 5.0) + 4.0 && distPointToSegment([bm.pos[0], 0.0, bm.pos[2]], segA, segB) < (e.halfW || 4) + 3.0) {
              detonate = true;
              break;
            }
          } else if (vLen(vSub(bm.pos, e.pos)) < 5.5) {
            detonate = true;
            break;
          }
        }
      }
      if (detonate) {
        bm.alive = false;
        this.applyAreaExplosionDamage(bm.pos, bm.splashRadius, bm.damage, true);
      }
    }
    this.bombs = this.bombs.filter((b) => b.alive);

    // Update Warp wormholes
    for (const wh of this.wormholes) wh.timer -= dt;
    this.wormholes = this.wormholes.filter((wh) => wh.timer > 0);
  }

  /** Deals AoE splash damage to enemies & boss (used by Davy-Cone giant rocket & Bomber-Body bombs). */
  applyAreaExplosionDamage(center, radius, damage, isBomb = false) {
    const surf = getSurfaceType(center[0], center[2]);
    const hitWater = center[1] <= 3.5 && (surf === 'water' || surf === 'lagoon' || surf === 'surf');
    if (isBomb && hitWater) {
      this.waterPlumes.push(createWaterPlume([center[0], 0, center[2]], 2.0, 3.3));
      this.spawnWaterSplash(center, false, true);
      for (let i = 0; i < 24; i++) {
        const ang = randRange(0, Math.PI * 2);
        const spdH = randRange(1.5, 11.5);
        this.addParticle(
          [center[0] + randRange(-2.5, 2.5), 0.8, center[2] + randRange(-2.5, 2.5)],
          [Math.cos(ang) * spdH, randRange(22.0, 46.0), Math.sin(ang) * spdH],
          'splash',
          randRange(0.95, 1.75),
        );
      }
      if (this.plane?.pos) {
        const dist = vLen(vSub(center, this.plane.pos));
        const shake = Math.max(0, Math.min(0.6, (1 - dist / 145) * 0.48));
        if (shake > 0.04) this.hitShake = Math.max(this.hitShake, shake);
      }
      this.events.emit('explosion', { pos: center, scale: 2.0, style: 'bomb_water' });
    } else if (isBomb) {
      const scale = Math.min(4.2, Math.max(2.1, radius / 10.5));
      this.spawnExplosionFx(center, scale, 1.15, 'bomb_blast');
      if (center[1] <= 3.5) {
        this.spawnLandImpact(center, true);
      }
    } else {
      const scale = Math.min(4.2, Math.max(1.8, radius / 12.0));
      this.spawnExplosionFx(center, scale, 0.95);
      if (center[1] <= 3.5) {
        if (hitWater) {
          this.spawnWaterSplash(center, true, radius >= 24);
        } else {
          this.spawnLandImpact(center, true);
        }
      }
    }
    if (this.boss && this.boss.alive) {
      const b = this.boss;
      const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
      const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
      if (distPointToSegment(center, segA, segB) < radius + (b.radius || b.halfW || 8)) {
        b.hp -= damage;
        b.hitFlash = 0.25;
        if (b.hp <= 0) this.destroyBoss();
      }
    }
    for (const e of this.enemies) {
      if (!e.alive || e.crashing) continue;
      if (vLen(vSub(e.pos, center)) <= radius + (e.kind === 'boat' ? 10 : 4)) {
        e.hp -= damage;
        e.hitFlash = 0.2;
        if (e.hp <= 0) {
          this.onEnemyKilled(e);
          if (e.kind === 'boat') {
            e.alive = false;
            this.spawnShipDestructionFx(e);
          } else if (e.kind === 'sam') {
            e.alive = false;
            this.spawnSamDestructionFx(e.pos);
          } else {
            e.alive = false;
            this.spawnExplosionFx(e.pos, 1.7);
          }
        }
      }
    }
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
    const st = this.roguelite.stats;
    const worldDt = p.timeFreezeTimer > 0 ? 0.0 : dt;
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

    this.updateAutoSystems(dt, worldDt);
    this.updateXpOrbs(dt);

    if (st.hasHoming && p.missiles < p.maxMissiles) {
      p.missileRecharge += dt;
      if (p.missileRecharge >= st.homingReload) {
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
            if (p.trickTimer < 0.28) {
              const kickAng = -2.35 * dt;
              p.fwd = rotateAxis(p.fwd, p.right, kickAng);
              p.up = rotateAxis(p.up, p.right, kickAng);
            }

            // Vektoring-thruster Drift-Energiebehalt reduces braking deceleration during drift!
            const bleedRate = (!inp.boost ? 15.0 : 8.5) / Math.max(0.5, st.driftRetentionScale);
            p.speed = Math.max(PLAYER.SPEED_STALL_MIN, p.speed - bleedRate * dt);
            const ag = st.driftAgilityScale * st.turnRateScale;

            const rawPitch = inp.useDirectAim
              ? (Math.abs(inp.aimY) > 0.12 ? clamp(inp.aimY, -1.0, 1.0) : 0.0)
              : (inp.up ? 1.0 : 0.0);
            const pitchIn = (!inp.useDirectAim && inp.kbInvertY) ? -rawPitch : rawPitch;
            if (pitchIn !== 0.0) {
              const pitchAng = -pitchIn * 2.5 * ag * dt;
              p.fwd = rotateAxis(p.fwd, p.right, pitchAng);
              p.up = rotateAxis(p.up, p.right, pitchAng);
            }

            const yawIn = inp.useDirectAim
              ? (Math.abs(inp.aimX) > 0.12 ? clamp(inp.aimX, -1.0, 1.0) : 0.0)
              : ((inp.right ? 1.0 : 0.0) - (inp.left ? 1.0 : 0.0));
            if (yawIn !== 0.0) {
              const yawAng = yawIn * 2.35 * ag * dt;
              p.fwd = rotateAxis(p.fwd, p.up, yawAng);
              p.right = rotateAxis(p.right, p.up, yawAng);
            }

            const rollIn = (inp.rollL ? 1.0 : 0.0) - (inp.rollR ? 1.0 : 0.0);
            if (rollIn !== 0.0) {
              const rollAng = rollIn * 3.1 * ag * dt;
              p.up = rotateAxis(p.up, p.fwd, rollAng);
              p.right = rotateAxis(p.right, p.fwd, rollAng);
            }
            p.turnInputX = yawIn;
            p.turnInputY = pitchIn;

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
          const blend = 1.0 - Math.exp(-6.5 * dt);
          p.driftVec = vNorm(vLerp(p.driftVec, p.fwd, blend));
          p.sinkVel *= Math.exp(-7.0 * dt);
          p.speed = Math.min(st.cruiseSpeed, p.speed + 38.0 * dt);
          const driftMove = vSub(vMul(p.driftVec, p.speed), [0.0, p.sinkVel, 0.0]);
          p.pos = vAdd(p.pos, vMul(driftMove, dt));
          if (vDot(p.driftVec, p.fwd) > 0.96 || p.trickTimer > 0.55) {
            p.sinkVel = 0.0;
            p.cobraRoll = 0.0;
            p.cobraAngle = 0.0;
            p.trick = null;
          }
        }

        const df = vNorm(p.fwd);
        p.chaseDir = [...df];
        p.chaseUp = vNorm([...p.up]);
        p.chaseYaw = Math.atan2(df[0], df[2]);
        p.chasePitch = Math.asin(clamp(df[1], -1, 1));
        p.chaseX = 0.0;
        p.chaseY = 0.0;
        p.retX = 0.0;
        p.retY = 0.0;

        const camTargetFwd = vNorm(vLerp(p.driftVec, p.fwd, 0.45));
        const camLerp = 1.0 - Math.exp(-7.5 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, camTargetFwd, camLerp));
        const cobraCamUp = vDot(p.up, p.trickBaseUp) < 0.15 ? p.up : p.trickBaseUp;
        this.camUp = vNorm(vLerp(this.camUp, cobraCamUp, camLerp));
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
        const tf = vNorm(p.fwd);
        p.chaseDir = [...tf];
        p.chaseUp = [...p.up];
        p.chaseYaw = Math.atan2(tf[0], tf[2]);
        p.chasePitch = Math.asin(clamp(tf[1], -1, 1));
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
      const tr = st.turnRateScale || 1.0;
      if (p.controlStyle === 'chase') {
        const desiredDir = p.chaseDir ? vNorm(p.chaseDir) : [...p.fwd];
        const localX = vDot(desiredDir, p.right);
        const localY = vDot(desiredDir, p.up);
        const backDot = vDot(desiredDir, p.fwd);
        p.turnInputX = clamp(localX * 2.0, -1, 1);
        p.turnInputY = clamp(localY * 2.0, -1, 1);

        const loopBoost = backDot < 0 ? (localY >= 0 ? 1 : -1) : 0;
        const pitchRate = clamp((localY * 6.2 + loopBoost * 2.8) * tr, -3.9 * tr, 3.9 * tr);
        const yawRate = clamp(localX * 4.6 * tr, -2.9 * tr, 2.9 * tr);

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
          const cuRef = p.chaseUp ? vNorm(p.chaseUp) : [0.0, 1.0, 0.0];
          const loopingOrVertical = Math.abs(p.fwd[1]) > 0.72 || Math.abs(localY) > 0.25 || cuRef[1] < 0.35 || p.up[1] < 0.35;
          if (!loopingOrVertical) {
            const horizRight = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
            const horizUp = vCross(p.fwd, horizRight);
            const turnErrX = vDot(desiredDir, horizRight);
            const bankAngle = clamp(turnErrX * 2.2, -1.15, 1.15);
            const desiredUp = vAdd(
              vMul(horizUp, Math.cos(bankAngle)),
              vMul(horizRight, Math.sin(bankAngle)),
            );
            const rollBlend = 1.0 - Math.exp(-5.5 * dt);
            p.up = vNorm(vLerp(p.up, desiredUp, rollBlend));
          } else {
            const projUp = vSub(cuRef, vMul(p.fwd, vDot(cuRef, p.fwd)));
            if (vLen(projUp) > 0.12) {
              p.up = vNorm(vLerp(p.up, vNorm(projUp), 1.0 - Math.exp(-6.5 * dt)));
            }
          }
        }
      } else {
        const aimDir = this.getAimDir();
        const localX = vDot(aimDir, p.right);
        const localY = vDot(aimDir, p.up);
        p.turnInputX = clamp(localX * 2.2, -1, 1);
        p.turnInputY = clamp(localY * 2.2, -1, 1);

        const pitchRate = localY * 4.8 * tr;
        const yawRate = localX * 3.8 * tr;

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

      if (p.speed < PLAYER.SPEED_SINK_THRESH) {
        p.sinkVel = Math.min(10.0, p.sinkVel + (PLAYER.SPEED_SINK_THRESH - p.speed) * 0.6 * dt);
      } else {
        p.sinkVel *= Math.exp(-6.0 * dt);
      }

      p.pos = vAdd(p.pos, vSub(vMul(p.fwd, p.speed * dt), [0.0, p.sinkVel * dt, 0.0]));

      if (p.speed > 72.0 && Math.random() < 0.65) {
        for (const side of [-1.9, 1.9]) {
          const wingP = vAdd(p.pos, vAdd(vMul(p.right, side), vMul(p.fwd, -1.0)));
          this.addParticle(wingP, [0.0, 0.0, 0.0], 'contrail', 0.55);
        }
      }

      if (p.controlStyle === 'chase') {
        const camGoal = p.chaseDir ? vNorm(vLerp(p.fwd, p.chaseDir, 0.55)) : p.fwd;
        const camUpRef = p.chaseUp ? vNorm(p.chaseUp) : p.up;
        const camUpProj = vSub(camUpRef, vMul(camGoal, vDot(camUpRef, camGoal)));
        const camUpGoal = vLen(camUpProj) > 0.12 ? vNorm(camUpProj) : p.up;
        const camLerp = 1.0 - Math.exp(-11.0 * dt);
        this.camFwd = vNorm(vLerp(this.camFwd, camGoal, camLerp));
        this.camUp = vNorm(vLerp(this.camUp, camUpGoal, camLerp));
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
      if (!this.gameOver) {
        const gHere = getIslandGroundHeight(p.pos[0], p.pos[2]) ?? 0;
        p.pos[1] = Math.max(p.pos[1] + 18.0, gHere + 18.0);
        p.sinkVel = 0.0;
        p.fwd = vNorm([p.fwd[0], Math.max(0.35, Math.abs(p.fwd[1])), p.fwd[2]]);
        orthonormalize(p);
        if (p.controlStyle === 'chase') {
          p.chaseDir = vNorm([...p.fwd]);
          p.chaseUp = vNorm([...p.up]);
          p.chasePitch = Math.asin(clamp(p.fwd[1], -1, 1));
          p.chaseYaw = Math.atan2(p.fwd[0], p.fwd[2]);
        }
      }
      return;
    }

    // Water surface contact: SMOOTH HOVER / SKIM (no jarring bounce!) + continuous light spray
    if (p.pos[1] <= PLAYER.MIN_ALT + 0.05) {
      const surf = getSurfaceType(p.pos[0], p.pos[2]);
      if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
        if (p.sinkVel > 8.0 || p.fwd[1] < -0.45) {
          this.spawnWaterSplash(p.pos, true, false);
        } else if (Math.random() < 0.55) {
          const sprayP = [p.pos[0] + randRange(-1.4, 1.4), 0.35, p.pos[2] + randRange(-1.4, 1.4)];
          this.addParticle(sprayP, [randRange(-3, 3), randRange(2.5, 6.5), randRange(-3, 3)], 'splash', 0.42);
        }
      }
      p.sinkVel = 0.0;
      p.pos[1] = PLAYER.MIN_ALT;
      if (p.trick !== 'cobra' && p.fwd[1] < 0.0) {
        const hoverBlend = 1.0 - Math.exp(-10.0 * dt);
        p.fwd = vNorm([p.fwd[0], p.fwd[1] * (1.0 - hoverBlend), p.fwd[2]]);
        p.right = vNorm(vCross([0.0, 1.0, 0.0], p.fwd));
        p.up = vCross(p.fwd, p.right);
      }
      if (p.controlStyle === 'chase' && p.chaseDir && p.chaseDir[1] < 0.0) {
        const cb = 1.0 - Math.exp(-10.0 * dt);
        p.chaseDir = vNorm([p.chaseDir[0], p.chaseDir[1] * (1.0 - cb), p.chaseDir[2]]);
        p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
        if (p.chaseY < 0) p.chaseY = 0;
      }
    } else if (Number.isFinite(st.maxAlt) && p.pos[1] > st.maxAlt) {
      p.pos[1] = st.maxAlt;
    }

    // -----------------------------------------------------
    // 3. Target Lock-On (ALWAYS active once Radar-Cone is installed!)
    // -----------------------------------------------------
    if (p.lockEnabled && st.hasRadarCone) {
      const aimDir = p.controlStyle === 'chase' ? p.fwd : this.getAimDir();
      const candidates = [];
      for (const e of this.enemies) {
        if (e.alive && !e.crashing) candidates.push(e);
      }
      if (this.boss && this.boss.alive) candidates.push(this.boss);

      let best = null;
      let bestDot = PLAYER.LOCK_MIN_DOT;
      const maxLockDist = st.lockRange || PLAYER.LOCK_MAX_DIST;
      for (const cand of candidates) {
        const rel = vSub(cand.pos, p.pos);
        const d = vLen(rel);
        if (d > PLAYER.LOCK_MIN_DIST && d < maxLockDist) {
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
    // 5. Boss Update (frozen when Time-Booster is active!)
    // -----------------------------------------------------
    if (this.boss && this.boss.dying) {
      const b = this.boss;
      b.destroyTimer = (b.destroyTimer || 0) + dt;
      const dur = b.destroyDuration || 5.6;
      const dp = Math.min(1, b.destroyTimer / dur);

      // Sink down toward the ocean surface while drifting slightly forward
      if (b.pos[1] > 3.2) {
        const sinkRate = 9.5 + dp * 13.5;
        b.pos[1] = Math.max(3.2, b.pos[1] - sinkRate * dt);
      }
      const driftSpd = (b.speed || 12) * Math.max(0, 1 - dp) * 0.45;
      b.pos[0] += b.fwd[0] * driftSpd * dt;
      b.pos[2] += b.fwd[2] * driftSpd * dt;

      // Impact splash on first stern ocean contact, then secondary bow splash
      if (b.pos[1] <= 12.0 && !b.sternSplashed) {
        b.sternSplashed = true;
        const stern = vAdd(b.pos, vMul(b.fwd, -16));
        this.spawnWaterSplash([stern[0], 0.5, stern[2]], false, true);
        this.waterPlumes.push(createWaterPlume([stern[0], 0, stern[2]], 1.2, 2.5));
      }
      if (b.pos[1] <= 4.2 && !b.splashed) {
        b.splashed = true;
        this.spawnWaterSplash([b.pos[0], 0.5, b.pos[2]], false, true);
        this.waterPlumes.push(createWaterPlume([b.pos[0], 0, b.pos[2]], 1.45, 3.0));
      }

      // Continuous thick black smoke & rising flames along the burning, buckling spine
      if (Math.random() < 0.75) {
        const u = randRange(-20, 20);
        const sp = vAdd(b.pos, vMul(b.fwd, u));
        this.addParticle(
          [sp[0] + randRange(-4, 4), sp[1] + randRange(-2, 5), sp[2] + randRange(-4, 4)],
          [randRange(-3, 3), randRange(6, 16), randRange(-3, 3)],
          Math.random() < 0.65 ? 'smoke' : 'fire',
          randRange(1.2, 2.5),
        );
      }

      // Staggered hull blasts progressing from stern toward bow
      b.nextBlastT = (b.nextBlastT ?? 0) - dt;
      if (b.nextBlastT <= 0 && !b.finalExploded) {
        b.nextBlastT = randRange(0.26, 0.46);
        const frontZ = -18 + (1 - Math.min(1, dp * 1.15)) * 36;
        const u = Math.max(-22, Math.min(22, frontZ + randRange(-10, 10)));
        const bp = vAdd(b.pos, vMul(b.fwd, u));
        bp[1] += randRange(-1.5, 4.8);
        this.spawnExplosionFx(bp, randRange(1.05, 1.85), 0.72, 'normal');
        for (let i = 0; i < 6; i++) {
          this.addParticle(
            [bp[0] + randRange(-2.5, 2.5), bp[1] + randRange(-1, 2), bp[2] + randRange(-2.5, 2.5)],
            [randRange(-3.5, 3.5), randRange(8, 19), randRange(-3.5, 3.5)],
            i < 4 ? 'smoke' : 'fire',
            randRange(1.2, 2.2),
          );
        }
      }

      // Final cataclysmic detonation on the ocean surface
      if (b.destroyTimer >= dur && !b.finalExploded) {
        b.finalExploded = true;
        this.hitShake = 1.0;
        this.spawnWaterSplash([b.pos[0], 0.5, b.pos[2]], false, true);
        this.waterPlumes.push(createWaterPlume([b.pos[0], 0, b.pos[2]], 2.1, 3.6));
        for (const u of [-24, -12, 0, 12, 24]) {
          const ep = vAdd(b.pos, vMul(b.fwd, u));
          ep[1] = Math.max(2.5, ep[1] + randRange(0, 4.5));
          this.spawnExplosionFx(ep, randRange(3.0, 3.8), 1.35, 'bomb_blast');
        }
        this.events.emit('boss_final_explosion', { kind: b.kind, pos: [...b.pos] });
        this.boss = null;
      }
    } else if (this.boss && this.boss.alive && worldDt <= 0 && st.hasBulletpoint) {
      const b = this.boss;
      const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
      const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
      const hitBoss = b.kind === 'zeppelin'
        ? distPointToSegment(p.pos, segA, segB) < b.radius + 1.8 && vDot(p.fwd, vNorm(vSub(b.pos, p.pos))) > 0.35
        : p.pos[1] < 13.5 && distPointToSegment([p.pos[0], 0.0, p.pos[2]], segA, segB) < b.halfW + 2.5;
      if (hitBoss) {
        b.hp -= st.ramDamage;
        b.hitFlash = 0.28;
        this.spawnExplosionFx(p.pos, 2.2);
        this.showMsg(`RAMMANGRIFF! -${Math.round(st.ramDamage)} HP`, 1.2);
        if (b.hp <= 0) this.destroyBoss();
        if (b.kind === 'zeppelin') {
          p.pos = vAdd(p.pos, vMul(vNorm(vSub(p.pos, b.pos)), 10.0));
        } else {
          p.pos[1] = 18.0;
        }
      }
    } else if (this.boss && this.boss.alive && worldDt > 0) {
      const b = this.boss;
      b.age += worldDt;
      if (b.hitFlash > 0) b.hitFlash -= worldDt;
      b.shootTimer -= worldDt;
      b.spawnEscortTimer -= worldDt;

      if (b.hp < b.maxHp * 0.55 && Math.random() < 0.35) {
        const smokeP = vAdd(b.pos, vMul(b.fwd, randRange(-b.halfLen * 0.6, b.halfLen * 0.6)));
        smokeP[1] += 5.0;
        this.addParticle(smokeP, [randRange(-2, 2), randRange(6, 12), randRange(-2, 2)], 'smoke', 1.2);
      }

      const updateBossTurrets = (shotSpd, barrelLen, style, baseCd) => {
        if (!b.turrets) return;
        for (const t of b.turrets) {
          t.cd -= worldDt;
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

          const maxRange = Math.min(b.kind === 'zeppelin' ? 195.0 : 225.0, st.hasStealth ? st.stealthDist : 9999);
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
            this.projectiles.push(createProjectile('enemy', muzzlePos, vMul(tDir, shotSpd), b.kind === 'zeppelin' ? 3.8 : 4.1, style, b.kind === 'zeppelin' ? 20 : 24));
            this.addParticle(muzzlePos, vMul(tDir, 8.0), 'smoke', 0.45);
            this.events.emit('boss_cannon', { kind: b.kind, pos: muzzlePos });
          }
        }
      };

      if (b.kind === 'zeppelin') {
        const toP = vSub([p.pos[0], b.pos[1], p.pos[2]], b.pos);
        const dHoriz = vLen(toP);
        if (dHoriz > 115.0) b.fwd = vNorm(vLerp(b.fwd, vNorm(toP), 0.35 * worldDt));
        else b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 0.18 * worldDt);
        b.right = vNorm(vCross([0.0, 1.0, 0.0], b.fwd));
        b.pos = vAdd(b.pos, vMul(b.fwd, b.speed * worldDt));

        updateBossTurrets(80.0, 4.6, 'boss_goliath', Math.max(1.2, 2.2 - this.zepLevel * 0.1));

        if (b.spawnEscortTimer <= 0 && this.enemies.length < 5) {
          b.spawnEscortTimer = 8.0;
          this.enemies.push(createEnemy('fighter', vSub(b.pos, [0.0, 12.0, 0.0])));
        }

        const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
        const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
        if (distPointToSegment(p.pos, segA, segB) < b.radius + 1.8) {
          if (st.hasBulletpoint && vDot(p.fwd, vNorm(vSub(b.pos, p.pos))) > 0.35) {
            b.hp -= st.ramDamage;
            b.hitFlash = 0.28;
            this.spawnExplosionFx(p.pos, 2.2);
            this.showMsg(`RAMMANGRIFF! -${Math.round(st.ramDamage)} HP`, 1.2);
            if (b.hp <= 0) this.destroyBoss();
            if (Math.random() > st.ramSelfReduce) this.damagePlayer('RAMM-RÜCKSTOSS!', false, 22);
          } else {
            this.damagePlayer('ZEPPELIN-KOLLISION!', false, 28);
          }
          const push = vNorm(vSub(p.pos, b.pos));
          p.pos = vAdd(p.pos, vMul(push, 10.0));
        }
      } else {
        const ahead = vAdd(b.pos, vMul(b.fwd, 48.0));
        const aheadSurf = getSurfaceType(ahead[0], ahead[2]);
        if (aheadSurf !== 'water' && aheadSurf !== 'lagoon') {
          b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 1.4 * worldDt);
        } else {
          const toP = vSub([p.pos[0], 0.0, p.pos[2]], b.pos);
          const dHoriz = vLen(toP);
          if (dHoriz > 140.0) b.fwd = vNorm(vLerp(b.fwd, vNorm(toP), 0.28 * worldDt));
          else b.fwd = rotateAxis(b.fwd, [0.0, 1.0, 0.0], 0.14 * worldDt);
        }
        b.right = vNorm(vCross([0.0, 1.0, 0.0], b.fwd));
        b.pos = vAdd(b.pos, vMul(b.fwd, b.speed * worldDt));

        updateBossTurrets(86.0, 6.8, 'boss_titan', Math.max(1.35, 2.4 - this.shipLevel * 0.12));

        if (b.spawnEscortTimer <= 0 && this.enemies.length < 5) {
          b.spawnEscortTimer = 8.5;
          this.enemies.push(createEnemy('fighter', [b.pos[0], 24.0, b.pos[2]]));
        }

        const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
        const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
        if (p.pos[1] < 13.5 && distPointToSegment([p.pos[0], 0.0, p.pos[2]], segA, segB) < b.halfW + 2.5) {
          if (st.hasBulletpoint) {
            b.hp -= st.ramDamage;
            b.hitFlash = 0.28;
            this.spawnExplosionFx(p.pos, 2.2);
            this.showMsg(`RAMMANGRIFF! -${Math.round(st.ramDamage)} HP`, 1.2);
            if (b.hp <= 0) this.destroyBoss();
            if (Math.random() > st.ramSelfReduce) this.damagePlayer('RAMM-RÜCKSTOSS!', false, 22);
          } else {
            this.damagePlayer('SCHIFFS-KOLLISION!', false, 28);
          }
          p.pos[1] = 18.0;
        }
      }
    }

    // -----------------------------------------------------
    // 6. Regular Enemies (frozen when Time-Booster is active!)
    // -----------------------------------------------------
    if (worldDt > 0) {
      this.spawnTimer -= worldDt;
      const maxEnemies = this.boss ? 5 : Math.min(13, 6 + this.wave * 2);
      if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies) {
        this.spawnEnemy();
        this.spawnTimer = Math.max(0.7, 2.0 - this.wave * 0.1);
      }
    }

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (worldDt <= 0) {
        // Still allow Bulletpoint-Cone ramming during Time-Stop!
        const dFrozen = vLen(vSub(p.pos, e.pos));
        if (dFrozen < (e.kind === 'boat' ? 7.5 : 5.2)) {
          if (st.hasBulletpoint) {
            e.hp -= st.ramDamage;
            this.spawnExplosionFx(e.pos, 1.5);
            if (e.hp <= 0) {
              this.onEnemyKilled(e);
              e.alive = false;
              if (e.kind === 'boat') this.spawnShipDestructionFx(e);
              else if (e.kind === 'sam') this.spawnSamDestructionFx(e.pos);
            }
          }
        }
        continue;
      }
      e.age += worldDt;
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
        const stealthVisibleAir = !st.hasStealth || dist <= st.stealthDist;
        if (e.evadeCooldown > 0) e.evadeCooldown -= dt;

        // Randomized last-second evasion state machine (no more head-on kamikaze ramming!)
        if (stealthVisibleAir) {
          if (e.aiState === 'approach') {
            if (dist < (e.evadeDist || 40) && e.evadeCooldown <= 0) {
              e.aiState = 'evade';
              e.evadeTimer = randRange(0.95, 1.65);
              const away = vNorm(vSub(e.pos, p.pos));
              const sideSign = Math.random() < 0.5 ? -1.0 : 1.0;
              const sideVec = vNorm(vCross([0.0, 1.0, 0.0], away));
              const climb = randRange(0.32, 0.72) * (Math.random() < 0.25 && e.pos[1] > 32 ? -0.35 : 1.0);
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
            // Proactive sea-avoidance pull-up so enemy jets never dive toward the ocean!
            if (e.pos[1] < 24.0) {
              const urgency = clamp((24.0 - e.pos[1]) / 12.0, 0, 1);
              targetDir = vNorm([targetDir[0], Math.max(targetDir[1], 0.22 + urgency * 0.65), targetDir[2]]);
              turnRate = Math.max(turnRate, 2.6 + urgency * 1.8);
            }
            e.fwd = vNorm(vLerp(e.fwd, targetDir, Math.min(1.0, turnRate * dt)));
          }
        } else {
          // Player is stealthed beyond detection radius: patrol gently instead of homing in!
          e.fwd = vNorm(rotateAxis(e.fwd, [0.0, 1.0, 0.0], 0.25 * dt));
          if (e.pos[1] < 24.0) {
            e.fwd = vNorm([e.fwd[0], Math.max(e.fwd[1], 0.28), e.fwd[2]]);
          }
        }
        const turnLat = vDot(vSub(e.fwd, oldFwd), e.right);
        const horizR = vNorm(vCross([0.0, 1.0, 0.0], e.fwd));
        const horizU = vCross(e.fwd, horizR);
        const bank = clamp(turnLat * 18.0, -0.95, 0.95);
        const desiredU = vAdd(vMul(horizU, Math.cos(bank)), vMul(horizR, Math.sin(bank)));
        e.up = vNorm(vLerp(e.up, desiredU, Math.min(1.0, 5.5 * dt)));
        orthonormalize(e);

        e.pos = vAdd(e.pos, vMul(e.fwd, e.speed * (e.aiState === 'evade' ? 1.14 : 1.0) * dt));
        if (e.pos[1] < 11.5) {
          e.pos[1] = 11.5;
          if (e.fwd[1] < 0) e.fwd = vNorm([e.fwd[0], 0.12, e.fwd[2]]);
        }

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

        if (e.shootTimer <= 0 && distT > 18.0 && distT < Math.min(155.0, st.hasStealth ? st.stealthDist : 9999) && Math.abs(dyaw) < 0.35 && Math.abs(dpitch) < 0.35) {
          e.shootTimer = Math.max(1.25, 2.9 - this.wave * 0.1) + randRange(0.0, 0.9);
          t.recoil = 1.0;
          t.flash = 0.14;
          const cp = Math.cos(t.pitch);
          const tDir = vNorm(vAdd(
            vAdd(vMul(e.right, Math.sin(t.yaw) * cp), [0.0, Math.sin(t.pitch), 0.0]),
            vMul(e.fwd, Math.cos(t.yaw) * cp),
          ));
          const muzzlePos = vAdd(basePos, vMul(tDir, 3.3));
          this.projectiles.push(createProjectile('enemy', muzzlePos, vMul(tDir, shotSpd), 3.4, 'enemy_ship', 18));
          this.addParticle(muzzlePos, vMul(tDir, 6.0), 'gunsmoke', 0.32);
        }
      }

      const stealthVisible = !st.hasStealth || dist <= st.stealthDist;
      if (e.kind === 'sam') {
        // Stealth-thruster completely prevents enemy SAM lock-ons!
        if (
          !st.hasStealth &&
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
      } else if (e.kind === 'bunker' && stealthVisible && e.shootTimer <= 0 && dist > 18.0 && dist < 155.0) {
        e.shootTimer = Math.max(1.1, 2.8 - this.wave * 0.1) + randRange(0.0, 1.0);
        const shotSpd = 70.0;
        const firePos = [e.pos[0], e.pos[1] + 2.2, e.pos[2]];
        const leadPos = vAdd(p.pos, vMul(p.fwd, p.speed * (dist / shotSpd) * 0.6));
        const shotDir = vNorm(vSub(leadPos, firePos));
        this.projectiles.push(createProjectile('enemy', firePos, vMul(shotDir, shotSpd), 3.4, 'enemy_ship', 16));
      } else if ((e.kind === 'fighter' || e.kind === 'ace') && stealthVisible && e.shootTimer <= 0 && e.aiState === 'approach' && dist > 18.0 && dist < 155.0) {
        const shotSpd = 80.0;
        const firePos = vAdd(e.pos, vMul(e.fwd, 2.8));
        const leadPos = vAdd(p.pos, vMul(p.fwd, p.speed * (dist / shotSpd) * 0.55));
        const aimDir = vNorm(vSub(leadPos, firePos));
        if (vDot(e.fwd, aimDir) >= 0.93) {
          e.shootTimer = Math.max(1.1, 2.8 - this.wave * 0.1) + randRange(0.0, 1.0);
          this.projectiles.push(createProjectile('enemy', firePos, vMul(aimDir, shotSpd), 3.4, 'enemy_plane', 14));
        }
      }

      if (dist < (e.kind === 'boat' ? 6.5 : 4.5)) {
        if (st.hasBulletpoint && vDot(p.fwd, vNorm(vSub(e.pos, p.pos))) > 0.25) {
          e.hp -= st.ramDamage;
          e.hitFlash = 0.25;
          if (e.hp <= 0) {
            this.onEnemyKilled(e);
            e.alive = false;
            if (e.kind === 'boat') this.spawnShipDestructionFx(e);
            else if (e.kind === 'sam') this.spawnSamDestructionFx(e.pos);
            else this.spawnExplosionFx(e.pos, 1.8);
            this.showMsg(`RAMMANGRIFF! ZERSTÖRT!`, 1.0);
          } else {
            this.spawnExplosionFx(e.pos, 1.4);
            this.showMsg(`RAMMANGRIFF! -${Math.round(st.ramDamage)} HP`, 1.0);
          }
          if (Math.random() > st.ramSelfReduce) {
            this.damagePlayer('RAMM-RÜCKSTOSS!', false, 22);
          } else {
            p.invuln = Math.max(p.invuln, 0.45);
          }
        } else {
          e.alive = false;
          if (e.kind === 'boat') this.spawnShipDestructionFx(e);
          else if (e.kind === 'sam') this.spawnSamDestructionFx(e.pos);
          else this.spawnExplosionFx(e.pos, 1.6);
          this.damagePlayer('KOLLISION!', false, 22);
        }
      }
    }

    // -----------------------------------------------------
    // 7. Projectiles (Enemy projectiles freeze during Time-Stop!)
    // -----------------------------------------------------
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      const prDt = pr.owner === 'player' ? dt : worldDt;
      if (prDt <= 0) continue;

      pr.life -= prDt;
      if (pr.life <= 0) {
        pr.alive = false;
        continue;
      }
      pr.prevPos = [...pr.pos];
      pr.pos = vAdd(pr.pos, vMul(pr.vel, prDt));

      const terrainHit = hitsTerrainSwept(pr.prevPos, pr.pos, 0.35);
      if (terrainHit) {
        pr.alive = false;
        this.spawnLandImpact(terrainHit, false);
        continue;
      }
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
        const baseDmg = pr.damage || 1.0;
        if (this.boss && this.boss.alive) {
          const b = this.boss;
          const segA = vSub(b.pos, vMul(b.fwd, b.halfLen));
          const segB = vAdd(b.pos, vMul(b.fwd, b.halfLen));
          const hitR = b.kind === 'zeppelin' ? b.radius + 1.5 : b.halfW + 3.0;
          const wsCheck = b.weakspot ? this.getWeakspotWorldPos(b) : null;
          const hitWs = Boolean(wsCheck && distPointToSegment(wsCheck, pr.prevPos, pr.pos) < (b.weakspot.radius || 3.5) + 1.5);
          if (distPointToSegment(pr.pos, segA, segB) < hitR || hitWs) {
            pr.alive = false;
            const { dmg, crit } = this.computeWeakspotDamage(b, pr.pos, baseDmg, pr.prevPos);
            b.hp -= dmg;
            b.hitFlash = crit ? 0.18 : 0.08;
            this.spawnExplosionFx(pr.pos, crit ? 1.25 : 0.55, crit ? 0.62 : 0.65, crit ? 'crit' : 'normal');
            if (crit) {
              this.showMsg(`SCHWACHSTELLE! KRIT -${dmg.toFixed(1)}`, 0.7);
              this.events.emit('crit_hit', { pos: pr.pos });
            }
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
            const { dmg, crit } = this.computeWeakspotDamage(e, pr.pos, baseDmg, pr.prevPos);
            e.hp -= dmg;
            e.hitFlash = crit ? 0.2 : 0.1;
            if (crit) {
              this.showMsg(`KRIT-TREFFER!`, 0.55);
              this.events.emit('crit_hit', { pos: pr.pos });
            }
            if (e.hp <= 0) {
              this.onEnemyKilled(e);
              if (e.kind === 'boat') {
                e.alive = false;
                this.spawnShipDestructionFx(e);
                if (crit) this.spawnExplosionFx(pr.pos, 1.05, 0.58, 'crit');
              } else if (e.kind === 'sam') {
                e.alive = false;
                this.spawnSamDestructionFx(e.pos);
                if (crit) this.spawnExplosionFx(pr.pos, 1.05, 0.58, 'crit');
              } else if ((e.kind === 'fighter' || e.kind === 'ace') && e.pos[1] > 10.0) {
                e.crashing = true;
                this.spawnExplosionFx(e.pos, crit ? 1.2 : 0.9, 0.65, crit ? 'crit' : 'normal');
              } else {
                e.alive = false;
                this.spawnExplosionFx(e.pos, crit ? 1.65 : 1.35, 0.7, crit ? 'crit' : 'normal');
              }
            } else {
              this.spawnExplosionFx(pr.pos, crit ? 1.05 : 0.45, crit ? 0.58 : 0.65, crit ? 'crit' : 'normal');
              this.events.emit('hit', { pos: pr.pos });
            }
            break;
          }
        }
      } else {
        if (distPointToSegment(p.pos, pr.prevPos, pr.pos) < 3.2) {
          pr.alive = false;
          if (p.dodgeInvuln > 0) {
            this.showMsg('AUSGEWICHEN!', 0.7);
            this.events.emit('dodge', {});
          } else {
            this.damagePlayer('TREFFER!', false, pr.damage || 14);
          }
        }
      }
    }

    // -----------------------------------------------------
    // 8. Player Missiles (Homing, Ant-Swarm & Davy Giant Rocket!)
    // -----------------------------------------------------
    for (const m of this.missiles) {
      if (!m.alive) continue;
      m.life -= dt;
      if (m.life <= 0) {
        m.alive = false;
        if (m.kind === 'davy') this.applyAreaExplosionDamage(m.pos, m.splashRadius || 28, m.damage || 24);
        else this.spawnExplosionFx(m.pos, m.kind === 'ant' ? 0.9 : 1.5);
        continue;
      }

      const target = this.getTargetById(m.targetId);
      if (target) {
        const tPos = target.kind === 'battleship' ? [target.pos[0], 3.5, target.pos[2]] : target.pos;
        const desired = vNorm(vSub(tPos, m.pos));
        m.fwd = vNorm(vLerp(m.fwd, desired, Math.min(1.0, (m.turnRate || 4.2) * dt)));
      }

      m.prevPos = [...m.pos];
      m.pos = vAdd(m.pos, vMul(m.fwd, m.speed * dt));
      m.smokeTimer -= dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = m.kind === 'ant' ? 0.06 : 0.03;
        this.addParticle(m.pos, [randRange(-1, 1), randRange(-1, 1), randRange(-1, 1)], 'smoke', m.kind === 'ant' ? 0.4 : 0.65);
      }

      const mTerrainHit = hitsTerrainSwept(m.prevPos, m.pos, 0.5);
      if (mTerrainHit || m.pos[1] <= 0.2) {
        const hitPos = mTerrainHit || m.pos;
        m.alive = false;
        if (m.kind === 'davy') {
          this.applyAreaExplosionDamage(hitPos, m.splashRadius || 28, m.damage || 24);
        } else if (mTerrainHit) {
          this.spawnLandImpact(hitPos, true);
          this.spawnExplosionFx(hitPos, m.kind === 'ant' ? 1.1 : 2.0);
        } else {
          const surf = getSurfaceType(m.pos[0], m.pos[2]);
          if (surf === 'water' || surf === 'lagoon' || surf === 'surf') {
            this.spawnWaterSplash(m.pos, true, false);
          } else {
            this.spawnLandImpact(m.pos, true);
          }
          this.spawnExplosionFx(m.pos, m.kind === 'ant' ? 1.1 : 2.0);
        }
        continue;
      }

      if (this.boss && this.boss.alive) {
        const zb = this.boss;
        const segA = vSub(zb.pos, vMul(zb.fwd, zb.halfLen));
        const segB = vAdd(zb.pos, vMul(zb.fwd, zb.halfLen));
        const hitR = zb.kind === 'zeppelin' ? zb.radius + 3.0 : zb.halfW + 4.5;
        if (distPointToSegment(m.pos, segA, segB) < hitR) {
          m.alive = false;
          if (m.kind === 'davy') {
            this.applyAreaExplosionDamage(m.pos, m.splashRadius || 28, m.damage || 24);
            this.showMsg(`DAVY-EINSCHLAG! (-${Math.round(m.damage)} HP)`, 1.5);
          } else {
            const dmg = m.damage || BOSSES.MISSILE_DAMAGE;
            zb.hp -= dmg;
            zb.hitFlash = 0.28;
            this.spawnExplosionFx(m.pos, m.kind === 'ant' ? 1.5 : 2.8, 0.85);
            this.showMsg(`RAKETENTREFFER AUF BOSS! (-${Math.round(dmg)} HP)`, 1.2);
            if (zb.hp <= 0) this.destroyBoss();
          }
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
          if (m.kind === 'davy') {
            this.applyAreaExplosionDamage(m.pos, m.splashRadius || 28, m.damage || 24);
          } else {
            const dmg = m.damage || 10.0;
            e.hp -= dmg;
            e.hitFlash = 0.2;
            if (e.hp <= 0) {
              if (!e.crashing) this.onEnemyKilled(e);
              e.alive = false;
              if (e.kind === 'boat') this.spawnShipDestructionFx(e);
              else if (e.kind === 'sam') this.spawnSamDestructionFx(e.pos);
              else this.spawnExplosionFx(e.pos, m.kind === 'ant' ? 1.3 : 1.9);
            } else {
              this.spawnExplosionFx(m.pos, 1.0);
            }
          }
          break;
        }
      }
    }

    // -----------------------------------------------------
    // 9. Enemy SAM Missiles (frozen during Time-Stop!)
    // -----------------------------------------------------
    if (worldDt > 0) {
      for (const sam of this.enemySams) {
        if (!sam.alive) continue;
        sam.life -= worldDt;
        if (sam.life <= 0) {
          sam.alive = false;
          this.spawnExplosionFx(sam.pos, 1.0);
          continue;
        }

        if (sam.distracted || st.hasStealth) {
          sam.distractTimer -= worldDt;
          if (sam.flarePos) {
            const desired = vNorm(vSub(sam.flarePos, sam.pos));
            sam.fwd = vNorm(vLerp(sam.fwd, desired, Math.min(1.0, 5.0 * worldDt)));
          }
          if (sam.distractTimer <= 0) {
            sam.alive = false;
            this.spawnExplosionFx(sam.pos, 1.2);
            continue;
          }
        } else {
          const desired = vNorm(vSub(p.pos, sam.pos));
          sam.fwd = vNorm(vLerp(sam.fwd, desired, Math.min(1.0, 2.3 * worldDt)));
        }

        const samPrev = [...sam.pos];
        sam.pos = vAdd(sam.pos, vMul(sam.fwd, sam.speed * worldDt));
        sam.smokeTimer -= worldDt;
        if (sam.smokeTimer <= 0) {
          sam.smokeTimer = 0.04;
          this.addParticle(sam.pos, [0.0, 1.0, 0.0], 'smoke', 0.7);
        }

        // Ignore terrain right at launch so SAMs clear their own island launcher cleanly
        if (sam.life < 6.1) {
          const sHit = hitsTerrainSwept(samPrev, sam.pos, 0.45);
          if (sHit) {
            sam.alive = false;
            this.spawnLandImpact(sHit, true);
            this.spawnExplosionFx(sHit, 1.2);
            continue;
          }
        }

        if (!sam.distracted && vLen(vSub(sam.pos, p.pos)) < 3.6) {
          sam.alive = false;
          if (p.dodgeInvuln > 0) {
            this.spawnExplosionFx(sam.pos, 1.2);
            this.showMsg('SAM AUSGEWICHEN!', 0.9);
            this.events.emit('dodge', { sam: true });
          } else {
            this.spawnExplosionFx(p.pos, 1.5);
            this.damagePlayer('SAM-RAKETENTREFFER!', false, 34);
          }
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
      } else if (pt.kind === 'dust') {
        const drag = Math.max(0, 1.0 - 1.65 * dt);
        pt.vel[0] *= drag;
        pt.vel[1] = pt.vel[1] * Math.max(0, 1.0 - 1.35 * dt) + 1.15 * dt;
        pt.vel[2] *= drag;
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
    const st = this.roguelite.stats;
    b.alive = false;
    const gained = this.addScore(b.points);
    this.spawnXpDrop(b.pos, b.kind, b.level || 1);
    if (!st.noNormalHeal) {
      this.plane.hp = Math.min(this.plane.maxHp, this.plane.hp + BOSSES.HEAL_ON_KILL);
    }
    if (st.hasCollectorTank && st.hpPerKill > 0) {
      this.plane.hp = Math.min(this.plane.maxHp, this.plane.hp + st.hpPerKill * 2.5);
    }
    this.hitShake = 0.9;

    if (b.kind === 'battleship') {
      this.mushroomClouds.push(createMushroomCloud(b.pos));
      this.spawnWaterSplash(b.pos, false, true);
      for (let u = -30; u <= 30; u += 10) {
        const epos = vAdd(b.pos, vMul(b.fwd, u));
        this.spawnExplosionFx([epos[0], 4.0, epos[2]], 2.8, 1.2);
      }
      this.showMsg(`ATOMARE DETONATION! „TITAN“ VERSENKT! +${gained}`, 3.8);
      this.events.emit('mushroom_cloud', { pos: b.pos });
      this.events.emit('boss_destroy', { kind: b.kind, gained });
      this.boss = null;
    } else {
      b.dying = true;
      b.destroyTimer = 0.0;
      b.destroyDuration = 5.6;
      b.nextBlastT = 0.16;
      b.finalExploded = false;
      b.sternSplashed = false;
      b.splashed = false;
      b.hitFlash = 0;
      // Initial ignition blast near the tail revealing the steel skeleton
      const tailPos = vAdd(b.pos, vMul(b.fwd, -14));
      this.spawnExplosionFx([tailPos[0], tailPos[1] + 2.5, tailPos[2]], 2.2, 0.9, 'crit');
      this.spawnExplosionFx([b.pos[0], b.pos[1] + 2.0, b.pos[2]], 1.8, 0.8, 'normal');
      this.showMsg(`„GOLIATH“ IN BRAND! +${gained}`, 3.6);
      this.events.emit('boss_destroy', { kind: b.kind, gained });
    }
  }

  damagePlayer(reason = 'TREFFER!', fatal = false, amount = 14) {
    const p = this.plane;
    const st = this.roguelite.stats;
    if (!fatal && (p.invuln > 0 || p.dodgeInvuln > 0)) return;
    const dmg = Math.max(1, Math.round(amount || 14));

    // Energy-Shield absorbs non-fatal damage first until shattered!
    if (!fatal && st.hasEnergyShield && p.shieldHp > 0) {
      const absorbed = Math.min(p.shieldHp, dmg);
      p.shieldHp = Math.max(0, p.shieldHp - absorbed);
      p.shieldRegenDelay = 3.2;
      if (p.shieldHp > 0) {
        p.invuln = 0.65;
        this.hitShake = 0.35;
        this.showMsg(`SCHILD -${absorbed} (${Math.ceil(p.shieldHp)}/${Math.round(p.shieldMaxHp)})`, 1.0);
        this.events.emit('shield_hit', { broken: false });
        return;
      }
      this.events.emit('shield_hit', { broken: true });
      const overflow = dmg - absorbed;
      if (overflow <= 0) {
        p.invuln = 0.85;
        this.hitShake = 0.45;
        this.showMsg('ENERGIESCHILD ZERBROCHEN!', 1.2);
        return;
      }
      this.showMsg('ENERGIESCHILD ZERBROCHEN!', 1.2);
      amount = overflow;
    }

    const finalDmg = fatal ? p.hp : Math.max(1, Math.round(amount));
    const nextHp = fatal ? 0 : Math.max(0, p.hp - finalDmg);
    // Heavy-Cockpit: survive lethal hits while charges remain!
    if (nextHp <= 0 && st.hasHeavyCockpit && p.heavyCharges > 0) {
      p.heavyCharges -= 1;
      p.hp = Math.min(p.maxHp || 100, 15);
      p.invuln = 2.4;
      this.hitShake = 0.9;
      this.showMsg(`HEAVY-COCKPIT! ÜBERLEBT (${p.heavyCharges}× ÜBRIG)`, 1.8);
      this.events.emit('shield_hit', { broken: false, heavySave: true });
      return;
    }

    p.hp = nextHp;
    p.invuln = PLAYER.INVULN_TIME;
    this.combo = 1;
    this.hitShake = fatal ? 1.0 : 0.6;
    this.showMsg(fatal ? reason : `${reason} -${finalDmg} HP`, fatal ? 2.0 : 1.2);
    this.events.emit('player_damage', { reason, hp: p.hp, amount: finalDmg });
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
      bombs: this.bombs,
      xpOrbs: this.xpOrbs,
      wormholes: this.wormholes,
      enemySams: this.enemySams,
      flares: this.flares,
      waterPlumes: this.waterPlumes,
      loadout: this.roguelite.loadout,
    };
  }
}
