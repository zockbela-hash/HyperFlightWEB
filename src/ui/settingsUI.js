// Angular Cockpit Control Settings Modal & Live Touch Layout Drag/Scale Editor.

import {
  ACTION_META,
  createDefaultSettings,
  DEFAULT_TOUCH_LAYOUT,
  formatGamepadButton,
  formatKeyCode,
} from '../input/settings.js';

export class ControlSettingsUI {
  constructor(inputMgr, { onOpenChange, onSettingsApplied }) {
    this.input = inputMgr;
    this.onOpenChange = onOpenChange;
    this.onSettingsApplied = onSettingsApplied;

    this.$ = (id) => document.getElementById(id);
    this.modal = this.$('settings-modal');
    this.layoutBar = this.$('layout-edit-bar');
    this.touchUi = this.$('touch-ui');

    this.activeTab = 'kb'; // 'kb' | 'gp' | 'touch'
    this.isOpen = false;
    this.editingLayout = false;
    this.capturingAction = null;

    this.panels = {
      stick:   this.$('touch-stick-housing'),
      tricks:  this.$('touch-tricks-panel'),
      weapons: this.$('touch-weapons-panel'),
    };

    this.elKbBinds = this.$('settings-kb-binds');
    this.elGpBinds = this.$('settings-gp-binds');
    this.elGpStatus = this.$('settings-gp-status');

    this.bindUI();
    this.applyTouchLayout();
    this.renderBindings();
    this.syncSlidersFromSettings();

    this.input.onGamepadStatus = () => this.updateGamepadStatus();
    this.updateGamepadStatus();
  }

