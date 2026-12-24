// Pure entity state factories with numeric IDs (JSON-serializable for future multiplayer).

import { BOSSES, ENEMIES, PLAYER, WORLD } from '../core/constants.js';

let _nextEntityId = 1;
export function resetEntityIds() {
  _nextEntityId = 1;
}
function nextId() {
  return _nextEntityId++;
}

export function createPlane(id = 1) {
  return {
    id,
    pos: [...PLAYER.START_POS],
    right: [1.0, 0.0, 0.0],
    up: [0.0, 1.0, 0.0],
    fwd: [0.0, 0.0, 1.0],

    retX: 0.0,
    retY: 0.0,
    chaseX: 0.0,
    chaseY: 0.0,
    chaseYaw: 0.0,
    chasePitch: 0.0,
    chaseDir: [0.0, 0.0, 1.0],
    controlStyle: 'classic',

    speed: PLAYER.SPEED_CRUISE,
    sinkVel: 0.0,
    hp: PLAYER.MAX_HP,
    maxHp: PLAYER.MAX_HP,

    missiles: PLAYER.MAX_MISSILES,
    maxMissiles: PLAYER.MAX_MISSILES,
    missileRecharge: 0.0,
    missileCd: 0.0,

    lockEnabled: false,
    lockedTargetId: null,
    lockTimer: 0.0,

    flareCd: 0.0,
    shootCd: 0.0,
    muzzleFlashTimer: 0.0,
    muzzleSide: 0, // alternates 0 (left) / 1 (right)
    invuln: 0.0,
    dodgeInvuln: 0.0,

    boosting: false,
    braking: false,
    firing: false,

    // Trick state: null | 'roll_left' | 'roll_right' | 'cobra' | 'turn180'
    trick: null,
    trickTimer: 0.0,
    trickDuration: 0.0,
    trickCd: 0.0,
    trickBaseFwd: [0.0, 0.0, 1.0],
    trickBaseRight: [1.0, 0.0, 0.0],
    trickBaseUp: [0.0, 1.0, 0.0],
    driftVec: [0.0, 0.0, 1.0],
    cobraAngle: 0.0,
    cobraRoll: 0.0,
    cobraRecovering: false,
  };
}

export function createEnemy(kind, pos) {
  const base = {
    id: nextId(),
    kind,
    pos: [pos[0], pos[1], pos[2]],
    fwd: [0.0, 0.0, -1.0],
    right: [-1.0, 0.0, 0.0],
    up: [0.0, 1.0, 0.0],
    age: 0.0,
    shootTimer: 1.2 + Math.random() * 1.6,
    contrailTimer: 0.0,
    crashFxTimer: 0.0,
    crashing: false,
    alive: true,
    hitFlash: 0.0,
    hp: 2,
    points: 120,
    speed: 0.0,
    halfLen: 0,
    halfW: 0,
    height: 0,
    // Randomized evasion AI for fighters & aces
    aiState: 'approach', // 'approach' | 'evade' | 'reposition'
    evadeDist: kind === 'ace' ? 38 + Math.random() * 44 : 26 + Math.random() * 42,
    evadeTimer: 0.0,
    evadeCooldown: 0.0,
    evadeDir: [1.0, 0.35, 0.0],
  };

  if (kind === 'fighter') {
    base.hp = ENEMIES.FIGHTER.hp;
    base.points = ENEMIES.FIGHTER.points;
    base.speed = ENEMIES.FIGHTER.speed;
  } else if (kind === 'ace') {
    base.hp = ENEMIES.ACE.hp;
    base.points = ENEMIES.ACE.points;
    base.speed = ENEMIES.ACE.speed;
  } else if (kind === 'boat') {
    base.hp = ENEMIES.BOAT.hp;
    base.points = ENEMIES.BOAT.points;
    base.speed = ENEMIES.BOAT.speed;
    base.halfLen = ENEMIES.BOAT.halfLen;
    base.halfW = ENEMIES.BOAT.halfW;
    base.height = ENEMIES.BOAT.height;
    base.turret = {
      zOff: 6.2,
      yOff: 3.25,
      yaw: 0.0,
      pitch: 0.25,
      recoil: 0.0,
      flash: 0.0,
    };
  } else if (kind === 'sam') {
    base.hp = ENEMIES.SAM.hp;
    base.points = ENEMIES.SAM.points;
    base.shootTimer = 2.0 + Math.random() * 1.5;
  } else {
    base.hp = ENEMIES.BUNKER.hp;
    base.points = ENEMIES.BUNKER.points;
  }
  return base;
}

