// HyperFlightWEB v2.0.3 — Bootstrap wiring Roguelite Single-Player Simulation, Modular 3D Jet,
// Level-Up Selection & Blueprint Workshop UIs, Integrated VS Multiplayer with Custom Loadouts,
// Procedural Web Audio Engine, Carrier Launch Intro, Real Pause Screen, Fullscreen,
// Renderer, InputManager, Cockpit HUD, Settings Modal, Gamepad Navigation, and PWA registration.

import './ui/styles.css';
import { SIM } from './core/constants.js';
import { SoundEngine } from './audio/soundEngine.js';
import { InputManager } from './input/inputManager.js';
import { VSClient } from './net/vsClient.js';
import { CarrierLaunchIntro } from './render/carrierIntro.js';
import { GameRenderer } from './render/renderer.js';
import { GameSimulation } from './sim/simulation.js';
import { GameHUD } from './ui/hud.js';
import { GamepadMenuNavigator } from './ui/gamepadNav.js';
import { LevelUpUI } from './ui/levelUpUI.js';
import { ControlSettingsUI } from './ui/settingsUI.js';
import { VSUI } from './ui/vsUI.js';
import { WorkshopUI } from './ui/workshopUI.js';

const HIGH_SCORE_KEY = 'hyperflightweb_highscore';

function loadHighScore() {
  const raw = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

function saveHighScore(score) {
  localStorage.setItem(HIGH_SCORE_KEY, String(Math.floor(score)));
}

// Register PWA service worker for iPad home-screen installability (skip on Electron file://)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

const canvas = document.getElementById('game-canvas');
const renderer = new GameRenderer(canvas);
const input = new InputManager(canvas);
const sound = new SoundEngine();
const sim = new GameSimulation({ highScore: loadHighScore() });
const vsClient = new VSClient();
const carrierIntro = new CarrierLaunchIntro(renderer, sound);

// Sync initial audio settings
sound.setVolume(input.settings.masterVolume ?? 0.7, Boolean(input.settings.muted));

// Unlock Web Audio on first user interaction
const unlockAudio = () => sound.unlock();
window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
window.addEventListener('keydown', unlockAudio, { once: true, passive: true });

// Global subtle UI click sound for buttons & tabs
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  sound.unlock();
  if (btn.classList.contains('st-tab')) sound.uiTab();
  else if (btn.id === 'btn-launch' || btn.id === 'btn-restart') sound.uiConfirmLaunch();
  else if (btn.id === 'btn-pause-resume') sound.uiClick();
  else if (btn.id === 'btn-settings-close' || btn.id === 'vs-btn-close' || btn.id === 'btn-workshop-close') sound.uiBack();
  else sound.uiClick();
}, true);

// Prevent iPadOS / iOS Safari viewport zoom, double-tap zoom, pinch pan, magnifier & rubber-band scroll
// (iOS ignores user-scalable=no in meta viewport since iOS 10; multi-touch game controls use PointerEvents).
{
  const SCROLLABLE_SEL = '.overlay-screen, .settings-mfd, .vs-mfd, .ws-mfd-scroll, .levelup-panel .main-mfd';
  const INTERACTIVE_SEL = 'button, a, input, select, textarea, label, [role="button"], .touch-btn, .hud-btn';
  const TEXT_INPUT_SEL = 'input, textarea';

  for (const evt of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(evt, (e) => {
      e.preventDefault();
    }, { passive: false });
  }

  document.addEventListener('touchmove', (e) => {
    // Always block 2+-finger browser pinch-zoom (Photo Mode pinch reads PointerEvents directly)
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
      return;
    }
    const target = e.target instanceof Element ? e.target : null;
    if (!target) {
      e.preventDefault();
      return;
    }
    if (target.closest('input[type="range"], textarea')) return;
    const scroller = target.closest(SCROLLABLE_SEL);
    if (!scroller) {
      e.preventDefault();
      return;
    }
    // Also prevent rubber-band viewport drag if overlay is visible and cannot actually scroll vertically
    if (scroller.scrollHeight <= scroller.clientHeight + 1) {
      e.preventDefault();
    }
  }, { passive: false });

  let lastTouchEndAt = 0;
  document.addEventListener('touchend', (e) => {
    if (e.touches && e.touches.length > 0) return;
    const now = performance.now();
    const target = e.target instanceof Element ? e.target : null;
    const isInteractive = Boolean(target && target.closest(INTERACTIVE_SEL));
    if (!isInteractive && now - lastTouchEndAt > 0 && now - lastTouchEndAt < 340) {
      e.preventDefault();
    }
    lastTouchEndAt = now;
  }, { passive: false });

  document.addEventListener('dblclick', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !target.closest(TEXT_INPUT_SEL)) {
      e.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('selectstart', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !target.closest(TEXT_INPUT_SEL)) {
      e.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('contextmenu', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !target.closest(TEXT_INPUT_SEL)) {
      e.preventDefault();
    }
  });

  window.addEventListener('scroll', () => {
    if (window.scrollX !== 0 || window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
  }, { passive: true });
}

