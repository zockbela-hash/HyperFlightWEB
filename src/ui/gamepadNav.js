// Full Gamepad / Steam Deck Spatial Menu Navigation.
// Lets players navigate EVERY screen, tab, slider, select, checkbox, and button with:
//   D-Pad / Left Stick  -> Move focus spatially (or step slider/select values on L/R)
//   A (btn 0)           -> Confirm / Click / Toggle
//   B (btn 1)           -> Back / Close active modal
//   L1 / R1 (btn 4 / 5) -> Switch tabs in Settings modal

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
].join(', ');

function isActuallyVisible(el) {
  if (!el) return false;
  if (el.closest('.hidden')) return false;
  const st = window.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

function stepDecimals(stepVal) {
  const s = String(stepVal || '0.05');
  const idx = s.indexOf('.');
  return idx === -1 ? 0 : s.length - idx - 1;
}

export class GamepadMenuNavigator {
  constructor(inputMgr, { onBack, sound = null }) {
    this.input = inputMgr;
    this.onBack = onBack;
    this.sound = sound;
    this.focusedEl = null;
    this.prevBtns = [];
    this.repeatTimer = 0;
    this.lastDir = null;
    this.active = false;
    this.lastContainerId = null;

    // Clear controller focus ring automatically when user touches mouse/touch
    window.addEventListener('pointerdown', () => {
      this.clearFocus();
    }, { passive: true });
  }

  /** Returns the topmost open modal container, or null if flying / no menu visible. */
  getActiveContainer() {
    const order = [
      'levelup-modal',
      'workshop-modal',
      'settings-modal',
      'pause-screen',
      'vs-end-screen',
      'vs-modal',
      'game-over-screen',
      'start-screen',
      'layout-edit-bar',
      'carrier-intro-hud',
      'photo-hud',
    ];
    for (const id of order) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) return el;
    }
    return null;
  }

  getFocusables(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isActuallyVisible);
  }

  clearFocus() {
    if (this.focusedEl) {
      this.focusedEl.classList.remove('gp-focus');
      this.focusedEl = null;
    }
  }

  setFocus(el) {
    if (this.focusedEl === el) return;
    if (this.focusedEl) this.focusedEl.classList.remove('gp-focus');
    this.focusedEl = el;
    if (el) {
      el.classList.add('gp-focus');
      if (typeof el.focus === 'function') el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  ensureFocus(container) {
    const list = this.getFocusables(container);
    if (list.length === 0) {
      this.clearFocus();
      return null;
    }
    if (!this.focusedEl || !list.includes(this.focusedEl)) {
      // Prefer primary / launch CTA if present
      const preferred = list.find(
        (e) => e.id === 'btn-launch'
          || e.id === 'btn-restart'
          || e.id === 'vs-btn-start-match'
          || e.id === 'btn-layout-done'
          || e.id === 'vs-btn-rematch'
          || e.classList.contains('primary'),
      );
      this.setFocus(preferred || list[0]);
    }
    return this.focusedEl;
  }

  syncInputButtons(btns) {
    // Prevent held A/B/START from bleeding into flight on the very first frame after closing a menu
    this.input.prevGpButtons = btns.slice();
  }

  moveFocus(container, dir) {
    const list = this.getFocusables(container);
    if (list.length === 0) return;
    const cur = this.ensureFocus(container);
    if (!cur) return;

    // Allow Left/Right on range sliders or selects directly!
    if (dir === 'left' || dir === 'right') {
      const delta = dir === 'right' ? 1 : -1;
      if (cur.tagName === 'INPUT' && cur.type === 'range') {
        const step = Number(cur.step) || 0.05;
        const min = Number(cur.min) || 0;
        const max = Number(cur.max) || 1;
        const raw = Math.max(min, Math.min(max, Number(cur.value) + step * delta));
        const next = Number(raw.toFixed(stepDecimals(cur.step)));
        cur.value = String(next);
        cur.dispatchEvent(new Event('input', { bubbles: true }));
        cur.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      if (cur.tagName === 'SELECT') {
        const idx = (cur.selectedIndex + delta + cur.options.length) % cur.options.length;
        cur.selectedIndex = idx;
        cur.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
    }

    const cr = cur.getBoundingClientRect();
    const cx = cr.left + cr.width / 2;
    const cy = cr.top + cr.height / 2;

    let best = null;
    let bestScore = Infinity;

    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height / 2;
      const dx = ex - cx;
      const dy = ey - cy;

      let primary = 0;
      let ortho = 0;
      if (dir === 'right') {
        if (dx <= 6) continue;
        primary = dx;
        ortho = Math.abs(dy);
      } else if (dir === 'left') {
        if (dx >= -6) continue;
        primary = -dx;
        ortho = Math.abs(dy);
      } else if (dir === 'down') {
        if (dy <= 6) continue;
        primary = dy;
        ortho = Math.abs(dx);
      } else if (dir === 'up') {
        if (dy >= -6) continue;
        primary = -dy;
        ortho = Math.abs(dx);
      }

      // Strongly prefer aligned elements over diagonal jumps
      const score = primary + ortho * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) {
      this.setFocus(best);
      this.sound?.uiNav?.();
    }
  }

  switchTab(container, delta) {
    if (container.id !== 'settings-modal') return false;
    const tabs = Array.from(container.querySelectorAll('.st-tab'));
    if (tabs.length < 2) return false;
    const activeIdx = tabs.findIndex((t) => t.classList.contains('active'));
    const nextIdx = ((activeIdx === -1 ? 0 : activeIdx) + delta + tabs.length) % tabs.length;
    tabs[nextIdx].click();
    this.sound?.uiTab?.();
    setTimeout(() => this.ensureFocus(container), 0);
    return true;
  }

  /** Call once per frame from main loop. Only intercepts inputs when a menu/modal is visible. */
  tick(dt) {
    // Pause navigation while actively listening for a button remap!
    if (this.input.onCaptureGamepad || this.input.onCaptureKey) return;

    const container = this.getActiveContainer();
    // Do not take over photo-mode camera orbit with stick unless user is explicitly in a menu modal
    if (!container || container.id === 'photo-hud') {
      if (this.active) {
        this.active = false;
        this.lastContainerId = null;
        this.clearFocus();
        if (this.prevBtns.length > 0) this.syncInputButtons(this.prevBtns);
      }
      this.prevBtns = [];
      return;
    }

    const gp = this.input.pollGamepadStatus();
    if (!gp) {
      this.clearFocus();
      this.prevBtns = [];
      this.lastContainerId = null;
      return;
    }

    this.active = true;
    const btns = gp.buttons.map((b) => Boolean(b && (b.pressed || b.value > 0.55)));
    const was = (i) => Boolean(this.prevBtns[i]);
    const pressed = (i) => btns[i] && !was(i);

    // Move focus immediately when switching modals while gamepad mode is active
    if (container.id !== this.lastContainerId) {
      const hadPrev = this.lastContainerId !== null;
      this.lastContainerId = container.id;
      if (hadPrev || this.input.mode === 'gamepad') {
        this.ensureFocus(container);
      }
      // Seed prevBtns on fresh modal entry so the button that opened it doesn't instantly re-trigger
      this.prevBtns = btns;
      return;
    }

    const anyInput = btns.some(Boolean) || Math.abs(gp.axes[0] || 0) > 0.5 || Math.abs(gp.axes[1] || 0) > 0.5;
    if (anyInput) this.ensureFocus(container);

    // Carrier Intro: any face/start button skips intro cleanly
    if (container.id === 'carrier-intro-hud') {
      if (pressed(0) || pressed(1) || pressed(9)) {
        this.syncInputButtons(btns);
        document.getElementById('btn-skip-intro')?.click();
      }
      this.prevBtns = btns;
      return;
    }

    // Direction from D-Pad or Left Stick
    let dir = null;
    const lx = gp.axes[0] || 0;
    const ly = gp.axes[1] || 0;
    if (btns[12] || ly < -0.58) dir = 'up';
    else if (btns[13] || ly > 0.58) dir = 'down';
    else if (btns[14] || lx < -0.58) dir = 'left';
    else if (btns[15] || lx > 0.58) dir = 'right';

    if (dir) {
      if (dir !== this.lastDir) {
        this.moveFocus(container, dir);
        this.lastDir = dir;
        this.repeatTimer = 0.34;
      } else {
        this.repeatTimer -= dt;
        if (this.repeatTimer <= 0) {
          this.moveFocus(container, dir);
          this.repeatTimer = 0.13;
        }
      }
    } else {
      this.lastDir = null;
      this.repeatTimer = 0;
    }

    // L1 / R1 quick tab switching inside Settings modal
    if (pressed(4)) this.switchTab(container, -1);
    if (pressed(5)) this.switchTab(container, 1);

    // A button confirms / activates focused element
    if (pressed(0) && this.focusedEl) {
      const el = this.focusedEl;
      if (el.tagName === 'INPUT' && el.type === 'text') {
        el.focus();
      } else {
        this.syncInputButtons(btns);
        this.sound?.uiClick?.();
        el.click();
        setTimeout(() => {
          const nextC = this.getActiveContainer();
          if (nextC && nextC.id !== 'photo-hud') this.ensureFocus(nextC);
        }, 20);
      }
    }

    // START / MENU button (btn 9): launch/restart/resume on main screens, or back inside modals
    if (pressed(9)) {
      if (container.id === 'start-screen') {
        this.syncInputButtons(btns);
        document.getElementById('btn-launch')?.click();
      } else if (container.id === 'game-over-screen') {
        this.syncInputButtons(btns);
        document.getElementById('btn-restart')?.click();
      } else if (container.id === 'pause-screen') {
        this.syncInputButtons(btns);
        document.getElementById('btn-pause-resume')?.click();
      } else if (this.onBack) {
        this.syncInputButtons(btns);
        this.sound?.uiBack?.();
        this.onBack(container.id);
      }
    }

    // B button closes current sub-modal / goes back (never toggles Pause; Start / ≡ button 9 owns Pause)
    if (pressed(1) && container.id !== 'pause-screen' && this.onBack) {
      this.syncInputButtons(btns);
      this.sound?.uiBack?.();
      this.onBack(container.id);
    }

    this.prevBtns = btns;
  }
}
