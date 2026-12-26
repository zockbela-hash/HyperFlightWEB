// Pure entity state factories with numeric IDs (JSON-serializable for multiplayer).
// Includes Roguelite v2.0.0 entities: XP orbs, bombs, wormholes, missile variants, and random 3D weakspots.

import { BOSSES, ENEMIES, PLAYER, WORLD } from '../core/constants.js';

let _nextEntityId = 1;
export function resetEntityIds() {
  _nextEntityId = 1;
}
function nextId() {
  return _nextEntityId++;
}

/**
 * Generates a random 3D weakspot zone & sub-mesh seed for an enemy/boss.
 * Per user spec: could be the whole hull OR a tiny turret barrel — luck of the draw!
 */
export function rollWeakspot(kind) {
  const partSeed = Math.floor(Math.random() * 100000);
  if (kind === 'zeppelin') {
    const spots = [
      { local: [0, 0, 0],     radius: 12.0 }, // whole envelope!
      { local: [0, -9.8, -10.5], radius: 3.4 }, // front flak turret
      { local: [0, -12.6, -2.0], radius: 4.0 }, // gondola turret
      { local: [0, -9.8, 7.5],   radius: 3.4 }, // rear turret
      { local: [0, 0, -20.0],    radius: 6.5 }, // tail fins
    ];
    const pick = spots[partSeed % spots.length];
    return { partSeed, local: pick.local, radius: pick.radius };
  }
  if (kind === 'battleship') {
    const spots = [
      { local: [0, 2.5, 0],     radius: 14.0 }, // whole main hull!
      { local: [0, 7.6, 24.0],  radius: 4.0 },  // bow turret
      { local: [0, 7.6, 13.0],  radius: 4.0 },  // mid-front turret
      { local: [0, 7.6, -13.0], radius: 4.0 },  // mid-rear turret
      { local: [0, 7.6, -24.0], radius: 4.0 },  // stern turret
      { local: [0, 12.0, 0],    radius: 5.5 },  // bridge tower
    ];
    const pick = spots[partSeed % spots.length];
    return { partSeed, local: pick.local, radius: pick.radius };
  }
  if (kind === 'boat') {
    const spots = [
      { local: [0, 1.5, 0],    radius: 6.5 }, // whole hull!
      { local: [0, 3.25, 6.2], radius: 2.2 }, // small gun turret!
      { local: [0, 4.2, -1.5], radius: 2.6 }, // bridge
    ];
    const pick = spots[partSeed % spots.length];
    return { partSeed, local: pick.local, radius: pick.radius };
  }
  if (kind === 'bunker' || kind === 'sam') {
    const spots = [
      { local: [0, 1.5, 0], radius: 3.6 }, // whole structure
      { local: [0, 2.8, 0], radius: 1.8 }, // top launcher/cupola
    ];
    const pick = spots[partSeed % spots.length];
    return { partSeed, local: pick.local, radius: pick.radius };
  }
  // Fighter / Ace / VS Player
  const spots = [
    { local: [0, 0, 0],     radius: 3.8 }, // main fuselage
    { local: [2.0, 0, 0.5], radius: 2.2 }, // right wing
    { local: [-2.0, 0, 0.5], radius: 2.2 }, // left wing
    { local: [0, 0.4, -1.2], radius: 1.7 }, // cockpit/nose
  ];
  const pick = spots[partSeed % spots.length];
  return { partSeed, local: pick.local, radius: pick.radius };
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
    chaseUp: [0.0, 1.0, 0.0],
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
    muzzleSide: 0,
    invuln: 0.0,
    dodgeInvuln: 0.0,

    boosting: false,
    braking: false,
    firing: false,

    // Roguelite v2.0.0 live module states
    shieldHp: 0.0,
    shieldMaxHp: 0.0,
    shieldRegenDelay: 0.0,
    heavyCharges: 0,
    heavyReloadTimer: 0.0,
    warpCd: 0.0,
    warpChargeTimer: 0.0,
    warpChargeMax: 0.5,
    warpChargeId: null,
    timeFreezeCd: 0.0,
    timeFreezeTimer: 0.0,
    davyCd: 0.0,
    bombCd: 0.0,
    bombQueue: 0,
    bombDropTimer: 0.0,
    antCd: 0.0,
    rearTurretCd: 0.0,
    gunshipCd: 0.0,
    selectedSecondary: 'none',
    boosterActiveFlash: 0.0,
    turnInputX: 0.0,
    turnInputY: 0.0,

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
    maxHp: 2,
    points: 120,
    speed: 0.0,
    halfLen: 0,
    halfW: 0,
    height: 0,
    weakspot: rollWeakspot(kind),
    aiState: 'approach',
    evadeDist: kind === 'ace' ? 38 + Math.random() * 44 : 26 + Math.random() * 42,
    evadeTimer: 0.0,
    evadeCooldown: 0.0,
    evadeDir: [1.0, 0.35, 0.0],
  };

  if (kind === 'fighter') {
    base.hp = base.maxHp = ENEMIES.FIGHTER.hp;
    base.points = ENEMIES.FIGHTER.points;
    base.speed = ENEMIES.FIGHTER.speed;
  } else if (kind === 'ace') {
    base.hp = base.maxHp = ENEMIES.ACE.hp;
    base.points = ENEMIES.ACE.points;
    base.speed = ENEMIES.ACE.speed;
  } else if (kind === 'boat') {
    base.hp = base.maxHp = ENEMIES.BOAT.hp;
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
    base.hp = base.maxHp = ENEMIES.SAM.hp;
    base.points = ENEMIES.SAM.points;
    base.shootTimer = 2.0 + Math.random() * 1.5;
  } else {
    base.hp = base.maxHp = ENEMIES.BUNKER.hp;
    base.points = ENEMIES.BUNKER.points;
  }
  return base;
}

