// Pure Roguelite Catalog & Stat Engine for HyperFlightWEB v2.0.0.
// Zero DOM / Three.js imports — shared identically by Singleplayer, VS Server, and UI.

import { PLAYER, TRICKS } from './constants.js';

export const SLOT_ORDER = [
  'nose',
  'cockpit',
  'airvent',
  'body',
  'thruster',
  'booster',
  'pitchRudder',
  'yawRudder',
  'weapons',
  'fuelTank',
];

export const SLOT_META = {
  nose:        { id: 'nose',        label: 'Spitze',                 side: 'right', order: 0 },
  cockpit:     { id: 'cockpit',     label: 'Cockpit',                side: 'right', order: 1 },
  airvent:     { id: 'airvent',     label: 'Lufteinlass',            side: 'left',  order: 0 },
  body:        { id: 'body',        label: 'Hauptkörper',            side: 'right', order: 2 },
  thruster:    { id: 'thruster',    label: 'Heck & Triebwerke',      side: 'right', order: 3 },
  booster:     { id: 'booster',     label: 'Nachbrenner',            side: 'right', order: 4 },
  fuelTank:    { id: 'fuelTank',    label: 'Kraftstoffkanister',     side: 'left',  order: 1 },
  weapons:     { id: 'weapons',     label: 'Bewaffnung',             side: 'left',  order: 2 },
  yawRudder:   { id: 'yawRudder',   label: 'Seitenruder',            side: 'left',  order: 3 },
  pitchRudder: { id: 'pitchRudder', label: 'Höhenruder',             side: 'left',  order: 4 },
};

export const UPGRADE_SETS = {
  red: {
    id: 'red',
    name: 'Upgrade-Set Rot',
    short: 'ROT (STAT A)',
    color: '#ff4d4f',
    desc: 'Wertet rot markierte Bauteil-Stats (Stat A) in der Werkstatt auf.',
    icon: './icons/set_red.png',
  },
  blue: {
    id: 'blue',
    name: 'Upgrade-Set Blau',
    short: 'BLAU (STAT B)',
    color: '#38bdf8',
    desc: 'Wertet blau markierte Bauteil-Stats (Stat B) in der Werkstatt auf.',
    icon: './icons/set_blue.png',
  },
  green: {
    id: 'green',
    name: 'Upgrade-Set Grün',
    short: 'GRÜN (BASE)',
    color: '#22c55e',
    desc: 'Wertet Basis-Flugwerte (Tempo, Kanone, Wendigkeit, Hülle) in der Werkstatt auf.',
    icon: './icons/set_green.png',
  },
};

export const XP_REWARDS = {
  fighter: 10,
  ace: 20,
  bunker: 25,
  sam: 25,
  boat: 35,
  zeppelin: 120,
  battleship: 160,
};

export const BASE_STAT_DEFS = [
  {
    key: 'cruiseSpeed',
    label: 'Reisegeschwindigkeit',
    unit: 'km/h',
    base: 480,
    step: 22,
    max: 920,
    format: (v) => `${Math.round(v)} km/h`,
  },
  {
    key: 'gunDamage',
    label: 'Kanonen-Schaden',
    unit: 'DMG',
    base: 1.0,
    step: 0.22,
    max: 6.0,
    format: (v) => `${v.toFixed(2)}`,
  },
  {
    key: 'turnRate',
    label: 'Wendigkeit',
    unit: '%',
    base: 100,
    step: 9,
    max: 240,
    format: (v) => `${Math.round(v)}%`,
  },
  {
    key: 'maxHp',
    label: 'Basis-Hülle',
    unit: 'HP',
    base: PLAYER.MAX_HP,
    step: 1,
    max: 30,
    format: (v) => `${Math.round(v)} HP`,
  },
  {
    key: 'bulletSpeed',
    label: 'Kugeltempo',
    unit: '%',
    base: 100,
    step: 10,
    max: 240,
    format: (v) => `${Math.round(v)}%`,
  },
  {
    key: 'flareCd',
    label: 'Flares-Nachladezeit',
    unit: 's',
    base: PLAYER.FLARE_CD,
    step: -0.18,
    min: 0.65,
    format: (v) => `${v.toFixed(2)}s`,
  },
];

