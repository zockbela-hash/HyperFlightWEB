// VS Multiplayer Lobby, Host/Join Controls, LAN Discovery, Configurable Rules,
// In-Game Nametags, Killfeed, Match Scoreboard & Match-Over Debrief UI.

import { JET_PALETTE } from '../sim/vsSimulation.js';
import { vLen, vSub } from '../core/math3d.js';

export class VSUI {
  constructor(vsClient, { onMatchStart, onLeaveVS }) {
    this.client = vsClient;
    this.onMatchStart = onMatchStart;
    this.onLeaveVS = onLeaveVS;

    this.$ = (id) => document.getElementById(id);
    this.desktop = window.hyperflightDesktop || null;

    this.modal = this.$('vs-modal');
    this.vsHud = this.$('vs-hud');
    this.vsEnd = this.$('vs-end-screen');

    this.elName = this.$('vs-name-input');
    this.elSwatches = this.$('vs-color-swatches');
    this.elHostBtn = this.$('vs-btn-host');
    this.elStopBtn = this.$('vs-btn-stop-host');
    this.elHostInfo = this.$('vs-host-info');
    this.elJoinCodeBig = this.$('vs-join-code-display');
    this.elHostIp = this.$('vs-host-ip-display');
    this.elWebUrl = this.$('vs-web-url-display');
    this.elJoinInput = this.$('vs-join-input');
    this.elJoinBtn = this.$('vs-btn-join');
    this.elLanScanBtn = this.$('vs-btn-lan-scan');
    this.elLanList = this.$('vs-lan-list');
    this.elStatus = this.$('vs-status-msg');

    this.elSetupView = this.$('vs-setup-view');
    this.elLobbyView = this.$('vs-lobby-view');
    this.elRoster = this.$('vs-player-roster');
    this.elLobbyCode = this.$('vs-lobby-code');
    this.elRuleTeam = this.$('vs-rule-team');
    this.elRuleMax = this.$('vs-rule-max');
    this.elRuleKills = this.$('vs-rule-kills');
    this.elRuleTime = this.$('vs-rule-time');
    this.elRuleRespawn = this.$('vs-rule-respawn');
    this.elRuleAi = this.$('vs-rule-ai');
    this.elRuleSams = this.$('vs-rule-sams');
    this.elStartBtn = this.$('vs-btn-start-match');
    this.elWaitNote = this.$('vs-wait-host');

    this.elMatchBar = this.$('vs-match-bar');
    this.elKillfeed = this.$('vs-killfeed');
    this.elNametags = this.$('vs-nametags');
    this.elRespawnBanner = this.$('vs-respawn-banner');

    this.elEndTitle = this.$('vs-end-title');
    this.elEndTable = this.$('vs-end-table');
    this.elRematchBtn = this.$('vs-btn-rematch');

    this.profile = {
      name: localStorage.getItem('hyperflightweb_vs_name') || `PILOT-${Math.floor(10 + Math.random() * 89)}`,
      color: localStorage.getItem('hyperflightweb_vs_color') || JET_PALETTE[0],
      team: 'blue',
    };
    this.elName.value = this.profile.name;
    this.serverInfo = null;
    this.tagNodes = new Map();

    this.buildSwatches();
    this.bindEvents();
    this.wireClient();
  }

