// Procedural Web Audio API Sound Engine for HyperFlightWEB v2.0.0.
// Zero external audio files — works offline in browsers, iPad PWA, and Electron AppImage.
// Covers: UI clicks/nav/tabs, continuous jet engine, bullets, missiles, flares, lock-on,
// SAM warning alarm, hits, scaled explosions, Goliath Zeppelin horn/flak, Titan Battleship horn/cannon,
// flight tricks, and Battlefield-style carrier catapult launch sequence.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    this.volume = 0.7;
    this.muted = false;
    this.unlocked = false;

    // Continuous engine hum/noise nodes
    this.engineNoiseGain = null;
    this.engineNoiseFilter = null;
    this.engineToneOsc = null;
    this.engineToneGain = null;
    this.engineActive = false;

    // Continuous Zeppelin prop drone
    this.bossDroneOsc = null;
    this.bossDroneGain = null;

    // Periodic alert timers
    this.lastSamBeep = 0;
    this.lastLockBeep = 0;
    this.lastGunSound = 0;
    this.lastBulletImpact = 0;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Shared 2-second white noise buffer
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 2, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      this.initLoops();
      this.unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  initLoops() {
    if (!this.ctx || !this.noiseBuffer) return;

    // Jet engine broadband roar (looped noise -> bandpass/lowpass)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    this.engineNoiseFilter = this.ctx.createBiquadFilter();
    this.engineNoiseFilter.type = 'lowpass';
    this.engineNoiseFilter.frequency.value = 320;
    this.engineNoiseFilter.Q.value = 1.6;
    this.engineNoiseGain = this.ctx.createGain();
    this.engineNoiseGain.gain.value = 0.0;
    src.connect(this.engineNoiseFilter);
    this.engineNoiseFilter.connect(this.engineNoiseGain);
    this.engineNoiseGain.connect(this.masterGain);
    src.start();

    // Jet turbine whine
    this.engineToneOsc = this.ctx.createOscillator();
    this.engineToneOsc.type = 'sawtooth';
    this.engineToneOsc.frequency.value = 120;
    const tFilt = this.ctx.createBiquadFilter();
    tFilt.type = 'bandpass';
    tFilt.frequency.value = 420;
    tFilt.Q.value = 2.0;
    this.engineToneGain = this.ctx.createGain();
    this.engineToneGain.gain.value = 0.0;
    this.engineToneOsc.connect(tFilt);
    tFilt.connect(this.engineToneGain);
    this.engineToneGain.connect(this.masterGain);
    this.engineToneOsc.start();

    // Boss ambient drone (Goliath zeppelin low prop rumble)
    this.bossDroneOsc = this.ctx.createOscillator();
    this.bossDroneOsc.type = 'triangle';
    this.bossDroneOsc.frequency.value = 54;
    this.bossDroneGain = this.ctx.createGain();
    this.bossDroneGain.gain.value = 0.0;
    this.bossDroneOsc.connect(this.bossDroneGain);
    this.bossDroneGain.connect(this.masterGain);
    this.bossDroneOsc.start();
  }

  unlock() {
    this.ensureContext();
  }

  setVolume(vol, muted = this.muted) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  updateFlightLoop({ active, speed = 48, boosting = false, braking = false, cobra = false, bossKind = null, bossDist = 999, samThreat = false, locking = false, locked = false }) {
    if (!this.ctx || !this.engineNoiseGain || !this.engineToneGain) return;
    const t = this.ctx.currentTime;
    if (!active) {
      this.engineNoiseGain.gain.setTargetAtTime(0.0, t, 0.09);
      this.engineToneGain.gain.setTargetAtTime(0.0, t, 0.09);
      this.bossDroneGain?.gain.setTargetAtTime(0.0, t, 0.12);
      return;
    }

    const spdNorm = Math.max(0, Math.min(1.5, speed / 75));
    const noiseVol = 0.075 + spdNorm * 0.055 + (boosting ? 0.07 : 0) - (braking ? 0.02 : 0) + (cobra ? 0.035 : 0);
    const cutoff = 260 + spdNorm * 420 + (boosting ? 580 : 0) - (braking ? 110 : 0);
    this.engineNoiseFilter.frequency.setTargetAtTime(Math.max(120, cutoff), t, 0.06);
    this.engineNoiseGain.gain.setTargetAtTime(Math.max(0.02, noiseVol), t, 0.06);

    const pitch = 95 + spdNorm * 115 + (boosting ? 65 : 0) - (cobra ? 20 : 0);
    this.engineToneOsc.frequency.setTargetAtTime(pitch, t, 0.08);
    this.engineToneGain.gain.setTargetAtTime(0.022 + (boosting ? 0.024 : 0), t, 0.08);

    // Boss proximity drone
    if (bossKind === 'zeppelin' && bossDist < 260) {
      const prox = Math.max(0, 1 - bossDist / 260);
      this.bossDroneOsc.frequency.setTargetAtTime(48 + Math.sin(t * 9) * 3.5, t, 0.05);
      this.bossDroneGain.gain.setTargetAtTime(prox * 0.14, t, 0.12);
    } else if (bossKind === 'battleship' && bossDist < 280) {
      const prox = Math.max(0, 1 - bossDist / 280);
      this.bossDroneOsc.frequency.setTargetAtTime(36, t, 0.08);
      this.bossDroneGain.gain.setTargetAtTime(prox * 0.11, t, 0.15);
    } else {
      this.bossDroneGain.gain.setTargetAtTime(0.0, t, 0.15);
    }

    // Pulsing incoming SAM alarm
    if (samThreat && t - this.lastSamBeep > 0.24) {
      this.lastSamBeep = t;
      this.playTone(1380, 1020, 0.09, 'square', 0.075);
    } else if (!samThreat && locked && t - this.lastLockBeep > 0.16) {
      this.lastLockBeep = t;
      this.playTone(1680, 1680, 0.07, 'sine', 0.045);
    } else if (!samThreat && locking && t - this.lastLockBeep > 0.42) {
      this.lastLockBeep = t;
      this.playTone(980, 980, 0.06, 'sine', 0.032);
    }
  }

  playTone(fStart, fEnd, dur, type = 'sine', gainVal = 0.12, delay = 0) {
    if (!this.ensureContext()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t0 + dur);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + Math.min(0.012, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  playNoise(dur, filterFreq = 800, filterType = 'bandpass', gainVal = 0.15, endFreq = null, delay = 0) {
    if (!this.ensureContext() || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(Math.max(30, filterFreq), t0);
    if (endFreq !== null) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + dur);
    }
    filt.Q.value = 1.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.masterGain);
    src.start(t0, Math.random() * 1.2, dur + 0.03);
  }

  // ---- UI Sounds ----
  uiClick() {
    this.playTone(640, 920, 0.055, 'triangle', 0.08);
    this.playNoise(0.025, 2200, 'highpass', 0.045);
  }
  uiNav() {
    this.playTone(460, 520, 0.035, 'square', 0.03);
  }
  uiTab() {
    this.playTone(520, 760, 0.05, 'triangle', 0.065);
    this.playTone(760, 1020, 0.045, 'sine', 0.04, 0.035);
  }
  uiBack() {
    this.playTone(480, 260, 0.075, 'triangle', 0.07);
  }
  uiConfirmLaunch() {
    this.playTone(420, 620, 0.08, 'sawtooth', 0.07);
    this.playTone(620, 980, 0.14, 'triangle', 0.09, 0.06);
  }
  uiPause() {
    this.playTone(560, 340, 0.08, 'triangle', 0.07);
  }

  // ---- Weapons & Combat ----
  playBulletShot() {
    if (!this.ensureContext()) return;
    const t = this.ctx.currentTime;
    if (t - this.lastGunSound < 0.045) return;
    this.lastGunSound = t;
    const j = 0.92 + Math.random() * 0.16;
    // Crisp metallic autocannon thump + crack
    this.playTone(230 * j, 62, 0.075, 'sawtooth', 0.13);
    this.playNoise(0.065, 2600 * j, 'bandpass', 0.16, 480);
  }

  playMissileLaunch() {
    this.playTone(180, 52, 0.25, 'sawtooth', 0.12);
    this.playNoise(0.45, 2200, 'bandpass', 0.2, 420);
  }

  playMissileRecharge() {
    this.playTone(660, 660, 0.07, 'sine', 0.06);
    this.playTone(990, 990, 0.11, 'sine', 0.07, 0.08);
  }

  playFlareDeploy() {
    this.playNoise(0.18, 3200, 'highpass', 0.16, 800);
    this.playTone(420, 140, 0.12, 'triangle', 0.08);
  }

  playLockToggle(enabled) {
    if (enabled) {
      this.playTone(720, 1180, 0.08, 'sine', 0.07);
    } else {
      this.playTone(720, 380, 0.08, 'sine', 0.06);
    }
  }

  playHitConfirm() {
    if (!this.ensureContext()) return;
    const t = this.ctx.currentTime;
    if (t - this.lastBulletImpact < 0.05) return;
    this.lastBulletImpact = t;
    this.playTone(1250, 1780, 0.04, 'triangle', 0.065);
  }

  playPlayerDamage() {
    this.playTone(150, 42, 0.28, 'sawtooth', 0.22);
    this.playNoise(0.24, 650, 'lowpass', 0.24, 140);
  }

  playExplosion(scale = 1.0) {
    const s = Math.max(0.4, Math.min(3.5, scale));
    const dur = 0.38 + s * 0.26;
    this.playTone(120 / Math.sqrt(s), 26, dur * 0.9, 'sawtooth', Math.min(0.26, 0.12 + s * 0.055));
    this.playNoise(dur, 1100 / Math.sqrt(s), 'lowpass', Math.min(0.32, 0.16 + s * 0.065), 110);
  }

  playSplash(big = false) {
    this.playNoise(big ? 0.55 : 0.28, big ? 1200 : 1800, 'bandpass', big ? 0.2 : 0.11, 280);
  }

  playTrick(kind) {
    if (kind === 'cobra') {
      this.playNoise(0.38, 1200, 'bandpass', 0.12, 320);
      this.playTone(260, 140, 0.28, 'sine', 0.07);
    } else if (kind === 'turn180') {
      this.playNoise(0.34, 1800, 'bandpass', 0.14, 520);
      this.playTone(300, 620, 0.2, 'triangle', 0.06);
    } else {
      this.playNoise(0.22, 2100, 'bandpass', 0.11, 700);
    }
  }

  playSamLaunch() {
    this.playNoise(0.42, 1600, 'bandpass', 0.12, 340);
    this.playTone(460, 920, 0.18, 'square', 0.045);
  }

  // ---- Unique Boss Audio ----
  playBossSpawn(kind) {
    if (kind === 'zeppelin') {
      // Goliath Zeppelin: ominous twin brass airship horn
      this.playTone(116, 108, 1.35, 'sawtooth', 0.14);
      this.playTone(174, 162, 1.35, 'triangle', 0.11, 0.05);
      this.playNoise(1.2, 260, 'lowpass', 0.09, 140);
    } else {
      // Titan Battleship: monumental deep foghorn blast
      this.playTone(65, 58, 1.85, 'sawtooth', 0.20);
      this.playTone(97.5, 87, 1.75, 'sawtooth', 0.12, 0.04);
      this.playNoise(1.6, 180, 'lowpass', 0.11, 90);
    }
  }

  playBossCannon(kind) {
    if (kind === 'zeppelin') {
      // Deep flak thump
      this.playTone(145, 48, 0.18, 'square', 0.09);
      this.playNoise(0.16, 900, 'lowpass', 0.11, 220);
    } else {
      // Heavy battleship naval cannon boom
      this.playTone(96, 30, 0.34, 'sawtooth', 0.16);
      this.playNoise(0.32, 540, 'lowpass', 0.18, 95);
    }
  }

  playTitanMushroom() {
    this.playTone(90, 20, 2.2, 'sawtooth', 0.28);
    this.playNoise(2.4, 950, 'lowpass', 0.34, 65);
    this.playTone(48, 18, 2.6, 'sine', 0.25, 0.08);
  }

  // ---- Carrier Launch Intro Sequence Audio ----
  playCarrierDeckCue() {
    this.playTone(880, 880, 0.12, 'sine', 0.07);
    this.playTone(1174, 1174, 0.16, 'sine', 0.07, 0.14);
  }

  playCarrierSpool() {
    this.playTone(95, 340, 1.15, 'sawtooth', 0.08);
    this.playNoise(1.2, 420, 'bandpass', 0.14, 1450);
  }

  playCatapultLaunch() {
    this.playTone(160, 46, 0.55, 'sawtooth', 0.22);
    this.playNoise(1.35, 1900, 'bandpass', 0.28, 360);
    this.playTone(120, 460, 0.9, 'triangle', 0.08, 0.08);
  }

  // ---- Roguelite v2.0.0 Procedural Sound FX ----
  playXpPickup() {
    this.playTone(680, 980, 0.08, 'sine', 0.06);
  }

  playLevelUp() {
    this.playTone(523.25, 523.25, 0.14, 'triangle', 0.12, 0.0);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.12, 0.11);
    this.playTone(783.99, 783.99, 0.18, 'triangle', 0.14, 0.22);
    this.playTone(1046.5, 1046.5, 0.34, 'sine', 0.15, 0.34);
  }

  playWorkshopUpgrade() {
    this.playTone(420, 620, 0.09, 'square', 0.07, 0.0);
    this.playTone(620, 940, 0.14, 'triangle', 0.10, 0.07);
  }

  playWarpJump() {
    this.playTone(180, 980, 0.26, 'sawtooth', 0.14);
    this.playNoise(0.28, 1600, 'bandpass', 0.18, 280);
  }

  playTimeFreeze(active) {
    if (active) {
      this.playTone(520, 65, 0.55, 'sine', 0.22);
      this.playNoise(0.35, 900, 'lowpass', 0.14, 120);
    } else {
      this.playTone(85, 480, 0.32, 'sine', 0.14);
    }
  }

  playDavyLaunch() {
    this.playTone(110, 42, 0.65, 'sawtooth', 0.22);
    this.playNoise(0.75, 1100, 'lowpass', 0.24, 180);
  }

  playBombDrop() {
    this.playTone(640, 210, 0.28, 'sine', 0.09);
  }

  playShieldHit(broken = false) {
    if (broken) {
      this.playTone(740, 120, 0.42, 'sawtooth', 0.18);
      this.playNoise(0.3, 2400, 'highpass', 0.16, 400);
    } else {
      this.playTone(880, 440, 0.14, 'triangle', 0.12);
    }
  }

  playCritHit() {
    this.playTone(1240, 1760, 0.09, 'triangle', 0.11);
  }

  playGunshipFire() {
    this.playTone(125, 45, 0.18, 'square', 0.11);
    this.playNoise(0.14, 720, 'lowpass', 0.12, 180);
  }

  handleSimEvent(evt, playerPos = null) {
    if (!evt) return;
    const { type, payload } = evt;
    if (type === 'laser' || type === 'bullet') this.playBulletShot();
    else if (type === 'missile_launch') this.playMissileLaunch();
    else if (type === 'missile_recharged') this.playMissileRecharge();
    else if (type === 'flare' || type === 'flare_deploy') this.playFlareDeploy();
    else if (type === 'lock_toggle') this.playLockToggle(payload?.enabled);
    else if (type === 'hit') this.playHitConfirm();
    else if (type === 'crit_hit') this.playCritHit();
    else if (type === 'xp_pickup') this.playXpPickup();
    else if (type === 'level_up') this.playLevelUp();
    else if (type === 'warp_jump') this.playWarpJump();
    else if (type === 'time_freeze') this.playTimeFreeze(payload?.active);
    else if (type === 'davy_launch') this.playDavyLaunch();
    else if (type === 'bomb_drop') this.playBombDrop();
    else if (type === 'shield_hit') this.playShieldHit(payload?.broken);
    else if (type === 'gunship_fire') this.playGunshipFire();
    else if (type === 'player_damage') this.playPlayerDamage();
    else if (type === 'explosion') this.playExplosion(payload?.scale || 1.0);
    else if (type === 'water_splash') this.playSplash(payload?.big);
    else if (type === 'land_impact') this.playExplosion(payload?.big ? 1.4 : 0.7);
    else if (type === 'trick') this.playTrick(payload?.kind);
    else if (type === 'sam_launch') this.playSamLaunch();
    else if (type === 'boss_spawn') this.playBossSpawn(payload?.kind || payload?.boss);
    else if (type === 'boss_cannon') {
      if (playerPos && payload?.pos) {
        const d = Math.hypot(payload.pos[0] - playerPos[0], payload.pos[1] - playerPos[1], payload.pos[2] - playerPos[2]);
        if (d > 240) return;
      }
      this.playBossCannon(payload?.kind);
    } else if (type === 'mushroom_cloud') this.playTitanMushroom();
    else if (type === 'game_over') this.playExplosion(2.4);
  }
}