// Fullscreen toggle (Electron Desktop IPC or standard Browser Fullscreen API)
async function toggleFullscreen() {
  try {
    if (window.hyperflightDesktop?.toggleFullscreen) {
      await window.hyperflightDesktop.toggleFullscreen();
      return;
    }
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  } catch {
    // Ignore browser denial errors
  }
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'F11') {
    e.preventDefault();
    toggleFullscreen();
  }
});

let appState = 'start'; // 'start' | 'intro' | 'playing' | 'paused' | 'vs' | 'gameover'
let pausedFrom = 'playing'; // 'playing' | 'vs'
let workshopOrigin = 'pause'; // 'pause' | 'vs'
let vsInputAcc = 0;

const pauseScreen = document.getElementById('pause-screen');
const introHud = document.getElementById('carrier-intro-hud');
const introStatus = document.getElementById('carrier-status-text');
const timeFreezeFx = document.getElementById('time-freeze-fx');
const warpFx = document.getElementById('warp-fx');

function enterActiveSinglePlayer() {
  sim.reset();
  renderer.clearDynamicEntities();
  levelUpUI.close();
  workshopUI.close();
  appState = 'playing';
  document.body.classList.remove('vs-active');
  input.clearAll();
  input.active = true;
  pauseScreen.classList.add('hidden');
  introHud.classList.add('hidden');
  timeFreezeFx?.classList.add('hidden');
  warpFx?.classList.add('hidden');
  hud.showScreen('playing', sim);
  renderer.render(sim);
  hud.update(sim, renderer);
}

function startFlight() {
  vsClient.disconnect();
  pauseScreen.classList.add('hidden');
  levelUpUI.close();
  workshopUI.close();
  sim.reset();
  renderer.clearDynamicEntities();

  if (input.settings.playCarrierIntro !== false) {
    // Carrier launch intro runs cleanly ONCE game is loaded and player starts a round
    appState = 'intro';
    document.body.classList.remove('vs-active');
    input.clearAll();
    input.active = false;
    document.getElementById('start-screen')?.classList.add('hidden');
    document.getElementById('game-over-screen')?.classList.add('hidden');
    document.getElementById('hud')?.classList.add('hidden');
    introHud.classList.remove('hidden');
    carrierIntro.start({
      onStatus: (txt) => {
        if (introStatus) introStatus.textContent = txt;
      },
      onDone: () => {
        introHud.classList.add('hidden');
        enterActiveSinglePlayer();
      },
    });
  } else {
    enterActiveSinglePlayer();
  }
}

function openPause() {
  if (appState !== 'playing' && appState !== 'vs') return;
  if (levelUpUI.isOpen) return;
  pausedFrom = appState;
  appState = 'paused';
  input.clearAll();
  input.active = false;
  sound.uiPause();
  pauseScreen.classList.remove('hidden');
  document.getElementById('pause-subtitle').textContent =
    pausedFrom === 'vs' ? 'VS-MATCH LÄUFT WEITER' : 'EINSATZ ANGEHALTEN — KEIN RESET';
  document.getElementById('btn-pause-workshop')?.classList.toggle('hidden', pausedFrom === 'vs');
  document.getElementById('btn-pause-restart').classList.toggle('hidden', pausedFrom === 'vs');
  document.getElementById('btn-pause-lobby')?.classList.toggle('hidden', pausedFrom !== 'vs');
}

function resumeFromPause() {
  if (appState !== 'paused') return;
  workshopUI.close();
  pauseScreen.classList.add('hidden');
  appState = pausedFrom;
  input.clearAll();
  input.active = true;
  hud.syncModeUI();
}

function startVSMatch() {
  workshopUI.close();
  levelUpUI.close();
  appState = 'vs';
  document.body.classList.add('vs-active');
  pauseScreen.classList.add('hidden');
  timeFreezeFx?.classList.add('hidden');
  warpFx?.classList.add('hidden');
  input.clearAll();
  input.active = true;
  hud.showScreen('playing', sim);
  document.getElementById('start-screen')?.classList.add('hidden');
}