export function createZeppelinBoss(pos, level = 1) {
  const maxHp = BOSSES.ZEPPELIN.baseHp + (level - 1) * BOSSES.ZEPPELIN.hpPerLevel;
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
    weakspot: rollWeakspot('zeppelin'),
    turrets,
  };
}

export function createBattleshipBoss(pos, level = 1) {
  const maxHp = BOSSES.BATTLESHIP.baseHp + (level - 1) * BOSSES.BATTLESHIP.hpPerLevel;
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
    weakspot: rollWeakspot('battleship'),
    turrets,
  };
}

export function createProjectile(owner, pos, vel, life = 3.0, style = null, damage = 1.0) {
  return {
    id: nextId(),
    owner,
    style: style || (owner === 'player' ? 'player_bullet' : 'enemy_plane'),
    damage,
    pos: [pos[0], pos[1], pos[2]],
    prevPos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    life,
    maxLife: life,
    alive: true,
  };
}

export function createHomingMissile(pos, fwd, targetId = null, speed = 118.0, {
  kind = 'homing', // 'homing' | 'ant' | 'davy'
  damage = 10.0,
  splashRadius = 0.0,
  turnRate = 4.2,
  life = 5.5,
} = {}) {
  return {
    id: nextId(),
    kind,
    damage,
    splashRadius,
    turnRate,
    pos: [pos[0], pos[1], pos[2]],
    prevPos: [pos[0], pos[1], pos[2]],
    fwd: [fwd[0], fwd[1], fwd[2]],
    targetId,
    speed,
    life,
    smokeTimer: 0.0,
    alive: true,
  };
}

export function createBomb(owner, pos, vel, damage = 14.0, splashRadius = 18.0) {
  let dmg = damage;
  let splash = splashRadius;
  if (damage && typeof damage === 'object') {
    dmg = Number.isFinite(damage.damage) ? damage.damage : 14.0;
    splash = Number.isFinite(damage.splashRadius) ? damage.splashRadius : splashRadius;
  } else {
    dmg = Number.isFinite(dmg) ? dmg : 14.0;
    splash = Number.isFinite(splash) ? splash : 18.0;
  }
  return {
    id: nextId(),
    owner,
    pos: [pos[0], pos[1], pos[2]],
    prevPos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    damage: dmg,
    splashRadius: splash,
    life: 8.0,
    alive: true,
  };
}

export function createXpOrb(pos, value = 10) {
  return {
    id: nextId(),
    pos: [pos[0], Math.max(2.5, pos[1]), pos[2]],
    vel: [(Math.random() - 0.5) * 4.0, 2.5, (Math.random() - 0.5) * 4.0],
    value,
    age: 0.0,
    life: 55.0,
    alive: true,
  };
}

export function createWormhole(pos, fwd, duration = 1.1, charging = false, exiting = false) {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    fwd: [fwd[0], fwd[1], fwd[2]],
    timer: duration,
    maxTimer: duration,
    charging,
    exiting,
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

export function createExplosion(pos, radius = 1.5, duration = 0.6, style = 'normal') {
  return {
    id: nextId(),
    pos: [pos[0], pos[1], pos[2]],
    radius,
    timer: duration,
    maxTimer: duration,
    style,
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
