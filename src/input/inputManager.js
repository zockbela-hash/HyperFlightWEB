// Unified Input Manager supporting 4 selectable modes:
//   'mouse'    -> Keyboard + Mouse aiming (customizable bindings + sensitivity)
//   'keyboard' -> Pure Keyboard (original spring reticle & double-tap tricks)
//   'touch'    -> Mobile / iPad Touch (movable/scalable cockpit widgets + Photo Mode drag/pinch)
//   'gamepad'  -> Native HTML5 Gamepad API (Steam Deck / Xbox / PlayStation controllers)
// Outputs a plain JSON-serializable input frame for GameSimulation.step(dt, inp).

import { loadSettings, saveSettings } from './settings.js';

const PREVENT_CODES = new Set([
  'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab',
]);

// Extra built-in fallback keys so arrows & Shift/Ctrl work seamlessly alongside custom binds
const SECONDARY_KEYS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ShiftRight: 'boost',
  ControlLeft: 'brake',
  ControlRight: 'brake',
};

export class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.settings = loadSettings();
    this.mode = this.detectInitialMode();
    this.keys = new Set();
    this.pendingTaps = [];
    this.active = false; // true only during active flight / photo mode
    this.settingsOpen = false;

    // Live capture hooks for Settings Menu remapping
    this.onCaptureKey = null;     // (code) => void
    this.onCaptureGamepad = null; // (buttonIdx) => void
    this.onGamepadStatus = null;  // ({ connected, id }) => void

    // Mouse state
    this.mouseAimX = 0.0;
    this.mouseAimY = 0.0;
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.mouseDragging = false;
    this.lastPtrX = 0;
    this.lastPtrY = 0;
    this.photoDragX = 0;
    this.photoDragY = 0;
    this.photoZoomDelta = 0;

    // Touch / virtual controls state
    this.touchAimX = 0.0;
    this.touchAimY = 0.0;
    this.touchButtons = {
      shoot: false,
      boost: false,
      brake: false,
      missile: false,
      toggleLock: false,
      flare: false,
      photo: false,
      hideHud: false,
      level: false,
      cobraHold: false,
    };
    this.pendingTrick = null;

    // Touch pointer tracking on canvas (Photo Mode 1-finger orbit + 2-finger pinch zoom)
    this.touchPtrs = new Map();
    this.lastPinchDist = null;

    // Gamepad state tracking (edge detection for tricks & capture)
    this.prevGpButtons = [];
    this.connectedGamepadName = '';
    this.gamepadConnected = false;

    this._onKeyDown = (e) => this.handleKeyDown(e);
    this._onKeyUp = (e) => this.handleKeyUp(e);
    this._onBlur = () => this.clearAll();
    this._onMouseMove = (e) => this.handleMouseMove(e);
    this._onMouseDown = (e) => this.handleMouseDown(e);
    this._onMouseUp = (e) => this.handleMouseUp(e);
    this._onWheel = (e) => this.handleWheel(e);
    this._onContextMenu = (e) => {
      if (this.active && this.mode === 'mouse') e.preventDefault();
    };
    this._onGpConnected = (e) => {
      this.gamepadConnected = true;
      this.connectedGamepadName = e.gamepad?.id || 'GAMEPAD';
      if (this.onGamepadStatus) this.onGamepadStatus({ connected: true, id: this.connectedGamepadName });
    };
    this._onGpDisconnected = () => {
      this.pollGamepadStatus();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('gamepadconnected', this._onGpConnected);
    window.addEventListener('gamepaddisconnected', this._onGpDisconnected);
    canvas.addEventListener('pointermove', this._onMouseMove);
    canvas.addEventListener('pointerdown', this._onMouseDown);
    window.addEventListener('pointerup', this._onMouseUp);
    window.addEventListener('pointercancel', this._onMouseUp);
    canvas.addEventListener('wheel', this._onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this._onContextMenu);

    this.onQuickKey = null; // callback for 'esc' | 'restart' | 'start'
    this.rebuildKeyMap();
  }

  rebuildKeyMap() {
    this.codeToActions = new Map();
    const add = (code, action) => {
      if (!code) return;
      if (!this.codeToActions.has(code)) this.codeToActions.set(code, []);
      const arr = this.codeToActions.get(code);
      if (!arr.includes(action)) arr.push(action);
    };
    for (const [action, code] of Object.entries(this.settings.keyBindings)) {
      add(code, action);
    }
    // Keep Arrow keys / right Shift / Ctrl as convenient fallbacks unless explicitly bound elsewhere
    for (const [code, action] of Object.entries(SECONDARY_KEYS)) {
      if (!this.codeToActions.has(code)) add(code, action);
    }
  }

  applySettings(newSettings) {
    this.settings = newSettings;
    saveSettings(this.settings);
    this.rebuildKeyMap();
    this.keys.clear();
  }

  detectInitialMode() {
    const saved = localStorage.getItem('hyperflightweb_control_mode');
    if (saved === 'mouse' || saved === 'keyboard' || saved === 'touch' || saved === 'gamepad') return saved;
    const isCoarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (isCoarse || navigator.maxTouchPoints > 1) return 'touch';
    return 'mouse';
  }

  setMode(mode) {
    if (mode !== 'mouse' && mode !== 'keyboard' && mode !== 'touch' && mode !== 'gamepad') return;
    this.mode = mode;
    localStorage.setItem('hyperflightweb_control_mode', mode);
    this.mouseAimX = 0;
    this.mouseAimY = 0;
    this.touchAimX = 0;
    this.touchAimY = 0;
    this.clearButtons();
  }

  clearButtons() {
    this.keys.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.mouseDragging = false;
    this.touchPtrs.clear();
    this.lastPinchDist = null;
    this.pendingTaps.length = 0;
    this.pendingTrick = null;
    for (const k of Object.keys(this.touchButtons)) this.touchButtons[k] = false;
  }

  clearAll() {
    this.clearButtons();
    this.photoDragX = 0;
    this.photoDragY = 0;
    this.photoZoomDelta = 0;
  }

  getActiveGamepad() {
    if (!navigator.getGamepads) return null;
    const list = navigator.getGamepads();
    for (const gp of list) {
      if (gp && gp.connected) return gp;
    }
    return null;
  }

  pollGamepadStatus() {
    const gp = this.getActiveGamepad();
    const conn = Boolean(gp);
    const id = gp ? gp.id : '';
    if (conn !== this.gamepadConnected || id !== this.connectedGamepadName) {
      this.gamepadConnected = conn;
      this.connectedGamepadName = id;
      if (this.onGamepadStatus) this.onGamepadStatus({ connected: conn, id });
    }
    return gp;
  }

  /** Used by Settings Menu while listening for a gamepad button press to bind. */
  pollGamepadCapture() {
    const gp = this.pollGamepadStatus();
    if (!gp || !this.onCaptureGamepad) return;
    for (let i = 0; i < gp.buttons.length; i++) {
      const pressed = Boolean(gp.buttons[i]?.pressed || gp.buttons[i]?.value > 0.55);
      const was = Boolean(this.prevGpButtons[i]);
      if (pressed && !was) {
        const fn = this.onCaptureGamepad;
        this.onCaptureGamepad = null;
        fn(i);
        break;
      }
    }
    this.prevGpButtons = gp.buttons.map((b) => Boolean(b?.pressed || b?.value > 0.55));
  }

  handleKeyDown(e) {
    // Interactive key rebinding capture
    if (this.onCaptureKey) {
      e.preventDefault();
      e.stopPropagation();
      const fn = this.onCaptureKey;
      this.onCaptureKey = null;
      fn(e.code === 'Escape' ? null : e.code);
      return;
    }

    if (this.settingsOpen) {
      if (e.code === 'Escape' && !e.repeat && this.onQuickKey) {
        this.onQuickKey('close_settings');
      }
      return;
    }

    if (PREVENT_CODES.has(e.code) && this.active) {
      e.preventDefault();
    }

    if (!this.active) {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') return;
      if (this.mode === 'gamepad' && this.gamepadConnected && (e.code === 'Space' || e.code === 'Enter')) return;
      if (!e.repeat && (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter')) {
        if (this.onQuickKey) this.onQuickKey(e.code === 'KeyR' ? 'restart' : 'start');
      }
      return;
    }

    // Steam Deck fix: ignore desktop-mapped keyboard input (including B->Escape) during active Gamepad flight;
    // the native Menu/Start button (button 9) handles Pause/Resume via sampleGamepad().
    if (this.mode === 'gamepad' && this.gamepadConnected) {
      return;
    }

    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      if (this.onQuickKey) this.onQuickKey('esc');
      return;
    }

    const actions = this.codeToActions.get(e.code);
    if (!actions) return;

    for (const action of actions) {
      if (!e.repeat && (action === 'up' || action === 'down' || action === 'left' || action === 'right')) {
        this.pendingTaps.push(action);
      }
      this.keys.add(action);
    }
  }

  handleKeyUp(e) {
    const actions = this.codeToActions.get(e.code);
    if (!actions) return;
    for (const action of actions) this.keys.delete(action);
  }

  handleMouseMove(e) {
    if (!this.active || this.settingsOpen) return;
    if (this.mode === 'gamepad' && this.gamepadConnected) return;

    if (e.pointerType === 'touch') {
      if (!this.touchPtrs.has(e.pointerId)) return;
      const prev = this.touchPtrs.get(e.pointerId);
      const curr = { x: e.clientX, y: e.clientY };
      this.touchPtrs.set(e.pointerId, curr);

      if (this.touchPtrs.size === 1) {
        this.photoDragX += (curr.x - prev.x) * 1.15;
        this.photoDragY += (curr.y - prev.y) * 1.15;
      } else if (this.touchPtrs.size >= 2) {
        const pts = Array.from(this.touchPtrs.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist !== null) {
          this.photoZoomDelta += (this.lastPinchDist - dist) * 2.2;
        }
        this.lastPinchDist = dist;
      }
      return;
    }

    if (this.mouseDragging) {
      this.photoDragX += e.clientX - this.lastPtrX;
      this.photoDragY += e.clientY - this.lastPtrY;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
    }

    if (this.mode === 'mouse') {
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2.0 - 1.0;
      const ny = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2.0 - 1.0);
      const sens = this.settings.mouseSensitivity || 1.0;
      const sy = this.settings.mouseInvertY ? -1.0 : 1.0;
      this.mouseAimX = Math.max(-1.0, Math.min(1.0, nx * 1.45 * sens));
      this.mouseAimY = Math.max(-1.0, Math.min(1.0, ny * 1.35 * sens * sy));
    }
  }

  handleMouseDown(e) {
    if (!this.active || this.settingsOpen) return;

    if (e.pointerType === 'touch') {
      this.touchPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touchPtrs.size >= 2) {
        const pts = Array.from(this.touchPtrs.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      } else {
        this.lastPinchDist = null;
      }
      return;
    }

    this.lastPtrX = e.clientX;
    this.lastPtrY = e.clientY;
    this.mouseDragging = true;

    if (this.mode === 'mouse') {
      if (e.button === 0) this.mouseLeftDown = true;
      else if (e.button === 2) this.mouseRightDown = true;
    }
  }

  handleMouseUp(e) {
    if (e.pointerType === 'touch') {
      this.touchPtrs.delete(e.pointerId);
      if (this.touchPtrs.size < 2) this.lastPinchDist = null;
      return;
    }
    this.mouseDragging = false;
    if (e.button === 0) this.mouseLeftDown = false;
    if (e.button === 2) this.mouseRightDown = false;
  }

  handleWheel(e) {
    if (!this.active || this.settingsOpen) return;
    this.photoZoomDelta += e.deltaY;
  }

  // Called by Touch UI virtual joystick & buttons
  setTouchAim(x, y) {
    const sens = this.settings.touchSensitivity || 1.0;
    const sy = this.settings.touchInvertY ? -1.0 : 1.0;
    this.touchAimX = Math.max(-1.0, Math.min(1.0, x * sens));
    this.touchAimY = Math.max(-1.0, Math.min(1.0, y * sens * sy));
  }

  setTouchButton(name, pressed) {
    if (name in this.touchButtons) this.touchButtons[name] = Boolean(pressed);
  }

  pulseTouchButton(name) {
    if (name in this.touchButtons) {
      this.touchButtons[name] = true;
      setTimeout(() => {
        this.touchButtons[name] = false;
      }, 90);
    }
  }

  triggerTrick(kind) {
    this.pendingTrick = kind;
  }

  addPhotoDrag(dx, dy) {
    this.photoDragX += dx;
    this.photoDragY += dy;
  }

  addPhotoZoom(delta) {
    this.photoZoomDelta += delta;
  }

  applyDeadzone(val, dz) {
    if (Math.abs(val) < dz) return 0.0;
    const s = (Math.abs(val) - dz) / Math.max(0.01, 1.0 - dz);
    return Math.sign(val) * Math.min(1.0, s);
  }

  /** Reads native HTML5 Gamepad API (Steam Deck / Xbox / PS controllers). */
  sampleGamepad() {
    const gp = this.pollGamepadStatus();
    if (!gp) {
      this.prevGpButtons = [];
      return { connected: false };
    }

    const bind = this.settings.gamepadBindings;
    const dz = this.settings.gamepadDeadzone ?? 0.14;
    const sens = this.settings.gamepadSensitivity ?? 1.1;
    const invert = this.settings.gamepadInvertY ? -1.0 : 1.0;

    const btn = (idx) => {
      if (idx === undefined || idx === null || idx < 0) return false;
      const b = gp.buttons[idx];
      return Boolean(b && (b.pressed || b.value > 0.45));
    };
    const justPressed = (idx) => btn(idx) && !Boolean(this.prevGpButtons[idx]);

    const lx = this.applyDeadzone(gp.axes[0] || 0, dz);
    const ly = this.applyDeadzone(gp.axes[1] || 0, dz);
    const rx = this.applyDeadzone(gp.axes[2] || 0, dz);
    const ry = this.applyDeadzone(gp.axes[3] || 0, dz);

    let trick = null;
    if (justPressed(bind.trickRollL)) trick = 'roll_left';
    else if (justPressed(bind.trickRollR)) trick = 'roll_right';
    else if (justPressed(bind.trick180)) trick = 'turn180';
    else if (justPressed(bind.cobra)) trick = 'cobra';

    const startJust = justPressed(9); // Menu / Start button

    this.prevGpButtons = gp.buttons.map((b) => Boolean(b && (b.pressed || b.value > 0.45)));

    return {
      connected: true,
      aimX: Math.max(-1.0, Math.min(1.0, lx * sens)),
      aimY: Math.max(-1.0, Math.min(1.0, -ly * sens * invert)),
      photoOrbitX: (Math.abs(rx) > Math.abs(lx) ? rx : lx) * 14.0,
      photoOrbitY: (Math.abs(ry) > Math.abs(ly) ? ry : ly) * 12.0,
      photoZoom: (btn(bind.brake) ? 140 : 0) - (btn(bind.boost) ? 140 : 0),
      shoot: btn(bind.shoot),
      missile: btn(bind.missile),
      boost: btn(bind.boost),
      brake: btn(bind.brake),
      toggleLock: btn(bind.toggleLock),
      flare: btn(bind.flare),
      level: btn(bind.level),
      cobraHold: btn(bind.cobra),
      rollL: btn(bind.rollL) || rx < -0.55,
      rollR: btn(bind.rollR) || rx > 0.55,
      photo: btn(bind.photo),
      hideHud: btn(bind.hideHud),
      trick,
      startJust,
    };
  }

  /** Returns instant local normalized aim coordinates (zero network lag for VS reticle). */
  getLocalAim() {
    if (this.mode === 'mouse') {
      return { active: true, aimX: this.mouseAimX, aimY: this.mouseAimY };
    }
    if (this.mode === 'touch') {
      return { active: true, aimX: this.touchAimX, aimY: this.touchAimY };
    }
    if (this.mode === 'gamepad' && this.gamepadConnected) {
      const gp = this.pollGamepadStatus();
      if (gp) {
        const dz = this.settings.gamepadDeadzone ?? 0.14;
        const sens = this.settings.gamepadSensitivity ?? 1.1;
        const inv = this.settings.gamepadInvertY ? -1.0 : 1.0;
        const lx = this.applyDeadzone(gp.axes[0] || 0, dz);
        const ly = this.applyDeadzone(gp.axes[1] || 0, dz);
        return {
          active: true,
          aimX: Math.max(-1.0, Math.min(1.0, lx * sens)),
          aimY: Math.max(-1.0, Math.min(1.0, -ly * sens * inv)),
        };
      }
    }
    return { active: false, aimX: 0, aimY: 0 };
  }

  sample() {
    const k = this.keys;
    const tb = this.touchButtons;
    const taps = this.pendingTaps;
    this.pendingTaps = [];

    let trick = this.pendingTrick;
    this.pendingTrick = null;

    let pDragX = this.photoDragX;
    let pDragY = this.photoDragY;
    let pZoom = this.photoZoomDelta;
    this.photoDragX = 0;
    this.photoDragY = 0;
    this.photoZoomDelta = 0;

    const gp = this.mode === 'gamepad' ? this.sampleGamepad() : { connected: false };
    if (this.mode === 'gamepad' && gp.connected) {
      if (gp.trick && !trick) trick = gp.trick;
      pDragX += gp.photoOrbitX;
      pDragY += gp.photoOrbitY;
      pZoom += gp.photoZoom;
      if (gp.startJust && this.onQuickKey) this.onQuickKey('esc');
    }

    const useDirectAim = this.mode === 'mouse' || this.mode === 'touch' || (this.mode === 'gamepad' && gp.connected);
    const aimX = this.mode === 'touch'
      ? this.touchAimX
      : this.mode === 'gamepad'
        ? (gp.aimX || 0)
        : this.mouseAimX;
    const aimY = this.mode === 'touch'
      ? this.touchAimY
      : this.mode === 'gamepad'
        ? (gp.aimY || 0)
        : this.mouseAimY;

    return {
      up: k.has('up'),
      down: k.has('down'),
      left: k.has('left'),
      right: k.has('right'),
      rollL: k.has('rollL') || Boolean(gp.rollL),
      rollR: k.has('rollR') || Boolean(gp.rollR),
      level: k.has('level') || tb.level || Boolean(gp.level),
      boost: k.has('boost') || tb.boost || Boolean(gp.boost),
      brake: k.has('brake') || tb.brake || Boolean(gp.brake),
      shoot: k.has('shoot') || (this.mode === 'mouse' && this.mouseLeftDown) || tb.shoot || Boolean(gp.shoot),
      missile: k.has('missile') || (this.mode === 'mouse' && this.mouseRightDown) || tb.missile || Boolean(gp.missile),
      toggleLock: k.has('toggleLock') || tb.toggleLock || Boolean(gp.toggleLock),
      flare: k.has('flare') || tb.flare || Boolean(gp.flare),
      photo: k.has('photo') || tb.photo || Boolean(gp.photo),
      hideHud: k.has('hideHud') || tb.hideHud || Boolean(gp.hideHud),
      cobraHold: tb.cobraHold || Boolean(gp.cobraHold),
      triggerTrick: trick,
      taps,
      useDirectAim,
      inputMode: this.mode,
      flightControlStyle: this.settings.flightControlStyle || 'classic',
      aimX,
      aimY,
      reticleSpeedScale: this.settings.keyboardSensitivity || 1.0,
      kbInvertY: Boolean(this.settings.keyboardInvertY),
      photoDragX: pDragX,
      photoDragY: pDragY,
      photoZoomDelta: pZoom,
    };
  }
}
