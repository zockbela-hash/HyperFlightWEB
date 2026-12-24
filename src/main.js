// HyperFlightWEB — Bootstrap wiring Single-Player Simulation, Integrated VS Multiplayer,
// Renderer, InputManager, Cockpit HUD, Settings Modal, and PWA registration.

import './ui/styles.css';
import { SIM } from './core/constants.js';
import { InputManager } from './input/inputManager.js';
import { VSClient } from './net/vsClient.js';
import { GameRenderer } from './render/renderer.js';
import { GameSimulation } from './sim/simulation.js';
import { GameHUD } from './ui/hud.js';
import { GamepadMenuNavigator } from './ui/gamepadNav.js';
import { ControlSettingsUI } from './ui/settingsUI.js';
import { VSUI } from './ui/vsUI.js';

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
const sim = new GameSimulation({ highScore: loadHighScore() });
const vsClient = new VSClient();

let appState = 'start'; // 'start' | 'playing' | 'vs' | 'gameover'
let vsInputAcc = 0;

function startFlight() {
  vsClient.disconnect();
  sim.reset();
  appState = 'playing';
  input.clearAll();
  input.active = true;
  hud.showScreen('playing', sim);
  renderer.render(sim);
  hud.update(sim, renderer);
}

function startVSMatch() {
  appState = 'vs';
  input.clearAll();
  input.active = true;
  hud.showScreen('playing', sim);
  document.getElementById('start-screen')?.classList.add('hidden');
}

function returnToMenu() {
  if (appState === 'vs') {
    vsClient.disconnect();
    document.getElementById('vs-hud')?.classList.add('hidden');
    document.getElementById('vs-end-screen')?.classList.add('hidden');
  }
  appState = 'start';
  input.active = false;
  input.clearAll();
  sim.reset();
  renderer.clearRemotePlayers();
  hud.showScreen('start', sim);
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
  onScreenshot: downloadScreenshot,
});

const settingsUI = new ControlSettingsUI(input, {
  onOpenChange: () => hud.syncModeUI(),
  onSettingsApplied: () => hud.syncModeUI(),
});

const vsUI = new VSUI(vsClient, {
  onMatchStart: startVSMatch,
  onLeaveVS: returnToMenu,
});

const gamepadNav = new GamepadMenuNavigator(input, {
  onBack: (containerId) => {
    if (containerId === 'settings-modal') settingsUI.close();
    else if (containerId === 'layout-edit-bar') settingsUI.exitLayoutEdit();
    else if (containerId === 'vs-modal') vsUI.closeModal();
    else if (containerId === 'vs-end-screen' || containerId === 'game-over-screen') returnToMenu();
  },
});

const openSettingsForCurrentMode = () => {
  const tab = input.mode === 'gamepad' ? 'gp' : input.mode === 'touch' ? 'touch' : 'kb';
  settingsUI.open(tab);
};
document.getElementById('btn-open-settings').addEventListener('click', openSettingsForCurrentMode);
document.getElementById('hud-setup-btn').addEventListener('click', openSettingsForCurrentMode);
document.getElementById('btn-open-vs').addEventListener('click', () => vsUI.openModal());

// Auto-open VS join screen if launched from iPad LAN invite link (`?join=HF-...`)
const params = new URLSearchParams(window.location.search);
const autoJoinCode = params.get('join');
if (autoJoinCode) {
  vsUI.openModal(autoJoinCode);
}

// Hook for future procedural Web Audio synthesis
sim.events.subscribe((evt) => {
  if (evt.type === 'new_highscore') saveHighScore(evt.payload.highScore);
});

input.onQuickKey = (action) => {
  if (action === 'close_settings') {
    settingsUI.close();
  } else if (action === 'esc' && (appState === 'playing' || appState === 'vs')) {
    returnToMenu();
  } else if (action === 'start' && appState === 'start') {
    startFlight();
  } else if (action === 'restart' && appState === 'gameover') {
    startFlight();
  }
};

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
  const dt = Math.min(SIM.MAX_DT, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  settingsUI.tick();
  gamepadNav.tick(dt);

  if (appState === 'start') {
    stepMenuFlyover(dt, now * 0.001);
    renderer.render(sim);
    return;
  }

  if (appState === 'vs') {
    if (!settingsUI.isOpen && !settingsUI.editingLayout) {
      vsInputAcc += dt;
      if (vsInputAcc >= 1 / 30) {
        vsInputAcc = 0;
        vsClient.sendInput(input.sample());
      }
    }
    const state = vsClient.latestState;
    if (state) {
      renderer.renderVS(state, vsClient.playerId, sim.clouds);
      const me = state.players.find((p) => p.id === vsClient.playerId);
      if (me) {
        // Reuse main cockpit HUD cleanly for VS flight instruments!
        hud.update({
          ...sim,
          timeElapsed: state.t,
          score: me.score,
          combo: 1,
          wave: state.rules?.killLimit || 'VS',
          plane: { ...me, maxMissiles: 2 },
          boss: null,
          enemies: state.enemies || [],
          enemySams: state.enemySams || [],
          flashMsg: me.flashMsg,
          flashTimer: me.flashMsg ? 1 : 0,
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
    if (settingsUI.isOpen || settingsUI.editingLayout) {
      renderer.render(sim);
      return;
    }
    const inp = input.sample();
    sim.step(dt, inp);
    renderer.render(sim);
    hud.update(sim, renderer);

    if (sim.gameOver) {
      appState = 'gameover';
      input.active = false;
      saveHighScore(sim.highScore);
      hud.showScreen('gameover', sim);
    }
    return;
  }

  sim.timeElapsed += dt;
  renderer.render(sim);
}

requestAnimationFrame(loop);