// All 30 Part Versions (10 slots × 3 versions)
// Each stat specifies `color: 'red' | 'blue'` matching the user's PDF color coding!
export const PARTS_CATALOG = {
  // 1. SPITZE
  radar_cone: {
    id: 'radar_cone',
    slot: 'nose',
    version: 1,
    name: 'Radar-Cone',
    desc: 'Aktiviert dauerhafte Zielerfassung & vergrößert das Radar.',
    design: 'Radarschüssel vorne an der Nase',
    icon: './icons/radar_cone.png',
    stats: [
      { key: 'lockRange', label: 'Zielerfassungsreichweite', color: 'red',  base: 240, step: 45, max: 750, format: (v) => `${Math.round(v)}m` },
      { key: 'radarRange', label: 'Radarreichweite',          color: 'blue', base: 260, step: 55, max: 900, format: (v) => `${Math.round(v)}m` },
    ],
  },
  bulletpoint_cone: {
    id: 'bulletpoint_cone',
    slot: 'nose',
    version: 2,
    name: 'Bulletpoint-Cone',
    desc: 'Frontales Rammen von Gegnern verursacht massiven Schaden.',
    design: 'Sehr spitz zulaufende Panzer-Spitze',
    icon: './icons/bulletpoint_cone.png',
    stats: [
      { key: 'ramDamage',      label: 'Rammschaden am Gegner',      color: 'red',  base: 8,  step: 4,  max: 60,  format: (v) => `${Math.round(v)} DMG` },
      { key: 'ramSelfReduce',  label: 'Rammschaden-Reduktion',      color: 'blue', base: 45, step: 12, max: 95,  format: (v) => `-${Math.round(v)}%` },
    ],
  },
  davy_cone: {
    id: 'davy_cone',
    slot: 'nose',
    version: 3,
    name: 'Davy-Cone',
    desc: 'Feuert eine gewaltige Riesenrakete aus der Flugzeugnase (Sekundärwaffe).',
    design: 'Hollowpoint-Nase mit Riesenrakete in der Mitte',
    icon: './icons/davy_cone.png',
    stats: [
      { key: 'davyDamage', label: 'Davy-Rakete Schaden',         color: 'red',  base: 24, step: 8,  max: 140, format: (v) => `${Math.round(v)} DMG` },
      { key: 'davyRadius', label: 'Davy-Rakete Explosionsgröße', color: 'blue', base: 28, step: 7,  max: 110, format: (v) => `${Math.round(v)}m` },
    ],
  },

  // 2. COCKPIT
  heavy_cockpit: {
    id: 'heavy_cockpit',
    slot: 'cockpit',
    version: 1,
    name: 'Heavy-Cockpit',
    desc: 'Lässt tödliche Treffer überleben und lädt Schutzpanzerung nach.',
    design: 'Gepanzertes Cockpit mit Metalljalousien',
    icon: './icons/heavy_cockpit.png',
    stats: [
      { key: 'deathSaves',  label: 'Überlebte tödliche Treffer', color: 'red',  base: 1,  step: 1,    max: 6,   format: (v) => `${Math.round(v)}×` },
      { key: 'heavyReload', label: 'Nachladezeit der Panzerung', color: 'blue', base: 24, step: -2.5, min: 6,   format: (v) => `${v.toFixed(1)}s` },
    ],
  },
  super_hud_cockpit: {
    id: 'super_hud_cockpit',
    slot: 'cockpit',
    version: 2,
    name: 'Super-HUD-Cockpit',
    desc: 'Markiert ein zufälliges Low-Poly-Bauteil am Gegner blau als Schwachstelle für Krit-Schaden.',
    design: 'Pilot trägt modernen Taktik-Helm mit Visier',
    icon: './icons/super_hud_cockpit.png',
    stats: [
      { key: 'critBonusPct', label: 'Krit-Schaden an Schwachstellen', color: 'red',  base: 120, step: 35, max: 600, format: (v) => `+${Math.round(v)}%` },
      {
        key: 'weakspotTier',
        label: 'Gegnergröße mit Schwachstellen',
        color: 'blue',
        base: 0,
        step: 1,
        max: 3,
        format: (v) => ['Bosse', 'Bosse+Schiffe', '+Bunker/SAM', 'Alle Gegner'][Math.min(3, Math.max(0, Math.round(v)))],
      },
    ],
  },
  two_seated_cockpit: {
    id: 'two_seated_cockpit',
    slot: 'cockpit',
    version: 3,
    name: '2-Seated-Cockpit',
    desc: 'Fügt ein automatisches Rückgeschütz gegen gegnerische Flugzeuge hinzu.',
    design: '2. Pilot hinter dem ersten, Heckgeschütz am Cockpit',
    icon: './icons/two_seated_cockpit.png',
    stats: [
      { key: 'rearTurretDmg', label: 'Rückgeschütz Schaden',       color: 'red',  base: 0.75, step: 0.35, max: 6.0, format: (v) => `${v.toFixed(2)} DMG` },
      { key: 'rearTurretCd',  label: 'Rückgeschütz Nachladezeit',  color: 'blue', base: 0.52, step: -0.06, min: 0.12, format: (v) => `${v.toFixed(2)}s` },
    ],
  },

  // 3. LUFTEINLASS
  big_airvent: {
    id: 'big_airvent',
    slot: 'airvent',
    version: 1,
    name: 'Big-airvent',
    desc: 'Zieht XP-Orbs aus deutlich größerer Entfernung an.',
    design: 'Große, rundlichere Lufteinlässe',
    icon: './icons/big_airvent.png',
    stats: [
      { key: 'xpPickupRadius', label: 'XP-Sammelentfernung', color: 'blue', base: 46, step: 18, max: 220, format: (v) => `${Math.round(v)}m` },
    ],
  },
  dynamic_airvent: {
    id: 'dynamic_airvent',
    slot: 'airvent',
    version: 2,
    name: 'dynamic-airvent',
    desc: 'Reduziert die für jeden Levelaufstieg benötigten XP.',
    design: 'Halboffene, dynamische Lufteinlässe',
    icon: './icons/dynamic_airvent.png',
    stats: [
      { key: 'xpCostReducePct', label: 'Weniger XP pro Level', color: 'blue', base: 14, step: 7, max: 65, format: (v) => `-${Math.round(v)}%` },
    ],
  },
  armoured_airvent: {
    id: 'armoured_airvent',
    slot: 'airvent',
    version: 3,
    name: 'armoured-airvent',
    desc: '80% weniger XP pro Drop, dafür jede Welle +30% Zinsen auf aktuelle XP!',
    design: 'Lufteinlass mit dichtem Schutzgitter',
    icon: './icons/armoured_airvent.png',
    stats: [],
  },

  // 4. HAUPTKÖRPER
  bomber_body: {
    id: 'bomber_body',
    slot: 'body',
    version: 1,
    name: 'Bomber-Body',
    desc: 'Ermöglicht einen Bombing Run nach unten auf Schiffe, Bunker & Bosse (Sekundärwaffe).',
    design: 'Rumpf mit Bombenklappe unten & Totenkopfsymbol oben',
    icon: './icons/bomber_body.png',
    stats: [
      { key: 'bombCount', label: 'Anzahl Bomben im Run',    color: 'red',  base: 4,   step: 2,    max: 24,  format: (v) => `${Math.round(v)}×` },
      { key: 'bombCd',    label: 'Nachladezeit der Bomben', color: 'blue', base: 7.5, step: -0.7, min: 1.8, format: (v) => `${v.toFixed(1)}s` },
    ],
  },
  energy_shield: {
    id: 'energy_shield',
    slot: 'body',
    version: 2,
    name: 'Energy-Shield',
    desc: 'Erzeugt ein regenerierendes Energieschild (Ex-HP) über den gesamten Rumpf.',
    design: 'Schildgenerator oben + blau-rotes Rumpf-Schimmern',
    icon: './icons/energy_shield.png',
    stats: [
      { key: 'shieldMaxHp',   label: 'Energieschild-Stärke',      color: 'red',  base: 4,    step: 2,    max: 30,  format: (v) => `${Math.round(v)} Ex-HP` },
      { key: 'shieldRegen',   label: 'Schild-Regenerationsrate',  color: 'blue', base: 0.35, step: 0.18, max: 3.5, format: (v) => `${v.toFixed(2)}/s` },
    ],
  },
  gunship: {
    id: 'gunship',
    slot: 'body',
    version: 3,
    name: 'Gunship',
    desc: 'AC-130-Frachtraum mit 2 Haubitzen & 2 Gatling-Guns, die automatisch nach unten feuern.',
    design: 'Beidseitig offener Frachtraum mit Geschützen & 4 Schützen',
    icon: './icons/gunship.png',
    stats: [
      { key: 'gunshipDmg', label: 'Stärke der Geschütze',       color: 'red',  base: 2.2,  step: 0.9,   max: 16.0, format: (v) => `${v.toFixed(1)} DMG` },
      { key: 'gunshipCd',  label: 'Nachladezeit der Geschütze', color: 'blue', base: 1.35, step: -0.14, min: 0.32, format: (v) => `${v.toFixed(2)}s` },
    ],
  },

  // 5. HECK + TRIEBWERKE
  vektoring_thruster: {
    id: 'vektoring_thruster',
    slot: 'thruster',
    version: 1,
    name: 'Vektoring-thruster',
    desc: 'Schaltet den Cobra-Drift frei mit animierten Schubvektordüsen.',
    design: 'Triebwerke schwenken mit der Drehrichtung mit',
    icon: './icons/vektoring_thruster.png',
    stats: [
      { key: 'driftAgility',   label: 'Drift-Wendigkeit',    color: 'red',  base: 100, step: 18, max: 260, format: (v) => `${Math.round(v)}%` },
      { key: 'driftRetention', label: 'Drift-Energiebehalt', color: 'blue', base: 100, step: 18, max: 260, format: (v) => `${Math.round(v)}%` },
    ],
  },
  stealth_thruster: {
    id: 'stealth_thruster',
    slot: 'thruster',
    version: 2,
    name: 'Stealth-thruster',
    desc: 'Verhindert gegnerische Lock-ons und tarnt den Jet ab einer bestimmten Distanz.',
    design: 'Extra lange, dunkle Stealth-Triebwerke',
    icon: './icons/stealth_thruster.png',
    stats: [
      { key: 'stealthDist', label: 'Unsichtbarkeits-Distanz', color: 'red', base: 115, step: -12, min: 50, format: (v) => `${Math.round(v)}m` },
    ],
  },
  starship_thruster: {
    id: 'starship_thruster',
    slot: 'thruster',
    version: 3,
    name: 'Starship-thruster',
    desc: 'Entfernt jegliches Höhenlimit — freier Aufstieg bis in die Stratosphäre!',
    design: 'Raketenähnliche Hochleistungs-Triebwerke',
    icon: './icons/starship_thruster.png',
    stats: [],
  },

  // 6. NACHBRENNER
  plasma_booster: {
    id: 'plasma_booster',
    slot: 'booster',
    version: 1,
    name: 'Plasma-Booster',
    desc: 'Schaltet den Nachbrenner-Boost frei (blaues Plasma-Leuchten).',
    design: 'Leuchtet hellblau beim Boosten',
    icon: './icons/plasma_booster.png',
    stats: [
      { key: 'boostMaxSpeed', label: 'Maximalgeschwindigkeit',    color: 'red',  base: 950, step: 75, max: 1850, format: (v) => `${Math.round(v)} km/h` },
      { key: 'boostAccel',    label: 'Stärke der Beschleunigung', color: 'blue', base: 100, step: 22, max: 320,  format: (v) => `${Math.round(v)}%` },
    ],
  },
  warp_booster: {
    id: 'warp_booster',
    slot: 'booster',
    version: 2,
    name: 'Warp-Booster',
    desc: 'Öffnet ein violett-schwarzes Wurmloch und warpt den Jet nach vorne.',
    design: 'Violetter Strahl + schwarzes Wurmloch vor der Nase',
    icon: './icons/warp_booster.png',
    stats: [
      { key: 'warpDist', label: 'Warp-Strecke',    color: 'red',  base: 75,  step: 20,   max: 320, format: (v) => `${Math.round(v)}m` },
      { key: 'warpCd',   label: 'Warp-Abklingzeit', color: 'blue', base: 6.5, step: -0.7, min: 1.4, format: (v) => `${v.toFixed(1)}s` },
    ],
  },
  time_booster: {
    id: 'time_booster',
    slot: 'booster',
    version: 3,
    name: 'Time-Booster',
    desc: 'Hält alles außer dem aktivierenden Jet & seinen Angriffen in der Zeit an!',
    design: 'Grüner Strahl während des Zeitstopps',
    icon: './icons/time_booster.png',
    stats: [
      { key: 'timeDuration', label: 'Anhalt-Länge',  color: 'red',  base: 3.2,  step: 0.75, max: 12.0, format: (v) => `${v.toFixed(1)}s` },
      { key: 'timeCd',       label: 'Abklingzeit',   color: 'blue', base: 16.0, step: -1.6, min: 4.5,  format: (v) => `${v.toFixed(1)}s` },
    ],
  },

  // 7. HÖHENRUDER
  fast_pitchrudder: {
    id: 'fast_pitchrudder',
    slot: 'pitchRudder',
    version: 1,
    name: 'Fast-pitchrudder',
    desc: 'Schaltet die 180°-Wende frei — extra schnell ausgeführt.',
    design: 'Kleineres, wendiges Höhenruder',
    icon: './icons/fast_pitchrudder.png',
    stats: [
      { key: 'turn180Duration', label: 'Dauer des 180°', color: 'red', base: 0.34, step: -0.035, min: 0.16, format: (v) => `${v.toFixed(2)}s` },
    ],
  },
  efficient_pitchrudder: {
    id: 'efficient_pitchrudder',
    slot: 'pitchRudder',
    version: 2,
    name: 'Efficient-pitchrudder',
    desc: 'Schaltet die 180°-Wende frei — deutlich kürzere Abklingzeit.',
    design: 'Höhenruder mit feinen Luftschlitzen',
    icon: './icons/efficient_pitchrudder.png',
    stats: [
      { key: 'turn180Cd', label: 'Abklingzeit des 180°', color: 'red', base: 0.65, step: -0.08, min: 0.18, format: (v) => `${v.toFixed(2)}s` },
    ],
  },
  armoured_pitchrudder: {
    id: 'armoured_pitchrudder',
    slot: 'pitchRudder',
    version: 3,
    name: 'Armoured-pitchrudder',
    desc: 'Schaltet die 180°-Wende frei — längere Unverwundbarkeit beim Manöver.',
    design: 'Größeres Höhenruder mit Panzerplatten',
    icon: './icons/armoured_pitchrudder.png',
    stats: [
      { key: 'turn180Invuln', label: 'Unverwundbarkeit beim 180°', color: 'red', base: 0.85, step: 0.22, max: 3.0, format: (v) => `${v.toFixed(2)}s` },
    ],
  },

  // 8. SEITENRUDER
  fast_yawrudder: {
    id: 'fast_yawrudder',
    slot: 'yawRudder',
    version: 1,
    name: 'fast-yawrudder',
    desc: 'Schaltet die Seitenrollen frei — extra schnell ausgeführt.',
    design: 'Kleineres, agiles Seitenruder',
    icon: './icons/fast_yawrudder.png',
    stats: [
      { key: 'rollDuration', label: 'Dauer der Rolle', color: 'red', base: 0.36, step: -0.035, min: 0.18, format: (v) => `${v.toFixed(2)}s` },
    ],
  },
  efficient_yawrudder: {
    id: 'efficient_yawrudder',
    slot: 'yawRudder',
    version: 2,
    name: 'efficient-yawrudder',
    desc: 'Schaltet die Seitenrollen frei — geringere Abklingzeit.',
    design: 'Seitenruder mit feinen Luftschlitzen',
    icon: './icons/efficient_yawrudder.png',
    stats: [
      { key: 'rollCd', label: 'Abklingzeit der Rolle', color: 'red', base: 0.55, step: -0.07, min: 0.15, format: (v) => `${v.toFixed(2)}s` },
    ],
  },
  armoured_yawrudder: {
    id: 'armoured_yawrudder',
    slot: 'yawRudder',
    version: 3,
    name: 'armoured-yawrudder',
    desc: 'Schaltet die Seitenrollen frei — längere Unverwundbarkeit.',
    design: 'Größeres Seitenruder mit Panzerplatten',
    icon: './icons/armoured_yawrudder.png',
    stats: [
      { key: 'rollInvuln', label: 'Unverwundbarkeit der Rolle', color: 'red', base: 0.95, step: 0.22, max: 3.2, format: (v) => `${v.toFixed(2)}s` },
    ],
  },

  // 9. BEWAFFNUNG
  gattling_reinforcement: {
    id: 'gattling_reinforcement',
    slot: 'weapons',
    version: 1,
    name: 'Gattling-reinforcement',
    desc: 'Montiert pro Flügel 3 zusätzliche Gatling-Geschütze (insgesamt 8 Läufe!).',
    design: '3 Gatling-Gunpods unter jedem Flügel',
    icon: './icons/gattling_reinforcement.png',
    stats: [
      { key: 'gatlingDmg',        label: 'Geschütz-Schaden',     color: 'red',  base: 1.0, step: 0.3,  max: 6.5, format: (v) => `${v.toFixed(2)} DMG` },
      { key: 'gatlingBulletSpd',  label: 'Kugel-Geschwindigkeit', color: 'blue', base: 118, step: 14,   max: 260, format: (v) => `${Math.round(v)}%` },
    ],
  },
  homing_missiles: {
    id: 'homing_missiles',
    slot: 'weapons',
    version: 2,
    name: 'Homing-Missiles',
    desc: 'Schaltet die beiden Verfolgungsraketen frei (lenken mit Radar-Cone automatisch ein).',
    design: 'Homing-Raketen an den Flügel-Pylonen',
    icon: './icons/homing_missiles.png',
    stats: [
      { key: 'homingDamage', label: 'Raketen-Schaden',     color: 'red',  base: 10,  step: 3.5,  max: 75,  format: (v) => `${v.toFixed(1)} DMG` },
      { key: 'homingReload', label: 'Raketen-Nachladezeit', color: 'blue', base: 9.0, step: -0.9, min: 2.0, format: (v) => `${v.toFixed(1)}s` },
    ],
  },
  ant_missiles: {
    id: 'ant_missiles',
    slot: 'weapons',
    version: 3,
    name: 'Ant-missiles',
    desc: 'Feuert einen Schwarm von 16 Mini-Raketen mit intelligenter Anti-Overkill-Zielverteilung!',
    design: 'Rocket-Pods mit vielen kleinen Raketen unter den Flügeln',
    icon: './icons/ant_missiles.png',
    stats: [
      { key: 'antCount',  label: 'Raketen-Anzahl',       color: 'red',  base: 16,   step: 4,    max: 64,  format: (v) => `${Math.round(v)}×` },
      { key: 'antReload', label: 'Raketen-Nachladezeit', color: 'blue', base: 10.0, step: -0.9, min: 2.5, format: (v) => `${v.toFixed(1)}s` },
    ],
  },

  // 10. KRAFTSTOFFKANISTER
  converter_tank: {
    id: 'converter_tank',
    slot: 'fuelTank',
    version: 1,
    name: 'Converter-tank',
    desc: 'Regeneriert kontinuierlich Hüllen-HP über die Zeit.',
    design: 'Kleiner Flügelspitzen-Tank mit grün leuchtendem Sichtfenster',
    icon: './icons/converter_tank.png',
    stats: [
      { key: 'hpRegenPerSec', label: 'HP pro Sekunde', color: 'blue', base: 0.16, step: 0.08, max: 2.5, format: (v) => `+${v.toFixed(2)} HP/s` },
    ],
  },
  collector_tank: {
    id: 'collector_tank',
    slot: 'fuelTank',
    version: 2,
    name: 'Collector-tank',
    desc: 'Stellt bei jedem zerstörten Gegner sofort HP wieder her.',
    design: 'Flügelspitzen-Tank mit großem Fangtrichter vorne',
    icon: './icons/collector_tank.png',
    stats: [
      { key: 'hpPerKill', label: 'HP pro Tötung', color: 'blue', base: 0.45, step: 0.25, max: 4.5, format: (v) => `+${v.toFixed(2)} HP` },
    ],
  },
  big_tank: {
    id: 'big_tank',
    slot: 'fuelTank',
    version: 3,
    name: 'Big-tank',
    desc: 'Massiv mehr Maximal-HP; Heilung erfolgt nur beim Levelaufstieg.',
    design: 'Großer Flügelspitzen-Langstreckentank',
    icon: './icons/big_tank.png',
    stats: [
      { key: 'extraMaxHp', label: 'Extra Max-HP', color: 'blue', base: 8, step: 4, max: 60, format: (v) => `+${Math.round(v)} HP` },
    ],
  },
};

