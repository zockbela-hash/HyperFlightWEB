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
import { getIslandGroundHeight, getSurfaceType, getTileIsland } from '../core/terrain.js';
import {
  createEnemy,
  createEnemySAM,
  createExplosion,
  createFlare,
  createHomingMissile,
  createPlane,
  createProjectile,
  resetEntityIds,
} from './entities.js';

export const DEFAULT_VS_RULES = {
  teamMode: 'ffa',    // 'ffa' | 'teams'
  maxPlayers: 4,      // 2..8 (up to 4v4)
  killLimit: 10,      // 0 = unlimited, else 3/5/10/15/20
  timeLimitSec: 180,  // 0 = unlimited, else seconds
  respawnSec: 3,      // 2..6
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

export class VSSimulation {
  constructor(rules = {}) {
    this.rules = { ...DEFAULT_VS_RULES, ...rules };
    this.players = new Map(); // id -> playerState
    this.inputs = new Map();  // id -> latest input frame
    this.resetMatch();
  }

  setRules(nextRules) {
    this.rules = {
      ...this.rules,
      ...nextRules,
      maxPlayers: clamp(Number(nextRules.maxPlayers ?? this.rules.maxPlayers), 2, 8),
      killLimit: Math.max(0, Number(nextRules.killLimit ?? this.rules.killLimit)),
      timeLimitSec: Math.max(0, Number(nextRules.timeLimitSec ?? this.rules.timeLimitSec)),
      respawnSec: clamp(Number(nextRules.respawnSec ?? this.rules.respawnSec), 1, 10),
      teamMode: nextRules.teamMode === 'teams' ? 'teams' : 'ffa',
      aiEnabled: Boolean(nextRules.aiEnabled ?? this.rules.aiEnabled),
      samsEnabled: Boolean(nextRules.samsEnabled ?? this.rules.samsEnabled),
    };
  }

  addPlayer(id, name = 'PILOT', team = null, color = null) {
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
      lastTapTime: { up: -10, down: -10, left: -10, right: -10 },
      camPos: [0, 34, -8.5],
      camFwd: [0, 0, 1],
      camUp: [0, 1, 0],
      camRight: [1, 0, 0],
      plane,
    };
    this.players.set(id, pState);
    this.spawnPlayer(pState, idx);
    return pState;
  }

  removePlayer(id) {
    this.players.delete(id);
    this.inputs.delete(id);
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
    this.enemySams = [];
    this.flares = [];
    this.explosions = [];
    this.particles = [];
    this.clouds = [];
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
      fwd = vNorm([-x, 0, -z]);
    }

    const right = vNorm(vCross([0, 1, 0], fwd));
    const up = vCross(fwd, right);

    const p = pState.plane;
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
    p.speed = PLAYER.SPEED_CRUISE;
    p.sinkVel = 0;
    p.hp = PLAYER.MAX_HP;
    p.missiles = PLAYER.MAX_MISSILES;
    p.missileRecharge = 0;
    p.missileCd = 0;
    p.flareCd = 0;
    p.shootCd = 0;
    p.muzzleFlashTimer = 0;
    p.invuln = 2.4;
    p.dodgeInvuln = 0;
    p.trick = null;
    p.lockedTargetId = null;
    p.lockTimer = 0;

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
          this.enemies.push(createEnemy('sam', [ex, 1.2, ez]));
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

  spawnExplosion(pos, scale = 1.0, duration = 0.65) {
    this.explosions.push(createExplosion(pos, 2.4 * scale, duration));
    const count = Math.min(18, Math.floor(7 * scale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = randRange(-0.5, 1.1);
      const spd = randRange(6, 22 * Math.min(2, scale));
      this.addParticle(pos, [Math.cos(a) * Math.cos(el) * spd, Math.sin(el) * spd + 3, Math.sin(a) * Math.cos(el) * spd], Math.random() < 0.55 ? 'fire' : 'smoke', randRange(0.45, 1.1));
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
    p.trick = kind;
    p.trickTimer = 0;
    p.trickBaseFwd = [...p.fwd];
    p.trickBaseRight = [...p.right];
    p.trickBaseUp = [...p.up];
    p.retX = 0;
    p.retY = 0;
    if (kind === 'roll_left' || kind === 'roll_right') {
      p.trickDuration = TRICKS.ROLL_DURATION;
      p.trickCd = TRICKS.ROLL_CD;
      p.dodgeInvuln = TRICKS.ROLL_DODGE_INVULN;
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
      p.trickDuration = TRICKS.TURN180_DURATION;
      p.trickCd = TRICKS.TURN180_CD;
      p.dodgeInvuln = TRICKS.TURN180_DODGE_INVULN;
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

  awardKill(attackerId, victimLabel, method = 'LASER') {
    const atk = this.players.get(attackerId);
    if (!atk) return;
    atk.kills += 1;
    atk.score += method === 'RAKETE' ? 300 : 200;
    if (this.rules.teamMode === 'teams') {
      this.teamScore[atk.team] = (this.teamScore[atk.team] || 0) + 1;
    }
    this.pushFeed(`${atk.name} ✕ ${victimLabel} [${method}]`, atk.color);
    this.checkWinConditions();
  }

  damagePlayer(victim, attackerId, amount = 1, method = 'LASER') {
    const p = victim.plane;
    if (!victim.alive || p.invuln > 0 || p.dodgeInvuln > 0) return false;
    p.hp -= amount;
    p.invuln = 0.55;
    this.showPlayerMsg(victim, `TREFFER! (-${amount})`, 0.9);
    if (p.hp <= 0) {
      victim.alive = false;
      victim.deaths += 1;
      victim.respawnTimer = this.rules.respawnSec;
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

  stepPlayer(pState, dt) {
    const p = pState.plane;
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
    if (p.flareCd > 0) p.flareCd -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.dodgeInvuln > 0) p.dodgeInvuln -= dt;
    if (p.trickCd > 0) p.trickCd -= dt;

    if (p.missiles < p.maxMissiles) {
      p.missileRecharge += dt;
      if (p.missileRecharge >= PLAYER.MISSILE_RECHARGE_TIME) {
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
      p.chaseYaw = Math.atan2(p.fwd[0], p.fwd[2]);
      p.chasePitch = Math.asin(clamp(p.fwd[1], -0.92, 0.92));
      const cp = Math.cos(p.chasePitch);
      p.chaseDir = [Math.sin(p.chaseYaw) * cp, Math.sin(p.chasePitch), Math.cos(p.chaseYaw) * cp];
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
          p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
          p.chasePitch = Math.asin(clamp(p.chaseDir[1], -0.92, 0.92));
        } else {
          const inX = inp.useDirectAim
            ? (Math.abs(inp.aimX || 0) > 0.04 ? clamp(inp.aimX, -1, 1) : 0)
            : ((inp.right ? 1 : 0) - (inp.left ? 1 : 0));
          const rawY = inp.useDirectAim
            ? (Math.abs(inp.aimY || 0) > 0.04 ? clamp(inp.aimY, -1, 1) : 0)
            : ((inp.up ? 1 : 0) - (inp.down ? 1 : 0));
          const inY = (!inp.useDirectAim && inp.kbInvertY) ? -rawY : rawY;
          p.chaseYaw = (p.chaseYaw || 0) + inX * 2.05 * (inp.reticleSpeedScale || 1.0) * dt;
          p.chasePitch = clamp((p.chasePitch || 0) + inY * 1.65 * (inp.reticleSpeedScale || 1.0) * dt, -1.18, 1.18);
          const cp = Math.cos(p.chasePitch);
          p.chaseDir = vNorm([Math.sin(p.chaseYaw) * cp, Math.sin(p.chasePitch), Math.cos(p.chaseYaw) * cp]);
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
        p.up = rotateAxis(p.up, p.fwd, 2.8 * dt);
        p.right = rotateAxis(p.right, p.fwd, 2.8 * dt);
      }
      if (inp.rollR) {
        p.up = rotateAxis(p.up, p.fwd, -2.8 * dt);
        p.right = rotateAxis(p.right, p.fwd, -2.8 * dt);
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
      }
    }

    p.boosting = Boolean(inp.boost && !inp.brake);
    p.braking = Boolean(inp.brake && !inp.boost);

    if (p.trick !== 'cobra') {
      const targetSpd = p.boosting ? PLAYER.SPEED_BOOST : p.braking ? PLAYER.SPEED_BRAKE : PLAYER.SPEED_CRUISE;
      p.speed += (targetSpd - p.speed) * Math.min(1, 5.0 * dt);
    }

    // Weapons (Autocannon bullets with muzzle flash — in 'chase' mode fire along aircraft nose!)
    if (p.muzzleFlashTimer > 0) p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    if (inp.shoot && p.shootCd <= 0) {
      const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir(pState);
      const aimTarget = vAdd(p.pos, vMul(aimDir, 90.0));
      const boltSpeed = p.speed + 205.0;
      for (const side of [-1.45, 1.45]) {
        const muzzle = vAdd(vAdd(p.pos, vMul(p.right, side)), vMul(p.fwd, 1.85));
        this.projectiles.push(
          createProjectile(pState.id, muzzle, vMul(vNorm(vSub(aimTarget, muzzle)), boltSpeed), 2.1, 'player_bullet'),
        );
      }
      p.muzzleFlashTimer = 0.075;
      p.shootCd = Math.max(0.085, PLAYER.SHOOT_CD * 0.85);
    }

    if (inp.toggleLock && !pState.prevToggleLock) {
      p.lockEnabled = !p.lockEnabled;
      p.lockedTargetId = null;
      p.lockTimer = 0;
      this.showPlayerMsg(pState, p.lockEnabled ? 'ZIELERFASSUNG AN!' : 'ZIELERFASSUNG AUS', 0.9);
    }
    pState.prevToggleLock = Boolean(inp.toggleLock);

    if (inp.missile && !pState.prevMissileBtn) {
      if (p.missiles > 0 && p.missileCd <= 0) {
        p.missiles -= 1;
        p.missileCd = PLAYER.MISSILE_CD;
        const aimDir = (p.trick !== null || p.controlStyle === 'chase') ? p.fwd : this.getAimDir(pState);
        const launchPos = vSub(p.pos, vMul(p.up, 0.7));
        const tgt = p.lockEnabled && p.lockTimer >= PLAYER.LOCK_TIME ? p.lockedTargetId : null;
        const ms = createHomingMissile(launchPos, aimDir, tgt, 126.0);
        ms.ownerId = pState.id;
        this.missiles.push(ms);
        this.showPlayerMsg(pState, tgt ? 'RAKETE START! (LOCK)' : 'RAKETE START!', 0.9);
      }
    }
    pState.prevMissileBtn = Boolean(inp.missile);

    if (inp.flare && !pState.prevFlareBtn && p.flareCd <= 0) {
      p.flareCd = PLAYER.FLARE_CD;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const vel = vAdd(vMul(p.fwd, p.speed * 0.35), vAdd(vMul(p.right, side * randRange(10, 22)), vMul(p.up, randRange(-14, -4))));
          this.flares.push(createFlare(vSub(p.pos, vMul(p.up, 0.8)), vel));
        }
      }
      // Divert incoming SAMs and enemy homing missiles near player!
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
            p.speed = Math.max(PLAYER.SPEED_STALL_MIN, p.speed - (!inp.boost ? 15 : 8.5) * dt);

            const pitchIn = inp.useDirectAim
              ? (Math.abs(inp.aimY || 0) > 0.12 ? clamp(inp.aimY, -1, 1) : 0)
              : (inp.up ? 1 : 0);
            if (pitchIn !== 0) {
              p.fwd = rotateAxis(p.fwd, p.right, -pitchIn * 2.5 * dt);
              p.up = rotateAxis(p.up, p.right, -pitchIn * 2.5 * dt);
            }

            const yawIn = inp.useDirectAim
              ? (Math.abs(inp.aimX || 0) > 0.12 ? clamp(inp.aimX, -1, 1) : 0)
              : ((inp.right ? 1 : 0) - (inp.left ? 1 : 0));
            if (yawIn !== 0) {
              p.fwd = rotateAxis(p.fwd, p.up, yawIn * 2.35 * dt);
              p.right = rotateAxis(p.right, p.up, yawIn * 2.35 * dt);
            }

            const rollIn = (inp.rollL ? 1 : 0) - (inp.rollR ? 1 : 0);
            if (rollIn !== 0) {
              p.up = rotateAxis(p.up, p.fwd, rollIn * 3.1 * dt);
              p.right = rotateAxis(p.right, p.fwd, rollIn * 3.1 * dt);
            }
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
          p.speed = Math.min(PLAYER.SPEED_CRUISE, p.speed + 38 * dt);
          p.pos = vAdd(p.pos, vMul(vSub(vMul(p.driftVec, p.speed), [0, p.sinkVel, 0]), dt));
          if (vDot(p.driftVec, p.fwd) > 0.96 || p.trickTimer > 0.55) {
            p.cobraRoll = 0;
            p.cobraAngle = 0;
            p.sinkVel = 0;
            p.trick = null;
          }
        }
        // Keep persistent chase target circle aligned with nose during/after drift
        const df = vNorm(p.fwd);
        p.chaseDir = [...df];
        p.chaseYaw = Math.atan2(df[0], df[2]);
        p.chasePitch = Math.asin(clamp(df[1], -0.92, 0.92));
        p.chaseX = 0;
        p.chaseY = 0;
        p.retX = 0;
        p.retY = 0;
        pState.camFwd = vNorm(vLerp(pState.camFwd, vNorm(vLerp(p.driftVec, p.fwd, 0.45)), 1 - Math.exp(-7.5 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, p.trickBaseUp, 1 - Math.exp(-7.5 * dt)));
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
        // Rotate persistent chase target circle 180° with the aircraft so it never snaps back!
        const tf = vNorm(p.fwd);
        p.chaseDir = [...tf];
        p.chaseYaw = Math.atan2(tf[0], tf[2]);
        p.chasePitch = Math.asin(clamp(tf[1], -0.92, 0.92));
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
      if (p.controlStyle === 'chase') {
        const desiredDir = p.chaseDir ? vNorm(p.chaseDir) : [...p.fwd];
        const localX = vDot(desiredDir, p.right);
        const localY = vDot(desiredDir, p.up);
        const pr = clamp(localY * 5.8, -3.5, 3.5);
        const yr = clamp(localX * 4.4, -2.7, 2.7);
        p.fwd = rotateAxis(p.fwd, p.right, -pr * dt);
        p.up = rotateAxis(p.up, p.right, -pr * dt);
        p.fwd = rotateAxis(p.fwd, p.up, yr * dt);
        p.right = rotateAxis(p.right, p.up, yr * dt);
        if (!inp.rollL && !inp.rollR && Math.abs(p.fwd[1]) < 0.88) {
          const horizR = vNorm(vCross([0, 1, 0], p.fwd));
          const horizU = vCross(p.fwd, horizR);
          const turnErrX = vDot(desiredDir, horizR);
          const bank = clamp(turnErrX * 2.2, -1.15, 1.15);
          p.up = vNorm(vLerp(p.up, vAdd(vMul(horizU, Math.cos(bank)), vMul(horizR, Math.sin(bank))), 1 - Math.exp(-6.0 * dt)));
        }
      } else {
        const aimDir = this.getAimDir(pState);
        const localX = vDot(aimDir, p.right);
        const localY = vDot(aimDir, p.up);
        p.fwd = rotateAxis(p.fwd, p.right, -localY * 4.8 * dt);
        p.up = rotateAxis(p.up, p.right, -localY * 4.8 * dt);
        p.fwd = rotateAxis(p.fwd, p.up, localX * 3.8 * dt);
        p.right = rotateAxis(p.right, p.up, localX * 3.8 * dt);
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
        const camGoal = p.chaseDir ? vNorm(vLerp(p.fwd, p.chaseDir, 0.72)) : p.fwd;
        pState.camFwd = vNorm(vLerp(pState.camFwd, camGoal, 1 - Math.exp(-10 * dt)));
        pState.camUp = vNorm(vLerp(pState.camUp, [0, 1, 0], 1 - Math.exp(-8 * dt)));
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
      p.invuln = 0;
      p.dodgeInvuln = 0;
      this.damagePlayer(pState, null, 999, 'INSEL-KOLLISION');
      return;
    }

    // Soft ocean floor & altitude ceiling
    if (p.pos[1] < PLAYER.MIN_ALT) {
      p.pos[1] = PLAYER.MIN_ALT;
      p.sinkVel = 0;
      if (p.trick !== 'cobra') {
        p.fwd = vNorm([p.fwd[0], Math.max(0.18, Math.abs(p.fwd[1])), p.fwd[2]]);
        p.right = vNorm(vCross([0, 1, 0], p.fwd));
        p.up = vCross(p.fwd, p.right);
        if (p.controlStyle === 'chase') {
          p.chasePitch = Math.max(0.18, p.chasePitch || 0);
          const cp = Math.cos(p.chasePitch);
          p.chaseDir = vNorm([Math.sin(p.chaseYaw || 0) * cp, Math.sin(p.chasePitch), Math.cos(p.chaseYaw || 0) * cp]);
          if (p.chaseY < 0) p.chaseY = 0;
        }
      }
    } else if (p.pos[1] > PLAYER.MAX_ALT) {
      p.pos[1] = PLAYER.MAX_ALT;
    }

    // Soft arena boundary turn-back (guides chase target circle itself so nose & circle NEVER fight!)
    const horizDist = Math.hypot(p.pos[0], p.pos[2]);
    if (horizDist > 340.0) {
      const toCenter = vNorm([-p.pos[0], 0, -p.pos[2]]);
      if (p.controlStyle === 'chase' && p.chaseDir) {
        let targetDir = toCenter;
        if (vDot(p.chaseDir, toCenter) < -0.92) {
          // Perpendicular nudge so straight-out flyers never deadlock at 180° opposite center
          targetDir = vNorm([toCenter[2], 0, -toCenter[0]]);
        }
        const turnK = 1.0 - Math.exp(-2.6 * dt);
        p.chaseDir = vNorm(vLerp(p.chaseDir, targetDir, turnK));
        pState.camFwd = vNorm(vLerp(pState.camFwd, targetDir, turnK));
        p.chaseYaw = Math.atan2(p.chaseDir[0], p.chaseDir[2]);
        p.chasePitch = Math.asin(clamp(p.chaseDir[1], -0.92, 0.92));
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

    // Lock-On (targets enemy players AND optional AI enemies — uses nose vector in chase mode!)
    if (p.lockEnabled) {
      const aimDir = p.controlStyle === 'chase' ? p.fwd : this.getAimDir(pState);
      let bestId = null;
      let bestDot = PLAYER.LOCK_MIN_DOT;
      for (const other of this.players.values()) {
        if (!other.alive || this.areAllies(pState.id, other.id)) continue;
        const rel = vSub(other.plane.pos, p.pos);
        const d = vLen(rel);
        if (d > PLAYER.LOCK_MIN_DIST && d < PLAYER.LOCK_MAX_DIST) {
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
        if (d > PLAYER.LOCK_MIN_DIST && d < PLAYER.LOCK_MAX_DIST) {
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

    for (const f of this.killfeed) f.ttl -= dt;
    this.killfeed = this.killfeed.filter((f) => f.ttl > 0);

    for (const ps of this.players.values()) {
      this.stepPlayer(ps, dt);
    }

    // Optional AI jets & SAMs
    if (this.rules.aiEnabled) {
      this.spawnTimer -= dt;
      const airCount = this.enemies.filter((e) => e.kind === 'fighter' || e.kind === 'ace').length;
      if (this.spawnTimer <= 0 && airCount < 4) {
        this.spawnAI();
        this.spawnTimer = 6.0;
      }
    }

    const livingPlayers = Array.from(this.players.values()).filter((p) => p.alive);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.age += dt;
      e.shootTimer -= dt;
      if (e.hitFlash > 0) e.hitFlash -= dt;

      let target = null;
      let minDist = Infinity;
      for (const lp of livingPlayers) {
        const d = vLen(vSub(lp.plane.pos, e.pos));
        if (d < minDist) {
          minDist = d;
          target = lp;
        }
      }
      if (!target) continue;

      if (e.kind === 'fighter' || e.kind === 'ace') {
        const tDir = vNorm(vSub(target.plane.pos, e.pos));
        e.fwd = vNorm(vLerp(e.fwd, tDir, Math.min(1, (e.kind === 'ace' ? 1.5 : 1.0) * dt)));
        orthonormalize(e);
        e.pos = vAdd(e.pos, vMul(e.fwd, e.speed * dt));
        if (e.pos[1] < 10) e.pos[1] = 10;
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

    // Projectiles
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.life -= dt;
      if (pr.life <= 0) {
        pr.alive = false;
        continue;
      }
      pr.prevPos = [...pr.pos];
      pr.pos = vAdd(pr.pos, vMul(pr.vel, dt));
      if (pr.pos[1] <= 0.2) {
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
            this.damagePlayer(ps, pr.owner, 1, 'LASER');
            this.spawnExplosion(pr.pos, 0.6, 0.45);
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
          e.hp -= 1;
          e.hitFlash = 0.1;
          if (e.hp <= 0) {
            e.alive = false;
            this.spawnExplosion(e.pos, 1.4);
            const atk = this.players.get(pr.owner);
            if (atk) atk.score += e.points;
          }
          break;
        }
      }
    }

    // Homing missiles
    for (const m of this.missiles) {
      if (!m.alive) continue;
      m.life -= dt;
      if (m.life <= 0) {
        m.alive = false;
        this.spawnExplosion(m.pos, 1.4);
        continue;
      }
      const cand = this.findLockCandidate(m.ownerId, m.targetId);
      if (cand) {
        m.fwd = vNorm(vLerp(m.fwd, vNorm(vSub(cand.pos, m.pos)), Math.min(1, 4.4 * dt)));
      }
      m.prevPos = [...m.pos];
      m.pos = vAdd(m.pos, vMul(m.fwd, m.speed * dt));
      if (m.pos[1] <= 0.2) {
        m.alive = false;
        this.spawnExplosion(m.pos, 1.8);
        continue;
      }

      for (const ps of livingPlayers) {
        if (ps.id === m.ownerId || this.areAllies(m.ownerId, ps.id)) continue;
        if (distPointToSegment(ps.plane.pos, m.prevPos, m.pos) < 4.5) {
          m.alive = false;
          this.spawnExplosion(ps.plane.pos, 2.0);
          if (ps.plane.dodgeInvuln > 0) this.showPlayerMsg(ps, 'RAKETE AUSGEWICHEN!', 0.8);
          else this.damagePlayer(ps, m.ownerId, 3, 'RAKETE');
          break;
        }
      }
      if (!m.alive) continue;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (distPointToSegment(e.pos, m.prevPos, m.pos) < 5.2) {
          m.alive = false;
          e.alive = false;
          this.spawnExplosion(e.pos, 1.8);
          break;
        }
      }
    }

    // Enemy SAMs
    for (const sam of this.enemySams) {
      if (!sam.alive) continue;
      sam.life -= dt;
      if (sam.life <= 0) {
        sam.alive = false;
        this.spawnExplosion(sam.pos, 1.0);
        continue;
      }
      if (sam.distracted) {
        sam.distractTimer -= dt;
        if (sam.flarePos) sam.fwd = vNorm(vLerp(sam.fwd, vNorm(vSub(sam.flarePos, sam.pos)), Math.min(1, 5 * dt)));
        if (sam.distractTimer <= 0) {
          sam.alive = false;
          this.spawnExplosion(sam.pos, 1.1);
          continue;
        }
      } else {
        const tgt = this.players.get(sam.targetId);
        if (tgt && tgt.alive) {
          sam.fwd = vNorm(vLerp(sam.fwd, vNorm(vSub(tgt.plane.pos, sam.pos)), Math.min(1, 2.3 * dt)));
        }
      }
      sam.pos = vAdd(sam.pos, vMul(sam.fwd, sam.speed * dt));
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
      killfeed: this.killfeed.map((k) => ({ id: k.id, text: k.text, color: k.color })),
      players: Array.from(this.players.values()).map((ps) => ({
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
        pos: rv(ps.plane.pos),
        fwd: rv3(ps.plane.fwd),
        right: rv3(ps.plane.right),
        up: rv3(ps.plane.up),
        speed: r2(ps.plane.speed),
        hp: ps.plane.hp,
        maxHp: ps.plane.maxHp,
        missiles: ps.plane.missiles,
        missileRecharge: r2(ps.plane.missileRecharge),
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
      })),
      enemies: this.enemies.map((e) => ({
        id: e.id,
        kind: e.kind,
        pos: rv(e.pos),
        fwd: rv(e.fwd),
        right: rv(e.right),
        up: rv(e.up),
        speed: r2(e.speed),
        hitFlash: r2(e.hitFlash),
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
        pos: rv(m.pos),
        fwd: rv(m.fwd),
      })),
      enemySams: this.enemySams.map((s) => ({
        id: s.id,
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
      })),
    };
  }
}