function returnToMenu() {
  carrierIntro.cancel();
  levelUpUI.close();
  workshopUI.close();
  introHud.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  timeFreezeFx?.classList.add('hidden');
  warpFx?.classList.add('hidden');
  document.body.classList.remove('vs-active');
  if (appState === 'vs' || pausedFrom === 'vs') {
    vsClient.disconnect();
    document.getElementById('vs-hud')?.classList.add('hidden');
    document.getElementById('vs-end-screen')?.classList.add('hidden');
  }
  pausedFrom = 'playing';
  appState = 'start';
  input.active = false;
  input.clearAll();
  sim.reset();
  renderer.clearDynamicEntities();
  renderer.clearRemotePlayers();
  hud.showScreen('start', sim);
  sound.updateFlightLoop({ active: false });
}

function downloadScreenshot() {
  renderer.render(sim);
  const url = renderer.captureScreenshot();
  const a = document.createElement('a');
  a.href = url;
  a.download = `HyperFlightWEB-${Date.now()}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

const hud = new GameHUD(input, {
  onStart: startFlight,
  onRestart: startFlight,
  onQuit: returnToMenu,
  onPause: openPause,
  onScreenshot: downloadScreenshot,
});

const levelUpUI = new LevelUpUI({
  onPick: (idx) => {
    const res = sim.roguelite.chooseCard(idx);
    if (!res) return;
    sim.syncRogueliteToPlane({ onLevelUp: res.bigTankHeal });
    sound.playWorkshopUpgrade();
    if (res.stillOpen) {
      levelUpUI.render(sim.roguelite);
    } else {
      levelUpUI.close();
      input.clearAll();
      input.active = appState === 'playing';
      hud.update(sim, renderer);
    }
  },
  onSkip: () => {
    if (!sim.roguelite.skipLevelUp()) return;
    sound.uiBack();
    levelUpUI.close();
    input.clearAll();
    input.active = appState === 'playing';
    hud.update(sim, renderer);
  },
});

const workshopUI = new WorkshopUI({
  onUpgrade: () => {
    sound.playWorkshopUpgrade();
    if (workshopOrigin === 'vs') {
      vsUI.saveAndSyncLoadout();
    } else {
      sim.syncRogueliteToPlane();
      hud.update(sim, renderer);
    }
  },
  onClose: () => {
    if (workshopOrigin === 'vs') {
      vsUI.saveAndSyncLoadout();
    } else {
      sim.syncRogueliteToPlane();
    }
  },
});

const applyPerformanceMode = () => {
  const on = Boolean(input.settings.performanceMode);
  renderer.setPerformanceMode(on);
  document.body.classList.toggle('perf-mode', on);
  const btn = document.getElementById('btn-perf-menu');
  if (btn) {
    btn.classList.toggle('perf-on', on);
    btn.innerHTML = `<span class="btn-led ${on ? 'green' : 'amber'}"></span>PERF: ${on ? 'AN' : 'AUS'}`;
  }
};

const settingsUI = new ControlSettingsUI(input, {
  onOpenChange: () => hud.syncModeUI(),
  onSettingsApplied: () => {
    sound.setVolume(input.settings.masterVolume ?? 0.7, Boolean(input.settings.muted));
    applyPerformanceMode();
    hud.syncModeUI();
  },
});
applyPerformanceMode();

const vsUI = new VSUI(vsClient, {
  onMatchStart: startVSMatch,
  onLeaveVS: returnToMenu,
  onOpenWorkshop: (rogueState, opts) => {
    workshopOrigin = 'vs';
    workshopUI.open(rogueState, opts);
  },
});

const gamepadNav = new GamepadMenuNavigator(input, {
  sound,
  onBack: (containerId) => {
    if (containerId === 'workshop-modal') workshopUI.close();
    else if (containerId === 'levelup-modal') return; // Prevent accidental level-up skip on B press
    else if (containerId === 'settings-modal') settingsUI.close();
    else if (containerId === 'layout-edit-bar') settingsUI.exitLayoutEdit();
    else if (containerId === 'pause-screen') resumeFromPause();
    else if (containerId === 'carrier-intro-hud') carrierIntro.skip();
    else if (containerId === 'vs-modal') vsUI.closeModal();
    else if (containerId === 'vs-end-screen' || containerId === 'game-over-screen') returnToMenu();
  },
});

const openSettingsForCurrentMode = () => {
  const tab = input.mode === 'gamepad' ? 'gp' : input.mode === 'touch' ? 'touch' : 'kb';
  settingsUI.open(tab);
};

// Wire buttons
document.getElementById('btn-open-settings').addEventListener('click', openSettingsForCurrentMode);
document.getElementById('hud-setup-btn').addEventListener('click', openSettingsForCurrentMode);
document.getElementById('btn-open-vs').addEventListener('click', () => vsUI.openModal());

document.getElementById('btn-perf-menu')?.addEventListener('click', () => {
  input.settings.performanceMode = !input.settings.performanceMode;
  input.applySettings(input.settings);
  settingsUI.syncSlidersFromSettings();
  applyPerformanceMode();
  hud.syncModeUI();
});
document.getElementById('btn-fullscreen-menu')?.addEventListener('click', toggleFullscreen);
document.getElementById('btn-settings-fullscreen')?.addEventListener('click', toggleFullscreen);
document.getElementById('btn-pause-fullscreen')?.addEventListener('click', toggleFullscreen);

document.getElementById('btn-pause-resume')?.addEventListener('click', resumeFromPause);
document.getElementById('btn-pause-workshop')?.addEventListener('click', () => {
  if (pausedFrom === 'vs') return;
  workshopOrigin = 'pause';
  workshopUI.open(sim.roguelite, { unlimited: false, maxCap: 0 });
});
document.getElementById('btn-pause-settings')?.addEventListener('click', openSettingsForCurrentMode);
document.getElementById('btn-pause-lobby')?.addEventListener('click', () => {
  pauseScreen.classList.add('hidden');
  document.getElementById('vs-hud')?.classList.add('hidden');
  document.body.classList.remove('vs-active');
  warpFx?.classList.add('hidden');
  input.active = false;
  input.clearAll();
  appState = 'start';
  pausedFrom = 'playing';
  hud.showScreen('start', sim);
  if (vsClient.isHost) vsClient.backToLobby();
  vsUI.openModal();
  vsUI.showLobbyView();
});
document.getElementById('btn-pause-restart')?.addEventListener('click', () => {
  pauseScreen.classList.add('hidden');
  startFlight();
});
document.getElementById('btn-pause-menu')?.addEventListener('click', returnToMenu);
document.getElementById('btn-skip-intro')?.addEventListener('click', () => carrierIntro.skip());
document.getElementById('btn-quit')?.addEventListener('click', () => {
  if (window.hyperflightDesktop?.quit) {
    window.hyperflightDesktop.quit();
    return;
  }
  try { window.close(); } catch {}
  const fb = document.getElementById('quit-feedback');
  if (fb) {
    fb.textContent = 'Im Browser einfach den Tab oder das Fenster schließen, um HyperFlightWEB zu beenden.';
    fb.classList.remove('hidden');
    setTimeout(() => fb.classList.add('hidden'), 3500);
  }
});

// Auto-open VS join screen (and auto-connect over HTTP LAN link) if launched from QR / invite URL (`?join=HF-...`)
const params = new URLSearchParams(window.location.search);
const autoJoinCode = params.get('join');
if (autoJoinCode) {
  vsUI.openModal(autoJoinCode, { autoConnect: location.protocol === 'http:' });
}

// Connect procedural Web Audio Engine + highscore persistence + Level-Up modal to simulation events
sim.events.subscribe((evt) => {
  if (evt.type === 'new_highscore') saveHighScore(evt.payload.highScore);
  if (evt.type === 'level_up' && appState === 'playing') {
    input.clearAll();
    input.active = false;
    levelUpUI.open(sim.roguelite);
  }
  sound.handleSimEvent(evt, sim.plane?.pos || null);
});

const anyModalOpen = () => (
  settingsUI.isOpen
  || settingsUI.editingLayout
  || workshopUI.isOpen
  || levelUpUI.isOpen
  || !document.getElementById('vs-modal')?.classList.contains('hidden')
);

input.onQuickKey = (action) => {
  if (action === 'close_settings') {
    if (workshopUI.isOpen) workshopUI.close();
    else settingsUI.close();
  } else if (action === 'esc') {
    if (workshopUI.isOpen) workshopUI.close();
    else if (!document.getElementById('vs-modal')?.classList.contains('hidden')) vsUI.closeModal();
    else if (levelUpUI.isOpen) return;
    else if (appState === 'intro') carrierIntro.skip();
    else if (appState === 'paused' && !settingsUI.isOpen) resumeFromPause();
    else if (appState === 'playing' || appState === 'vs') openPause();
  } else if (action === 'start') {
    if (anyModalOpen()) return;
    if (appState === 'intro') carrierIntro.skip();
    else if (appState === 'start') startFlight();
  } else if (action === 'restart' && appState === 'gameover') {
    if (anyModalOpen()) return;
    startFlight();
  }
};

// Also allow Escape/Enter/Space to pause/resume cleanly even when input.active is false (paused/intro/workshop)
window.addEventListener('keydown', (e) => {
  if (settingsUI.isOpen || settingsUI.editingLayout) return;
  if (e.code === 'Escape' && !e.repeat && !e.defaultPrevented) {
    if (workshopUI.isOpen) workshopUI.close();
    else if (!document.getElementById('vs-modal')?.classList.contains('hidden')) vsUI.closeModal();
    else if (levelUpUI.isOpen) return;
    else if (appState === 'paused') resumeFromPause();
    else if (appState === 'intro') carrierIntro.skip();
  } else if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && appState === 'intro') {
    e.preventDefault();
    carrierIntro.skip();
  }
});

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.resize(w, h);
  sim.updateViewport(w, h);
  settingsUI.applyTouchLayout();
}
window.addEventListener('resize', onResize);
onResize();

hud.showScreen('start', sim);

function stepMenuFlyover(dt, t) {
  sim.timeElapsed += dt;
  const angle = t * 0.16;
  const rad = 110.0;
  const px = Math.cos(angle) * rad;
  const pz = Math.sin(angle) * rad;
  const tx = -Math.sin(angle);
  const tz = Math.cos(angle);
  sim.plane.pos = [px, 34.0 + Math.sin(t * 0.55) * 4.5, pz];
  sim.plane.fwd = [tx, Math.cos(t * 0.55) * 0.08, tz];
  const lenF = Math.hypot(sim.plane.fwd[0], sim.plane.fwd[1], sim.plane.fwd[2]);
  sim.plane.fwd = [sim.plane.fwd[0] / lenF, sim.plane.fwd[1] / lenF, sim.plane.fwd[2] / lenF];
  const bank = 0.28;
  const rx = -tz;
  const rz = tx;
  sim.plane.right = [rx * Math.cos(bank), -Math.sin(bank), rz * Math.cos(bank)];
  sim.plane.up = [rx * Math.sin(bank), Math.cos(bank), rz * Math.sin(bank)];
  sim.plane.speed = 52.0;
  sim.plane.boosting = false;

  const camOffX = Math.cos(angle - 0.18) * (rad + 14.0) - px;
  const camOffZ = Math.sin(angle - 0.18) * (rad + 14.0) - pz;
  sim.camPos = [px + camOffX, 41.0 + Math.sin(t * 0.35) * 2.5, pz + camOffZ];
  const dx = px - sim.camPos[0];
  const dy = sim.plane.pos[1] - sim.camPos[1];
  const dz = pz - sim.camPos[2];
  const dl = Math.hypot(dx, dy, dz);
  sim.camFwd = [dx / dl, dy / dl, dz / dl];
  sim.camUp = [0, 1, 0];
}

let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  try {
    loopInner(now);
  } catch (err) {
    console.error('[HyperFlightWEB loop error]', err);
  }
}

function loopInner(now) {
  const dt = Math.min(SIM.MAX_DT, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  settingsUI.tick();
  gamepadNav.tick(dt);

  if (appState === 'start') {
    sound.updateFlightLoop({ active: false });
    stepMenuFlyover(dt, now * 0.001);
    renderer.render(sim);
    return;
  }

  if (appState === 'intro') {
    sound.updateFlightLoop({ active: false });
    carrierIntro.update(dt, sim);
    return;
  }

  if (appState === 'paused') {
    sound.updateFlightLoop({ active: false });
    if (pausedFrom === 'vs' && vsClient.latestState) {
      renderer.renderVS(vsClient.latestState, vsClient.playerId, sim.clouds, dt);
    } else {
      renderer.render(sim);
    }
    return;
  }

  if (appState === 'vs') {
    if (!settingsUI.isOpen && !settingsUI.editingLayout && !workshopUI.isOpen) {
      vsInputAcc += dt;
      if (vsInputAcc >= 1 / 55) {
        vsInputAcc = 0;
        vsClient.sendInput(input.sample());
      }
    }
    const state = vsClient.latestState;
    if (state) {
      const smoothedMe = renderer.renderVS(state, vsClient.playerId, sim.clouds, dt);
      const me = state.players.find((p) => p.id === vsClient.playerId);
      const viewMe = smoothedMe || me;
      if (viewMe) {
        sound.updateFlightLoop({
          active: viewMe.alive,
          speed: viewMe.speed,
          boosting: viewMe.boosting,
          cobra: viewMe.trick === 'cobra',
          samThreat: (state.enemySams || []).some((s) => (
            s.alive !== false && !s.distracted && (!s.targetId || s.targetId === vsClient.playerId)
          )),
          locking: viewMe.lockEnabled && !viewMe.lockedTargetId,
          locked: Boolean(viewMe.lockEnabled && viewMe.lockedTargetId),
        });
        const isTeams = state.rules?.teamMode === 'teams';
        const remotePlayers = state.players
          .filter((pl) => {
            if (pl.id === vsClient.playerId || !pl.alive) return false;
            const isAlly = isTeams && pl.team === viewMe.team;
            if (!isAlly && pl.hasStealth && viewMe.pos && pl.pos) {
              const d = Math.hypot(pl.pos[0] - viewMe.pos[0], pl.pos[1] - viewMe.pos[1], pl.pos[2] - viewMe.pos[2]);
              if (d > (pl.stealthDist || 9999)) return false;
            }
            return true;
          })
          .map((pl) => ({
            id: pl.id,
            name: pl.name,
            pos: pl.pos,
            color: pl.color,
            ally: isTeams && pl.team === viewMe.team,
          }));
        hud.update({
          ...sim,
          isVS: true,
          myPlayerId: vsClient.playerId,
          roguelite: null,
          radarRange: viewMe.radarRange || 220,
          timeFrozenByOther: Boolean(state.timeFrozenBy && state.timeFrozenBy !== vsClient.playerId),
          timeElapsed: state.t,
          score: viewMe.score,
          combo: 1,
          wave: state.rules?.killLimit || 'VS',
          camPos: viewMe.camPos || sim.camPos,
          camFwd: viewMe.camFwd || sim.camFwd,
          camUp: viewMe.camUp || sim.camUp,
          camRight: viewMe.camRight || sim.camRight,
          plane: { ...viewMe, maxMissiles: viewMe.maxMissiles ?? 0 },
          boss: null,
          enemies: state.enemies || [],
          enemySams: state.enemySams || [],
          remotePlayers,
          flashMsg: viewMe.flashMsg,
          flashTimer: viewMe.flashMsg ? 1 : 0,
          photoMode: false,
          getTargetById: (id) => {
            const pl = state.players.find((x) => x.id === id);
            if (pl) return { pos: pl.pos };
            const en = (state.enemies || []).find((x) => x.id === id);
            return en ? { pos: en.pos } : null;
          },
        }, renderer);
      }
      vsUI.updateHUD(state, vsClient.playerId, renderer);
    } else {
      renderer.render(sim);
    }
    return;
  }

  if (appState === 'playing') {
    if (settingsUI.isOpen || settingsUI.editingLayout || levelUpUI.isOpen || workshopUI.isOpen) {
      sound.updateFlightLoop({ active: false });
      renderer.render(sim);
      return;
    }
    const inp = input.sample();
    sim.step(dt, inp);
    renderer.render(sim);
    hud.update(sim, renderer);

    const p = sim.plane;
    const bDist = sim.boss
      ? Math.hypot(sim.boss.pos[0] - p.pos[0], sim.boss.pos[1] - p.pos[1], sim.boss.pos[2] - p.pos[2])
      : 999;
    sound.updateFlightLoop({
      active: !sim.photoMode && !sim.gameOver,
      speed: p.speed,
      boosting: p.boosting,
      braking: p.braking,
      cobra: p.trick === 'cobra',
      bossKind: sim.boss?.kind || null,
      bossDist: bDist,
      samThreat: sim.enemySams.some((s) => s.alive && !s.distracted),
      locking: p.lockEnabled && !p.lockedTargetId,
      locked: Boolean(p.lockEnabled && p.lockedTargetId && p.lockTimer >= 0.45),
    });

    if (sim.gameOver) {
      appState = 'gameover';
      input.active = false;
      levelUpUI.close();
      workshopUI.close();
      sound.updateFlightLoop({ active: false });
      saveHighScore(sim.highScore);
      hud.showScreen('gameover', sim);
    }
    return;
  }

  sim.timeElapsed += dt;
  sound.updateFlightLoop({ active: false });
  renderer.render(sim);
}

requestAnimationFrame(loop);
