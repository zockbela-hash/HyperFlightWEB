// Shared gameplay, physics, and world constants for HyperFlightWEB.
// Values mirror the original Python implementation (1:1 balancing).

export const TILE_SIZE = 240.0;

// Normalized sun direction vector (in simulation coordinates)
const _sunRaw = [0.35, 0.36, 0.86];
const _sunLen = Math.hypot(_sunRaw[0], _sunRaw[1], _sunRaw[2]);
export const SUN_DIR = [_sunRaw[0] / _sunLen, _sunRaw[1] / _sunLen, _sunRaw[2] / _sunLen];

export const PLAYER = {
  START_POS: [0.0, 32.0, 0.0],
  SPEED_CRUISE: 48.0,   // displayed as 480 km/h
  SPEED_BOOST: 95.0,    // displayed as 950 km/h
  SPEED_BRAKE: 18.0,    // displayed as 180 km/h
  SPEED_STALL_MIN: 4.0, // Cobra drift minimum (40 km/h)
  SPEED_SINK_THRESH: 24.0,
  SPEED_STALL_WARN: 18.0,
  MAX_HP: 100,
  INVULN_TIME: 1.0,
  MAX_MISSILES: 2,
  MISSILE_RECHARGE_TIME: 10.0,
  MISSILE_CD: 0.35,
  SHOOT_CD: 0.12,
  FLARE_CD: 2.2,
  FLARE_DEFLECT_RADIUS: 155.0,
  LOCK_MIN_DIST: 8.0,
  LOCK_MAX_DIST: 240.0,
  LOCK_MIN_DOT: 0.82,   // ~35° cone around reticle
  LOCK_TIME: 0.85,
  MIN_ALT: 2.2,         // soft ocean floor (smooth hover, no crash damage)
  MAX_ALT: 500.0,
  DOUBLE_TAP_WINDOW: 0.28,
  RETICLE_SPEED: 3.2,
  RETICLE_RETURN_RATE: 8.0,
  RETICLE_SPAN_X: 0.30,
  RETICLE_SPAN_Y: 0.34,
};

export const TRICKS = {
  ROLL_DURATION: 0.50,
  ROLL_CD: 0.85,
  ROLL_DODGE_INVULN: 0.55,
  ROLL_STRAFE_SPD: 62.0,

  COBRA_DURATION: 0.85,
  COBRA_CD: 0.80,
  COBRA_DODGE_INVULN: 0.45,

  TURN180_DURATION: 0.46,
  TURN180_CD: 1.00,
  TURN180_DODGE_INVULN: 0.48,
};

export const ENEMIES = {
  DESPAWN_DIST: 280.0,
  KILLS_PER_WAVE: 5,
  MAX_ACTIVE_SAMS: 4,
  SAM_MIN_RANGE: 65.0,
  SAM_MAX_RANGE: 185.0,
  FIGHTER: { hp: 2, points: 120, speed: 26.0, turnRate: 1.15 },
  ACE:     { hp: 3, points: 280, speed: 35.0, turnRate: 1.75 },
  BOAT:    { hp: 5, points: 250, speed: 11.0, halfLen: 12.0, halfW: 2.8, height: 3.2 },
  BUNKER:  { hp: 3, points: 200, speed: 0.0 },
  SAM:     { hp: 3, points: 260, speed: 0.0 },
};

export const BOSSES = {
  FIRST_WAVE: 2,
  MISSILE_DAMAGE: 10,
  HEAL_ON_KILL: 35,
  ZEPPELIN: {
    alt: 48.0,
    speed: 11.0,
    halfLen: 26.0,
    radius: 9.5,
    baseHp: 38,
    hpPerLevel: 18,
    basePoints: 2000,
  },
  BATTLESHIP: {
    speed: 7.5,
    halfLen: 38.0,
    halfW: 6.8,
    height: 6.5,
    baseHp: 52,
    hpPerLevel: 24,
    basePoints: 2800,
  },
};

export const WORLD = {
  CLOUD_COUNT: 24,
  CLOUD_HALF_SPAN: 170.0,
  CLOUD_MIN_Y: 44.0,
  CLOUD_MAX_Y: 84.0,
  MAX_PARTICLES: 360,
  MUSHROOM_DURATION: 6.5,
};

export const CAMERA = {
  BASE_DIST: 8.4,
  HEIGHT_OFFSET: 2.05,
  MIN_Y: 0.8,
  PHOTO_MIN_DIST: 4.2,
  PHOTO_MAX_DIST: 48.0,
  PHOTO_DEFAULT_PITCH: 0.22,
  BASE_FOV_DEG: 62,
};

export const SIM = {
  MAX_DT: 0.05,
  FIXED_STEP: 1 / 60,
};