export function createZeppelinBoss(pos, level = 1) {
  const maxHp = BOSSES.ZEPPELIN.baseHp + (level - 1) * BOSSES.ZEPPELIN.hpPerLevel;
  // 3 articulated flak turrets mounted beneath hull/gondola (local sim Z offsets)
  const turrets = [-10.5, -2.0, 7.5].map((zOff, i) => ({
    id: i,
    zOff,
    yOff: i === 1 ? -12.6 : -9.8,
    yaw: 0.0,
    pitch: -0.25,
    recoil: 0.0,
    flash: 0.0,
    cd: 0.45 + i * 0.42,
  }));
  return {
    id: nextId(),
    kind: 'zeppelin',
    level,
    name: `KAMPF-ZEPPELIN „GOLIATH“ MK-${level}`,
    pos: [pos[0], pos[1], pos[2]],
    fwd: [0.0, 0.0, -1.0],
    right: [-1.0, 0.0, 0.0],
    up: [0.0, 1.0, 0.0],
    speed: BOSSES.ZEPPELIN.speed,
    halfLen: BOSSES.ZEPPELIN.halfLen,
    radius: BOSSES.ZEPPELIN.radius,
    maxHp,
    hp: maxHp,
    points: BOSSES.ZEPPELIN.basePoints * level,
    shootTimer: 1.6,
    spawnEscortTimer: 7.5,
    age: 0.0,
    alive: true,
    hitFlash: 0.0,
    turrets,
  };
}

export function createBattleshipBoss(pos, level = 1) {
  const maxHp = BOSSES.BATTLESHIP.baseHp + (level - 1) * BOSSES.BATTLESHIP.hpPerLevel;
  // 4 articulated twin naval turrets matching exact deck positions (local sim Z = -24,-13,13,24 mirrored in render)
  const turrets = [24.0, 13.0, -13.0, -24.0].map((zOff, i) => ({
    id: i,
    zOff,
    yOff: 7.6,
    yaw: zOff > 0 ? 0.0 : Math.PI,
    pitch: 0.22,
    recoil: 0.0,
    flash: 0.0,
    cd: 0.35 + i * 0.38,
  }));
  return {
    id: nextId(),
    kind: 'battleship',
    level,
    name: `SCHLACHTSCHIFF „TITAN“ MK-${level}`,
    pos: [pos[0], pos[1], pos[2]],
    fwd: [0.0, 0.0, -1.0],
    right: [-1.0, 0.0, 0.0],
    up: [0.0, 1.0, 0.0],
    speed: BOSSES.BATTLESHIP.speed,
    halfLen: BOSSES.BATTLESHIP.halfLen,
    halfW: BOSSES.BATTLESHIP.halfW,
    height: BOSSES.BATTLESHIP.height,
    maxHp,
    hp: maxHp,
    points: BOSSES.BATTLESHIP.basePoints * level,
    shootTimer: 1.4,
    spawnEscortTimer: 8.5,
    age: 0.0,
    alive: true,
    hitFlash: 0.0,
    turrets,
  };
}

export function createProjectile(owner, pos, vel, life = 3.0, style = null) {
  return {
    id: nextId(),
    owner,
    style: style || (owner === 'player' ? 'player_bullet' : 'enemy_plane'),
    pos: [pos[0], pos[1], pos[2]],
    prevPos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    life,
    maxLife: life,
    alive: true,
  };
}

export function createHomingMissile(pos, fwd, targetId = null, speed = 118.0) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    prevPos: [pos[0], pos[1], pos[2]],
    fwd: [fwd[0], fwd[1], fwd[2]],
    targetId,
    speed,
    life: 5.5,
    smokeTimer: 0.0,
    alive: true,
  };
}

export function createEnemySAM(pos, fwd) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    fwd: [fwd[0], fwd[1], fwd[2]],
    speed: 64.0,
    life: 6.5,
    smokeTimer: 0.0,
    distracted: false,
    flarePos: null,
    distractTimer: 0.7,
    alive: true,
  };
}

export function createFlare(pos, vel) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    life: 2.6,
    maxLife: 2.6,
    smokeTimer: 0.0,
  };
}

export function createExplosion(pos, radius = 1.5, duration = 0.6) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    radius,
    timer: duration,
    maxTimer: duration,
  };
}

export function createMushroomCloud(pos) {
  return {
    id: nextId(),
    pos: [pos[0], 0.0, pos[2]],
    timer: WORLD.MUSHROOM_DURATION,
    maxTimer: WORLD.MUSHROOM_DURATION,
  };
}

export function createWaterPlume(pos, scale = 1.0, duration = 2.6) {
  return {
    id: nextId(),
    pos: [pos[0], 0.0, pos[2]],
    scale,
    timer: duration,
    maxTimer: duration,
  };
}

export function createParticle(pos, vel, kind, life = 0.7) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    kind,
    life,
    maxLife: life,
  };
}
