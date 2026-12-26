// Persistent control settings, customizable key & gamepad bindings, sensitivities, and Touch HUD layout.

export const SETTINGS_STORAGE_KEY = 'hyperflightweb_settings_v1';

export const ACTION_META = [
  { id: 'up',         label: 'Steigen / Hoch',        kb: true,  gp: false },
  { id: 'down',       label: 'Sinken / Runter',       kb: true,  gp: false },
  { id: 'left',       label: 'Links lenken',          kb: true,  gp: false },
  { id: 'right',      label: 'Rechts lenken',         kb: true,  gp: false },
  { id: 'shoot',      label: 'Bordkanone (Kugeln)',   kb: true,  gp: true  },
  { id: 'missile',    label: 'Sekundärwaffe feuern',  kb: true,  gp: true  },
  { id: 'toggleLock', label: 'Sekundärwaffe wechseln', kb: true, gp: true  },
  { id: 'flare',      label: 'Flares / Täuschkörper', kb: true,  gp: true  },
  { id: 'boost',      label: 'Nachbrenner / Boost',   kb: true,  gp: true  },
  { id: 'brake',      label: 'Luftbremse',            kb: true,  gp: true  },
  { id: 'rollL',      label: 'Rolle Links',           kb: true,  gp: true  },
  { id: 'rollR',      label: 'Rolle Rechts',          kb: true,  gp: true  },
  { id: 'level',      label: 'Stabilisieren',         kb: true,  gp: true  },
  { id: 'cobra',      label: 'Cobra-Drift (halten)',  kb: false, gp: true  },
  { id: 'trickRollL', label: 'Ausweichrolle Links',   kb: false, gp: true  },
  { id: 'trickRollR', label: 'Ausweichrolle Rechts',  kb: false, gp: true  },
  { id: 'trick180',   label: '180°-Schnellwende',     kb: false, gp: true  },
  { id: 'photo',      label: 'Fotomodus',             kb: true,  gp: true  },
  { id: 'hideHud',    label: 'Foto-HUD aus/ein',      kb: true,  gp: true  },
];

export const DEFAULT_KEY_BINDINGS = {
  up:         'KeyW',
  down:       'KeyS',
  left:       'KeyA',
  right:      'KeyD',
  rollL:      'KeyQ',
  rollR:      'KeyE',
  level:      'KeyC',
  boost:      'ShiftLeft',
  brake:      'KeyF',
  shoot:      'Space',
  missile:    'KeyB',
  toggleLock: 'KeyT',
  flare:      'KeyG',
  photo:      'KeyP',
  hideHud:    'KeyH',
};

// Standard W3C Gamepad / XInput / Steam Deck mapping
export const DEFAULT_GAMEPAD_BINDINGS = {
  shoot:      7,  // R2 / RT
  missile:    5,  // R1 / RB
  boost:      4,  // L1 / LB
  brake:      6,  // L2 / LT
  toggleLock: 3,  // Y
  flare:      2,  // X
  level:      0,  // A
  cobra:      1,  // B (hold for continuous Cobra drift)
  trickRollL: 14, // D-Pad Left
  trickRollR: 15, // D-Pad Right
  trick180:   12, // D-Pad Up
  photo:      8,  // View / Select
  hideHud:    13, // D-Pad Down
  rollL:      10, // L3 (click left stick)
  rollR:      11, // R3 (click right stick)
};

export const DEFAULT_TOUCH_LAYOUT = {
  stick:   { x: 16, y: 16, scale: 1.0, anchor: 'bl' },
  tricks:  { x: 16, y: 248, scale: 1.0, anchor: 'bl' },
  weapons: { x: 16, y: 16, scale: 1.0, anchor: 'br' },
};

export function createDefaultSettings() {
  return {
    flightControlStyle: 'classic', // 'classic' | 'chase' (War Thunder Arcade)
    masterVolume: 0.7,
    muted: false,
    playCarrierIntro: true,
    performanceMode: false,
    mouseSensitivity: 1.0,
    keyboardSensitivity: 1.0,
    keyboardInvertY: false,
    mouseInvertY: false,
    touchSensitivity: 1.0,
    touchInvertY: false,
    gamepadSensitivity: 1.1,
    gamepadDeadzone: 0.14,
    gamepadInvertY: false,
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
    gamepadBindings: { ...DEFAULT_GAMEPAD_BINDINGS },
    touchLayout: {
      stick:   { ...DEFAULT_TOUCH_LAYOUT.stick },
      tricks:  { ...DEFAULT_TOUCH_LAYOUT.tricks },
      weapons: { ...DEFAULT_TOUCH_LAYOUT.weapons },
    },
  };
}

export function loadSettings() {
  const def = createDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    return {
      ...def,
      ...parsed,
      keyBindings: { ...def.keyBindings, ...(parsed.keyBindings || {}) },
      gamepadBindings: { ...def.gamepadBindings, ...(parsed.gamepadBindings || {}) },
      touchLayout: {
        stick:   { ...def.touchLayout.stick,   ...(parsed.touchLayout?.stick || {}) },
        tricks:  { ...def.touchLayout.tricks,  ...(parsed.touchLayout?.tricks || {}) },
        weapons: { ...def.touchLayout.weapons, ...(parsed.touchLayout?.weapons || {}) },
      },
    };
  } catch {
    return def;
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export function formatKeyCode(code) {
  if (!code) return '---';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map = {
    Space: 'LEERTASTE',
    ShiftLeft: 'SHIFT L',
    ShiftRight: 'SHIFT R',
    ControlLeft: 'STRG L',
    ControlRight: 'STRG R',
    AltLeft: 'ALT L',
    AltRight: 'ALT R',
    ArrowUp: 'PFEIL ↑',
    ArrowDown: 'PFEIL ↓',
    ArrowLeft: 'PFEIL ←',
    ArrowRight: 'PFEIL →',
    Enter: 'ENTER',
    Tab: 'TAB',
    Backspace: 'BACKSPACE',
  };
  return map[code] || code.toUpperCase();
}

export function formatGamepadButton(idx) {
  if (idx === null || idx === undefined || idx < 0) return '---';
  const names = {
    0: 'A',
    1: 'B',
    2: 'X',
    3: 'Y',
    4: 'L1 / LB',
    5: 'R1 / RB',
    6: 'L2 / LT',
    7: 'R2 / RT',
    8: 'VIEW / SEL',
    9: 'MENU / START',
    10: 'L3',
    11: 'R3',
    12: 'D-PAD ↑',
    13: 'D-PAD ↓',
    14: 'D-PAD ←',
    15: 'D-PAD →',
    16: 'GUIDE',
  };
  return names[idx] || `BTN ${idx}`;
}