export const PARTS_BY_SLOT = SLOT_ORDER.reduce((acc, slot) => {
  acc[slot] = Object.values(PARTS_CATALOG)
    .filter((p) => p.slot === slot)
    .sort((a, b) => a.version - b.version);
  return acc;
}, {});

export const ALL_PART_IDS = Object.keys(PARTS_CATALOG);

export function createEmptyLoadout() {
  const out = {};
  for (const s of SLOT_ORDER) out[s] = null;
  return out;
}

export function createEmptyPartUpgrades() {
  const out = {};
  for (const s of SLOT_ORDER) out[s] = { red: 0, blue: 0 };
  return out;
}

export function createEmptyBaseUpgrades() {
  const out = {};
  for (const d of BASE_STAT_DEFS) out[d.key] = 0;
  return out;
}

export function evalStatDef(def, level = 0) {
  let val = def.base + def.step * Math.max(0, level);
  if (def.min !== undefined) val = Math.max(def.min, val);
  if (def.max !== undefined) val = Math.min(def.max, val);
  return val;
}

export function getPartStatValue(partId, statColor, level = 0) {
  const part = PARTS_CATALOG[partId];
  if (!part) return null;
  const def = part.stats.find((s) => s.color === statColor);
  if (!def) return null;
  return evalStatDef(def, level);
}

