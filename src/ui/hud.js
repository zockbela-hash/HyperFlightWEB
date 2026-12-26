// HUD, 360° Radar Canvas, Live Compass Tape, Start/Game-Over Menus, Photo Mode UI, and Touch Controls.

import { PLAYER } from '../core/constants.js';
import { vDot, vLen, vSub } from '../core/math3d.js';
import { SECONDARY_META } from '../core/rogueliteCatalog.js';
import { formatGamepadButton, formatKeyCode } from '../input/settings.js';

const MODE_LABELS = {
  mouse: 'Maus + Tastatur',
  keyboard: 'Nur Tastatur',
  touch: 'Touch (Mobile)',
  gamepad: 'Controller / Deck',
};

const CARDINALS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];

export class GameHUD {
  constructor(inputMgr, callbacks) {
    this.input = inputMgr;
    this.cb = callbacks; // { onStart, onRestart, onQuit, onScreenshot }

    this.$ = (id) => document.getElementById(id);

    this.hud = this.$('hud');
    this.photoHud = this.$('photo-hud');
    this.touchUi = this.$('touch-ui');
    this.startScreen = this.$('start-screen');
    this.gameOverScreen = this.$('game-over-screen');
    this.elTimeFreezeFx = this.$('time-freeze-fx');
    this.elWarpFx = this.$('warp-fx');

    this.elScore = this.$('hud-score');
    this.elCombo = this.$('hud-combo');
    this.elHigh = this.$('hud-high');
    this.elHp = this.$('hud-hp');
    this.elHpFill = this.$('hud-hp-fill');
    this.elHpText = this.$('hud-hp-text');
    this.elShieldWrap = this.$('hud-shield-wrap');
    this.elShieldFill = this.$('hud-shield-fill');
    this.elMissiles = this.$('hud-missiles');
    this.elMissileCd = this.$('hud-missile-cd');
    this.elLock = this.$('hud-lock');
    this.elFlares = this.$('hud-flares');
    this.elAlt = this.$('hud-alt');
    this.elSpd = this.$('hud-spd');
    this.elWave = this.$('hud-wave');
    this.elTags = this.$('hud-status-tags');
    this.elModeBtn = this.$('hud-mode-btn');
    this.elModeLabel = this.$('hud-mode-label');
    this.elFooter = this.$('hud-footer');

    this.elXpWrap = this.$('hud-xp-bar-wrap');
    this.elXpLvl = this.$('hud-xp-lvl');
    this.elXpFill = this.$('hud-xp-fill');
    this.elXpText = this.$('hud-xp-text');
    this.elXpSaved = this.$('hud-xp-saved');

    this.elBossWrap = this.$('boss-bar-wrap');
    this.elBossName = this.$('boss-name');
    this.elBossHpText = this.$('boss-hp-text');
    this.elBossFill = this.$('boss-fill');

    this.elSamAlert = this.$('sam-alert');
    this.elStallAlert = this.$('stall-alert');
    this.elFlashMsg = this.$('flash-msg');

    this.elReticle = this.$('reticle');
    this.elChaseCursor = this.$('chase-cursor');
    this.elLockMarker = this.$('lock-marker');
    this.elLockFrame = this.$('lock-frame');
    this.elLockTag = this.$('lock-tag');
    this.elLockDist = this.$('lock-dist');

    this.elCompassTape = this.$('compass-tape');
    this.elCompassHdg = this.$('compass-hdg');
    this.elCompassMarkers = this.$('compass-markers');
    this.radarCanvas = this.$('radar-canvas');
    this.radarCtx = this.radarCanvas.getContext('2d');

    this.elPhotoInfo = this.$('photo-info');
    this.elPhotoTop = this.$('photo-top');
    this.elPhotoActions = this.$('photo-actions');

    this.elStartHigh = this.$('start-highscore');
    this.elControlsGrid = this.$('controls-grid');

    this.elGoScore = this.$('go-score');
    this.elGoHigh = this.$('go-high');
    this.elGoWave = this.$('go-wave');
    this.elGoKills = this.$('go-kills');

    this.bindEvents();
    this.buildMissilePips();
    this.syncModeUI();
  }

  buildMissilePips() {
    this.elMissiles.innerHTML = '';
    this.mslPips = [];
    for (let i = 0; i < PLAYER.MAX_MISSILES; i++) {
      const tri = document.createElement('div');
      tri.className = 'msl-tri ready';
      this.elMissiles.appendChild(tri);
      this.mslPips.push(tri);
    }
  }

