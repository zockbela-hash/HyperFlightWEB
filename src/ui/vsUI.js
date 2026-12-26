// VS Multiplayer Lobby, Host/Join Controls, offline QR Code, IP Adapter Switcher,
// HTTPS->LAN Mixed Content redirect banner, Configurable Rules, In-Game Nametags & Debrief UI.

import qrcode from 'qrcode-generator';
import { vLen, vSub } from '../core/math3d.js';
import { PARTS_BY_SLOT, PARTS_CATALOG, SLOT_META, SLOT_ORDER } from '../core/rogueliteCatalog.js';
import { isPrivateLanHost } from '../net/joinCode.js';
import { RogueliteState } from '../sim/rogueliteState.js';
import { JET_PALETTE } from '../sim/vsSimulation.js';

const VS_LOADOUT_STORAGE_KEY = 'hyperflightweb_vs_loadout_v1';

function makeQrDataUrl(text) {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createDataURL(5, 8);
  } catch {
    return '';
  }
}

export class VSUI {
  constructor(vsClient, { onMatchStart, onLeaveVS, onOpenWorkshop } = {}) {
    this.client = vsClient;
    this.onMatchStart = onMatchStart;
    this.onLeaveVS = onLeaveVS;
    this.onOpenWorkshop = onOpenWorkshop;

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
    this.elIpSelectWrap = this.$('vs-ip-select-wrap');
    this.elIpSelect = this.$('vs-ip-select');
    this.elWebUrl = this.$('vs-web-url-display');
    this.elQrImg = this.$('vs-qr-img');
    this.elJoinInput = this.$('vs-join-input');
    this.elJoinBtn = this.$('vs-btn-join');
    this.elThisHostBtn = this.$('vs-btn-join-origin');
    this.elLanScanBtn = this.$('vs-btn-lan-scan');
    this.elLanList = this.$('vs-lan-list');
    this.elMixedBanner = this.$('vs-mixed-banner');
    this.elMixedLink = this.$('vs-mixed-link');
    this.elHttpsNote = this.$('vs-https-note');
    this.elStatus = this.$('vs-status-msg');

    this.elSetupView = this.$('vs-setup-view');
    this.elLobbyView = this.$('vs-lobby-view');
    this.elLobbyHostBox = this.$('vs-lobby-host-box');
    this.elLobbyHostCode = this.$('vs-lobby-host-code');
    this.elLobbyWebUrl = this.$('vs-lobby-web-url');
    this.elLobbyQrImg = this.$('vs-lobby-qr-img');
    this.elOpenVsBtn = this.$('btn-open-vs');
    this.elRoster = this.$('vs-player-roster');
    this.elLobbyCode = this.$('vs-lobby-code');
    this.elRuleTeam = this.$('vs-rule-team');
    this.elRuleMax = this.$('vs-rule-max');
    this.elRuleKills = this.$('vs-rule-kills');
    this.elRuleTime = this.$('vs-rule-time');
    this.elRuleRespawn = this.$('vs-rule-respawn');
    this.elRuleMaxCap = this.$('vs-rule-maxcap');
    this.elRuleAi = this.$('vs-rule-ai');
    this.elRuleSams = this.$('vs-rule-sams');
    this.elLoadoutList = this.$('vs-loadout-list');
    this.elWorkshopBtn = this.$('vs-btn-workshop');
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
    this.isOriginLanHost = location.protocol === 'http:' && isPrivateLanHost(location.hostname);

    this.currentMaxCap = 0;
    this.vsRoguelite = new RogueliteState();
    this.loadSavedLoadout();

    this.buildSwatches();
    this.renderLoadoutList();
    this.setupBrowserHints();
    this.bindEvents();
    this.wireClient();
  }

  loadSavedLoadout() {
    try {
      const raw = localStorage.getItem(VS_LOADOUT_STORAGE_KEY);
      if (raw) {
        this.vsRoguelite.applyLoadoutConfig(JSON.parse(raw), this.currentMaxCap);
      }
    } catch {
      // Ignore malformed stored loadout
    }
  }