/**
 * Computes all effective gameplay numbers from a player's loadout, red/blue part upgrades,
 * and green base-stat upgrades. Pure & fast — safe to call on change or preview.
 */
export function computeEffectiveStats(loadout = {}, partUpgrades = {}, baseUpgrades = {}) {
  const bs = {};
  for (const def of BASE_STAT_DEFS) {
    bs[def.key] = evalStatDef(def, baseUpgrades[def.key] || 0);
  }

  const pStat = (slot, expectedId, key, fallback) => {
    const partId = loadout[slot];
    if (partId !== expectedId) return fallback;
    const part = PARTS_CATALOG[partId];
    const def = part?.stats.find((s) => s.key === key);
    if (!def) return fallback;
    const lvl = partUpgrades[slot]?.[def.color] || 0;
    return evalStatDef(def, lvl);
  };

  // Nose
  const hasRadarCone = loadout.nose === 'radar_cone';
  const hasBulletpoint = loadout.nose === 'bulletpoint_cone';
  const hasDavyCone = loadout.nose === 'davy_cone';

  // Cockpit
  const hasHeavyCockpit = loadout.cockpit === 'heavy_cockpit';
  const hasSuperHud = loadout.cockpit === 'super_hud_cockpit';
  const hasTwoSeated = loadout.cockpit === 'two_seated_cockpit';

  // Airvent
  const hasBigAirvent = loadout.airvent === 'big_airvent';
  const hasDynamicAirvent = loadout.airvent === 'dynamic_airvent';
  const hasArmouredAirvent = loadout.airvent === 'armoured_airvent';

  // Body
  const hasBomberBody = loadout.body === 'bomber_body';
  const hasEnergyShield = loadout.body === 'energy_shield';
  const hasGunship = loadout.body === 'gunship';

  // Thruster
  const hasVectoring = loadout.thruster === 'vektoring_thruster';
  const hasStealth = loadout.thruster === 'stealth_thruster';
  const hasStarship = loadout.thruster === 'starship_thruster';

  // Booster
  const hasPlasmaBooster = loadout.booster === 'plasma_booster';
  const hasWarpBooster = loadout.booster === 'warp_booster';
  const hasTimeBooster = loadout.booster === 'time_booster';

  // Pitch Rudder (180°)
  const hasTurn180 = Boolean(loadout.pitchRudder);
  const turn180Duration = loadout.pitchRudder === 'fast_pitchrudder'
    ? pStat('pitchRudder', 'fast_pitchrudder', 'turn180Duration', 0.34)
    : TRICKS.TURN180_DURATION;
  const turn180Cd = loadout.pitchRudder === 'efficient_pitchrudder'
    ? pStat('pitchRudder', 'efficient_pitchrudder', 'turn180Cd', 0.65)
    : TRICKS.TURN180_CD;
  const turn180Invuln = loadout.pitchRudder === 'armoured_pitchrudder'
    ? pStat('pitchRudder', 'armoured_pitchrudder', 'turn180Invuln', 0.85)
    : TRICKS.TURN180_DODGE_INVULN;

  // Yaw Rudder (Barrel rolls)
  const hasBarrelRoll = Boolean(loadout.yawRudder);
  const rollDuration = loadout.yawRudder === 'fast_yawrudder'
    ? pStat('yawRudder', 'fast_yawrudder', 'rollDuration', 0.36)
    : TRICKS.ROLL_DURATION;
  const rollCd = loadout.yawRudder === 'efficient_yawrudder'
    ? pStat('yawRudder', 'efficient_yawrudder', 'rollCd', 0.55)
    : TRICKS.ROLL_CD;
  const rollInvuln = loadout.yawRudder === 'armoured_yawrudder'
    ? pStat('yawRudder', 'armoured_yawrudder', 'rollInvuln', 0.95)
    : TRICKS.ROLL_DODGE_INVULN;

  // Weapons
  const hasGatling = loadout.weapons === 'gattling_reinforcement';
  const hasHoming = loadout.weapons === 'homing_missiles';
  const hasAntMissiles = loadout.weapons === 'ant_missiles';

  // Fuel Tank
  const hasConverterTank = loadout.fuelTank === 'converter_tank';
  const hasCollectorTank = loadout.fuelTank === 'collector_tank';
  const hasBigTank = loadout.fuelTank === 'big_tank';

  const extraMaxHp = hasBigTank ? pStat('fuelTank', 'big_tank', 'extraMaxHp', 8) : 0;
  const cruiseSpeedSim = bs.cruiseSpeed / 10.0; // 480 km/h -> 48.0 sim units
  const boostSpeedSim = hasPlasmaBooster
    ? Math.max(cruiseSpeedSim + 18, pStat('booster', 'plasma_booster', 'boostMaxSpeed', 950) / 10.0)
    : cruiseSpeedSim;

  const gatlingExtraDmg = hasGatling ? pStat('weapons', 'gattling_reinforcement', 'gatlingDmg', 1.0) : 0;
  const gatlingSpdPct = hasGatling ? pStat('weapons', 'gattling_reinforcement', 'gatlingBulletSpd', 118) : 100;

  return {
    // Base stats
    cruiseSpeed: cruiseSpeedSim,
    brakeSpeed: PLAYER.SPEED_BRAKE,
    turnRateScale: bs.turnRate / 100.0,
    gunDamage: hasGatling ? (bs.gunDamage * 0.55 + gatlingExtraDmg * 0.45) : bs.gunDamage,
    gunBarrels: hasGatling ? 8 : 2,
    bulletSpeedScale: (bs.bulletSpeed / 100.0) * (gatlingSpdPct / 100.0),
    maxHp: Math.round(bs.maxHp + extraMaxHp),
    flareCd: bs.flareCd,

    // Nose
    hasRadarCone,
    lockRange: hasRadarCone ? pStat('nose', 'radar_cone', 'lockRange', 240) : 0,
    radarRange: hasRadarCone ? pStat('nose', 'radar_cone', 'radarRange', 260) : 165,
    hasBulletpoint,
    ramDamage: hasBulletpoint ? pStat('nose', 'bulletpoint_cone', 'ramDamage', 8) : 0,
    ramSelfReduce: hasBulletpoint ? pStat('nose', 'bulletpoint_cone', 'ramSelfReduce', 45) / 100.0 : 0,
    hasDavyCone,
    davyDamage: hasDavyCone ? pStat('nose', 'davy_cone', 'davyDamage', 24) : 0,
    davyRadius: hasDavyCone ? pStat('nose', 'davy_cone', 'davyRadius', 28) : 0,
    davyCd: 11.0,

    // Cockpit
    hasHeavyCockpit,
    deathSaves: hasHeavyCockpit ? Math.round(pStat('cockpit', 'heavy_cockpit', 'deathSaves', 1)) : 0,
    heavyReload: hasHeavyCockpit ? pStat('cockpit', 'heavy_cockpit', 'heavyReload', 24) : 99,
    hasSuperHud,
    critMultiplier: hasSuperHud ? 1.0 + pStat('cockpit', 'super_hud_cockpit', 'critBonusPct', 120) / 100.0 : 1.0,
    weakspotTier: hasSuperHud ? Math.round(pStat('cockpit', 'super_hud_cockpit', 'weakspotTier', 0)) : -1,
    hasTwoSeated,
    rearTurretDmg: hasTwoSeated ? pStat('cockpit', 'two_seated_cockpit', 'rearTurretDmg', 0.75) : 0,
    rearTurretCd: hasTwoSeated ? pStat('cockpit', 'two_seated_cockpit', 'rearTurretCd', 0.52) : 99,

    // Airvent
    hasBigAirvent,
    xpPickupRadius: hasBigAirvent ? pStat('airvent', 'big_airvent', 'xpPickupRadius', 46) : 16,
    hasDynamicAirvent,
    xpCostMult: hasDynamicAirvent ? Math.max(0.35, 1.0 - pStat('airvent', 'dynamic_airvent', 'xpCostReducePct', 14) / 100.0) : 1.0,
    hasArmouredAirvent,
    xpGainMult: hasArmouredAirvent ? 0.2 : 1.0,
    waveXpInterest: hasArmouredAirvent ? 0.3 : 0.0,

    // Body
    hasBomberBody,
    bombCount: hasBomberBody ? Math.round(pStat('body', 'bomber_body', 'bombCount', 4)) : 0,
    bombCd: hasBomberBody ? pStat('body', 'bomber_body', 'bombCd', 7.5) : 99,
    hasEnergyShield,
    shieldMaxHp: hasEnergyShield ? pStat('body', 'energy_shield', 'shieldMaxHp', 4) : 0,
    shieldRegen: hasEnergyShield ? pStat('body', 'energy_shield', 'shieldRegen', 0.35) : 0,
    hasGunship,
    gunshipDmg: hasGunship ? pStat('body', 'gunship', 'gunshipDmg', 2.2) : 0,
    gunshipCd: hasGunship ? pStat('body', 'gunship', 'gunshipCd', 1.35) : 99,

    // Thruster
    hasDrift: hasVectoring,
    driftAgilityScale: hasVectoring ? pStat('thruster', 'vektoring_thruster', 'driftAgility', 100) / 100.0 : 1.0,
    driftRetentionScale: hasVectoring ? pStat('thruster', 'vektoring_thruster', 'driftRetention', 100) / 100.0 : 1.0,
    hasStealth,
    stealthDist: hasStealth ? pStat('thruster', 'stealth_thruster', 'stealthDist', 115) : 9999,
    hasStarship,
    maxAlt: hasStarship ? Infinity : PLAYER.MAX_ALT,

    // Booster
    hasPlasmaBooster,
    boostMaxSpeed: boostSpeedSim,
    boostAccelScale: hasPlasmaBooster ? pStat('booster', 'plasma_booster', 'boostAccel', 100) / 100.0 : 1.0,
    hasWarpBooster,
    warpDist: hasWarpBooster ? pStat('booster', 'warp_booster', 'warpDist', 75) : 0,
    warpCd: hasWarpBooster ? pStat('booster', 'warp_booster', 'warpCd', 6.5) : 99,
    hasTimeBooster,
    timeDuration: hasTimeBooster ? pStat('booster', 'time_booster', 'timeDuration', 3.2) : 0,
    timeCd: hasTimeBooster ? pStat('booster', 'time_booster', 'timeCd', 16.0) : 99,

    // Pitch & Yaw Rudders
    hasTurn180,
    turn180Duration,
    turn180Cd,
    turn180Invuln,
    hasBarrelRoll,
    rollDuration,
    rollCd,
    rollInvuln,

    // Weapons
    hasGatling,
    hasHoming,
    homingDamage: hasHoming ? pStat('weapons', 'homing_missiles', 'homingDamage', 10) : 0,
    homingReload: hasHoming ? pStat('weapons', 'homing_missiles', 'homingReload', 9.0) : 99,
    hasAntMissiles,
    antCount: hasAntMissiles ? Math.round(pStat('weapons', 'ant_missiles', 'antCount', 16)) : 0,
    antReload: hasAntMissiles ? pStat('weapons', 'ant_missiles', 'antReload', 10.0) : 99,

    // Fuel Tank
    hasConverterTank,
    hpRegenPerSec: hasConverterTank ? pStat('fuelTank', 'converter_tank', 'hpRegenPerSec', 0.16) : 0,
    hasCollectorTank,
    hpPerKill: hasCollectorTank ? pStat('fuelTank', 'collector_tank', 'hpPerKill', 0.45) : 0,
    hasBigTank,
    noNormalHeal: hasBigTank,
  };
}