  buildSwatches() {
    this.elSwatches.innerHTML = '';
    for (const hex of JET_PALETTE) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch${this.profile.color === hex ? ' active' : ''}`;
      btn.style.background = hex;
      btn.addEventListener('click', () => {
        this.profile.color = hex;
        localStorage.setItem('hyperflightweb_vs_color', hex);
        this.elSwatches.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
        if (this.client.connected) this.client.updateProfile(this.profile);
      });
      this.elSwatches.appendChild(btn);
    }
  }

  bindEvents() {
    this.$('vs-btn-close').addEventListener('click', () => this.closeModal());
    this.elName.addEventListener('change', () => {
      this.profile.name = this.elName.value.trim().slice(0, 14).toUpperCase() || 'PILOT';
      this.elName.value = this.profile.name;
      localStorage.setItem('hyperflightweb_vs_name', this.profile.name);
      if (this.client.connected) this.client.updateProfile(this.profile);
    });

    // Host Server button (Electron embedded server)
    this.elHostBtn.addEventListener('click', async () => {
      if (!this.desktop) {
        this.setStatus('Hosten direkt in der App erfordert die Desktop-Version (.AppImage / .exe). Im Browser kannst du per Code/IP beitreten!', true);
        return;
      }
      this.setStatus('Starte integrierten VS-Server…');
      try {
        const info = await this.desktop.startServer({ roomName: `${this.profile.name}s RAUM` });
        this.serverInfo = info;
        this.elHostInfo.classList.remove('hidden');
        this.elStopBtn.classList.remove('hidden');
        this.elHostBtn.classList.add('hidden');
        this.elJoinCodeBig.textContent = info.joinCode;
        this.elHostIp.textContent = `${info.ip}:${info.port}`;
        this.elWebUrl.textContent = info.webUrl || `http://${info.ip}:3849`;
        this.setStatus(`Server aktiv! Verbinde Host…`);
        // Auto-join our own embedded server as Host
        this.client.connect(`127.0.0.1:${info.port}`, this.profile);
      } catch (err) {
        this.setStatus(`Fehler beim Starten: ${err?.message || err}`, true);
      }
    });

    this.elStopBtn.addEventListener('click', async () => {
      this.client.disconnect();
      if (this.desktop) await this.desktop.stopServer();
      this.serverInfo = null;
      this.elHostInfo.classList.add('hidden');
      this.elStopBtn.classList.add('hidden');
      this.elHostBtn.classList.remove('hidden');
      this.showSetupView();
      this.setStatus('Server gestoppt.');
    });

    this.$('vs-btn-copy-code').addEventListener('click', () => {
      const code = this.serverInfo?.joinCode || this.elLobbyCode.textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      this.setStatus(`Code kopiert: ${code}`);
    });

    this.$('vs-btn-copy-url').addEventListener('click', () => {
      const url = this.elWebUrl.textContent;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.setStatus(`iPad-Link kopiert: ${url}`);
    });

    this.elJoinBtn.addEventListener('click', () => {
      const raw = this.elJoinInput.value.trim();
      if (!raw) {
        this.setStatus('Bitte Beitrittscode oder IP:Port eingeben.', true);
        return;
      }
      this.setStatus('Verbinde…');
      this.client.connect(raw, this.profile);
    });

    this.elLanScanBtn.addEventListener('click', async () => {
      if (!this.desktop) {
        this.setStatus('Automatische LAN-Suche läuft in der Desktop-App. Im Browser bitte Code oder Link nutzen.', true);
        return;
      }
      this.setStatus('Suche Server im lokalen WLAN/LAN…');
      this.elLanList.innerHTML = '';
      const servers = await this.desktop.discoverLan();
      if (!servers.length) {
        this.setStatus('Keine Server im WLAN gefunden — stelle sicher, dass der Host „VS HOSTEN“ gestartet hat.');
        return;
      }
      this.setStatus(`${servers.length} Server gefunden!`);
      for (const s of servers) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'lan-server-row';
        row.innerHTML = `<strong>${s.roomName}</strong><span>${s.players}/${s.maxPlayers} · ${s.joinCode}</span>`;
        row.addEventListener('click', () => {
          this.elJoinInput.value = s.joinCode;
          this.client.connect(`${s.ip}:${s.port}`, this.profile);
        });
        this.elLanList.appendChild(row);
      }
    });

    // Rule change controls (Host only)
    const sendRules = () => {
      if (!this.client.isHost) return;
      this.client.setRules({
        teamMode: this.elRuleTeam.value,
        maxPlayers: Number(this.elRuleMax.value),
        killLimit: Number(this.elRuleKills.value),
        timeLimitSec: Number(this.elRuleTime.value),
        respawnSec: Number(this.elRuleRespawn.value),
        aiEnabled: this.elRuleAi.checked,
        samsEnabled: this.elRuleSams.checked,
      });
    };
    [this.elRuleTeam, this.elRuleMax, this.elRuleKills, this.elRuleTime, this.elRuleRespawn, this.elRuleAi, this.elRuleSams]
      .forEach((el) => el.addEventListener('change', sendRules));

    this.elStartBtn.addEventListener('click', () => this.client.startMatch());
    this.$('vs-btn-leave').addEventListener('click', () => {
      this.client.disconnect();
      this.showSetupView();
      this.setStatus('Verbindung getrennt.');
    });

    this.elRematchBtn.addEventListener('click', () => {
      this.vsEnd.classList.add('hidden');
      this.client.startMatch();
    });
    this.$('vs-btn-end-lobby').addEventListener('click', () => {
      this.vsEnd.classList.add('hidden');
      this.vsHud.classList.add('hidden');
      this.client.backToLobby();
      this.openModal();
      this.showLobbyView();
    });
    this.$('vs-btn-end-menu').addEventListener('click', () => {
      this.vsEnd.classList.add('hidden');
      this.vsHud.classList.add('hidden');
      this.client.disconnect();
      if (this.onLeaveVS) this.onLeaveVS();
    });
  }

  wireClient() {
    this.client.onWelcome = () => {
      this.setStatus('');
      this.showLobbyView();
    };
    this.client.onLobby = (lobby) => {
      this.renderLobby(lobby);
    };
    this.client.onMatchStarted = () => {
      this.modal.classList.add('hidden');
      this.vsEnd.classList.add('hidden');
      this.vsHud.classList.remove('hidden');
      if (this.onMatchStart) this.onMatchStart();
    };
    this.client.onError = (msg) => this.setStatus(msg, true);
    this.client.onClose = () => {
      this.vsHud.classList.add('hidden');
      this.showSetupView();
    };
  }

  setStatus(msg, isError = false) {
    this.elStatus.textContent = msg;
    this.elStatus.style.color = isError ? '#ff6b74' : '#2ee59d';
  }

  openModal(prefillCode = '') {
    this.modal.classList.remove('hidden');
    if (prefillCode) {
      this.elJoinInput.value = prefillCode;
      this.setStatus(`Beitrittscode erkannt — tippe auf VERBINDEN!`);
    }
    if (!this.desktop) {
      this.elHostBtn.querySelector('.host-sub')?.remove();
    }
    if (this.client.connected) this.showLobbyView();
    else this.showSetupView();
  }

  closeModal() {
    this.modal.classList.add('hidden');
  }

  showSetupView() {
    this.elSetupView.classList.remove('hidden');
    this.elLobbyView.classList.add('hidden');
  }

  showLobbyView() {
    this.elSetupView.classList.add('hidden');
    this.elLobbyView.classList.remove('hidden');
  }

  renderLobby(lobby) {
    this.elLobbyCode.textContent = this.serverInfo?.joinCode || lobby.joinCode || `${lobby.ip}:${lobby.port}`;
    const isHost = this.client.isHost;
    const r = lobby.rules || {};

    this.elRuleTeam.value = r.teamMode || 'ffa';
    this.elRuleMax.value = String(r.maxPlayers || 4);
    this.elRuleKills.value = String(r.killLimit ?? 10);
    this.elRuleTime.value = String(r.timeLimitSec ?? 180);
    this.elRuleRespawn.value = String(r.respawnSec ?? 3);
    this.elRuleAi.checked = Boolean(r.aiEnabled);
    this.elRuleSams.checked = Boolean(r.samsEnabled);

    [this.elRuleTeam, this.elRuleMax, this.elRuleKills, this.elRuleTime, this.elRuleRespawn, this.elRuleAi, this.elRuleSams]
      .forEach((el) => { el.disabled = !isHost; });

    this.elStartBtn.classList.toggle('hidden', !isHost);
    this.elWaitNote.classList.toggle('hidden', isHost);

    this.elRoster.innerHTML = '';
    for (const p of lobby.players || []) {
      const row = document.createElement('div');
      row.className = 'vs-roster-row';
      const teamBadge = r.teamMode === 'teams'
        ? `<button type="button" class="team-badge ${p.team}" data-pid="${p.id}">${p.team === 'blue' ? 'BLAU' : 'ROT'}</button>`
        : '';
      row.innerHTML = `
        <span class="roster-color" style="background:${p.color}"></span>
        <strong>${p.name}${p.isHost ? ' ★' : ''}</strong>
        ${teamBadge}
      `;
      const tb = row.querySelector('.team-badge');
      if (tb && p.id === this.client.playerId) {
        tb.addEventListener('click', () => {
          this.profile.team = p.team === 'blue' ? 'red' : 'blue';
          this.client.updateProfile(this.profile);
        });
      }
      this.elRoster.appendChild(row);
    }
  }

  updateHUD(state, myId, renderer) {
    if (!state) return;
    const me = state.players.find((p) => p.id === myId);
    const rules = state.rules || {};

    // Top-center match bar
    const remain = rules.timeLimitSec > 0 ? Math.max(0, Math.ceil(rules.timeLimitSec - state.matchTime)) : null;
    const timeStr = remain !== null
      ? `${String(Math.floor(remain / 60)).padStart(2, '0')}:${String(remain % 60).padStart(2, '0')}`
      : '∞';
    if (rules.teamMode === 'teams') {
      this.elMatchBar.innerHTML = `
        <span style="color:#38bdf8;">BLAU ${state.teamScore?.blue || 0}</span>
        <span>· ${timeStr} · ZIEL ${rules.killLimit || '∞'} ·</span>
        <span style="color:#ff4d4f;">${state.teamScore?.red || 0} ROT</span>
      `;
    } else {
      this.elMatchBar.innerHTML = `<span>FFA · ${timeStr} · KILLS ${me?.kills || 0}/${rules.killLimit || '∞'}</span>`;
    }

    // Killfeed
    this.elKillfeed.innerHTML = (state.killfeed || [])
      .map((f) => `<div class="kf-item" style="border-left-color:${f.color}">${f.text}</div>`)
      .join('');

    // Respawn banner
    if (me && !me.alive && !state.matchOver) {
      this.elRespawnBanner.classList.remove('hidden');
      this.elRespawnBanner.textContent = `ABGESCHOSSEN — RESPAWN IN ${Math.max(0, me.respawnTimer).toFixed(1)}s`;
    } else {
      this.elRespawnBanner.classList.add('hidden');
    }

    // 3D-to-2D Nametags & mini HP bars over remote pilots
    const seen = new Set();
    for (const p of state.players) {
      if (p.id === myId || !p.alive) continue;
      const proj = renderer.projectSimPoint([p.pos[0], p.pos[1] + 2.8, p.pos[2]]);
      if (!proj || !proj.inView) continue;
      seen.add(p.id);
      let node = this.tagNodes.get(p.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'vs-nametag';
        this.elNametags.appendChild(node);
        this.tagNodes.set(p.id, node);
      }
      const dist = me ? Math.round(vLen(vSub(p.pos, me.pos))) : 0;
      const ally = rules.teamMode === 'teams' && me && p.team === me.team;
      node.style.left = `${proj.x}px`;
      node.style.top = `${proj.y}px`;
      node.innerHTML = `
        <div class="nt-name" style="color:${ally ? '#38bdf8' : p.color}">${p.name} · ${dist}m</div>
        <div class="nt-hp"><div style="width:${Math.max(0, (p.hp / p.maxHp) * 100)}%;background:${ally ? '#38bdf8' : '#ff4d4f'}"></div></div>
      `;
    }
    for (const [id, node] of this.tagNodes.entries()) {
      if (!seen.has(id)) {
        node.remove();
        this.tagNodes.delete(id);
      }
    }

    // Match over screen
    if (state.matchOver) {
      this.showMatchEnd(state);
    }
  }

  showMatchEnd(state) {
    this.vsHud.classList.add('hidden');
    this.vsEnd.classList.remove('hidden');
    const w = state.winner;
    this.elEndTitle.textContent = w ? `SIEGER: ${w.name}` : 'MATCH BEENDET';
    this.elRematchBtn.classList.toggle('hidden', !this.client.isHost);

    const sorted = [...(state.players || [])].sort((a, b) => b.kills - a.kills || b.score - a.score);
    this.elEndTable.innerHTML = sorted
      .map((p, idx) => `
        <div class="vs-score-row">
          <span>#${idx + 1}</span>
          <strong style="color:${p.color}">${p.name}</strong>
          <span>${p.kills} K / ${p.deaths} D</span>
          <span>${p.score} PTS</span>
        </div>
      `).join('');
  }
}