  bindUI() {
    this.$('btn-settings-close').addEventListener('click', () => this.close());
    this.$('btn-settings-reset').addEventListener('click', () => {
      const def = createDefaultSettings();
      this.input.applySettings(def);
      this.syncSlidersFromSettings();
      this.renderBindings();
      this.applyTouchLayout();
      if (this.onSettingsApplied) this.onSettingsApplied();
    });

    // Global preferences bar (visible across all tabs!)
    const volEl = this.$('st-master-vol');
    const volOut = this.$('st-master-vol-val');
    if (volEl && volOut) {
      volEl.addEventListener('input', () => {
        const v = Number(volEl.value);
        this.input.settings.masterVolume = v;
        volOut.textContent = `${Math.round(v * 100)}%`;
        this.input.applySettings(this.input.settings);
        if (this.onSettingsApplied) this.onSettingsApplied();
      });
    }
    const muteEl = this.$('st-muted');
    if (muteEl) {
      muteEl.addEventListener('change', () => {
        this.input.settings.muted = muteEl.checked;
        this.input.applySettings(this.input.settings);
        if (this.onSettingsApplied) this.onSettingsApplied();
      });
    }
    const styleEl = this.$('st-flight-style');
    if (styleEl) {
      styleEl.addEventListener('change', () => {
        this.input.settings.flightControlStyle = styleEl.value === 'chase' ? 'chase' : 'classic';
        this.input.applySettings(this.input.settings);
        if (this.onSettingsApplied) this.onSettingsApplied();
      });
    }
    const introEl = this.$('st-carrier-intro');
    if (introEl) {
      introEl.addEventListener('change', () => {
        this.input.settings.playCarrierIntro = introEl.checked;
        this.input.applySettings(this.input.settings);
      });
    }
    const perfEl = this.$('st-perf-mode');
    if (perfEl) {
      perfEl.addEventListener('change', () => {
        this.input.settings.performanceMode = perfEl.checked;
        this.input.applySettings(this.input.settings);
        if (this.onSettingsApplied) this.onSettingsApplied();
      });
    }

    // Tab switches
    document.querySelectorAll('.st-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cancelCapture();
        this.activeTab = btn.dataset.tab;
        this.syncTabs();
      });
    });

    // Sliders & checkboxes
    const bindRange = (id, valId, key, fmt = (v) => `${v.toFixed(2)}×`) => {
      const el = this.$(id);
      const out = this.$(valId);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        this.input.settings[key] = v;
        out.textContent = fmt(v);
        this.input.applySettings(this.input.settings);
      });
    };
    bindRange('st-mouse-sens', 'st-mouse-sens-val', 'mouseSensitivity');
    bindRange('st-kb-sens', 'st-kb-sens-val', 'keyboardSensitivity');
    bindRange('st-gp-sens', 'st-gp-sens-val', 'gamepadSensitivity');
    bindRange('st-gp-dz', 'st-gp-dz-val', 'gamepadDeadzone', (v) => `${Math.round(v * 100)}%`);
    bindRange('st-touch-sens', 'st-touch-sens-val', 'touchSensitivity');

    const bindCheck = (id, key) => {
      const el = this.$(id);
      el.addEventListener('change', () => {
        this.input.settings[key] = el.checked;
        this.input.applySettings(this.input.settings);
      });
    };
    bindCheck('st-mouse-inv', 'mouseInvertY');
    bindCheck('st-kb-inv', 'keyboardInvertY');
    bindCheck('st-gp-inv', 'gamepadInvertY');
    bindCheck('st-touch-inv', 'touchInvertY');

    // Touch panel scale sliders
    const bindPanelScale = (id, valId, panelKey) => {
      const el = this.$(id);
      const out = this.$(valId);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        this.input.settings.touchLayout[panelKey].scale = v;
        out.textContent = `${Math.round(v * 100)}%`;
        this.input.applySettings(this.input.settings);
        this.applyTouchLayout();
      });
    };
    bindPanelScale('st-scale-stick', 'st-scale-stick-val', 'stick');
    bindPanelScale('st-scale-tricks', 'st-scale-tricks-val', 'tricks');
    bindPanelScale('st-scale-weapons', 'st-scale-weapons-val', 'weapons');

    // Live Touch Layout Editor triggers
    this.$('btn-edit-touch-layout').addEventListener('click', () => this.enterLayoutEdit());
    this.$('btn-layout-done').addEventListener('click', () => this.exitLayoutEdit());
    this.$('btn-layout-reset').addEventListener('click', () => {
      this.input.settings.touchLayout = {
        stick:   { ...DEFAULT_TOUCH_LAYOUT.stick },
        tricks:  { ...DEFAULT_TOUCH_LAYOUT.tricks },
        weapons: { ...DEFAULT_TOUCH_LAYOUT.weapons },
      };
      this.input.applySettings(this.input.settings);
      this.syncSlidersFromSettings();
      this.applyTouchLayout();
    });

    // Enable drag & quick +/- resizing on each Touch cockpit panel during layout edit mode
    this.setupPanelDrag('stick');
    this.setupPanelDrag('tricks');
    this.setupPanelDrag('weapons');
  }

  setupPanelDrag(panelKey) {
    const el = this.panels[panelKey];
    if (!el) return;

    // Quick resize buttons inside edit badge
    const minus = el.querySelector('.edit-scale-minus');
    const plus = el.querySelector('.edit-scale-plus');
    const bump = (delta) => {
      const cfg = this.input.settings.touchLayout[panelKey];
      cfg.scale = Math.max(0.6, Math.min(1.5, Math.round((cfg.scale + delta) * 20) / 20));
      this.input.applySettings(this.input.settings);
      this.syncSlidersFromSettings();
      this.applyTouchLayout();
    };
    if (minus) {
      minus.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        bump(-0.1);
      });
    }
    if (plus) {
      plus.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        bump(0.1);
      });
    }

    let dragging = false;
    let ptrId = null;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    el.addEventListener('pointerdown', (e) => {
      if (!this.editingLayout) return;
      if (e.target.closest('.edit-scale-minus') || e.target.closest('.edit-scale-plus')) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      ptrId = e.pointerId;
      el.setPointerCapture(e.pointerId);
      const cfg = this.input.settings.touchLayout[panelKey];
      startX = e.clientX;
      startY = e.clientY;
      origX = cfg.x;
      origY = cfg.y;
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== ptrId || !this.editingLayout) return;
      e.preventDefault();
      const cfg = this.input.settings.touchLayout[panelKey];
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      // x measured from right for 'br', from left for 'bl'; y measured from bottom
      const newX = cfg.anchor === 'br' ? origX - dx : origX + dx;
      const newY = origY - dy;
      const maxX = Math.max(20, window.innerWidth - 90);
      const maxY = Math.max(20, window.innerHeight - 90);
      cfg.x = Math.max(4, Math.min(maxX, Math.round(newX)));
      cfg.y = Math.max(4, Math.min(maxY, Math.round(newY)));
      this.applyTouchLayout();
    });

    const end = (e) => {
      if (!dragging || e.pointerId !== ptrId) return;
      dragging = false;
      ptrId = null;
      this.input.applySettings(this.input.settings);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  applyTouchLayout() {
    const layout = this.input.settings.touchLayout;
    for (const key of ['stick', 'tricks', 'weapons']) {
      const el = this.panels[key];
      const cfg = layout[key];
      if (!el || !cfg) continue;

      if (cfg.anchor === 'br') {
        el.style.left = 'auto';
        el.style.right = `${cfg.x}px`;
        el.style.transformOrigin = 'bottom right';
      } else {
        el.style.right = 'auto';
        el.style.left = `${cfg.x}px`;
        el.style.transformOrigin = 'bottom left';
      }
      el.style.bottom = `${cfg.y}px`;
      el.style.transform = `scale(${cfg.scale})`;
    }
  }

  syncSlidersFromSettings() {
    const s = this.input.settings;
    const mv = this.$('st-master-vol');
    if (mv) {
      mv.value = s.masterVolume ?? 0.7;
      this.$('st-master-vol-val').textContent = `${Math.round((s.masterVolume ?? 0.7) * 100)}%`;
    }
    if (this.$('st-muted')) this.$('st-muted').checked = Boolean(s.muted);
    if (this.$('st-flight-style')) this.$('st-flight-style').value = s.flightControlStyle === 'chase' ? 'chase' : 'classic';
    if (this.$('st-carrier-intro')) this.$('st-carrier-intro').checked = s.playCarrierIntro !== false;
    if (this.$('st-perf-mode')) this.$('st-perf-mode').checked = Boolean(s.performanceMode);

    this.$('st-mouse-sens').value = s.mouseSensitivity;
    this.$('st-mouse-sens-val').textContent = `${s.mouseSensitivity.toFixed(2)}×`;
    this.$('st-kb-sens').value = s.keyboardSensitivity;
    this.$('st-kb-sens-val').textContent = `${s.keyboardSensitivity.toFixed(2)}×`;
    this.$('st-gp-sens').value = s.gamepadSensitivity;
    this.$('st-gp-sens-val').textContent = `${s.gamepadSensitivity.toFixed(2)}×`;
    this.$('st-gp-dz').value = s.gamepadDeadzone;
    this.$('st-gp-dz-val').textContent = `${Math.round(s.gamepadDeadzone * 100)}%`;
    this.$('st-touch-sens').value = s.touchSensitivity;
    this.$('st-touch-sens-val').textContent = `${s.touchSensitivity.toFixed(2)}×`;

    this.$('st-mouse-inv').checked = Boolean(s.mouseInvertY);
    this.$('st-kb-inv').checked = Boolean(s.keyboardInvertY);
    this.$('st-gp-inv').checked = Boolean(s.gamepadInvertY);
    this.$('st-touch-inv').checked = Boolean(s.touchInvertY);

    for (const k of ['stick', 'tricks', 'weapons']) {
      const sc = s.touchLayout[k].scale;
      this.$(`st-scale-${k}`).value = sc;
      this.$(`st-scale-${k}-val`).textContent = `${Math.round(sc * 100)}%`;
    }
  }

  syncTabs() {
    document.querySelectorAll('.st-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === this.activeTab);
    });
    document.querySelectorAll('.st-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.dataset.pane !== this.activeTab);
    });
  }

  updateGamepadStatus() {
    const conn = this.input.gamepadConnected;
    const name = this.input.connectedGamepadName || '';
    if (conn) {
      const short = name.length > 34 ? `${name.slice(0, 34)}…` : name;
      this.elGpStatus.innerHTML = `<span class="switch-led on"></span><span>VERBUNDEN: ${short}</span>`;
      this.elGpStatus.className = 'gp-status-strip connected';
    } else {
      this.elGpStatus.innerHTML = `<span class="switch-led red"></span><span>KEIN CONTROLLER ERKANNT — BELIEBIGE TASTE AM GAMEPAD DRÜCKEN</span>`;
      this.elGpStatus.className = 'gp-status-strip';
    }
  }

  renderBindings() {
    // Keyboard bindings
    this.elKbBinds.innerHTML = '';
    for (const meta of ACTION_META) {
      if (!meta.kb) continue;
      const row = document.createElement('div');
      row.className = 'bind-row';
      const lbl = document.createElement('span');
      lbl.className = 'bind-label';
      lbl.textContent = meta.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bind-btn';
      btn.textContent = formatKeyCode(this.input.settings.keyBindings[meta.id]);
      if (this.capturingAction === `kb:${meta.id}`) {
        btn.classList.add('capturing');
        btn.textContent = 'TASTE DRÜCKEN…';
      }
      btn.addEventListener('click', () => this.startCaptureKey(meta.id, btn));
      row.append(lbl, btn);
      this.elKbBinds.appendChild(row);
    }

    // Gamepad bindings
    this.elGpBinds.innerHTML = '';
    for (const meta of ACTION_META) {
      if (!meta.gp) continue;
      const row = document.createElement('div');
      row.className = 'bind-row';
      const lbl = document.createElement('span');
      lbl.className = 'bind-label';
      lbl.textContent = meta.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bind-btn';
      btn.textContent = formatGamepadButton(this.input.settings.gamepadBindings[meta.id]);
      if (this.capturingAction === `gp:${meta.id}`) {
        btn.classList.add('capturing');
        btn.textContent = 'KNOPF DRÜCKEN…';
      }
      btn.addEventListener('click', () => this.startCaptureGamepad(meta.id));
      row.append(lbl, btn);
      this.elGpBinds.appendChild(row);
    }
  }

  startCaptureKey(actionId) {
    this.cancelCapture();
    this.capturingAction = `kb:${actionId}`;
    this.renderBindings();
    this.input.onCaptureKey = (code) => {
      this.capturingAction = null;
      if (code) {
        this.input.settings.keyBindings[actionId] = code;
        this.input.applySettings(this.input.settings);
      }
      this.renderBindings();
    };
  }

  startCaptureGamepad(actionId) {
    this.cancelCapture();
    this.capturingAction = `gp:${actionId}`;
    this.renderBindings();
    this.input.onCaptureGamepad = (btnIdx) => {
      this.capturingAction = null;
      this.input.settings.gamepadBindings[actionId] = btnIdx;
      this.input.applySettings(this.input.settings);
      this.renderBindings();
    };
  }

  cancelCapture() {
    this.capturingAction = null;
    this.input.onCaptureKey = null;
    this.input.onCaptureGamepad = null;
  }

  open(defaultTab = null) {
    if (defaultTab) this.activeTab = defaultTab;
    this.isOpen = true;
    this.input.settingsOpen = true;
    this.input.clearButtons();
    this.modal.classList.remove('hidden');
    this.syncTabs();
    this.syncSlidersFromSettings();
    this.renderBindings();
    this.updateGamepadStatus();
    if (this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    this.cancelCapture();
    this.isOpen = false;
    this.input.settingsOpen = false;
    this.modal.classList.add('hidden');
    if (this.onSettingsApplied) this.onSettingsApplied();
    if (this.onOpenChange) this.onOpenChange(false);
  }

  enterLayoutEdit() {
    this.cancelCapture();
    this.editingLayout = true;
    const startEl = this.$('start-screen');
    const pauseEl = this.$('pause-screen');
    this._startWasVisible = startEl && !startEl.classList.contains('hidden');
    this._pauseWasVisible = pauseEl && !pauseEl.classList.contains('hidden');
    if (this._startWasVisible) startEl.classList.add('hidden');
    if (this._pauseWasVisible) pauseEl.classList.add('hidden');
    this.modal.classList.add('hidden');
    this.layoutBar.classList.remove('hidden');
    this.touchUi.classList.remove('hidden');
    this.touchUi.classList.add('layout-editing');
    this.applyTouchLayout();
  }

  exitLayoutEdit() {
    this.editingLayout = false;
    this.layoutBar.classList.add('hidden');
    this.touchUi.classList.remove('layout-editing');
    if (this.input.mode !== 'touch' || this._startWasVisible || this._pauseWasVisible) {
      this.touchUi.classList.add('hidden');
    }
    if (this._startWasVisible) {
      this.$('start-screen')?.classList.remove('hidden');
      this._startWasVisible = false;
    }
    if (this._pauseWasVisible) {
      this.$('pause-screen')?.classList.remove('hidden');
      this._pauseWasVisible = false;
    }
    this.modal.classList.remove('hidden');
    this.syncSlidersFromSettings();
    if (this.onSettingsApplied) this.onSettingsApplied();
  }

  /** Called every frame from main loop to catch gamepad connect & rebinding presses. */
  tick() {
    this.input.pollGamepadStatus();
    if (this.isOpen && this.capturingAction?.startsWith('gp:')) {
      this.input.pollGamepadCapture();
    }
  }
}