/**
 * Lists all selectable non-automatic secondary weapons currently mounted on the aircraft,
 * always starting with the neutral 'none' position.
 */
export function getInstalledSecondaries(loadout = {}) {
  const list = ['none'];
  if (loadout.weapons === 'homing_missiles') list.push('homing');
  if (loadout.weapons === 'ant_missiles') list.push('ant');
  if (loadout.nose === 'davy_cone') list.push('davy');
  if (loadout.body === 'bomber_body') list.push('bomber');
  return list;
}

export const SECONDARY_META = {
  none:   { id: 'none',   label: 'AUS',        short: 'NEUTRAL' },
  homing: { id: 'homing', label: 'HOMING',     short: 'VERFOLGUNG' },
  ant:    { id: 'ant',    label: 'ANT-SCHWARM', short: 'SCHWARM' },
  davy:   { id: 'davy',   label: 'DAVY-RAKETE', short: 'RIESENRAKETE' },
  bomber: { id: 'bomber', label: 'BOMBEN',     short: 'BOMBING RUN' },
};

/** Checks whether an enemy kind falls into the unlocked Super-HUD weakspot size tier (0..3). */
export function enemyHasVisibleWeakspot(kind, weakspotTier) {
  if (weakspotTier < 0) return false;
  if (kind === 'zeppelin' || kind === 'battleship') return weakspotTier >= 0;
  if (kind === 'boat') return weakspotTier >= 1;
  if (kind === 'bunker' || kind === 'sam') return weakspotTier >= 2;
  if (kind === 'fighter' || kind === 'ace' || kind === 'player') return weakspotTier >= 3;
  return false;
}