  bindEvents() {
    this.$('btn-launch').addEventListener('click', () => this.cb.onStart());
    this.$('btn-restart').addEventListener('click', () => this.cb.onRestart());
    this.$('btn-menu').addEventListener('click', () => this.cb.onQuit());

    // Mode switcher pills on Start Screen
    document.querySelectorAll('.mode-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.input.setMode(btn.dataset.mode);
        this.syncModeUI();
      });
    });

    // Classic vs Verfolgend (War Thunder Arcade) pills
    document.querySelectorAll('.style-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.input.settings.flightControlStyle = btn.dataset.style === 'chase' ? 'chase' : 'classic';
        this.input.applySettings(this.input.settings);
        this.syncModeUI();
      });
    });

    // In-game Pause button
    this.$('hud-pause-btn')?.addEventListener('click', () => {
      if (this.cb.onPause) this.cb.onPause();
    });

    // In-game mode cycle button
    this.elModeBtn.addEventListener('click', () => {
      const order = ['mouse', 'keyboard', 'touch', 'gamepad'];
      const next = order[(order.indexOf(this.input.mode) + 1) % order.length];
      this.input.setMode(next);
      this.syncModeUI();
    });

    // Photo mode buttons
    this.$('photo-btn-shot').addEventListener('click', () => this.cb.onScreenshot());
    this.$('photo-btn-hud').addEventListener('click', () => this.input.pulseTouchButton('hideHud'));
    this.$('photo-btn-exit').addEventListener('click', () => this.input.pulseTouchButton('photo'));

    const bindZoom = (id, delta) => {
      const btn = this.$(id);
      let timer = null;
      const step = () => this.input.addPhotoZoom(delta);
      const start = (e) => {
        e.preventDefault();
        step();
        if (timer) clearInterval(timer);
        timer = setInterval(step, 50);
      };
      const stop = () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointercancel', stop);
      btn.addEventListener('pointerleave', stop);
    };
    bindZoom('photo-btn-zin', -130);
    bindZoom('photo-btn-zout', 130);

    this.bindTouchControls();
  }

  bindTouchControls() {
    const stick = this.$('touch-stick');
    const knob = this.$('touch-stick-knob');
    let stickPtrId = null;

    const updateStick = (e) => {
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.42;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > maxR) {
        dx = (dx / d) * maxR;
        dy = (dy / d) * maxR;
      }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.input.setTouchAim(dx / maxR, -dy / maxR);
    };

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stickPtrId = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      updateStick(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickPtrId) return;
      updateStick(e);
    });
    const endStick = (e) => {
      if (e.pointerId !== stickPtrId) return;
      stickPtrId = null;
      knob.style.transform = 'translate(-50%, -50%)';
      this.input.setTouchAim(0, 0);
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);

    // Holdable buttons
    const bindHold = (id, btnName) => {
      const el = this.$(id);
      const on = (e) => {
        e.preventDefault();
        el.classList.add('active');
        this.input.setTouchButton(btnName, true);
      };
      const off = (e) => {
        e.preventDefault();
        el.classList.remove('active');
        this.input.setTouchButton(btnName, false);
      };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('pointerleave', off);
    };
    bindHold('tb-fire', 'shoot');
    bindHold('tb-boost', 'boost');
    bindHold('tb-brake', 'brake');

    // Pulse buttons
    const bindPulse = (id, btnName) => {
      const el = this.$(id);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.input.pulseTouchButton(btnName);
      });
    };
    bindPulse('tb-missile', 'missile');
    bindPulse('tb-lock', 'toggleLock');
    bindPulse('tb-flare', 'flare');
    bindPulse('tb-photo', 'photo');

    // Trick buttons
    this.$('tb-roll-l').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.triggerTrick('roll_left');
    });
    this.$('tb-roll-r').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.triggerTrick('roll_right');
    });
    this.$('tb-turn180').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.triggerTrick('turn180');
    });
    const cobraBtn = this.$('tb-cobra');
    cobraBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      cobraBtn.classList.add('active');
      this.input.triggerTrick('cobra');
      this.input.setTouchButton('cobraHold', true);
    });
    const cobraOff = (e) => {
      e.preventDefault();
      cobraBtn.classList.remove('active');
      this.input.setTouchButton('cobraHold', false);
    };
    cobraBtn.addEventListener('pointerup', cobraOff);
    cobraBtn.addEventListener('pointercancel', cobraOff);
  }

  syncModeUI() {
    const mode = this.input.mode;
    const style = this.input.settings.flightControlStyle === 'chase' ? 'chase' : 'classic';
    document.querySelectorAll('.mode-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    document.querySelectorAll('.style-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.style === style);
    });
    if (this.elModeLabel) {
      this.elModeLabel.textContent = `MODUS: ${MODE_LABELS[mode]}`;
    } else {
      this.elModeBtn.textContent = `MODUS: ${MODE_LABELS[mode]}`;
    }
    if (!this.hud.classList.contains('hidden')) {
      this.touchUi.classList.toggle('hidden', mode !== 'touch');
    }

    const kb = (id) => formatKeyCode(this.input.settings.keyBindings[id]);
    const gp = (id) => formatGamepadButton(this.input.settings.gamepadBindings[id]);
    const isGp = mode === 'gamepad';
    const isTouch = mode === 'touch';

    // Helper for single action label in active mode
    const lbl = (id) => (isGp ? `[${gp(id)}]` : isTouch ? '' : `[${kb(id)}]`);

    // Update ALL HUD / Modal / Photo / Game-Over hardcoded key hints dynamically!
    const setText = (id, text) => {
      const el = this.$(id);
      if (el) el.textContent = text;
    };
    setText('lbl-lock-hint', isTouch ? 'Sek.' : `Sek. ${lbl('toggleLock')}`);
    setText('lbl-flare-hint', isTouch ? 'Flares' : `Flares ${lbl('flare')}`);
    setText('lbl-restart-hint', isGp ? 'NOCHMAL ABHEBEN [A]' : isTouch ? 'NOCHMAL ABHEBEN' : 'NOCHMAL ABHEBEN [R]');
    setText('lbl-pause-resume-hint', isGp ? 'START' : isTouch ? 'TIPPEN' : 'ESC');
    setText('lbl-skip-intro', isGp ? 'ÜBERSPRINGEN [A]' : isTouch ? 'ÜBERSPRINGEN' : 'ÜBERSPRINGEN [LEERTASTE]');
    setText('stall-alert', isGp
      ? `! STALL — ZU LANGSAM! [${gp('cobra')}] LOSLASSEN !`
      : isTouch
        ? '! STALL — ZU LANGSAM! DRIFT LOSLASSEN !'
        : `! STALL — ZU LANGSAM! [${kb('down')}] LOSLASSEN !`);
    setText('lbl-photo-zin', isGp ? `ZOOM + [${gp('boost')}]` : isTouch ? 'ZOOM +' : `ZOOM + [${kb('rollR')}]`);
    setText('lbl-photo-zout', isGp ? `ZOOM − [${gp('brake')}]` : isTouch ? 'ZOOM −' : `ZOOM − [${kb('rollL')}]`);
    setText('lbl-photo-hud', isGp ? `HUD [${gp('hideHud')}]` : isTouch ? 'HUD' : `HUD [${kb('hideHud')}]`);
    setText('lbl-photo-exit', isGp ? `ZURÜCK [${gp('photo')}]` : isTouch ? 'ZURÜCK' : `ZURÜCK [${kb('photo')}]`);
    setText('photo-hint-text', isGp
      ? `STICK: DREHEN · ${gp('boost')}/${gp('brake')}: ZOOM`
      : isTouch
        ? '1 FINGER: DREHEN · PINCH: ZOOM'
        : `ZIEHEN: DREHEN · ${kb('rollR')}/${kb('rollL')}: ZOOM`);

    if (mode === 'mouse') {
      this.elControlsGrid.innerHTML = `
        <div class="ctrl-row"><span class="ctrl-key">Maus</span><span class="ctrl-desc">${style === 'chase' ? 'Zielkreis (Verfolgend)' : 'Fadenkreuz & Zielen'}</span></div>
        <div class="ctrl-row"><span class="ctrl-key">LMB / ${kb('shoot')}</span><span class="ctrl-desc">Bordkanone (Kugeln)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">RMB / ${kb('missile')}</span><span class="ctrl-desc">Sekundärwaffe feuern</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('toggleLock')} / ${kb('flare')}</span><span class="ctrl-desc">Sek. wechseln / Flares</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('boost')} / ${kb('brake')}</span><span class="ctrl-desc">Nachbrenner / Luftbremse</span></div>
        <div class="ctrl-row"><span class="ctrl-key">2x ${kb('left')}/${kb('right')}/${kb('down')}/${kb('up')}</span><span class="ctrl-desc">Rolle / 3D-Drift / 180°</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('rollL')} / ${kb('rollR')} / ${kb('level')}</span><span class="ctrl-desc">Rolle L/R / Stabilisieren</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('photo')} / ESC</span><span class="ctrl-desc">Fotomodus / Pause</span></div>
      `;
      this.elFooter.innerHTML =
        `<strong>[Maus]</strong> ${style === 'chase' ? 'Zielkreis' : 'Zielen'} &nbsp;<strong>[LMB/${kb('shoot')}]</strong> Kanone &nbsp;<strong>[RMB/${kb('missile')}]</strong> Sek. feuern &nbsp;<strong>[${kb('toggleLock')}]</strong> Sek. wechseln &nbsp;<strong>[${kb('flare')}]</strong> Flares &nbsp;<strong>[${kb('boost')}/${kb('brake')}]</strong> Schub/Bremse &nbsp;<strong>[${kb('photo')}]</strong> Foto &nbsp;<strong>[ESC]</strong> Pause`;
    } else if (mode === 'keyboard') {
      this.elControlsGrid.innerHTML = `
        <div class="ctrl-row"><span class="ctrl-key">${kb('up')}${kb('left')}${kb('down')}${kb('right')} / Pfeile</span><span class="ctrl-desc">${style === 'chase' ? 'Zielkreis (Verfolgend)' : `Fadenkreuz (${kb('up')} = Loop)`}</span></div>
        <div class="ctrl-row"><span class="ctrl-key">2x ${kb('left')} / 2x ${kb('right')}</span><span class="ctrl-desc">Ausweichrolle (untreffbar!)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">2x ${kb('down')} (+ halten)</span><span class="ctrl-desc">3D-Drift (Pitch/Yaw/Roll)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">2x ${kb('up')}</span><span class="ctrl-desc">Schnelle 180°-Wende</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('boost')} / ${kb('brake')}</span><span class="ctrl-desc">Nachbrenner / Luftbremse</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('shoot')}</span><span class="ctrl-desc">Bordkanone (Kugeln)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('toggleLock')} / ${kb('missile')} / ${kb('flare')}</span><span class="ctrl-desc">Sek. wechseln / Feuern / Flares</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${kb('rollL')} / ${kb('rollR')} / ${kb('level')} / ${kb('photo')}</span><span class="ctrl-desc">Rolle / Stabil. / Foto</span></div>
      `;
      this.elFooter.innerHTML =
        `<strong>[${kb('up')}${kb('left')}${kb('down')}${kb('right')}]</strong> Steuern (2x: Tricks) &nbsp;<strong>[${kb('boost')}/${kb('brake')}]</strong> Schub/Bremse &nbsp;<strong>[${kb('shoot')}]</strong> Kanone &nbsp;<strong>[${kb('toggleLock')}]</strong> Sek. wechseln &nbsp;<strong>[${kb('missile')}]</strong> Sek. feuern &nbsp;<strong>[${kb('flare')}]</strong> Flares &nbsp;<strong>[ESC]</strong> Pause`;
    } else if (mode === 'gamepad') {
      this.elControlsGrid.innerHTML = `
        <div class="ctrl-row"><span class="ctrl-key">L-Stick</span><span class="ctrl-desc">${style === 'chase' ? 'Zielkreis (Verfolgend)' : 'Steuern & Fadenkreuz'}</span></div>
        <div class="ctrl-row"><span class="ctrl-key">R-Stick</span><span class="ctrl-desc">Rollen / Foto-Kamera</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${gp('shoot')}</span><span class="ctrl-desc">Bordkanone (Kugeln)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${gp('missile')}</span><span class="ctrl-desc">Sekundärwaffe feuern</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${gp('boost')} / ${gp('brake')}</span><span class="ctrl-desc">Nachbrenner / Bremse</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${gp('toggleLock')} / ${gp('flare')}</span><span class="ctrl-desc">Sek. wechseln / Flares</span></div>
        <div class="ctrl-row"><span class="ctrl-key">${gp('cobra')} (halten)</span><span class="ctrl-desc">3D-Drift (Pitch/Yaw/Roll)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">D-PAD ← / → / ↑</span><span class="ctrl-desc">Rolle L/R / 180°</span></div>
      `;
      this.elFooter.innerHTML =
        `<strong>[L-Stick]</strong> ${style === 'chase' ? 'Zielkreis' : 'Steuern'} &nbsp;<strong>[${gp('shoot')}]</strong> Kanone &nbsp;<strong>[${gp('missile')}]</strong> Sek. feuern &nbsp;<strong>[${gp('boost')}/${gp('brake')}]</strong> Schub/Bremse &nbsp;<strong>[${gp('toggleLock')}]</strong> Sek. wechseln &nbsp;<strong>[${gp('flare')}]</strong> Flares &nbsp;<strong>[${gp('photo')}]</strong> Foto &nbsp;<strong>[START]</strong> Pause`;
    } else {
      this.elControlsGrid.innerHTML = `
        <div class="ctrl-row"><span class="ctrl-key">Stick links</span><span class="ctrl-desc">${style === 'chase' ? 'Zielkreis (Verfolgend)' : 'Steuern & Fadenkreuz'}</span></div>
        <div class="ctrl-row"><span class="ctrl-key">FEUER</span><span class="ctrl-desc">Bordkanone (halten)</span></div>
        <div class="ctrl-row"><span class="ctrl-key">SEK. / FEUER II</span><span class="ctrl-desc">Sek. wechseln / abfeuern</span></div>
        <div class="ctrl-row"><span class="ctrl-key">FLARE</span><span class="ctrl-desc">SAM-Täuschkörper</span></div>
        <div class="ctrl-row"><span class="ctrl-key">BOOST / BREMS</span><span class="ctrl-desc">Nachbrenner / Luftbremse</span></div>
        <div class="ctrl-row"><span class="ctrl-key">SETUP</span><span class="ctrl-desc">Größe & Position anpassen</span></div>
      `;
      this.elFooter.innerHTML = 'Touch-Modus aktiv — Position & Größe unter SETUP anpassbar.';
    }
  }

  showScreen(screen, sim) {
    this.startScreen.classList.toggle('hidden', screen !== 'start');
    this.gameOverScreen.classList.toggle('hidden', screen !== 'gameover');

    if (screen === 'start') {
      this.elStartHigh.textContent = `HIGHSCORE: ${String(sim.highScore).padStart(6, '0')}`;
      this.hud.classList.add('hidden');
      this.photoHud.classList.add('hidden');
      this.touchUi.classList.add('hidden');
    } else if (screen === 'gameover') {
      this.elGoScore.textContent = sim.score.toLocaleString('de-DE');
      this.elGoHigh.textContent = sim.highScore.toLocaleString('de-DE');
      this.elGoWave.textContent = sim.wave;
      this.elGoKills.textContent = sim.kills;
      this.hud.classList.add('hidden');
      this.photoHud.classList.add('hidden');
      this.touchUi.classList.add('hidden');
    } else {
      this.hud.classList.remove('hidden');
    }
  }

  update(sim, renderer) {
    const p = sim.plane;

    // Photo Mode UI toggle
    if (sim.photoMode) {
      this.hud.classList.add('hidden');
      this.touchUi.classList.add('hidden');
      this.photoHud.classList.remove('hidden');
      const yawDeg = ((Math.round((sim.photoYaw * 180) / Math.PI) % 360) + 360) % 360;
      const pitDeg = Math.round((sim.photoPitch * 180) / Math.PI);
      this.elPhotoInfo.textContent = `DISTANZ ${sim.photoDist.toFixed(1)}m · ${String(yawDeg).padStart(3, '0')}° / ${pitDeg >= 0 ? '+' : ''}${pitDeg}° · SCORE ${String(sim.score).padStart(6, '0')}`;
      this.elPhotoTop.classList.toggle('hidden', sim.photoHideHud);
      this.elPhotoActions.style.opacity = sim.photoHideHud ? '0.28' : '1';
      return;
    }

    this.photoHud.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.touchUi.classList.toggle('hidden', this.input.mode !== 'touch');

    // Primary HUD values
    this.elScore.textContent = String(sim.score).padStart(6, '0');
    this.elCombo.classList.toggle('hidden', sim.combo <= 1);
    this.elCombo.textContent = `x${sim.combo}`;
    this.elHigh.textContent = String(sim.highScore).padStart(6, '0');

    // 100-HP angled bar with numeric readout & status colors
    const maxHp = Math.max(1, p.maxHp || PLAYER.MAX_HP);
    const curHp = Math.max(0, Math.min(maxHp, p.hp));
    const hpRatio = curHp / maxHp;
    if (this.elHpFill) {
      this.elHpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
      this.elHpFill.className = 'hp-bar-fill ' + (hpRatio > 0.55 ? 'high' : hpRatio > 0.3 ? 'mid' : 'low');
    }
    if (this.elHpText) {
      this.elHpText.textContent = `${Math.ceil(curHp)}/${Math.round(maxHp)}`;
    }

    // Energy-Shield mini bar
    if (this.elShieldWrap) {
      const hasShield = (p.shieldMaxHp || 0) > 0;
      this.elShieldWrap.classList.toggle('hidden', !hasShield);
      if (hasShield && this.elShieldFill) {
        const sr = Math.max(0, Math.min(1, (p.shieldHp || 0) / p.shieldMaxHp));
        this.elShieldFill.style.width = `${(sr * 100).toFixed(0)}%`;
        this.elShieldFill.style.background = sr > 0.55 ? '#38bdf8' : sr > 0.28 ? '#f59e0b' : '#ef4444';
        this.elShieldWrap.title = `Schild: ${Math.ceil(p.shieldHp || 0)}/${Math.round(p.shieldMaxHp)}`;
      }
    }

    // Selected Secondary Weapon & ammo/cooldown readout
    const sec = p.selectedSecondary || 'none';
    const secMeta = SECONDARY_META[sec] || SECONDARY_META.none;
    this.elLock.textContent = p.lockEnabled && sec === 'homing' ? `${secMeta.label}+LOCK` : secMeta.label;
    this.elLock.className = `hud-value ${sec !== 'none' ? 'emerald' : ''}`;

    const showHomingPips = sec === 'homing' && (p.maxMissiles || 0) > 0;
    for (let i = 0; i < this.mslPips.length; i++) {
      this.mslPips[i].style.display = showHomingPips ? '' : 'none';
      this.mslPips[i].classList.toggle('ready', i < p.missiles);
    }
    if (sec === 'homing') {
      const reloadTime = sim.roguelite?.stats?.homingReload || PLAYER.MISSILE_RECHARGE_TIME;
      this.elMissileCd.textContent = p.missiles < (p.maxMissiles || 2)
        ? `${Math.max(1, Math.ceil(reloadTime - (p.missileRecharge || 0)))}s`
        : 'BEREIT';
    } else if (sec === 'ant') {
      this.elMissileCd.textContent = (p.antCd || 0) > 0 ? `${p.antCd.toFixed(1)}s` : 'BEREIT';
    } else if (sec === 'davy') {
      this.elMissileCd.textContent = (p.davyCd || 0) > 0 ? `${p.davyCd.toFixed(1)}s` : 'BEREIT';
    } else if (sec === 'bomber') {
      this.elMissileCd.textContent = (p.bombCd || 0) > 0 ? `${p.bombCd.toFixed(1)}s` : 'BEREIT';
    } else {
      this.elMissileCd.textContent = p.lockEnabled ? 'LOCK AN' : 'AUS';
    }

    if (p.flareCd <= 0) {
      this.elFlares.textContent = 'BEREIT';
      this.elFlares.className = 'hud-value emerald';
    } else {
      this.elFlares.textContent = `${p.flareCd.toFixed(1)}s`;
      this.elFlares.className = 'hud-value amber';
    }

    this.elAlt.textContent = `${Math.floor(p.pos[1])}m`;
    const kmh = Math.floor(p.speed * 10);
    this.elSpd.textContent = `${kmh}`;
    this.elSpd.className = `hud-value ${p.speed < 18 ? 'coral' : p.speed > 65 ? 'cyan' : p.speed < 32 ? 'amber' : ''}`;
    this.elWave.textContent = sim.wave;

    // XP progress bar (Singleplayer Roguelite only; hidden in VS)
    if (this.elXpWrap) {
      const showXp = !sim.isVS && Boolean(sim.roguelite);
      this.elXpWrap.classList.toggle('hidden', !showXp);
      if (showXp) {
        const rs = sim.roguelite;
        const req = rs.getNextThresholdXp();
        const pct = Math.max(0, Math.min(100, (rs.xp / Math.max(1, req)) * 100));
        this.elXpLvl.textContent = `LV ${rs.level}`;
        this.elXpFill.style.width = `${pct.toFixed(1)}%`;
        this.elXpText.textContent = `${Math.floor(rs.xp)} / ${req} XP`;
        if (this.elXpSaved) {
          this.elXpSaved.classList.toggle('hidden', rs.skippedLevels <= 0);
          if (rs.skippedLevels > 0) this.elXpSaved.textContent = `+${rs.skippedLevels} GESPART`;
        }
      }
    }

    // Green Time-Freeze screen effect (when Time-Booster is active or frozen in VS!)
    if (this.elTimeFreezeFx) {
      const frozenVis = (p.timeFreezeTimer || 0) > 0 || Boolean(sim.timeFrozenByOther);
      this.elTimeFreezeFx.classList.toggle('hidden', !frozenVis);
    }

    // Spectacular Warp-Booster vignette / distortion overlay during 0.5s charge & jump flash
    if (this.elWarpFx) {
      const hasWarp = Boolean(sim.roguelite?.loadout?.booster === 'warp_booster' || p.loadout?.booster === 'warp_booster');
      const charging = hasWarp && (p.warpChargeTimer || 0) > 0;
      const jumping = hasWarp && !charging && (p.boosterActiveFlash || 0) > 0;
      this.elWarpFx.classList.toggle('hidden', !(charging || jumping));
      this.elWarpFx.classList.toggle('charging', charging);
      this.elWarpFx.classList.toggle('jump', jumping);
      if (charging) {
        const prog = 1.0 - Math.max(0, Math.min(1, p.warpChargeTimer / (p.warpChargeMax || 0.5)));
        this.elWarpFx.style.setProperty('--warp-p', prog.toFixed(3));
      } else if (jumping) {
        const j = Math.max(0, Math.min(1, (p.boosterActiveFlash || 0) / 0.85));
        this.elWarpFx.style.setProperty('--warp-p', j.toFixed(3));
      }
    }

    // Status tags
    const tags = [];
    if (p.up[1] < -0.2) tags.push('<span class="status-tag amber">[RÜCKENFLUG]</span>');
    if (p.dodgeInvuln > 0) tags.push('<span class="status-tag cyan">[UNTREFFBAR]</span>');
    if ((p.timeFreezeTimer || 0) > 0) tags.push(`<span class="status-tag emerald">[ZEITSTOPP ${p.timeFreezeTimer.toFixed(1)}s]</span>`);
    if (sim.timeFrozenByOther) tags.push('<span class="status-tag coral">[EINGEFROREN!]</span>');
    if ((p.heavyCharges || 0) > 0) tags.push(`<span class="status-tag amber">[HEAVY ${p.heavyCharges}×]</span>`);
    if (p.pos[1] > 320) tags.push('<span class="status-tag cyan">[STRATOSPHÄRE]</span>');
    if (p.speed < 18.0) tags.push('<span class="status-tag coral">[STALL!]</span>');
    else if (p.speed > 65.0) tags.push('<span class="status-tag cyan">[BOOST]</span>');
    else if (p.speed < 32.0) tags.push('<span class="status-tag amber">[LANGSAM]</span>');
    this.elTags.innerHTML = tags.join('');

    // Boss HP bar
    if (sim.boss && sim.boss.alive) {
      this.elBossWrap.classList.remove('hidden');
      this.elBossName.textContent = sim.boss.name;
      this.elBossHpText.textContent = `${Math.ceil(Math.max(0, sim.boss.hp))}/${sim.boss.maxHp}`;
      this.elBossFill.style.width = `${Math.max(0, (sim.boss.hp / sim.boss.maxHp) * 100)}%`;
    } else {
      this.elBossWrap.classList.add('hidden');
    }

    // Incoming SAM warning (in VS, only warn if aimed at the local player!)
    const activeSams = sim.enemySams.filter((s) => (
      s.alive !== false && !s.distracted && (!sim.isVS || !s.targetId || s.targetId === sim.myPlayerId)
    ));
    if (activeSams.length > 0) {
      const minD = Math.min(...activeSams.map((s) => vLen(vSub(s.pos, p.pos))));
      const blink = Math.floor(sim.timeElapsed * 8) % 2 === 0;
      this.elSamAlert.classList.remove('hidden');
      this.elSamAlert.classList.toggle('alt', !blink);
      const flareHint = this.input.mode === 'gamepad'
        ? `[${formatGamepadButton(this.input.settings.gamepadBindings.flare)}]`
        : this.input.mode === 'touch'
          ? ''
          : `[${formatKeyCode(this.input.settings.keyBindings.flare)}]`;
      this.elSamAlert.textContent = `!!! RAKETEN-ANFLUG (${Math.round(minD)}m) — ${flareHint ? flareHint + ' ' : ''}FLARES !!!`;
    } else {
      this.elSamAlert.classList.add('hidden');
    }

    // Cobra Stall warning
    this.elStallAlert.classList.toggle('hidden', !(p.trick === 'cobra' && p.speed < 18.0));

    // Flash message
    if (sim.flashTimer > 0 && sim.flashMsg) {
      this.elFlashMsg.classList.remove('hidden');
      this.elFlashMsg.textContent = sim.flashMsg;
    } else {
      this.elFlashMsg.classList.add('hidden');
    }

    // War Thunder Arcade Chase Target Circle + REAL Aircraft Nose Crosshair (GPU translate3d, zero reflow lag!)
    if (p.trick === null) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isChase = (p.controlStyle || this.input.settings.flightControlStyle) === 'chase';
      this.elReticle.classList.remove('hidden');

      if (isChase) {
        // Real green aircraft nose indicator projected from SAME-FRAME smoothed 3D forward vector!
        const nosePt = [p.pos[0] + p.fwd[0] * 160, p.pos[1] + p.fwd[1] * 160, p.pos[2] + p.fwd[2] * 160];
        const projNose = renderer.projectSimPoint(nosePt);
        const sx = projNose ? projNose.x : vw * 0.5;
        const sy = projNose ? projNose.y : vh * 0.5;
        this.elReticle.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      } else {
        // In classic mode, read instant local input during VS so reticle has 0ms network round-trip lag!
        let rxNorm = p.retX;
        let ryNorm = p.retY;
        if (sim.isVS && this.input.getLocalAim) {
          const localAim = this.input.getLocalAim();
          if (localAim.active) {
            rxNorm = localAim.aimX;
            ryNorm = localAim.aimY;
          }
        }
        const sx = vw * 0.5 + rxNorm * (vw * PLAYER.RETICLE_SPAN_X);
        const sy = vh * 0.5 - ryNorm * (vh * PLAYER.RETICLE_SPAN_Y);
        this.elReticle.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
      this.elReticle.classList.toggle('lock-on', p.lockEnabled && !p.lockedTargetId);
      this.elReticle.classList.toggle('locked', Boolean(p.lockEnabled && p.lockedTargetId));

      if (this.elChaseCursor) {
        this.elChaseCursor.classList.toggle('hidden', !isChase);
        if (isChase) {
          let cx = vw * 0.5 + (p.chaseX ?? p.retX) * (vw * PLAYER.RETICLE_SPAN_X);
          let cy = vh * 0.5 - (p.chaseY ?? p.retY) * (vh * PLAYER.RETICLE_SPAN_Y);
          if (p.chaseDir) {
            const tgtPt = [
              p.pos[0] + p.chaseDir[0] * 160,
              p.pos[1] + p.chaseDir[1] * 160,
              p.pos[2] + p.chaseDir[2] * 160,
            ];
            const projTgt = renderer.projectSimPoint(tgtPt);
            if (projTgt) {
              cx = Math.max(40, Math.min(vw - 40, projTgt.x));
              cy = Math.max(48, Math.min(vh - 48, projTgt.y));
            } else {
              // Behind camera: pin red circle cleanly to viewport edge toward target
              const cr = sim.camRight || p.right;
              const cu = sim.camUp || p.up;
              const rx = p.chaseDir[0] * cr[0] + p.chaseDir[1] * cr[1] + p.chaseDir[2] * cr[2];
              const ry = p.chaseDir[0] * cu[0] + p.chaseDir[1] * cu[1] + p.chaseDir[2] * cu[2];
              const len = Math.hypot(rx, ry) || 1;
              cx = Math.max(40, Math.min(vw - 40, vw * 0.5 + (rx / len) * vw * 0.44));
              cy = Math.max(48, Math.min(vh - 48, vh * 0.5 - (ry / len) * vh * 0.42));
            }
          }
          this.elChaseCursor.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          this.elChaseCursor.classList.toggle('locked', Boolean(p.lockEnabled && p.lockedTargetId));
        }
      }
    } else {
      this.elReticle.classList.add('hidden');
      this.elChaseCursor?.classList.add('hidden');
    }

    // 3D-to-2D Lock Marker (GPU translate3d)
    const tgt = p.lockEnabled ? sim.getTargetById(p.lockedTargetId) : null;
    if (tgt) {
      const proj = renderer.projectSimPoint(tgt.pos);
      if (proj && proj.inView) {
        this.elLockMarker.classList.remove('hidden');
        this.elLockMarker.style.transform = `translate3d(${proj.x.toFixed(1)}px, ${proj.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        const acquired = p.lockTimer >= PLAYER.LOCK_TIME;
        const dist = Math.round(vLen(vSub(tgt.pos, p.pos)));
        this.elLockFrame.classList.toggle('acquired', acquired);
        this.elLockTag.classList.toggle('hidden', !acquired);
        this.elLockDist.textContent = `${dist}m`;
      } else {
        this.elLockMarker.classList.add('hidden');
      }
    } else {
      this.elLockMarker.classList.add('hidden');
    }

    // Throttle compass & radar DOM/Canvas redraws in Performance Mode (massive iPad Safari win!)
    const nowMs = performance.now();
    const perfOn = Boolean(this.input.settings.performanceMode);
    if (perfOn && nowMs - (this._lastNavUpdateMs || 0) < 75) {
      return;
    }
    this._lastNavUpdateMs = nowMs;

    // Live scrolling Compass
    const hdg = ((Math.round((Math.atan2(p.fwd[0], p.fwd[2]) * 180) / Math.PI) % 360) + 360) % 360;
    const card = CARDINALS[Math.floor(((hdg + 22.5) % 360) / 45)];
    let tape = '';
    for (let i = -6; i <= 6; i++) {
      const a = (hdg + i * 10 + 360) % 360;
      if (a < 5 || a >= 355) tape += 'N';
      else if (a >= 85 && a <= 95) tape += 'O';
      else if (a >= 175 && a <= 185) tape += 'S';
      else if (a >= 265 && a <= 275) tape += 'W';
      else if (a % 30 < 10) tape += '·';
      else tape += ' ';
    }
    this.elCompassTape.textContent = tape;
    this.elCompassHdg.textContent = `${String(hdg).padStart(3, '0')}° ${card}`;

    // Live bearing markers on compass (VS players + Singleplayer boss)
    if (this.elCompassMarkers) {
      let html = '';
      const addMarker = (worldPos, color, glyph = '▼', title = '') => {
        const dx = worldPos[0] - p.pos[0];
        const dz = worldPos[2] - p.pos[2];
        const targetDeg = ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;
        let delta = targetDeg - hdg;
        while (delta > 180) delta -= 360;
        while (delta < -180) delta += 360;
        if (Math.abs(delta) <= 65) {
          const pct = 50 + (delta / 65) * 46;
          html += `<span class="cm-dot" style="left:${pct.toFixed(1)}%;color:${color}" title="${title}">${glyph}</span>`;
        } else if (delta < -65) {
          html += `<span class="cm-dot" style="left:4%;color:${color}" title="${title}">◄</span>`;
        } else {
          html += `<span class="cm-dot" style="left:96%;color:${color}" title="${title}">►</span>`;
        }
      };
      for (const rp of (sim.remotePlayers || [])) {
        addMarker(rp.pos, rp.ally ? '#38bdf8' : '#ff4d4f', rp.ally ? '●' : '◆', rp.name || '');
      }
      if (sim.boss && sim.boss.alive) {
        addMarker(sim.boss.pos, '#fde047', '◆', 'BOSS');
      }
      this.elCompassMarkers.innerHTML = html;
    }

    // 360° Radar Canvas
    this.drawRadar(sim);
  }

  drawRadar(sim) {
    const ctx = this.radarCtx;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const maxR = cx - 4;
    const range = sim.roguelite?.stats?.radarRange || sim.radarRange || 220.0;
    const p = sim.plane;

    ctx.clearRect(0, 0, w, h);

    // Phosphor emerald circular rings, degree ticks & crosshairs
    ctx.strokeStyle = 'rgba(46, 229, 157, 0.42)';
    ctx.lineWidth = 1.2;
    for (const f of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * f, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, 4);
    ctx.lineTo(cx, h - 4);
    ctx.moveTo(4, cy);
    ctx.lineTo(w - 4, cy);
    ctx.stroke();

    // Rim tick marks every 30°
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg * Math.PI) / 180;
      const rIn = deg % 90 === 0 ? maxR - 9 : maxR - 5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.strokeStyle = deg % 90 === 0 ? 'rgba(94, 245, 179, 0.92)' : 'rgba(46, 229, 157, 0.55)';
      ctx.stroke();
    }

    // Sweeping radar cone + bright leading phosphor beam
    const sweep = (sim.timeElapsed * 2.1) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR, sweep - 0.62, sweep);
    ctx.closePath();
    ctx.fillStyle = 'rgba(46, 229, 157, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweep) * maxR, cy + Math.sin(sweep) * maxR);
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.95)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const plot = (worldPos, color, size, shape = 'dot') => {
      const rel = vSub(worldPos, p.pos);
      let lx = (vDot(rel, p.right) / range) * maxR;
      let lz = (vDot(rel, p.fwd) / range) * maxR;
      const d = Math.hypot(lx, lz);
      if (d > maxR - 4) {
        lx = (lx / d) * (maxR - 4);
        lz = (lz / d) * (maxR - 4);
      }
      const rx = cx + lx;
      const ry = cy - lz;
      ctx.fillStyle = color;
      if (shape === 'tri') {
        ctx.beginPath();
        ctx.moveTo(rx, ry - size);
        ctx.lineTo(rx - size, ry + size);
        ctx.lineTo(rx + size, ry + size);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(rx, ry - size);
        ctx.lineTo(rx + size, ry);
        ctx.lineTo(rx, ry + size);
        ctx.lineTo(rx - size, ry);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(rx, ry, size, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    for (const e of sim.enemies) {
      if (e.kind === 'sam') plot(e.pos, '#fb923c', 4, 'tri');
      else if (e.kind === 'boat' || e.kind === 'bunker') plot(e.pos, '#fbbf24', 3.5, 'dot');
      else plot(e.pos, e.kind === 'ace' ? '#f472b6' : '#ff5c5c', 3.2, 'dot');
    }

    // Remote VS players (bright diamonds for enemies, cyan dots for allies!)
    for (const rp of (sim.remotePlayers || [])) {
      plot(rp.pos, rp.ally ? '#38bdf8' : '#ff3b3b', rp.ally ? 4.4 : 5.4, rp.ally ? 'dot' : 'diamond');
    }

    if (sim.boss && sim.boss.alive) {
      plot(sim.boss.pos, '#fde047', 6.0, 'diamond');
    }

    // Player chevron in center
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.closePath();
    ctx.fill();
  }
}
