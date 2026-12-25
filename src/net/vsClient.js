// Browser-safe WebSocket client with Mixed Content detection, connection timeout,
// checksum error reporting, and stale-socket protection.

import {
  buildLanInviteUrl,
  isMixedContentBlocked,
  parseJoinInput,
} from './joinCode.js';

const CONNECT_TIMEOUT_MS = 6500;

export class VSClient {
  constructor() {
    this.ws = null;
    this.connectTimer = null;
    this.playerId = null;
    this.isHost = false;
    this.connected = false;
    this.lastServerError = null;
    this.latestState = null;
    this.prevState = null;
    this.lobby = null;
    this.targetInfo = null;

    this.onWelcome = null;
    this.onLobby = null;
    this.onMatchStarted = null;
    this.onReturnToLobby = null;
    this.onState = null;
    this.onClose = null;
    this.onError = null;
    this.onMixedContent = null;
  }

  clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  connect(codeOrUrl, profile = {}) {
    const parsed = parseJoinInput(codeOrUrl);
    if (!parsed) {
      if (this.onError) this.onError('Ungültiger Beitrittscode oder IP:Port.');
      return false;
    }
    if (parsed.error) {
      if (this.onError) this.onError(parsed.error);
      return false;
    }

    // Detect HTTPS (e.g. GitHub Pages) -> unencrypted LAN ws:// Mixed Content browser block
    if (isMixedContentBlocked(parsed)) {
      const httpUrl = buildLanInviteUrl(parsed.host, parsed.port, parsed.rawCode || '');
      if (this.onMixedContent) {
        this.onMixedContent({ httpUrl, host: parsed.host, port: parsed.port, joinCode: parsed.rawCode || '' });
      } else if (this.onError) {
        this.onError(`Browser blockiert WLAN-WebSocket von HTTPS. Öffne direkt: ${httpUrl}`);
      }
      return false;
    }

    this.disconnect();
    this.targetInfo = parsed;
    this.lastServerError = null;

    let ws;
    try {
      ws = new WebSocket(parsed.url);
    } catch {
      if (this.onError) this.onError('Verbindung konnte nicht aufgebaut werden (Sicherheits-/Netzwerkfehler).');
      return false;
    }
    this.ws = ws;

    this.connectTimer = setTimeout(() => {
      if (this.ws !== ws || ws.readyState === WebSocket.OPEN) return;
      this.lastServerError = `Zeitüberschreitung bei ${parsed.host}:${parsed.port} — WLAN, IP-Adresse & Firewall prüfen (Port ${parsed.port}/TCP).`;
      try { ws.close(); } catch {}
      if (this.onError) this.onError(this.lastServerError);
    }, CONNECT_TIMEOUT_MS);

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      this.connected = true;
      if (profile.name || profile.team || profile.color) {
        this.send({ type: 'profile', ...profile });
      }
    });

    ws.addEventListener('message', (evt) => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
        this.isHost = Boolean(msg.isHost);
        if (this.onWelcome) this.onWelcome(msg);
      } else if (msg.type === 'lobby') {
        const prevPhase = this.lobby?.phase;
        this.lobby = msg;
        const me = (msg.players || []).find((p) => p.id === this.playerId);
        if (me) this.isHost = Boolean(me.isHost);
        if (this.onLobby) this.onLobby(msg);
        if (msg.phase === 'lobby' && (prevPhase === 'playing' || prevPhase === 'ended')) {
          if (this.onReturnToLobby) this.onReturnToLobby(msg);
        }
      } else if (msg.type === 'match_started') {
        this.prevState = null;
        this.latestState = null;
        if (this.onMatchStarted) this.onMatchStarted(msg);
      } else if (msg.type === 'snapshot') {
        this.prevState = this.latestState;
        this.latestState = msg.state;
        if (this.onState) this.onState(msg.state);
      } else if (msg.type === 'error') {
        this.lastServerError = msg.message || 'Serverfehler';
        if (this.onError) this.onError(this.lastServerError);
      }
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      const wasConnected = this.connected;
      this.connected = false;
      this.ws = null;
      if (!wasConnected && !this.lastServerError && this.onError) {
        this.onError(`Verbindung zu ${parsed.host}:${parsed.port} fehlgeschlagen (Host aktiv? Selbes WLAN? Firewall Port ${parsed.port}?).`);
      }
      if (this.onClose) this.onClose();
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      if (!this.lastServerError) {
        this.lastServerError = `Server ${parsed.host}:${parsed.port} nicht erreichbar (IP/Port/WLAN/Firewall prüfen).`;
        if (this.onError) this.onError(this.lastServerError);
      }
    });

    return true;
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  sendInput(input) {
    this.send({ type: 'input', input });
  }

  updateProfile(profile) {
    this.send({ type: 'profile', ...profile });
  }

  sendLoadout(config) {
    this.send({ type: 'loadout', config });
  }

  setRules(rules) {
    this.send({ type: 'set_rules', rules });
  }

  startMatch() {
    this.send({ type: 'start_match' });
  }

  backToLobby() {
    this.send({ type: 'back_to_lobby' });
  }

  disconnect() {
    this.clearConnectTimer();
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs) {
      try { oldWs.close(); } catch {}
    }
    this.connected = false;
    this.playerId = null;
    this.isHost = false;
    this.latestState = null;
    this.prevState = null;
    this.lobby = null;
  }
}
