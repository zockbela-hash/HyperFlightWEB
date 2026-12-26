// Pure headless Multiplayer VS Simulation (1v1 up to 4v4, FFA or Team Blau vs. Rot).
// Zero DOM / Three.js imports — runs identically inside Electron's embedded server or standalone Node.js.

import { CAMERA, ENEMIES, PLAYER, TILE_SIZE, TRICKS, WORLD } from '../core/constants.js';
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
  enemyHasVisibleWeakspot,
} from '../core/rogueliteCatalog.js';
import { getIslandGroundHeight, getSurfaceType, getTileIsland } from '../core/terrain.js';
import {
  createBomb,
  createEnemy,
  createEnemySAM,
  createExplosion,
  createFlare,
  createHomingMissile,
  createPlane,
  createProjectile,
  createWormhole,
  resetEntityIds,
  rollWeakspot,
} from './entities.js';
import { RogueliteState } from './rogueliteState.js';

export const DEFAULT_VS_RULES = {
  teamMode: 'ffa',       // 'ffa' | 'teams'
  maxPlayers: 4,         // 2..8 (up to 4v4)
  killLimit: 10,         // 0 = unlimited, else 3/5/10/15/20
  timeLimitSec: 180,     // 0 = unlimited, else seconds
  respawnSec: 3,         // 2..6
  maxWorkshopLevel: 0,   // 0 = unlimited, else max upgrade level per stat
  aiEnabled: false,
  samsEnabled: true,
};

export const JET_PALETTE = [
  '#38bdf8', // Sky Cyan
  '#ff4d4f', // Crimson
  '#34d399', // Emerald
  '#fbbf24', // Amber
  '#f472b6', // Magenta
  '#a3e635', // Lime
  '#fb923c', // Orange
  '#e2e8f0', // Arctic White
];

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function r2(n) {
  return Math.round(n * 100) / 100;
}
function rv(v) {
  return [r2(v[0]), r2(v[1]), r2(v[2])];
}
function r3(n) {
  return Math.round(n * 1000) / 1000;
}
function rv3(v) {
  return [r3(v[0]), r3(v[1]), r3(v[2])];
}