  saveAndSyncLoadout() {
    if (this.currentMaxCap > 0) {
      this.vsRoguelite.clampToCap(this.currentMaxCap);
    }
    const cfg = this.vsRoguelite.serializeLoadoutConfig();
    try {
      localStorage.setItem(VS_LOADOUT_STORAGE_KEY, JSON.stringify(cfg));
    } catch {}
    if (this.client.connected) {
      this.client.sendLoadout(cfg);
    }
  }

  renderLoadoutList() {
    if (!this.elLoadoutList) return;
    this.elLoadoutList.innerHTML = '';
    for (const slot of SLOT_ORDER) {
      const curPartId = this.vsRoguelite.loadout[slot] || '';
      const curPart = curPartId ? PARTS_CATALOG[curPartId] : null;
      const row = document.createElement('div');
      row.className = 'vs-loadout-item';

      const iconHtml = curPart
        ? `<img src="${curPart.icon}" alt="${curPart.name}" class="vs-lo-icon" />`
        : '<span class="vs-lo-icon empty">—</span>';
      const label = document.createElement('label');
      label.innerHTML = `<span class="vs-lo-head">${iconHtml}<span>${SLOT_META[slot].label}</span></span>`;

      const sel = document.createElement('select');
      const optNone = document.createElement('option');
      optNone.value = '';
      optNone.textContent = 'Basis (Standard)';
      sel.appendChild(optNone);
      for (const part of PARTS_BY_SLOT[slot] || []) {
        const opt = document.createElement('option');
        opt.value = part.id;
        opt.textContent = part.name;
        if (part.id === curPartId) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        this.vsRoguelite.setSlotPart(slot, sel.value || null);
        this.saveAndSyncLoadout();
        this.renderLoadoutList();
      });
      label.appendChild(sel);
      row.appendChild(label);
      this.elLoadoutList.appendChild(row);
    }
  }

  setupBrowserHints() {
    if (this.elHttpsNote) {
      this.elHttpsNote.classList.toggle('hidden', location.protocol !== 'https:');
    }
    if (this.elThisHostBtn) {
      this.elThisHostBtn.classList.toggle('hidden', Boolean(this.desktop) || !this.isOriginLanHost);
      if (this.isOriginLanHost) {
        this.elThisHostBtn.textContent = `DIESEM HOST BEITRETEN (${location.host})`;
      }
    }
    if (!this.desktop && this.elLanScanBtn) {
      this.elLanScanBtn.classList.add('hidden');
    }
  }

  syncVsMenuButton() {
    if (!this.elOpenVsBtn) return;
    const active = Boolean(this.serverInfo?.running || this.client.connected);
    this.elOpenVsBtn.innerHTML = active
      ? '<span class="btn-led green"></span>VS-LOBBY AKTIV'
      : '<span class="btn-led green"></span>VS-MODUS';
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

  updateHostPanel(info) {
    this.serverInfo = info;
    this.elHostInfo.classList.remove('hidden');
    this.elStopBtn.classList.remove('hidden');
    this.elHostBtn.classList.add('hidden');
    this.elJoinCodeBig.textContent = info.joinCode;
    this.elHostIp.textContent = `${info.ip}:${info.port}`;
    const webUrl = info.webUrl || `http://${info.ip}:${info.port}/`;
    this.elWebUrl.textContent = webUrl;

    const qrSrc = makeQrDataUrl(webUrl);
    if (this.elQrImg) {
      if (qrSrc) {
        this.elQrImg.src = qrSrc;
        this.elQrImg.classList.remove('hidden');
      } else {
        this.elQrImg.classList.add('hidden');
      }
    }

    // Mirror QR code + Join Code + URL right inside the Match-Start Lobby!
    if (this.elLobbyHostBox) {
      this.elLobbyHostBox.classList.remove('hidden');
      if (this.elLobbyHostCode) this.elLobbyHostCode.textContent = info.joinCode;
      if (this.elLobbyWebUrl) this.elLobbyWebUrl.textContent = webUrl;
      if (this.elLobbyQrImg && qrSrc) this.elLobbyQrImg.src = qrSrc;
    }

    if (this.elIpSelect && this.elIpSelectWrap) {
      const ips = info.ips || [];
      this.elIpSelectWrap.classList.toggle('hidden', ips.length < 2);
      if (ips.length >= 2) {
        this.elIpSelect.innerHTML = '';
        for (const item of ips) {
          const opt = document.createElement('option');
          opt.value = item.address;
          opt.textContent = `${item.name} · ${item.address}`;
          opt.selected = item.address === info.ip;
          this.elIpSelect.appendChild(opt);
        }
      }
    }
    this.syncVsMenuButton();
  }

  bindEvents() {
    this.$('vs-btn-close').addEventListener('click', () => this.closeModal());
    this.elName.addEventListener('change', () => {
      this.profile.name = this.elName.value.trim().slice(0, 14).toUpperCase() || 'PILOT';
      this.elName.value = this.profile.name;
      localStorage.setItem('hyperflightweb_vs_name', this.profile.name);
      if (this.client.connected) this.client.updateProfile(this.profile);
    });

    // Host Server button (Electron embedded single-port HTTP+WS server)
    this.elHostBtn.addEventListener('click', async () => {
      if (!this.desktop) {
        this.setStatus('Hosten direkt in der App erfordert die Desktop-Version (.AppImage / .exe). Auf Handy/iPad einfach per QR-Code oder Link vom Host beitreten!', true);
        return;
      }
      this.hideMixedBanner();
      this.setStatus('Starte integrierten VS-Server…');
      try {
        const info = await this.desktop.startServer({ roomName: `${this.profile.name}s RAUM` });
        this.updateHostPanel(info);
        this.setStatus('Server aktiv! Verbinde Host…');
        this.client.connect(`127.0.0.1:${info.port}`, this.profile);
      } catch (err) {
        this.setStatus(`Fehler beim Starten: ${err?.message || err}`, true);
      }
    });

    this.elIpSelect?.addEventListener('change', async () => {
      if (!this.desktop?.switchIp) return;
      const info = await this.desktop.switchIp(this.elIpSelect.value);
      if (info?.running) {
        this.updateHostPanel(info);
        this.setStatus(`Netzwerk-Adresse gewechselt: ${info.ip}:${info.port} (neuer Code: ${info.joinCode})`);
      }
    });

    this.elStopBtn.addEventListener('click', async () => {
      await this.stopHosting();
    });

    this.$('vs-lobby-stop-host')?.addEventListener('click', async () => {
      await this.stopHosting();
    });

    this.$('vs-lobby-copy-code')?.addEventListener('click', () => {
      const code = this.serverInfo?.joinCode || this.elLobbyCode.textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      this.setStatus(`Code kopiert: ${code}`);
    });

    this.$('vs-lobby-copy-url')?.addEventListener('click', () => {
      const url = this.elLobbyWebUrl?.textContent || this.elWebUrl.textContent;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.setStatus(`Link kopiert: ${url}`);
    });

    this.$('vs-btn-copy-code').addEventListener('click', () => {
      const code = this.serverInfo?.joinCode || this.elLobbyCode.textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      this.setStatus(`Code kopiert: ${code}`);
    });

    this.$('vs-btn-copy-url').addEventListener('click', () => {
      const url = this.elWebUrl.textContent;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.setStatus(`Link kopiert: ${url}`);
    });

    this.elJoinBtn.addEventListener('click', () => {
      const raw = this.elJoinInput.value.trim();
      if (!raw) {
        this.setStatus('Bitte Beitrittscode oder IP:Port eingeben.', true);
        return;
      }
      this.hideMixedBanner();
      this.setStatus('Verbinde…');
      this.client.connect(raw, this.profile);
    });

    this.elJoinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.elJoinBtn.click();
      }
    });

    this.elThisHostBtn?.addEventListener('click', () => {
      this.hideMixedBanner();
      this.setStatus(`Verbinde mit ${location.host}…`);
      this.client.connect(location.host, this.profile);
    });

    this.elLanScanBtn.addEventListener('click', async () => {
      if (!this.desktop) {
        this.setStatus('Automatische LAN-Suche läuft in der Desktop-App. Im Browser bitte QR-Code oder Host-Link nutzen.', true);
        return;
      }
      this.setStatus('Suche Server im lokalen WLAN/LAN…');
      this.elLanList.innerHTML = '';
      const servers = await this.desktop.discoverLan();
      if (!servers.length) {
        this.setStatus('Keine Server im WLAN gefunden — stelle sicher, dass der Host „SERVER STARTEN“ gedrückt hat.');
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
          this.hideMixedBanner();
          this.setStatus('Verbinde…');
          this.client.connect(s.joinCode, this.profile);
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
        maxWorkshopLevel: Number(this.elRuleMaxCap?.value || 0),
        aiEnabled: this.elRuleAi.checked,
        samsEnabled: this.elRuleSams.checked,
      });
    };
    [
      this.elRuleTeam,
      this.elRuleMax,
      this.elRuleKills,
      this.elRuleTime,
      this.elRuleRespawn,
      this.elRuleMaxCap,
      this.elRuleAi,
      this.elRuleSams,
    ]
      .filter(Boolean)
      .forEach((el) => el.addEventListener('change', sendRules));

    this.elWorkshopBtn?.addEventListener('click', () => {
      this.onOpenWorkshop?.(this.vsRoguelite, {
        unlimited: true,
        maxCap: this.currentMaxCap,
      });
    });

    this.elStartBtn.addEventListener('click', () => {
      this.saveAndSyncLoadout();
      this.client.startMatch();
    });
    this.$('vs-btn-leave').addEventListener('click', () => {
      this.client.disconnect();
      this.showSetupView();
      this.setStatus('Verbindung getrennt.');
    });

    this.elRematchBtn.addEventListener('click', () => {
      this.vsEnd.classList.add('hidden');
      this.saveAndSyncLoadout();
      this.client.startMatch();
    });
    this.$('vs-btn-end-lobby').addEventListener('click', () => {
      this.vsEnd.classList.add('hidden');
      this.vsHud.classList.add('hidden');
      if (this.client.isHost) this.client.backToLobby();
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

  async stopHosting() {
    this.client.disconnect();
    if (this.desktop) await this.desktop.stopServer();
    this.serverInfo = null;
    this.elHostInfo.classList.add('hidden');
    this.elLobbyHostBox?.classList.add('hidden');
    this.elStopBtn.classList.add('hidden');
    this.elHostBtn.classList.remove('hidden');
    this.showSetupView();
    this.syncVsMenuButton();
    this.setStatus('Server gestoppt.');
  }

  hideMixedBanner() {
    this.elMixedBanner?.classList.add('hidden');
  }

  showMixedBanner(httpUrl, host, port) {
    if (this.elMixedLink) {
      this.elMixedLink.href = httpUrl;
      this.elMixedLink.textContent = `→ ${host}:${port} DIREKT ÖFFNEN`;
    }
    this.elMixedBanner?.classList.remove('hidden');
    this.setStatus(
      `HTTPS blockiert direkte WLAN-Verbindungen (Mixed Content). Tippe auf den Button unten, um ${host}:${port} über HTTP zu öffnen!`,
      true,
    );
  }

  wireClient() {
    this.client.onWelcome = () => {
      this.hideMixedBanner();
      this.setStatus('');
      this.syncVsMenuButton();
      this.saveAndSyncLoadout();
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
    this.client.onReturnToLobby = () => {
      this.vsEnd.classList.add('hidden');
      this.vsHud.classList.add('hidden');
      this.openModal();
      this.showLobbyView();
    };
    this.client.onMixedContent = ({ httpUrl, host, port }) => {
      this.showMixedBanner(httpUrl, host, port);
    };
    this.client.onError = (msg) => this.setStatus(msg, true);
    this.client.onClose = () => {
      const wasInMatch = !this.vsHud.classList.contains('hidden');
      this.vsHud.classList.add('hidden');
      this.vsEnd?.classList.add('hidden');
      this.syncVsMenuButton();
      this.showSetupView();
      if (wasInMatch) {
        if (this.onLeaveVS) this.onLeaveVS();
        this.openModal();
        this.setStatus('Verbindung zum VS-Server verloren.', true);
      }
    };
  }

  setStatus(msg, isError = false) {
    this.elStatus.textContent = msg;
    this.elStatus.style.color = isError ? '#ff6b74' : '#2ee59d';
  }

  openModal(prefillCode = '', { autoConnect = false } = {}) {
    this.modal.classList.remove('hidden');
    if (prefillCode) {
      this.elJoinInput.value = prefillCode;
      if (autoConnect && !this.client.connected) {
        this.hideMixedBanner();
        this.setStatus(`Verbinde automatisch mit ${prefillCode}…`);
        this.client.connect(prefillCode, this.profile);
      } else {
        this.setStatus('Beitrittscode erkannt — tippe auf VERBINDEN!');
      }
    } else if (this.serverInfo?.running && !this.client.connected) {
      // Host accidentally disconnected/backed out: immediately reconnect to their running server!
      this.setStatus('Verbinde erneut mit laufendem Server…');
      this.client.connect(`127.0.0.1:${this.serverInfo.port}`, this.profile);
    }
    this.syncVsMenuButton();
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
    const nextCap = Math.max(0, Number(r.maxWorkshopLevel ?? 0));
    if (this.elRuleMaxCap) this.elRuleMaxCap.value = String(nextCap);
    this.elRuleAi.checked = Boolean(r.aiEnabled);
    this.elRuleSams.checked = Boolean(r.samsEnabled);

    if (nextCap !== this.currentMaxCap) {
      this.currentMaxCap = nextCap;
      if (this.currentMaxCap > 0) {
        this.vsRoguelite.clampToCap(this.currentMaxCap);
        this.saveAndSyncLoadout();
      }
    }
    if (this.elWorkshopBtn) {
      this.elWorkshopBtn.innerHTML = this.currentMaxCap > 0
        ? `<span class="btn-led green"></span>WERKSTATT (MAX LV ${this.currentMaxCap})`
        : '<span class="btn-led green"></span>WERKSTATT (∞ SETS)';
    }

    [
      this.elRuleTeam,
      this.elRuleMax,
      this.elRuleKills,
      this.elRuleTime,
      this.elRuleRespawn,
      this.elRuleMaxCap,
      this.elRuleAi,
      this.elRuleSams,
    ]
      .filter(Boolean)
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

    this.elKillfeed.innerHTML = (state.killfeed || [])
      .map((f) => `<div class="kf-item" style="border-left-color:${f.color}">${f.text}</div>`)
      .join('');

    if (me && !me.alive && !state.matchOver) {
      this.elRespawnBanner.classList.remove('hidden');
      this.elRespawnBanner.textContent = `ABGESCHOSSEN — RESPAWN IN ${Math.max(0, me.respawnTimer).toFixed(1)}s`;
    } else {
      this.elRespawnBanner.classList.add('hidden');
    }

    const seen = new Set();
    for (const p of state.players) {
      if (p.id === myId || !p.alive) continue;
      const proj = renderer.projectSimPoint([p.pos[0], p.pos[1] + 2.8, p.pos[2]]);
      if (!proj || !proj.inView) continue;
      const dist = me ? Math.round(vLen(vSub(p.pos, me.pos))) : 0;
      const ally = rules.teamMode === 'teams' && me && p.team === me.team;
      if (!ally && p.hasStealth && me && dist > (p.stealthDist || 9999)) continue;
      seen.add(p.id);
      let node = this.tagNodes.get(p.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'vs-nametag';
        this.elNametags.appendChild(node);
        this.tagNodes.set(p.id, node);
      }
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