function safeNonNegNum(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export class VSSimulation {
  constructor(rules = {}) {
    this.rules = { ...DEFAULT_VS_RULES };
    this.setRules(rules);
    this.players = new Map(); // id -> playerState
    this.inputs = new Map();  // id -> latest input frame
    this.resetMatch();
  }

  setRules(nextRules = {}) {
    const prevCap = this.rules?.maxWorkshopLevel || 0;
    this.rules = {
      ...this.rules,
      ...nextRules,
      maxPlayers: clamp(safeNonNegNum(nextRules.maxPlayers, this.rules.maxPlayers), 2, 8),
      killLimit: safeNonNegNum(nextRules.killLimit, this.rules.killLimit),
      timeLimitSec: safeNonNegNum(nextRules.timeLimitSec, this.rules.timeLimitSec),
      respawnSec: clamp(safeNonNegNum(nextRules.respawnSec, this.rules.respawnSec), 1, 10),
      maxWorkshopLevel: Math.floor(safeNonNegNum(nextRules.maxWorkshopLevel, this.rules.maxWorkshopLevel)),
      teamMode: (nextRules.teamMode ?? this.rules.teamMode) === 'teams' ? 'teams' : 'ffa',
      aiEnabled: Boolean(nextRules.aiEnabled ?? this.rules.aiEnabled),
      samsEnabled: Boolean(nextRules.samsEnabled ?? this.rules.samsEnabled),
    };
    if (this.players && this.rules.maxWorkshopLevel !== prevCap && this.rules.maxWorkshopLevel > 0) {
      for (const ps of this.players.values()) {
        ps.rogue.clampToCap(this.rules.maxWorkshopLevel);
        this.syncPlayerRoguelite(ps);
      }
    }
  }

  addPlayer(id, name = 'PILOT', team = null, color = null, loadoutConfig = null) {
    const idx = this.players.size;
    let assignedTeam = team;
    if (!assignedTeam) {
      let blue = 0;
      let red = 0;
      for (const p of this.players.values()) {
        if (p.team === 'blue') blue++;
        else red++;
      }
      assignedTeam = blue <= red ? 'blue' : 'red';
    }
    const plane = createPlane(id);
    const rogue = new RogueliteState();
    if (loadoutConfig) {
      rogue.applyLoadoutConfig(loadoutConfig, this.rules.maxWorkshopLevel || 0);
    }
    const pState = {
      id,
      name: String(name || 'PILOT').slice(0, 14).toUpperCase(),
      team: assignedTeam,
      color: color || JET_PALETTE[idx % JET_PALETTE.length],
      kills: 0,
      deaths: 0,
      score: 0,
      alive: true,
      respawnTimer: 0,
      flashMsg: '',
      flashTimer: 0,
      prevToggleLock: false,
      prevMissileBtn: false,
      prevFlareBtn: false,
      prevBoostBtn: false,
      lastTapTime: { up: -10, down: -10, left: -10, right: -10 },
      camPos: [0, 34, -8.5],
      camFwd: [0, 0, 1],
      camUp: [0, 1, 0],
      camRight: [1, 0, 0],
      rogue,
      weakspot: rollWeakspot('player'),
      plane,
    };
    this.players.set(id, pState);
    this.spawnPlayer(pState, idx);
    return pState;
  }

  setPlayerLoadout(id, loadoutConfig) {
    const ps = this.players.get(id);
    if (!ps || !loadoutConfig) return;
    ps.rogue.applyLoadoutConfig(loadoutConfig, this.rules.maxWorkshopLevel || 0);
    this.syncPlayerRoguelite(ps, { refillVitals: true });
  }

  syncPlayerRoguelite(pState, { refillVitals = false } = {}) {
    const p = pState.plane;
    const s = pState.rogue.stats;
    p.maxHp = s.maxHp;
    if (refillVitals) p.hp = s.maxHp;
    else p.hp = Math.min(p.hp, s.maxHp);
    p.shieldMaxHp = s.shieldMaxHp;
    if (refillVitals) p.shieldHp = s.shieldMaxHp;
    else p.shieldHp = Math.min(p.shieldHp || 0, s.shieldMaxHp);
    p.heavyChargesMax = s.deathSaves;
    if (refillVitals) p.heavyCharges = s.deathSaves;
    else p.heavyCharges = Math.min(p.heavyCharges || 0, s.deathSaves);
    p.lockEnabled = s.hasRadarCone;
    if (!s.hasRadarCone) {
      p.lockedTargetId = null;
      p.lockTimer = 0;
    }
    p.selectedSecondary = pState.rogue.selectedSecondary;
    p.maxMissiles = s.hasHoming ? PLAYER.MAX_MISSILES : 0;
    if (refillVitals) p.missiles = p.maxMissiles;
    else p.missiles = Math.min(p.missiles || 0, p.maxMissiles);
  }

  removePlayer(id) {
    this.players.delete(id);
    this.inputs.delete(id);
    if (this.timeFreezeOwnerId === id) {
      this.timeFreezeOwnerId = null;
      this.timeFreezeRemaining = 0;
    }
  }

  setInput(id, inp) {
    if (!this.players.has(id) || !inp) return;
    this.inputs.set(id, inp);
  }

  resetMatch() {
    resetEntityIds();
    this.timeElapsed = 0;
    this.matchTime = 0;
    this.teamScore = { blue: 0, red: 0 };
    this.matchOver = false;
    this.winner = null; // { kind: 'player'|'team'|'draw', id?, name?, team? }
    this.killfeed = []; // [{ id, text, color, ttl }]
    this.enemies = [];
    this.projectiles = [];
    this.missiles = [];
    this.bombs = [];
    this.wormholes = [];
    this.enemySams = [];
    this.flares = [];
    this.explosions = [];
    this.particles = [];
    this.clouds = [];
    this.timeFreezeOwnerId = null;
    this.timeFreezeRemaining = 0;
    for (let i = 0; i < WORLD.CLOUD_COUNT; i++) {
      this.clouds.push({
        id: i + 1,
        pos: [
          randRange(-190, 190),
          randRange(WORLD.CLOUD_MIN_Y, WORLD.CLOUD_MAX_Y),
          randRange(-190, 190),
        ],
        scale: randRange(0.75, 1.4),
        seed: 100 + i * 31,
      });
    }
    this.spawnTimer = 1.5;

    let i = 0;
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.score = 0;
      p.alive = true;
      p.respawnTimer = 0;
      this.spawnPlayer(p, i++);
    }

    if (this.rules.samsEnabled) {
      this.seedIslandSams();
    }
    if (this.rules.aiEnabled) {
      for (let k = 0; k < 4; k++) this.spawnAI();
    }
  }

  spawnPlayer(pState, slotIdx = 0, { isRespawn = false } = {}) {
    const isTeams = this.rules.teamMode === 'teams';
    const others = Array.from(this.players.values()).filter((o) => o.id !== pState.id && o.alive);
    const enemies = others.filter((o) => !isTeams || o.team !== pState.team);

    let x = 0;
    let z = 0;
    let y = 40.0;
    let fwd = [0, 0, 1];

    const isOpenWater = (wx, wz) => {
      const surf = getSurfaceType(wx, wz);
      return surf === 'water' || surf === 'lagoon' || surf === 'surf';
    };

    if (isRespawn && enemies.length > 0) {
      // Dynamic dogfight respawn: pick open water at fair action distance (115–155m) facing the nearest enemy!
      const anchor = enemies[Math.floor(Math.random() * enemies.length)];
      let bestScore = -Infinity;
      let bestPos = null;
      const baseAngle = Math.random() * Math.PI * 2;
      for (let i = 0; i < 16; i++) {
        const ang = baseAngle + (i * Math.PI * 2) / 16;
        const dist = 115.0 + (i % 3) * 20.0;
        const cx = anchor.plane.pos[0] + Math.cos(ang) * dist;
        const cz = anchor.plane.pos[2] + Math.sin(ang) * dist;
        const arenaDist = Math.hypot(cx, cz);
        let score = arenaDist <= 285.0 ? 20.0 : -(arenaDist - 285.0);
        if (isOpenWater(cx, cz)) score += 40.0;
        let minOther = Infinity;
        for (const o of others) {
          minOther = Math.min(minOther, Math.hypot(cx - o.plane.pos[0], cz - o.plane.pos[2]));
        }
        score += Math.min(minOther, 140.0) * 0.25;
        if (score > bestScore) {
          bestScore = score;
          bestPos = [cx, cz];
        }
      }
      x = bestPos[0];
      z = bestPos[1];
      y = Math.max(36.0, Math.min(58.0, anchor.plane.pos[1] + 6.0 + (slotIdx % 3) * 4.0));
      fwd = vNorm([anchor.plane.pos[0] - x, 0, anchor.plane.pos[2] - z]);
    } else {
      // Initial fair symmetric opposing spawns over open water facing arena center
      let angle;
      if (isTeams) {
        const base = pState.team === 'blue' ? Math.PI : 0;
        angle = base + (slotIdx % 4 - 1.5) * 0.28;
      } else {
        angle = (slotIdx * Math.PI * 2) / Math.max(2, this.players.size || 2);
      }
      let radius = 120.0;
      for (let attempt = 0; attempt < 8; attempt++) {
        const tx = Math.cos(angle + attempt * 0.14) * radius;
        const tz = Math.sin(angle + attempt * 0.14) * radius;
        if (isOpenWater(tx, tz) || attempt === 7) {
          x = tx;
          z = tz;
          break;
        }
        radius = Math.min(180.0, radius + 10.0);
      }
      y = 40.0 + (slotIdx % 3) * 5.0;
      const rawFwd = [-x, 0, -z];
      fwd = vLen(rawFwd) < 0.01 ? [0, 0, 1] : vNorm(rawFwd);
    }

    const right = vNorm(vCross([0, 1, 0], fwd));
    const up = vCross(fwd, right);

    const p = pState.plane;
    const s = pState.rogue.stats;
    p.pos = [x, y, z];
    p.fwd = fwd;
    p.right = right;
    p.up = up;
    p.retX = 0;
    p.retY = 0;
    p.chaseX = 0;
    p.chaseY = 0;
    p.chaseDir = [...fwd];
    p.chaseYaw = Math.atan2(fwd[0], fwd[2]);
    p.chasePitch = 0;
    p.speed = s.cruiseSpeed;
    p.sinkVel = 0;
    p.maxHp = s.maxHp;
    p.hp = s.maxHp;
    p.shieldMaxHp = s.shieldMaxHp;
    p.shieldHp = s.shieldMaxHp;
    p.heavyChargesMax = s.deathSaves;
    p.heavyCharges = s.deathSaves;
    p.heavyRechargeTimer = 0;
    p.maxMissiles = s.hasHoming ? PLAYER.MAX_MISSILES : 0;
    p.missiles = p.maxMissiles;
    p.missileRecharge = 0;
    p.missileCd = 0;
    p.davyCd = 0;
    p.bombCd = 0;
    p.antCd = 0;
    p.warpCd = 0;
    p.timeFreezeCd = 0;
    p.timeFreezeTimer = 0;
    p.rearTurretCd = 0;
    p.gunshipCd = 0;
    p.ramCd = 0;
    p.flareCd = 0;
    p.shootCd = 0;
    p.muzzleFlashTimer = 0;
    p.invuln = 2.4;
    p.dodgeInvuln = 0;
    p.trick = null;
    p.lockEnabled = s.hasRadarCone;
    p.lockedTargetId = null;
    p.lockTimer = 0;
    p.selectedSecondary = pState.rogue.selectedSecondary;

    pState.weakspot = rollWeakspot('player');
    pState.alive = true;
    pState.respawnTimer = 0;
    pState.camFwd = [...fwd];
    pState.camUp = [...up];
    pState.camRight = [...right];
    pState.camPos = vAdd(vSub(p.pos, vMul(fwd, CAMERA.BASE_DIST)), vMul(up, CAMERA.HEIGHT_OFFSET));
  }

  seedIslandSams() {
    for (let ix = -1; ix <= 1; ix++) {
      for (let iz = -1; iz <= 1; iz++) {
        const isl = getTileIsland(ix, iz);
        if (!isl) continue;
        const ex = isl.cx + randRange(-isl.rad * 0.3, isl.rad * 0.3);
        const ez = isl.cz + randRange(-isl.rad * 0.3, isl.rad * 0.3);
        if (getSurfaceType(ex, ez) !== 'water') {
          const gY = getIslandGroundHeight(ex, ez);
          const sy = gY !== null ? gY + 0.15 : 1.2;
          this.enemies.push(createEnemy('sam', [ex, sy, ez]));
        }
      }
    }
  }

  spawnAI() {
    const ang = Math.random() * Math.PI * 2;
    const dist = randRange(70, 150);
    const kind = Math.random() < 0.3 ? 'ace' : 'fighter';
    this.enemies.push(createEnemy(kind, [Math.cos(ang) * dist, randRange(22, 65), Math.sin(ang) * dist]));
  }

  pushFeed(text, color = '#38bdf8') {
    this.killfeed.unshift({ id: Date.now() + Math.random(), text, color, ttl: 5.5 });
    if (this.killfeed.length > 5) this.killfeed.length = 5;
  }

  showPlayerMsg(pState, msg, duration = 1.4) {
    pState.flashMsg = msg;
    pState.flashTimer = duration;
  }

  addParticle(pos, vel, kind, life) {
    if (this.particles.length < 220) {
      this.particles.push({
        id: Math.random(),
        pos: [pos[0], pos[1], pos[2]],
        vel: [vel[0], vel[1], vel[2]],
        kind,
        life,
        maxLife: life,
      });
    }
  }

  spawnExplosion(pos, scale = 1.0, duration = 0.65, style = 'normal') {
    const finalDur = style === 'sam_dirt' ? Math.max(5.8, duration) : duration;
    this.explosions.push(createExplosion(pos, 2.4 * scale, finalDur, style));
    if (style === 'sam_dirt') {
      for (let i = 0; i < 22; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = randRange(3, 18);
        this.addParticle(pos, [Math.cos(a) * spd, randRange(18, 42), Math.sin(a) * spd], 'dirt', randRange(1.1, 2.2));
      }
      for (let i = 0; i < 20; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = randRange(1.8, 11.5);
        this.addParticle(pos, [Math.cos(a) * spd, randRange(4, 14), Math.sin(a) * spd], 'dust', randRange(3.2, 5.8));
      }
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = randRange(4, 16);
        this.addParticle(pos, [Math.cos(a) * spd, randRange(6, 20), Math.sin(a) * spd], i % 2 === 0 ? 'fire' : 'debris', randRange(0.6, 1.4));
      }
      return;
    }
    const count = Math.min(18, Math.floor(7 * scale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = randRange(-0.5, 1.1);
      const spd = randRange(6, 22 * Math.min(2, scale));
      this.addParticle(
        pos,
        [Math.cos(a) * Math.cos(el) * spd, Math.sin(el) * spd + 3, Math.sin(a) * Math.cos(el) * spd],
        Math.random() < 0.55 ? 'fire' : 'smoke',
        randRange(0.45, 1.1),
      );
    }
  }

  areAllies(idA, idB) {
    if (idA === idB) return true;
    if (this.rules.teamMode !== 'teams') return false;
    const a = this.players.get(idA);
    const b = this.players.get(idB);
    return Boolean(a && b && a.team === b.team);
  }

  getAimDir(pState) {
    const p = pState.plane;
    const baseFovX = 0.56 * 120.0;
    const fovX = baseFovX * (1.0 - (p.speed - 48.0) * 0.0022);
    const fovY = fovX * 0.48;
    const dxScr = p.retX * (120.0 * PLAYER.RETICLE_SPAN_X);
    const dyScr = p.retY * (120.0 * 0.48 * PLAYER.RETICLE_SPAN_Y);
    return vNorm(
      vAdd(
        pState.camFwd,
        vAdd(vMul(pState.camRight, dxScr / fovX), vMul(pState.camUp, dyScr / fovY)),
      ),
    );
  }

  startTrick(pState, kind) {
    const p = pState.plane;
    const s = pState.rogue.stats;
    if ((kind === 'roll_left' || kind === 'roll_right') && !s.hasBarrelRoll) {
      this.showPlayerMsg(pState, 'SEITENRUDER-MODUL BENÖTIGT!', 0.9);
      return;
    }
    if (kind === 'cobra' && !s.hasDrift) {
      this.showPlayerMsg(pState, 'VEKTORING-THRUSTER BENÖTIGT!', 0.9);
      return;
    }
    if (kind === 'turn180' && !s.hasTurn180) {
      this.showPlayerMsg(pState, 'HÖHENRUDER-MODUL BENÖTIGT!', 0.9);
      return;
    }
    p.trick = kind;
    p.trickTimer = 0;
    p.trickBaseFwd = [...p.fwd];
    p.trickBaseRight = [...p.right];
    p.trickBaseUp = [...p.up];
    p.retX = 0;
    p.retY = 0;
    if (kind === 'roll_left' || kind === 'roll_right') {
      p.trickDuration = s.rollDuration;
      p.trickCd = s.rollCd;
      p.dodgeInvuln = s.rollInvuln;
      this.showPlayerMsg(pState, 'AUSWEICHROLLE!', 0.85);
    } else if (kind === 'cobra') {
      p.trickDuration = TRICKS.COBRA_DURATION;
      p.trickCd = TRICKS.COBRA_CD;
      p.driftVec = [...p.fwd];
      p.cobraAngle = 0;
      p.cobraRecovering = false;
      p.sinkVel = 0;
      p.dodgeInvuln = TRICKS.COBRA_DODGE_INVULN;
      this.showPlayerMsg(pState, 'KVOCHUR’S BELL!', 1.0);
    } else if (kind === 'turn180') {
      p.trickDuration = s.turn180Duration;
      p.trickCd = s.turn180Cd;
      p.dodgeInvuln = s.turn180Invuln;
      this.showPlayerMsg(pState, '180°-WENDE!', 0.85);
    }
  }

  checkWinConditions() {
    if (this.matchOver) return;

    if (this.rules.killLimit > 0) {
      if (this.rules.teamMode === 'teams') {
        if (this.teamScore.blue >= this.rules.killLimit) {
          this.matchOver = true;
          this.winner = { kind: 'team', team: 'blue', name: 'TEAM BLAU' };
          return;
        }
        if (this.teamScore.red >= this.rules.killLimit) {
          this.matchOver = true;
          this.winner = { kind: 'team', team: 'red', name: 'TEAM ROT' };
          return;
        }
      } else {
        for (const p of this.players.values()) {
          if (p.kills >= this.rules.killLimit) {
            this.matchOver = true;
            this.winner = { kind: 'player', id: p.id, name: p.name };
            return;
          }
        }
      }
    }

    if (this.rules.timeLimitSec > 0 && this.matchTime >= this.rules.timeLimitSec) {
      this.matchOver = true;
      if (this.rules.teamMode === 'teams') {
        if (this.teamScore.blue > this.teamScore.red) {
          this.winner = { kind: 'team', team: 'blue', name: 'TEAM BLAU' };
        } else if (this.teamScore.red > this.teamScore.blue) {
          this.winner = { kind: 'team', team: 'red', name: 'TEAM ROT' };
        } else {
          this.winner = { kind: 'draw', name: 'UNENTSCHIEDEN' };
        }
      } else {
        const sorted = Array.from(this.players.values()).sort((a, b) => b.kills - a.kills || b.score - a.score);
        if (sorted.length >= 2 && sorted[0].kills === sorted[1].kills && sorted[0].score === sorted[1].score) {
          this.winner = { kind: 'draw', name: 'UNENTSCHIEDEN' };
        } else if (sorted[0]) {
          this.winner = { kind: 'player', id: sorted[0].id, name: sorted[0].name };
        }
      }
    }
  }

  awardKill(attackerId, victimLabel, method = 'KANONE') {
    const atk = this.players.get(attackerId);
    if (!atk) return;
    atk.kills += 1;
    atk.score += method === 'RAKETE' || method === 'DAVY' ? 300 : 200;
    const s = atk.rogue.stats;
    if (s.hasCollectorTank && atk.alive && !s.noNormalHeal) {
      atk.plane.hp = Math.min(atk.plane.maxHp, atk.plane.hp + s.hpPerKill);
    }
    if (this.rules.teamMode === 'teams') {
      this.teamScore[atk.team] = (this.teamScore[atk.team] || 0) + 1;
    }
    this.pushFeed(`${atk.name} ✕ ${victimLabel} [${method}]`, atk.color);
    this.checkWinConditions();
  }

  computeCritMultiplier(attackerId, targetKind, targetBasis, weakspot, segA, segB) {
    const atk = this.players.get(attackerId);
    if (!atk || !weakspot) return 1.0;
    const s = atk.rogue.stats;
    if (!s.hasSuperHud || !enemyHasVisibleWeakspot(targetKind, s.weakspotTier)) return 1.0;
    const loc = weakspot.local || [0, 0, 0];
    const wsWorld = vAdd(
      targetBasis.pos,
      vAdd(
        vMul(targetBasis.right, loc[0]),
        vAdd(vMul(targetBasis.up, loc[1]), vMul(targetBasis.fwd, loc[2])),
      ),
    );
    const d = distPointToSegment(wsWorld, segA, segB);
    if (d <= (weakspot.radius || 2.0) + 1.2) {
      this.showPlayerMsg(atk, `SCHWACHSTELLE CRIT! (×${s.critMultiplier.toFixed(1)})`, 0.75);
      return s.critMultiplier;
    }
    return 1.0;
  }

  damagePlayer(victim, attackerId, amount = 1, method = 'KANONE', { ignoreInvuln = false } = {}) {
    const p = victim.plane;
    if (!victim.alive || (!ignoreInvuln && (p.invuln > 0 || p.dodgeInvuln > 0))) return false;
    const s = victim.rogue.stats;

    const scaleDmg = (val, m) => {
      if (ignoreInvuln || val >= 500) return val;
      if (m === 'KANONE' || m === 'CRIT-KANONE') return Math.round(val * 16);
      if (m === 'ANT-SCHWARM') return Math.round(val * 11);
      if (m === 'RAKETE') return Math.round(val * 5.2);
      if (m === 'DAVY') return Math.round(val * 4.5);
      if (m === 'BOMBE') return Math.round(val * 6.0);
      if (m === 'SAM') return 34;
      if (m === 'RAMM-SPITZE') return Math.round(val * 4.5);
      if (m === 'RAMM-RÜCKSTOSS') return 18;
      return Math.round(val * 16);
    };
    let rem = Math.max(1, scaleDmg(amount, method));
    // Energy Shield absorbs damage before hull HP
    if (s.hasEnergyShield && (p.shieldHp || 0) > 0 && method !== 'INSEL-KOLLISION') {
      const abs = Math.min(p.shieldHp, rem);
      p.shieldHp -= abs;
      rem -= abs;
      if (rem <= 0.01) {
        p.invuln = 0.15;
        this.showPlayerMsg(victim, `SCHILD GETROFFEN! (${Math.ceil(p.shieldHp)})`, 0.75);
        return true;
      }
    }

    // Heavy-Cockpit death save absorbs lethal hits (including terrain crashes!)
    if (p.hp - rem <= 0 && s.hasHeavyCockpit && (p.heavyCharges || 0) > 0) {
      p.heavyCharges -= 1;
      p.hp = Math.max(15, p.hp);
      p.invuln = 1.6;
      this.showPlayerMsg(victim, `HEAVY-COCKPIT RETTUNG! (${p.heavyCharges} ÜBRIG)`, 1.2);
      return true;
    }

    p.hp -= rem;
    const isMultiHit = method === 'KANONE' || method === 'CRIT-KANONE' || method === 'ANT-SCHWARM' || method === 'BOMBE';
    p.invuln = isMultiHit ? 0 : 0.35;
    this.showPlayerMsg(victim, `TREFFER! (-${Math.round(rem)} HP)`, 0.85);
    if (p.hp <= 0) {
      victim.alive = false;
      victim.deaths += 1;
      victim.respawnTimer = this.rules.respawnSec;
      if (this.timeFreezeOwnerId === victim.id) {
        this.timeFreezeOwnerId = null;
        this.timeFreezeRemaining = 0;
      }
      this.spawnExplosion(p.pos, 2.2, 0.95);
      if (attackerId && attackerId !== victim.id && this.players.has(attackerId)) {
        this.awardKill(attackerId, victim.name, method);
      } else {
        this.pushFeed(`${victim.name} ABGESCHOSSEN [${method}]`, '#ff4d4f');
      }
    }
    return true;
  }

  findLockCandidate(ownerId, targetId) {
    if (!targetId) return null;
    if (this.players.has(targetId)) {
      const ps = this.players.get(targetId);
      if (ps.alive && !this.areAllies(ownerId, targetId)) return { kind: 'player', pos: ps.plane.pos, ref: ps };
      return null;
    }
    for (const e of this.enemies) {
      if (e.alive && e.id === targetId) return { kind: 'enemy', pos: e.pos, ref: e };
    }
    return null;
  }

  detonateSplash(ownerId, center, radius, damage, method = 'EXPLOSION') {
    const style = method === 'BOMBE' ? 'bomb_blast' : 'normal';
    this.spawnExplosion(center, Math.max(1.8, radius * 0.14), method === 'BOMBE' ? 1.15 : 1.05, style);
    for (const ps of this.players.values()) {
      if (!ps.alive || ps.id === ownerId || this.areAllies(ownerId, ps.id)) continue;
      const d = vLen(vSub(ps.plane.pos, center));
      if (d <= radius) {
        const falloff = clamp(1.0 - (d / radius) * 0.55, 0.45, 1.0);
        this.damagePlayer(ps, ownerId, Math.max(1, Math.round(damage * falloff * 10) / 10), method);
      }
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = vLen(vSub(e.pos, center));
      if (d <= radius + 4.0) {
        e.hp -= damage;
        e.hitFlash = 0.14;
        if (e.hp <= 0) {
          e.alive = false;
          if (e.kind === 'sam') this.spawnExplosion(e.pos, 1.9, 0.95, 'sam_dirt');
          else this.spawnExplosion(e.pos, 1.8);
          const atk = this.players.get(ownerId);
          if (atk) atk.score += e.points;
        }
      }
    }
  }

  fireSecondary(pState) {
    const p = pState.plane;
    const s = pState.rogue.stats;
    const sec = pState.rogue.selectedSecondary;
    if (!sec || sec === 'none') {
      this.showPlayerMsg(pState, 'KEINE SEKUNDÄRWAFFE GEWÄHLT', 0.8);
      return;
    }
    const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir(pState);
    const launchPos = vSub(p.pos, vMul(p.up, 0.7));

    if (sec === 'homing' && s.hasHoming) {
      if (p.missiles > 0 && p.missileCd <= 0) {
        p.missiles -= 1;
        p.missileCd = PLAYER.MISSILE_CD;
        const tgt = s.hasRadarCone && p.lockTimer >= PLAYER.LOCK_TIME ? p.lockedTargetId : null;
        const ms = createHomingMissile(launchPos, aimDir, tgt, 126.0, {
          kind: 'homing',
          damage: s.homingDamage,
          turnRate: 4.6,
        });
        ms.ownerId = pState.id;
        this.missiles.push(ms);
        this.showPlayerMsg(pState, tgt ? 'HOMING START! (LOCK)' : 'RAKETE START! (UNGELENKT)', 0.9);
      }
      return;
    }

    if (sec === 'ant' && s.hasAntMissiles) {
      if ((p.antCd || 0) > 0) return;
      p.antCd = s.antReload;
      const count = Math.max(4, Math.min(36, s.antCount));
      // Build target pool (enemy players + living AI enemies) for anti-overkill allocation!
      const pool = [];
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        const dist = vLen(vSub(other.plane.pos, p.pos));
        const maxD = Math.min(s.hasRadarCone ? Math.max(260, s.lockRange) : 220, other.rogue.stats.stealthDist || 9999);
        if (dist <= maxD) pool.push({ id: other.id, need: Math.max(1, Math.ceil((other.plane.hp + (other.plane.shieldHp || 0)) / 1.1)), assigned: 0 });
      }
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (vLen(vSub(e.pos, p.pos)) <= 240) {
          pool.push({ id: e.id, need: Math.max(1, Math.ceil(e.hp / 1.1)), assigned: 0 });
        }
      }
      for (let i = 0; i < count; i++) {
        let tgtId = null;
        if (pool.length > 0) {
          const under = pool.filter((c) => c.assigned < c.need);
          const pickFrom = under.length > 0 ? under : pool;
          const chosen = pickFrom[i % pickFrom.length];
          chosen.assigned += 1;
          tgtId = chosen.id;
        }
        const side = (i % 2 === 0 ? -1 : 1) * (1.2 + (i % 4) * 0.35);
        const spread = vNorm(vAdd(aimDir, vAdd(vMul(p.right, (Math.random() - 0.5) * 0.25), vMul(p.up, (Math.random() - 0.5) * 0.2))));
        const pos = vAdd(launchPos, vMul(p.right, side));
        const ms = createHomingMissile(pos, spread, tgtId, 114.0, {
          kind: 'ant',
          damage: 1.1,
          turnRate: 5.8,
          life: 4.5,
        });
        ms.ownerId = pState.id;
        this.missiles.push(ms);
      }
      this.showPlayerMsg(pState, `ANT-SCHWARM! (${count}×)`, 1.0);
      return;
    }

    if (sec === 'davy' && s.hasDavyCone) {
      if ((p.davyCd || 0) > 0) return;
      p.davyCd = s.davyCd;
      const tgt = s.hasRadarCone && p.lockTimer >= PLAYER.LOCK_TIME ? p.lockedTargetId : null;
      const nosePos = vAdd(p.pos, vMul(p.fwd, 3.2));
      const ms = createHomingMissile(nosePos, aimDir, tgt, 88.0, {
        kind: 'davy',
        damage: s.davyDamage,
        splashRadius: s.davyRadius,
        turnRate: 2.3,
        life: 7.5,
      });
      ms.ownerId = pState.id;
      this.missiles.push(ms);
      this.showPlayerMsg(pState, 'DAVY-RAKETE ABGEFEUERT!', 1.2);
      return;
    }

    if (sec === 'bomber' && s.hasBomberBody) {
      if ((p.bombCd || 0) > 0) return;
      p.bombCd = s.bombCd;
      p.bomberDoorTimer = 1.4;
      const cnt = Math.max(1, Math.min(12, s.bombCount));
      for (let i = 0; i < cnt; i++) {
        const offFwd = (i - (cnt - 1) * 0.5) * 1.1;
        const offSide = (i % 2 === 0 ? -0.6 : 0.6);
        const pos = vAdd(vSub(p.pos, vMul(p.up, 1.3)), vAdd(vMul(p.fwd, offFwd), vMul(p.right, offSide)));
        const vel = vAdd(vMul(p.fwd, p.speed * 0.85), [0, -6 - i * 0.6, 0]);
        const b = createBomb(pState.id, pos, vel, 9.0, 18.0);
        this.bombs.push(b);
      }
      this.showPlayerMsg(pState, `BOMBING RUN! (${cnt}×)`, 1.0);
    }
  }

  stepPlayer(pState, dt) {
    const p = pState.plane;
    const s = pState.rogue.stats;
    if (pState.flashTimer > 0) pState.flashTimer -= dt;

    if (!pState.alive) {
      pState.respawnTimer -= dt;
      if (pState.respawnTimer <= 0) {
        this.spawnPlayer(pState, Math.floor(Math.random() * 8), { isRespawn: true });
        this.showPlayerMsg(pState, 'EINSATZBEREIT!', 1.0);
      }
      return;
    }

    const inp = this.inputs.get(pState.id) || {};
    const now = this.timeElapsed;

    if (p.shootCd > 0) p.shootCd -= dt;
    if (p.missileCd > 0) p.missileCd -= dt;
    if (p.davyCd > 0) p.davyCd = Math.max(0, p.davyCd - dt);
    if (p.bombCd > 0) p.bombCd = Math.max(0, p.bombCd - dt);
    if (p.antCd > 0) p.antCd = Math.max(0, p.antCd - dt);
    if (p.warpCd > 0) p.warpCd = Math.max(0, p.warpCd - dt);
    if (p.timeFreezeCd > 0) p.timeFreezeCd = Math.max(0, p.timeFreezeCd - dt);
    if (p.timeFreezeTimer > 0) p.timeFreezeTimer = Math.max(0, p.timeFreezeTimer - dt);
    if (p.rearTurretCd > 0) p.rearTurretCd = Math.max(0, p.rearTurretCd - dt);
    if (p.gunshipCd > 0) p.gunshipCd = Math.max(0, p.gunshipCd - dt);
    if (p.ramCd > 0) p.ramCd = Math.max(0, p.ramCd - dt);
    if (p.flareCd > 0) p.flareCd -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.dodgeInvuln > 0) p.dodgeInvuln -= dt;
    if (p.trickCd > 0) p.trickCd -= dt;

    // Passive module regenerations
    if (s.hasConverterTank && !s.noNormalHeal && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + s.hpRegenPerSec * dt);
    }
    if (s.hasEnergyShield && (p.shieldHp || 0) < s.shieldMaxHp) {
      p.shieldHp = Math.min(s.shieldMaxHp, (p.shieldHp || 0) + s.shieldRegen * dt);
    }
    if (s.hasHeavyCockpit && (p.heavyCharges || 0) < s.deathSaves) {
      p.heavyRechargeTimer = (p.heavyRechargeTimer || 0) + dt;
      if (p.heavyRechargeTimer >= s.heavyReload) {
        p.heavyRechargeTimer = 0;
        p.heavyCharges += 1;
        this.showPlayerMsg(pState, 'HEAVY-COCKPIT GELADEN!', 0.9);
      }
    }

    if (s.hasHoming && p.missiles < p.maxMissiles) {
      p.missileRecharge += dt;
      if (p.missileRecharge >= s.homingReload) {
        p.missileRecharge = 0;
        p.missiles += 1;
        this.showPlayerMsg(pState, 'RAKETE BEREIT!', 1.0);
      }
    } else {
      p.missileRecharge = 0;
    }

    // Tricks
    if (inp.triggerTrick && p.trick === null && p.trickCd <= 0) {
      this.startTrick(pState, inp.triggerTrick);
    }
    if (p.trick === null && p.trickCd <= 0 && inp.taps?.length) {
      for (const d of inp.taps) {
        if (d !== 'left' && d !== 'right' && d !== 'up' && d !== 'down') continue;
        if (now - pState.lastTapTime[d] <= PLAYER.DOUBLE_TAP_WINDOW) {
          pState.lastTapTime[d] = -10;
          if (d === 'left') this.startTrick(pState, 'roll_left');
          else if (d === 'right') this.startTrick(pState, 'roll_right');
          else if (d === 'down') this.startTrick(pState, 'cobra');
          else if (d === 'up') this.startTrick(pState, 'turn180');
          break;
        } else {
          pState.lastTapTime[d] = now;
        }
      }
    }

    const prevStyle = p.controlStyle;
    p.controlStyle = inp.flightControlStyle === 'chase' ? 'chase' : 'classic';
    if (p.controlStyle === 'chase' && prevStyle !== 'chase') {
      p.chaseDir = vNorm([...p.fwd]);
      p.chaseUp = vNorm([...p.up]);
      p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
      p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
    }
    if (p.trick === null) {
      if (p.controlStyle === 'chase') {
        const mode = inp.inputMode || (inp.useDirectAim ? 'mouse' : 'keyboard');
        if (mode === 'mouse') {
          const b = 1.0 - Math.exp(-22.0 * dt);
          p.chaseX = (p.chaseX || 0) + (clamp(inp.aimX || 0, -0.95, 0.95) - (p.chaseX || 0)) * b;
          p.chaseY = (p.chaseY || 0) + (clamp(inp.aimY || 0, -0.88, 0.88) - (p.chaseY || 0)) * b;
          const baseFovX = 0.56 * 120.0;
          const fovX = baseFovX * (1.0 - (p.speed - 48.0) * 0.0022);
          const fovY = fovX * 0.48;
          const dxScr = p.chaseX * (120.0 * PLAYER.RETICLE_SPAN_X);
          const dyScr = p.chaseY * (120.0 * 0.48 * PLAYER.RETICLE_SPAN_Y);
          p.chaseDir = vNorm(vAdd(pState.camFwd, vAdd(vMul(pState.camRight, dxScr / fovX), vMul(pState.camUp, dyScr / fovY))));
          p.chaseUp = vNorm([...pState.camUp]);
          p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
          p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
        } else {
          const inX = inp.useDirectAim
            ? (Math.abs(inp.aimX || 0) > 0.04 ? clamp(inp.aimX, -1, 1) : 0)
            : ((inp.right ? 1 : 0) - (inp.left ? 1 : 0));
          const rawY = inp.useDirectAim
            ? (Math.abs(inp.aimY || 0) > 0.04 ? clamp(inp.aimY, -1, 1) : 0)
            : ((inp.up ? 1 : 0) - (inp.down ? 1 : 0));
          const inY = (!inp.useDirectAim && inp.kbInvertY) ? -rawY : rawY;

          let cd = p.chaseDir ? vNorm(p.chaseDir) : vNorm([...p.fwd]);
          let cu = p.chaseUp ? vNorm(p.chaseUp) : vNorm([...p.up]);
          let cr = vCross(cu, cd);
          if (vLen(cr) < 1e-4) cr = vNorm([...p.right]);
          else cr = vNorm(cr);
          cu = vNorm(vCross(cd, cr));

          const sc = inp.reticleSpeedScale || 1.0;
          if (Math.abs(inY) > 1e-4) {
            const pAng = -inY * 2.15 * sc * dt;
            cd = vNorm(rotateAxis(cd, cr, pAng));
            cu = vNorm(rotateAxis(cu, cr, pAng));
          }
          if (Math.abs(inX) > 1e-4) {
            const yAng = inX * 2.15 * sc * dt;
            cd = vNorm(rotateAxis(cd, cu, yAng));
            cr = vNorm(rotateAxis(cr, cu, yAng));
          }
          cu = vNorm(vCross(cd, cr));
          if (Math.abs(inY) < 0.08 && Math.abs(inX) < 0.08 && !inp.rollL && !inp.rollR && Math.abs(cd[1]) < 0.62) {
            const hr = vCross([0, 1, 0], cd);
            if (vLen(hr) > 1e-4) {
              const hru = vNorm(hr);
              const huu = vNorm(vCross(cd, hru));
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
        p.retX = p.chaseX || 0;
        p.retY = p.chaseY || 0;
      } else if (inp.useDirectAim) {
        const b = 1.0 - Math.exp(-16.0 * dt);
        p.retX += (clamp(inp.aimX || 0, -1, 1) - p.retX) * b;
        p.retY += (clamp(inp.aimY || 0, -1, 1) - p.retY) * b;
        p.chaseX = p.retX;
        p.chaseY = p.retY;
      } else {
        const inX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const rawY = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const inY = inp.kbInvertY ? -rawY : rawY;
        const spd = PLAYER.RETICLE_SPEED * (inp.reticleSpeedScale || 1.0);
        if (inX !== 0) p.retX = clamp(p.retX + inX * spd * dt, -1, 1);
        else p.retX *= Math.exp(-PLAYER.RETICLE_RETURN_RATE * dt);
        if (inY !== 0) p.retY = clamp(p.retY + inY * spd * dt, -1, 1);
        else p.retY *= Math.exp(-PLAYER.RETICLE_RETURN_RATE * dt);
        p.chaseX = p.retX;
        p.chaseY = p.retY;
      }
      if (inp.rollL) {
        p.up = rotateAxis(p.up, p.fwd, 2.8 * s.turnRateScale * dt);
        p.right = rotateAxis(p.right, p.fwd, 2.8 * s.turnRateScale * dt);
        if (p.controlStyle === 'chase') p.chaseUp = vNorm([...p.up]);
      }
      if (inp.rollR) {
        p.up = rotateAxis(p.up, p.fwd, -2.8 * s.turnRateScale * dt);
        p.right = rotateAxis(p.right, p.fwd, -2.8 * s.turnRateScale * dt);
        if (p.controlStyle === 'chase') p.chaseUp = vNorm([...p.up]);
      }
      if (inp.level) {
        p.fwd = vNorm([p.fwd[0], 0, p.fwd[2]]);
        p.right = vNorm(vCross([0, 1, 0], p.fwd));
        p.up = vCross(p.fwd, p.right);
        p.retX = 0;
        p.retY = 0;
        p.chaseX = 0;
        p.chaseY = 0;
        p.chaseYaw = Math.atan2(p.fwd[0], p.fwd[2]);
        p.chasePitch = 0;
        p.chaseDir = [...p.fwd];
        p.chaseUp = [...p.up];
      }
    }

    // Booster handling (Plasma / Warp 0.5s charge-up / Time — base jet has NO boost!)
    const boostPressed = Boolean(inp.boost && !inp.brake);
    const boostEdge = boostPressed && !pState.prevBoostBtn;
    pState.prevBoostBtn = boostPressed;

    if (boostEdge && s.hasWarpBooster && (p.warpChargeTimer || 0) <= 0 && (p.warpCd || 0) <= 0) {
      p.warpChargeMax = 0.5;
      p.warpChargeTimer = 0.5;
      const cwh = createWormhole(vAdd(p.pos, vMul(p.fwd, 8.5)), p.fwd, 0.52, true);
      p.warpChargeId = cwh.id;
      this.wormholes.push(cwh);
      this.showPlayerMsg(pState, 'WARP-WURMLOCH ÖFFNET…', 0.55);
    } else if (boostEdge && s.hasTimeBooster && (p.timeFreezeCd || 0) <= 0) {
      p.timeFreezeCd = s.timeCd;
      p.timeFreezeTimer = s.timeDuration;
      this.timeFreezeOwnerId = pState.id;
      this.timeFreezeRemaining = s.timeDuration;
      this.showPlayerMsg(pState, `ZEITSTOPP AKTIV! (${s.timeDuration.toFixed(1)}s)`, 1.2);
      this.pushFeed(`${pState.name} AKTIVIERT ZEITSTOPP!`, '#22c55e');
    }

    if ((p.warpChargeTimer || 0) > 0) {
      p.warpChargeTimer = Math.max(0, p.warpChargeTimer - dt);
      const portalPos = vAdd(p.pos, vMul(p.fwd, 8.5));
      const wh = this.wormholes.find((w) => w.id === p.warpChargeId);
      if (wh) {
        wh.pos = portalPos;
        wh.fwd = [...p.fwd];
        wh.timer = Math.max(0.02, p.warpChargeTimer);
      }
      if (p.warpChargeTimer <= 0) {
        p.warpChargeId = null;
        p.warpCd = s.warpCd;
        const entryPos = vAdd(p.pos, vMul(p.fwd, 6.0));
        const destPos = vAdd(p.pos, vMul(p.fwd, s.warpDist));
        const destGround = getIslandGroundHeight(destPos[0], destPos[2]);
        const minDestY = destGround !== null ? Math.max(PLAYER.MIN_ALT + 4, destGround + 12.0) : PLAYER.MIN_ALT + 4;
        destPos[1] = Math.max(minDestY, Math.min(s.maxAlt, destPos[1]));
        this.wormholes.push(createWormhole(entryPos, p.fwd, 1.15, false, false));
        this.wormholes.push(createWormhole(destPos, p.fwd, 0.95, false, true));
        p.pos = destPos;
        p.dodgeInvuln = Math.max(p.dodgeInvuln, 0.85);
        p.boosterActiveFlash = 0.75;
        this.showPlayerMsg(pState, `WARP-SPRUNG! (+${Math.round(s.warpDist)}m)`, 1.0);
      }
    }

    p.boosting = Boolean(boostPressed && s.hasPlasmaBooster);
    p.braking = Boolean(inp.brake && !inp.boost);

    if (p.trick !== 'cobra') {
      const targetSpd = p.boosting ? s.boostMaxSpeed : p.braking ? s.brakeSpeed : s.cruiseSpeed;
      const accel = p.boosting ? 5.0 * s.boostAccelScale : 5.0;
      p.speed += (targetSpd - p.speed) * Math.min(1, accel * dt);
    }

    // Weapons (2 base barrels, or 8 barrels with Gattling-reinforcement!)
    if (p.muzzleFlashTimer > 0) p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    if (inp.shoot && p.shootCd <= 0) {
      const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir(pState);
      const aimTarget = vAdd(p.pos, vMul(aimDir, 90.0));
      const boltSpeed = p.speed + 205.0 * s.bulletSpeedScale;
      const offsets = s.hasGatling
        ? [-2.9, -2.3, -1.75, -1.35, 1.35, 1.75, 2.3, 2.9]
        : [-1.45, 1.45];
      for (const side of offsets) {
        const muzzle = vAdd(vAdd(p.pos, vMul(p.right, side)), vMul(p.fwd, 1.85));
        const pr = createProjectile(pState.id, muzzle, vMul(vNorm(vSub(aimTarget, muzzle)), boltSpeed), 2.1, 'player_bullet');
        pr.damage = s.gunDamage;
        this.projectiles.push(pr);
      }
      p.muzzleFlashTimer = 0.075;
      p.shootCd = Math.max(0.085, PLAYER.SHOOT_CD * 0.85);
    }

    // Automated Rear Turret (2-Seated-Cockpit) — continuous target tracking + firing flash
    if ((p.rearTurretFlash || 0) > 0) p.rearTurretFlash = Math.max(0, p.rearTurretFlash - dt);
    if ((p.gunshipFlash || 0) > 0) p.gunshipFlash = Math.max(0, p.gunshipFlash - dt);
    if ((p.bomberDoorTimer || 0) > 0) p.bomberDoorTimer = Math.max(0, p.bomberDoorTimer - dt);

    if (s.hasTwoSeated) {
      let bestTargetPos = null;
      let bestDist = 140.0;
      const backDir = vMul(p.fwd, -1);
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        const rel = vSub(other.plane.pos, p.pos);
        const d = vLen(rel);
        const effMax = Math.min(bestDist, other.rogue.stats.stealthDist || 9999);
        if (d < effMax && d > 5 && vDot(vNorm(rel), backDir) > 0.22) {
          bestDist = d;
          bestTargetPos = other.plane.pos;
        }
      }
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const rel = vSub(e.pos, p.pos);
        const d = vLen(rel);
        if (d < bestDist && d > 5 && vDot(vNorm(rel), backDir) > 0.22) {
          bestDist = d;
          bestTargetPos = e.pos;
        }
      }
      if (bestTargetPos) {
        const turretPos = vAdd(vSub(p.pos, vMul(p.fwd, 1.8)), vMul(p.up, 0.7));
        const dir = vNorm(vSub(bestTargetPos, turretPos));
        const lx = vDot(dir, p.right);
        const ly = vDot(dir, p.up);
        const lz = -vDot(dir, p.fwd);
        p.rearTurretHasTarget = true;
        p.rearTurretYaw = Math.atan2(lx, Math.max(0.05, lz));
        p.rearTurretPitch = clamp(Math.atan2(ly, Math.hypot(lx, lz)), -0.15, 1.05);
        if ((p.rearTurretCd || 0) <= 0) {
          p.rearTurretCd = s.rearTurretCd;
          p.rearTurretFlash = 0.14;
          const pr = createProjectile(pState.id, turretPos, vMul(dir, 170.0), 2.0, 'player_bullet');
          pr.damage = s.rearTurretDmg;
          this.projectiles.push(pr);
        }
      } else {
        p.rearTurretHasTarget = false;
      }
    }

    // Automated Gunship Downward AC-130 Cannons — continuous tracking + firing flash
    if (s.hasGunship) {
      let bestPos = null;
      let bestDist = 155.0;
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        if (other.plane.pos[1] >= p.pos[1] - 4.0) continue;
        const d = vLen(vSub(other.plane.pos, p.pos));
        const effMax = Math.min(bestDist, other.rogue.stats.stealthDist || 9999);
        if (d < effMax) {
          bestDist = d;
          bestPos = other.plane.pos;
        }
      }
      for (const e of this.enemies) {
        if (!e.alive || e.pos[1] >= p.pos[1] - 4.0) continue;
        const d = vLen(vSub(e.pos, p.pos));
        if (d < bestDist) {
          bestDist = d;
          bestPos = e.pos;
        }
      }
      if (bestPos) {
        const gunPos = vSub(p.pos, vMul(p.up, 1.2));
        const dir = vNorm(vSub(bestPos, gunPos));
        p.gunshipHasTarget = true;
        p.gunshipAimLocal = [vDot(dir, p.right), vDot(dir, p.up), -vDot(dir, p.fwd)];
        if ((p.gunshipCd || 0) <= 0) {
          p.gunshipCd = s.gunshipCd;
          p.gunshipFlash = 0.18;
          const pr = createProjectile(pState.id, gunPos, vMul(dir, 185.0), 2.2, 'player_bullet');
          pr.damage = s.gunshipDmg;
          this.projectiles.push(pr);
        }
      } else {
        p.gunshipHasTarget = false;
      }
    }

    // Y / T button cycles installed Secondary Weapons (neutral -> homing -> ant -> davy -> bomber).
    // Lock-On stays permanently ON whenever Radar-Cone is installed!
    if (inp.toggleLock && !pState.prevToggleLock) {
      const nextSec = pState.rogue.cycleSecondary();
      p.selectedSecondary = nextSec;
      const meta = SECONDARY_META[nextSec] || SECONDARY_META.none;
      this.showPlayerMsg(pState, `SEKUNDÄR: ${meta.label}`, 0.9);
    }
    pState.prevToggleLock = Boolean(inp.toggleLock);
    p.lockEnabled = s.hasRadarCone;
    p.selectedSecondary = pState.rogue.selectedSecondary;

    if (inp.missile && !pState.prevMissileBtn) {
      this.fireSecondary(pState);
    }
    pState.prevMissileBtn = Boolean(inp.missile);

    if (inp.flare && !pState.prevFlareBtn && p.flareCd <= 0) {
      p.flareCd = s.flareCd;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const vel = vAdd(vMul(p.fwd, p.speed * 0.35), vAdd(vMul(p.right, side * randRange(10, 22)), vMul(p.up, randRange(-14, -4))));
          this.flares.push(createFlare(vSub(p.pos, vMul(p.up, 0.8)), vel));
        }
      }
      const latestFlarePos = this.flares[this.flares.length - 1].pos;
      let diverted = 0;
      for (const sam of this.enemySams) {
        if (sam.alive && !sam.distracted && vLen(vSub(sam.pos, p.pos)) < PLAYER.FLARE_DEFLECT_RADIUS) {
          sam.distracted = true;
          sam.flarePos = [...latestFlarePos];
          sam.distractTimer = randRange(0.55, 0.9);
          diverted++;
        }
      }
      for (const ms of this.missiles) {
        if (ms.alive && ms.targetId === pState.id && vLen(vSub(ms.pos, p.pos)) < 95.0) {
          ms.targetId = null;
          diverted++;
        }
      }
      this.showPlayerMsg(pState, diverted > 0 ? `FLARES! ${diverted}x ABGEWEHRT!` : 'FLARES!', 1.0);
    }
    pState.prevFlareBtn = Boolean(inp.flare);

    // Move aircraft (trick or normal flight)
    if (p.trick !== null) {
      p.trickTimer += dt;
      if (p.trick === 'roll_left' || p.trick === 'roll_right') {
        const u = Math.min(1, p.trickTimer / p.trickDuration);
        const dir = p.trick === 'roll_left' ? -1 : 1;
        const ang = -dir * (Math.PI * 2 * u);
        p.fwd = [...p.trickBaseFwd];
        p.up = rotateAxis(p.trickBaseUp, p.fwd, ang);
        p.right = rotateAxis(p.trickBaseRight, p.fwd, ang);
        const moveVec = vAdd(vMul(p.fwd, p.speed), vMul(p.trickBaseRight, dir * TRICKS.ROLL_STRAFE_SPD * Math.sin(Math.PI * u)));
        p.pos = vAdd(p.pos, vMul(moveVec, dt));
        pState.camFwd = vNorm(vLerp(pState.camFwd, p.trickBaseFwd, 1 - Math.exp(-10 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, p.trickBaseUp, 1 - Math.exp(-10 * dt)));
        if (u >= 1) p.trick = null;
      } else if (p.trick === 'cobra') {
        const holding = Boolean(inp.down || inp.cobraHold);
        if (!p.cobraRecovering) {
          if (holding || p.trickTimer < 0.55) {
            if (p.trickTimer < 0.28) {
              const kickAng = -2.35 * dt;
              p.fwd = rotateAxis(p.fwd, p.right, kickAng);
              p.up = rotateAxis(p.up, p.right, kickAng);
            }
            const decel = (!inp.boost ? 15 : 8.5) / Math.max(0.5, s.driftRetentionScale);
            p.speed = Math.max(PLAYER.SPEED_STALL_MIN, p.speed - decel * dt);

            const ag = s.driftAgilityScale * s.turnRateScale;
            const rawPitch = inp.useDirectAim
              ? (Math.abs(inp.aimY || 0) > 0.12 ? clamp(inp.aimY, -1, 1) : 0)
              : (inp.up ? 1 : 0);
            const pitchIn = (!inp.useDirectAim && inp.kbInvertY) ? -rawPitch : rawPitch;
            if (pitchIn !== 0) {
              p.fwd = rotateAxis(p.fwd, p.right, -pitchIn * 2.5 * ag * dt);
              p.up = rotateAxis(p.up, p.right, -pitchIn * 2.5 * ag * dt);
            }

            const yawIn = inp.useDirectAim
              ? (Math.abs(inp.aimX || 0) > 0.12 ? clamp(inp.aimX, -1, 1) : 0)
              : ((inp.right ? 1 : 0) - (inp.left ? 1 : 0));
            if (yawIn !== 0) {
              p.fwd = rotateAxis(p.fwd, p.up, yawIn * 2.35 * ag * dt);
              p.right = rotateAxis(p.right, p.up, yawIn * 2.35 * ag * dt);
            }

            const rollIn = (inp.rollL ? 1 : 0) - (inp.rollR ? 1 : 0);
            if (rollIn !== 0) {
              p.up = rotateAxis(p.up, p.fwd, rollIn * 3.1 * ag * dt);
              p.right = rotateAxis(p.right, p.fwd, rollIn * 3.1 * ag * dt);
            }
            p.turnInputX = yawIn;
            p.turnInputY = pitchIn;
            orthonormalize(p);

            p.sinkVel = Math.min(22, p.sinkVel + (1 - Math.min(1, p.speed / 28)) * 16 * dt);
            p.pos = vAdd(p.pos, vMul(vSub(vMul(p.driftVec, p.speed), [0, p.sinkVel, 0]), dt));
          } else {
            p.cobraRecovering = true;
            p.trickTimer = 0;
          }
        } else {
          const blend = 1 - Math.exp(-6.5 * dt);
          p.driftVec = vNorm(vLerp(p.driftVec, p.fwd, blend));
          p.sinkVel *= Math.exp(-7 * dt);
          p.speed = Math.min(s.cruiseSpeed, p.speed + 38 * dt);
          p.pos = vAdd(p.pos, vMul(vSub(vMul(p.driftVec, p.speed), [0, p.sinkVel, 0]), dt));
          if (vDot(p.driftVec, p.fwd) > 0.96 || p.trickTimer > 0.55) {
            p.cobraRoll = 0;
            p.cobraAngle = 0;
            p.sinkVel = 0;
            p.trick = null;
          }
        }
        const df = vNorm(p.fwd);
        p.chaseDir = [...df];
        p.chaseUp = vNorm([...p.up]);
        p.chaseYaw = Math.atan2(df[0], df[2]);
        p.chasePitch = Math.asin(clamp(df[1], -1, 1));
        p.chaseX = 0;
        p.chaseY = 0;
        p.retX = 0;
        p.retY = 0;
        pState.camFwd = vNorm(vLerp(pState.camFwd, vNorm(vLerp(p.driftVec, p.fwd, 0.45)), 1 - Math.exp(-7.5 * dt)));
        const cobraCamUp = vDot(p.up, p.trickBaseUp) < 0.15 ? p.up : p.trickBaseUp;
        pState.camUp = vNorm(vLerp(pState.camUp, cobraCamUp, 1 - Math.exp(-7.5 * dt)));
      } else if (p.trick === 'turn180') {
        const u = Math.min(1, p.trickTimer / p.trickDuration);
        if (u < 0.65) {
          const alpha = Math.PI * (u / 0.65);
          p.fwd = rotateAxis(p.trickBaseFwd, p.trickBaseRight, -alpha);
          p.up = rotateAxis(p.trickBaseUp, p.trickBaseRight, -alpha);
          p.right = [...p.trickBaseRight];
        } else {
          const beta = Math.PI * ((u - 0.65) / 0.35);
          p.fwd = vMul(p.trickBaseFwd, -1);
          p.up = rotateAxis(vMul(p.trickBaseUp, -1), p.fwd, -beta);
          p.right = rotateAxis(p.trickBaseRight, p.fwd, -beta);
        }
        p.pos = vAdd(p.pos, vMul(p.fwd, p.speed * 0.72 * dt));
        const tf = vNorm(p.fwd);
        p.chaseDir = [...tf];
        p.chaseUp = vNorm([...p.up]);
        p.chaseYaw = Math.atan2(tf[0], tf[2]);
        p.chasePitch = Math.asin(clamp(tf[1], -1, 1));
        p.chaseX = 0;
        p.chaseY = 0;
        p.retX = 0;
        p.retY = 0;
        pState.camFwd = vNorm(vLerp(pState.camFwd, p.fwd, 1 - Math.exp(-15 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, p.up, 1 - Math.exp(-15 * dt)));
        if (u >= 1) p.trick = null;
      }
      orthonormalize(p);
    } else {
      const tr = s.turnRateScale;
      if (p.controlStyle === 'chase') {
        const desiredDir = p.chaseDir ? vNorm(p.chaseDir) : [...p.fwd];
        const localX = vDot(desiredDir, p.right);
        const localY = vDot(desiredDir, p.up);
        const backDot = vDot(desiredDir, p.fwd);
        p.turnInputX = clamp(localX * 2.0, -1, 1);
        p.turnInputY = clamp(localY * 2.0, -1, 1);
        const loopBoost = backDot < 0 ? (localY >= 0 ? 1 : -1) : 0;
        const pr = clamp((localY * 6.2 + loopBoost * 2.8) * tr, -3.9 * tr, 3.9 * tr);
        const yr = clamp(localX * 4.6 * tr, -2.9 * tr, 2.9 * tr);
        p.fwd = rotateAxis(p.fwd, p.right, -pr * dt);
        p.up = rotateAxis(p.up, p.right, -pr * dt);
        p.fwd = rotateAxis(p.fwd, p.up, yr * dt);
        p.right = rotateAxis(p.right, p.up, yr * dt);
        if (!inp.rollL && !inp.rollR) {
          const cuRef = p.chaseUp ? vNorm(p.chaseUp) : [0, 1, 0];
          const loopingOrVertical = Math.abs(p.fwd[1]) > 0.72 || Math.abs(localY) > 0.25 || cuRef[1] < 0.35 || p.up[1] < 0.35;
          if (!loopingOrVertical) {
            const horizR = vNorm(vCross([0, 1, 0], p.fwd));
            const horizU = vCross(p.fwd, horizR);
            const turnErrX = vDot(desiredDir, horizR);
            const bank = clamp(turnErrX * 2.2, -1.15, 1.15);
            p.up = vNorm(vLerp(p.up, vAdd(vMul(horizU, Math.cos(bank)), vMul(horizR, Math.sin(bank))), 1 - Math.exp(-5.5 * dt)));
          } else {
            const projUp = vSub(cuRef, vMul(p.fwd, vDot(cuRef, p.fwd)));
            if (vLen(projUp) > 0.12) {
              p.up = vNorm(vLerp(p.up, vNorm(projUp), 1 - Math.exp(-6.5 * dt)));
            }
          }
        }
      } else {
        const aimDir = this.getAimDir(pState);
        const localX = vDot(aimDir, p.right);
        const localY = vDot(aimDir, p.up);
        p.turnInputX = clamp(localX * 2.2, -1, 1);
        p.turnInputY = clamp(localY * 2.2, -1, 1);
        p.fwd = rotateAxis(p.fwd, p.right, -localY * 4.8 * tr * dt);
        p.up = rotateAxis(p.up, p.right, -localY * 4.8 * tr * dt);
        p.fwd = rotateAxis(p.fwd, p.up, localX * 3.8 * tr * dt);
        p.right = rotateAxis(p.right, p.up, localX * 3.8 * tr * dt);
        if (!inp.rollL && !inp.rollR && Math.abs(p.retY) <= 0.25 && Math.abs(p.fwd[1]) < 0.88) {
          const horizR = vNorm(vCross([0, 1, 0], p.fwd));
          const horizU = vCross(p.fwd, horizR);
          const bank = p.retX * 0.85;
          p.up = vNorm(vLerp(p.up, vAdd(vMul(horizU, Math.cos(bank)), vMul(horizR, Math.sin(bank))), 1 - Math.exp(-4.5 * dt)));
        }
      }
      orthonormalize(p);

      if (p.speed < PLAYER.SPEED_SINK_THRESH) {
        p.sinkVel = Math.min(10, p.sinkVel + (PLAYER.SPEED_SINK_THRESH - p.speed) * 0.6 * dt);
      } else p.sinkVel *= Math.exp(-6 * dt);
      p.pos = vAdd(p.pos, vSub(vMul(p.fwd, p.speed * dt), [0, p.sinkVel * dt, 0]));
      if (p.controlStyle === 'chase') {
        const camGoal = p.chaseDir ? vNorm(vLerp(p.fwd, p.chaseDir, 0.55)) : p.fwd;
        const camUpRef = p.chaseUp ? vNorm(p.chaseUp) : p.up;
        const camUpProj = vSub(camUpRef, vMul(camGoal, vDot(camUpRef, camGoal)));
        const camUpGoal = vLen(camUpProj) > 0.12 ? vNorm(camUpProj) : p.up;
        pState.camFwd = vNorm(vLerp(pState.camFwd, camGoal, 1 - Math.exp(-11 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, camUpGoal, 1 - Math.exp(-11 * dt)));
      } else {
        pState.camFwd = vNorm(vLerp(pState.camFwd, p.fwd, 1 - Math.exp(-9 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, p.up, 1 - Math.exp(-9 * dt)));
      }
    }

    pState.camRight = vNorm(vCross(pState.camUp, pState.camFwd));
    pState.camUp = vCross(pState.camFwd, pState.camRight);
    const camDist = CAMERA.BASE_DIST + Math.max(0, p.speed - 48) * 0.042 + (p.trick === 'cobra' ? 2.4 : 0);
    const desiredCam = vAdd(vSub(p.pos, vMul(pState.camFwd, camDist)), vMul(pState.camUp, CAMERA.HEIGHT_OFFSET));
    if (desiredCam[1] < CAMERA.MIN_Y) desiredCam[1] = CAMERA.MIN_Y;
    pState.camPos = desiredCam;

    // Bulletpoint-Cone ramming check against enemy players & AI
    if (s.hasBulletpoint && (p.ramCd || 0) <= 0) {
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        if (vLen(vSub(other.plane.pos, p.pos)) < 6.0) {
          p.ramCd = 0.85;
          this.damagePlayer(other, pState.id, s.ramDamage, 'RAMM-SPITZE');
          this.spawnExplosion(other.plane.pos, 1.5);
          const selfDmg = Math.max(0, Math.round((1.5 * (1.0 - s.ramSelfReduce)) * 10) / 10);
          if (selfDmg > 0.05) this.damagePlayer(pState, null, selfDmg, 'RAMM-RÜCKSTOSS');
          this.showPlayerMsg(pState, `RAMM-TREFFER! (${s.ramDamage} DMG)`, 0.9);
          break;
        }
      }
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (vLen(vSub(e.pos, p.pos)) < 6.5) {
          p.ramCd = 0.7;
          e.hp -= s.ramDamage;
          if (e.hp <= 0) {
            e.alive = false;
            if (e.kind === 'sam') this.spawnExplosion(e.pos, 1.9, 0.95, 'sam_dirt');
            else this.spawnExplosion(e.pos, 1.6);
            pState.score += e.points;
          }
          break;
        }
      }
    }

    // Solid island collision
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
      p.invuln = 0;
      p.dodgeInvuln = 0;
      this.damagePlayer(pState, null, 999, 'INSEL-KOLLISION', { ignoreInvuln: true });
      if (pState.alive) {
        // Heavy-Cockpit saved the player from island impact: bounce safely upward!
        const gHere = getIslandGroundHeight(p.pos[0], p.pos[2]) ?? 0;
        p.pos[1] = Math.max(p.pos[1] + 18.0, gHere + 18.0);
        p.sinkVel = 0;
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

    // Smooth water surface hover (no bounce!) & altitude ceiling (Starship-thruster removes ceiling!)
    if (p.pos[1] <= PLAYER.MIN_ALT + 0.05) {
      p.pos[1] = PLAYER.MIN_ALT;
      p.sinkVel = 0;
      if (p.trick !== 'cobra' && p.fwd[1] < 0.0) {
        const hoverBlend = 1 - Math.exp(-10 * dt);
        p.fwd = vNorm([p.fwd[0], p.fwd[1] * (1 - hoverBlend), p.fwd[2]]);
        p.right = vNorm(vCross([0, 1, 0], p.fwd));
        p.up = vCross(p.fwd, p.right);
      }
      if (p.controlStyle === 'chase' && p.chaseDir && p.chaseDir[1] < 0.0) {
        const cb = 1 - Math.exp(-10 * dt);
        p.chaseDir = vNorm([p.chaseDir[0], p.chaseDir[1] * (1 - cb), p.chaseDir[2]]);
        p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
        if (p.chaseY < 0) p.chaseY = 0;
      }
    } else if (Number.isFinite(s.maxAlt) && p.pos[1] > s.maxAlt) {
      p.pos[1] = s.maxAlt;
    }

    // Soft arena boundary turn-back
    const horizDist = Math.hypot(p.pos[0], p.pos[2]);
    if (horizDist > 340.0) {
      const toCenter = vNorm([-p.pos[0], 0, -p.pos[2]]);
      if (p.controlStyle === 'chase' && p.chaseDir) {
        let targetDir = toCenter;
        if (vDot(p.chaseDir, toCenter) < -0.92) {
          targetDir = vNorm([toCenter[2], 0, -toCenter[0]]);
        }
        const turnK = 1.0 - Math.exp(-2.6 * dt);
        p.chaseDir = vNorm(vLerp(p.chaseDir, targetDir, turnK));
        pState.camFwd = vNorm(vLerp(pState.camFwd, targetDir, turnK));
        p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
        p.chasePitch = Math.asin(clamp(p.chaseDir[1], -1, 1));
      } else {
        let targetDir = toCenter;
        if (vDot(p.fwd, toCenter) < -0.92) {
          targetDir = vNorm([toCenter[2], 0, -toCenter[0]]);
        }
        p.fwd = vNorm(vLerp(p.fwd, targetDir, 1.0 - Math.exp(-2.2 * dt)));
        orthonormalize(p);
      }
      this.showPlayerMsg(pState, 'ARENA-GRENZE — ZURÜCK!', 0.6);
    }

    // Lock-On (permanently ON with Radar-Cone; respects enemy Stealth-thruster detection radius!)
    if (s.hasRadarCone) {
      const aimDir = p.controlStyle === 'chase' ? p.fwd : this.getAimDir(pState);
      const maxLockDist = Math.max(PLAYER.LOCK_MAX_DIST, s.lockRange || 240);
      let bestId = null;
      let bestDot = PLAYER.LOCK_MIN_DOT;
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        const rel = vSub(other.plane.pos, p.pos);
        const d = vLen(rel);
        const effectiveMax = Math.min(maxLockDist, other.rogue.stats.stealthDist || 9999);
        if (d > PLAYER.LOCK_MIN_DIST && d < effectiveMax) {
          const dv = vDot(vNorm(rel), aimDir);
          if (dv > bestDot) {
            bestDot = dv;
            bestId = other.id;
          }
        }
      }
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const rel = vSub(e.pos, p.pos);
        const d = vLen(rel);
        if (d > PLAYER.LOCK_MIN_DIST && d < maxLockDist) {
          const dv = vDot(vNorm(rel), aimDir);
          if (dv > bestDot) {
            bestDot = dv;
            bestId = e.id;
          }
        }
      }
      if (!bestId) {
        p.lockedTargetId = null;
        p.lockTimer = 0;
      } else if (bestId === p.lockedTargetId) {
        p.lockTimer = Math.min(1, p.lockTimer + dt);
      } else {
        p.lockedTargetId = bestId;
        p.lockTimer = 0.05;
      }
    } else {
      p.lockedTargetId = null;
      p.lockTimer = 0;
    }
  }

  step(dt) {
    if (this.matchOver) return;
    this.timeElapsed += dt;
    this.matchTime += dt;

    // Manage global VS Time-Booster freeze (freezes everyone EXCEPT activator + activator's attacks!)
    if (this.timeFreezeOwnerId !== null) {
      this.timeFreezeRemaining -= dt;
      if (this.timeFreezeRemaining <= 0 || !this.players.has(this.timeFreezeOwnerId)) {
        this.timeFreezeOwnerId = null;
        this.timeFreezeRemaining = 0;
      }
    }
    const freezeOwner = this.timeFreezeOwnerId;
    const worldDt = freezeOwner !== null ? 0 : dt;

    for (const f of this.killfeed) f.ttl -= dt;
    this.killfeed = this.killfeed.filter((f) => f.ttl > 0);

    for (const ps of this.players.values()) {
      const pDt = (freezeOwner !== null && ps.id !== freezeOwner) ? 0 : dt;
      if (pDt > 0) {
        this.stepPlayer(ps, pDt);
      } else {
        // Still decay hit-invuln & flash message timer on frozen Time-Stop victims!
        if (ps.plane.invuln > 0) ps.plane.invuln = Math.max(0, ps.plane.invuln - dt);
        if (ps.flashTimer > 0) ps.flashTimer = Math.max(0, ps.flashTimer - dt);
      }
    }

    // Optional AI jets & SAMs (frozen during Time-Booster!)
    if (worldDt > 0 && this.rules.aiEnabled) {
      this.spawnTimer -= worldDt;
      const airCount = this.enemies.filter((e) => e.kind === 'fighter' || e.kind === 'ace').length;
      if (this.spawnTimer <= 0 && airCount < 4) {
        this.spawnAI();
        this.spawnTimer = 6.0;
      }
    }

    const livingPlayers = Array.from(this.players.values()).filter((p) => p.alive);
    if (worldDt > 0) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        e.age += worldDt;
        e.shootTimer -= worldDt;
        if (e.hitFlash > 0) e.hitFlash -= worldDt;

        let target = null;
        let minDist = Infinity;
        for (const lp of livingPlayers) {
          const d = vLen(vSub(lp.plane.pos, e.pos));
          if (d <= (lp.rogue.stats.stealthDist || 9999) && d < minDist) {
            minDist = d;
            target = lp;
          }
        }
        if (!target) continue;

        if (e.kind === 'fighter' || e.kind === 'ace') {
          let tDir = vNorm(vSub(target.plane.pos, e.pos));
          if (e.pos[1] < 24.0) {
            const urgency = clamp((24.0 - e.pos[1]) / 12.0, 0, 1);
            tDir = vNorm([tDir[0], Math.max(tDir[1], 0.22 + urgency * 0.65), tDir[2]]);
          }
          e.fwd = vNorm(vLerp(e.fwd, tDir, Math.min(1, (e.kind === 'ace' ? 1.5 : 1.0) * worldDt)));
          orthonormalize(e);
          e.pos = vAdd(e.pos, vMul(e.fwd, e.speed * worldDt));
          if (e.pos[1] < 11.5) {
            e.pos[1] = 11.5;
            if (e.fwd[1] < 0) e.fwd = vNorm([e.fwd[0], 0.12, e.fwd[2]]);
          }
          if (e.shootTimer <= 0 && minDist < 140 && vDot(e.fwd, tDir) >= 0.93) {
            e.shootTimer = 2.6 + Math.random() * 1.2;
            const firePos = vAdd(e.pos, vMul(e.fwd, 2.8));
            this.projectiles.push(createProjectile('ai', firePos, vMul(tDir, 76), 2.8, 'enemy_plane'));
          }
        } else if (e.kind === 'sam') {
          if (e.shootTimer <= 0 && minDist > ENEMIES.SAM_MIN_RANGE && minDist < ENEMIES.SAM_MAX_RANGE && this.enemySams.length < 4) {
            e.shootTimer = 4.6;
            const lp = [e.pos[0], e.pos[1] + 2.5, e.pos[2]];
            const dir = vNorm(vAdd(vNorm(vSub(target.plane.pos, lp)), [0, 0.45, 0]));
            const sam = createEnemySAM(lp, dir);
            sam.targetId = target.id;
            this.enemySams.push(sam);
          }
        }
      }
    }

    const hitsTerrainSwept = (a, b, pad = 0.35) => {
      for (const f of [0.2, 0.4, 0.6, 0.8, 1.0]) {
        const sx = a[0] + (b[0] - a[0]) * f;
        const sy = a[1] + (b[1] - a[1]) * f;
        const sz = a[2] + (b[2] - a[2]) * f;
        const gy = getIslandGroundHeight(sx, sz);
        if (sy <= (gy !== null ? gy + pad : 0.2)) return [sx, sy, sz];
      }
      return null;
    };

    // Projectiles (only activator's projectiles move during Time-Booster!)
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      const prDt = (freezeOwner !== null && pr.owner !== freezeOwner) ? 0 : dt;
      if (prDt <= 0) continue;
      pr.life -= prDt;
      if (pr.life <= 0) {
        pr.alive = false;
        continue;
      }
      pr.prevPos = [...pr.pos];
      pr.pos = vAdd(pr.pos, vMul(pr.vel, prDt));
      if (hitsTerrainSwept(pr.prevPos, pr.pos, 0.35)) {
        pr.alive = false;
        continue;
      }

      // Hit players
      for (const ps of livingPlayers) {
        if (ps.id === pr.owner || this.areAllies(pr.owner, ps.id)) continue;
        if (distPointToSegment(ps.plane.pos, pr.prevPos, pr.pos) < 3.6) {
          pr.alive = false;
          if (ps.plane.dodgeInvuln > 0) {
            this.showPlayerMsg(ps, 'AUSGEWICHEN!', 0.6);
          } else {
            const crit = this.computeCritMultiplier(pr.owner, 'player', ps.plane, ps.weakspot, pr.prevPos, pr.pos);
            const dmg = Math.round((pr.damage || 1) * crit * 10) / 10;
            this.damagePlayer(ps, pr.owner, dmg, crit > 1 ? 'CRIT-KANONE' : 'KANONE');
            this.spawnExplosion(pr.pos, crit > 1 ? 1.15 : 0.6, crit > 1 ? 0.58 : 0.45, crit > 1 ? 'crit' : 'normal');
          }
          break;
        }
      }
      if (!pr.alive || pr.owner === 'ai') continue;

      // Hit AI / SAMs
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (distPointToSegment(e.pos, pr.prevPos, pr.pos) < 5.0) {
          pr.alive = false;
          const crit = this.computeCritMultiplier(pr.owner, e.kind, e, e.weakspot, pr.prevPos, pr.pos);
          e.hp -= (pr.damage || 1) * crit;
          e.hitFlash = 0.1;
          if (e.hp <= 0) {
            e.alive = false;
            if (e.kind === 'sam') this.spawnExplosion(e.pos, 1.9, 0.95, 'sam_dirt');
            else this.spawnExplosion(e.pos, crit > 1 ? 1.6 : 1.4, 0.7, crit > 1 ? 'crit' : 'normal');
            const atk = this.players.get(pr.owner);
            if (atk) {
              atk.score += e.points;
              if (atk.rogue.stats.hasCollectorTank && atk.alive && !atk.rogue.stats.noNormalHeal) {
                atk.plane.hp = Math.min(atk.plane.maxHp, atk.plane.hp + atk.rogue.stats.hpPerKill);
              }
            }
          } else if (crit > 1) {
            this.spawnExplosion(pr.pos, 1.0, 0.52, 'crit');
          }
          break;
        }
      }
    }

    // Homing / Ant / Davy missiles
    for (const m of this.missiles) {
      if (!m.alive) continue;
      const mDt = (freezeOwner !== null && m.ownerId !== freezeOwner) ? 0 : dt;
      if (mDt <= 0) continue;
      m.life -= mDt;
      if (m.life <= 0) {
        m.alive = false;
        if (m.splashRadius > 0) this.detonateSplash(m.ownerId, m.pos, m.splashRadius, m.damage || 12, 'DAVY');
        else this.spawnExplosion(m.pos, 1.4);
        continue;
      }
      const cand = this.findLockCandidate(m.ownerId, m.targetId);
      if (cand) {
        m.fwd = vNorm(vLerp(m.fwd, vNorm(vSub(cand.pos, m.pos)), Math.min(1, (m.turnRate || 4.4) * mDt)));
      }
      m.prevPos = [...m.pos];
      m.pos = vAdd(m.pos, vMul(m.fwd, m.speed * mDt));
      const mHitP = hitsTerrainSwept(m.prevPos, m.pos, 0.45);
      if (mHitP) {
        m.alive = false;
        if (m.splashRadius > 0) this.detonateSplash(m.ownerId, mHitP, m.splashRadius, m.damage || 12, 'DAVY');
        else this.spawnExplosion(mHitP, 1.8);
        continue;
      }

      const hitR = m.kind === 'davy' ? 6.5 : 4.5;
      for (const ps of livingPlayers) {
        if (ps.id === m.ownerId || this.areAllies(m.ownerId, ps.id)) continue;
        if (distPointToSegment(ps.plane.pos, m.prevPos, m.pos) < hitR) {
          m.alive = false;
          if (m.splashRadius > 0) {
            this.detonateSplash(m.ownerId, m.pos, m.splashRadius, m.damage || 18, 'DAVY');
          } else {
            this.spawnExplosion(ps.plane.pos, m.kind === 'ant' ? 1.1 : 2.0);
            if (ps.plane.dodgeInvuln > 0) this.showPlayerMsg(ps, 'RAKETE AUSGEWICHEN!', 0.8);
            else this.damagePlayer(ps, m.ownerId, m.damage || 3, m.kind === 'ant' ? 'ANT-SCHWARM' : 'RAKETE');
          }
          break;
        }
      }
      if (!m.alive) continue;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (distPointToSegment(e.pos, m.prevPos, m.pos) < hitR + 0.8) {
          m.alive = false;
          if (m.splashRadius > 0) {
            this.detonateSplash(m.ownerId, m.pos, m.splashRadius, m.damage || 18, 'DAVY');
          } else {
            e.hp -= (m.damage || 10);
            if (e.hp <= 0) {
              e.alive = false;
              if (e.kind === 'sam') this.spawnExplosion(e.pos, 1.9, 0.95, 'sam_dirt');
              else this.spawnExplosion(e.pos, 1.8);
              const atk = this.players.get(m.ownerId);
              if (atk) {
                atk.score += e.points;
                if (atk.rogue.stats.hasCollectorTank && atk.alive && !atk.rogue.stats.noNormalHeal) {
                  atk.plane.hp = Math.min(atk.plane.maxHp, atk.plane.hp + atk.rogue.stats.hpPerKill);
                }
              }
            }
          }
          break;
        }
      }
    }

    // Bomber-Body gravity bombs
    for (const b of this.bombs) {
      if (!b.alive) continue;
      const bDt = (freezeOwner !== null && b.owner !== freezeOwner) ? 0 : dt;
      if (bDt <= 0) continue;
      b.life -= bDt;
      b.vel[1] -= 32.0 * bDt;
      b.pos = vAdd(b.pos, vMul(b.vel, bDt));
      const gY = getIslandGroundHeight(b.pos[0], b.pos[2]) ?? 0;
      let hit = b.life <= 0 || b.pos[1] <= gY + 0.6;
      if (!hit) {
        for (const ps of livingPlayers) {
          if (ps.id === b.owner || this.areAllies(b.owner, ps.id)) continue;
          if (vLen(vSub(ps.plane.pos, b.pos)) < 6.0) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        b.alive = false;
        this.detonateSplash(b.owner, b.pos, b.splashRadius || 18.0, b.damage || 9.0, 'BOMBE');
      }
    }

    // Wormholes decay (createWormhole uses timer / maxTimer!)
    for (const wh of this.wormholes) wh.timer -= dt;
    this.wormholes = this.wormholes.filter((wh) => wh.timer > 0);

    // Enemy SAMs (frozen during Time-Booster!)
    if (worldDt > 0) {
      for (const sam of this.enemySams) {
        if (!sam.alive) continue;
        sam.life -= worldDt;
        if (sam.life <= 0) {
          sam.alive = false;
          this.spawnExplosion(sam.pos, 1.0);
          continue;
        }
        if (sam.distracted) {
          sam.distractTimer -= worldDt;
          if (sam.flarePos) sam.fwd = vNorm(vLerp(sam.fwd, vNorm(vSub(sam.flarePos, sam.pos)), Math.min(1, 5 * worldDt)));
          if (sam.distractTimer <= 0) {
            sam.alive = false;
            this.spawnExplosion(sam.pos, 1.1);
            continue;
          }
        } else {
          const tgt = this.players.get(sam.targetId);
          if (tgt && tgt.alive && !tgt.rogue.stats.hasStealth) {
            sam.fwd = vNorm(vLerp(sam.fwd, vNorm(vSub(tgt.plane.pos, sam.pos)), Math.min(1, 2.3 * worldDt)));
          }
        }
        sam.pos = vAdd(sam.pos, vMul(sam.fwd, sam.speed * worldDt));
        if (!sam.distracted) {
          for (const ps of livingPlayers) {
            if (vLen(vSub(sam.pos, ps.plane.pos)) < 3.8) {
              sam.alive = false;
              this.spawnExplosion(ps.plane.pos, 1.5);
              this.damagePlayer(ps, 'sam', 2, 'SAM');
              break;
            }
          }
        }
      }
    }

    // Flares, explosions, cleanup
    for (const fl of this.flares) {
      fl.life -= dt;
      fl.vel[0] *= 0.96;
      fl.vel[1] -= 12 * dt;
      fl.vel[2] *= 0.96;
      fl.pos = vAdd(fl.pos, vMul(fl.vel, dt));
    }
    this.flares = this.flares.filter((f) => f.life > 0 && f.pos[1] > 0.2);

    for (const ex of this.explosions) ex.timer -= dt;
    this.explosions = this.explosions.filter((e) => e.timer > 0);
    for (const pt of this.particles) {
      pt.life -= dt;
      pt.pos = vAdd(pt.pos, vMul(pt.vel, dt));
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
    this.enemies = this.enemies.filter((e) => e.alive);
    this.projectiles = this.projectiles.filter((p) => p.alive);
    this.missiles = this.missiles.filter((m) => m.alive);
    this.bombs = this.bombs.filter((b) => b.alive);
    this.enemySams = this.enemySams.filter((s) => s.alive);

    this.checkWinConditions();
  }

  getSnapshot() {
    return {
      t: r2(this.timeElapsed),
      matchTime: r2(this.matchTime),
      rules: this.rules,
      teamScore: this.teamScore,
      matchOver: this.matchOver,
      winner: this.winner,
      timeFrozenBy: this.timeFreezeOwnerId,
      killfeed: this.killfeed.map((k) => ({ id: k.id, text: k.text, color: k.color })),
      players: Array.from(this.players.values()).map((ps) => {
        const s = ps.rogue.stats;
        return {
          id: ps.id,
          name: ps.name,
          team: ps.team,
          color: ps.color,
          kills: ps.kills,
          deaths: ps.deaths,
          score: ps.score,
          alive: ps.alive,
          respawnTimer: r2(ps.respawnTimer),
          flashMsg: ps.flashTimer > 0 ? ps.flashMsg : '',
          loadout: ps.rogue.loadout,
          weakspot: ps.weakspot,
          weakspotTier: s.weakspotTier,
          radarRange: s.radarRange,
          hasStealth: Boolean(s.hasStealth),
          stealthDist: s.stealthDist || 9999,
          pos: rv(ps.plane.pos),
          fwd: rv3(ps.plane.fwd),
          right: rv3(ps.plane.right),
          up: rv3(ps.plane.up),
          speed: r2(ps.plane.speed),
          hp: r2(ps.plane.hp),
          maxHp: ps.plane.maxHp,
          shieldHp: r2(ps.plane.shieldHp || 0),
          shieldMaxHp: ps.plane.shieldMaxHp || 0,
          heavyCharges: ps.plane.heavyCharges || 0,
          selectedSecondary: ps.plane.selectedSecondary || 'none',
          missiles: ps.plane.missiles,
          maxMissiles: ps.plane.maxMissiles,
          missileRecharge: r2(ps.plane.missileRecharge),
          davyCd: r2(ps.plane.davyCd || 0),
          bombCd: r2(ps.plane.bombCd || 0),
          antCd: r2(ps.plane.antCd || 0),
          warpChargeTimer: r2(ps.plane.warpChargeTimer || 0),
          warpChargeMax: ps.plane.warpChargeMax || 0.5,
          boosterActiveFlash: r2(ps.plane.boosterActiveFlash || 0),
          bomberDoorTimer: r2(ps.plane.bomberDoorTimer || 0),
          rearTurretHasTarget: Boolean(ps.plane.rearTurretHasTarget),
          rearTurretYaw: r3(ps.plane.rearTurretYaw || 0),
          rearTurretPitch: r3(ps.plane.rearTurretPitch || 0),
          rearTurretFlash: r2(ps.plane.rearTurretFlash || 0),
          gunshipHasTarget: Boolean(ps.plane.gunshipHasTarget),
          gunshipAimLocal: ps.plane.gunshipAimLocal ? rv3(ps.plane.gunshipAimLocal) : null,
          gunshipFlash: r2(ps.plane.gunshipFlash || 0),
          timeFreezeTimer: r2(ps.plane.timeFreezeTimer || 0),
          flareCd: r2(ps.plane.flareCd),
          invuln: r2(ps.plane.invuln),
          dodgeInvuln: r2(ps.plane.dodgeInvuln),
          boosting: ps.plane.boosting,
          muzzleFlashTimer: r2(ps.plane.muzzleFlashTimer || 0),
          lockEnabled: ps.plane.lockEnabled,
          lockedTargetId: ps.plane.lockedTargetId,
          lockTimer: r2(ps.plane.lockTimer),
          retX: r3(ps.plane.retX),
          retY: r3(ps.plane.retY),
          chaseX: r3(ps.plane.chaseX || ps.plane.retX),
          chaseY: r3(ps.plane.chaseY || ps.plane.retY),
          chaseDir: rv3(ps.plane.chaseDir || ps.plane.fwd),
          controlStyle: ps.plane.controlStyle || 'classic',
          trick: ps.plane.trick,
          camPos: rv(ps.camPos),
          camFwd: rv3(ps.camFwd),
          camUp: rv3(ps.camUp),
          camRight: rv3(ps.camRight),
        };
      }),
      enemies: this.enemies.map((e) => ({
        id: e.id,
        kind: e.kind,
        pos: rv(e.pos),
        fwd: rv(e.fwd),
        right: rv(e.right),
        up: rv(e.up),
        speed: r2(e.speed),
        hitFlash: r2(e.hitFlash),
        weakspot: e.weakspot || null,
      })),
      projectiles: this.projectiles.map((pr) => ({
        id: pr.id,
        owner: pr.owner,
        style: pr.style || (pr.owner === 'ai' ? 'enemy_plane' : 'player_bullet'),
        pos: rv(pr.pos),
        vel: rv(pr.vel),
      })),
      missiles: this.missiles.map((m) => ({
        id: m.id,
        ownerId: m.ownerId,
        kind: m.kind || 'homing',
        pos: rv(m.pos),
        fwd: rv(m.fwd),
      })),
      bombs: this.bombs.map((b) => ({
        id: b.id,
        pos: rv(b.pos),
        vel: rv(b.vel),
      })),
      wormholes: this.wormholes.map((wh) => ({
        id: wh.id,
        pos: rv(wh.pos),
        fwd: rv3(wh.fwd),
        timer: r2(wh.timer),
        maxTimer: r2(wh.maxTimer),
        charging: Boolean(wh.charging),
        exiting: Boolean(wh.exiting),
      })),
      enemySams: this.enemySams.map((s) => ({
        id: s.id,
        alive: Boolean(s.alive),
        targetId: s.targetId ?? null,
        pos: rv(s.pos),
        fwd: rv(s.fwd),
        distracted: s.distracted,
      })),
      flares: this.flares.map((f) => ({
        id: f.id,
        pos: rv(f.pos),
      })),
      explosions: this.explosions.map((ex) => ({
        id: ex.id,
        pos: rv(ex.pos),
        radius: r2(ex.radius),
        timer: r2(ex.timer),
        maxTimer: r2(ex.maxTimer),
        style: ex.style || 'normal',
      })),
    };
  }
}
