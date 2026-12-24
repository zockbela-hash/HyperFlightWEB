// Browser-safe WebSocket client for connecting to an embedded Electron VS server
// or standalone `node server/vsServer.js` host.

import { parseJoinInput } from './joinCode.js';

export class VSClient {
  constructor() {
    this.ws = null;
    this.playerId = null;
    this.isHost = false;
    this.connected = false;
    this.latestState = null;
    this.prevState = null;
    this.lobby = null;

    this.onWelcome = null;
    this.onLobby = null;
    this.onMatchStarted = null;
    this.onState = null;
    this.onClose = null;
    this.onError = null;
  }

  connect(codeOrUrl, profile = {}) {
    const parsed = parseJoinInput(codeOrUrl);
    if (!parsed) {
      if (this.onError) this.onError('Ungültiger Beitrittscode oder IP:Port.');
      return false;
    }

    this.disconnect();
    let ws;
    try {
      ws = new WebSocket(parsed.url);
    } catch {
      if (this.onError) this.onError('Verbindung konnte nicht aufgebaut werden.');
      return false;
    }
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.connected = true;
      if (profile.name || profile.team || profile.color) {
        this.send({ type: 'profile', ...profile });
      }
    });

    ws.addEventListener('message', (evt) => {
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
        this.lobby = msg;
        const me = (msg.players || []).find((p) => p.id === this.playerId);
        if (me) this.isHost = Boolean(me.isHost);
        if (this.onLobby) this.onLobby(msg);
      } else if (msg.type === 'match_started') {
        this.prevState = null;
        this.latestState = null;
        if (this.onMatchStarted) this.onMatchStarted(msg);
      } else if (msg.type === 'snapshot') {
        this.prevState = this.latestState;
        this.latestState = msg.state;
        if (this.onState) this.onState(msg.state);
      } else if (msg.type === 'error') {
        if (this.onError) this.onError(msg.message || 'Serverfehler');
      }
    });

    ws.addEventListener('close', () => {
      this.connected = false;
      this.ws = null;
      if (this.onClose) this.onClose();
    });

    ws.addEventListener('error', () => {
      if (this.onError) this.onError('Server nicht erreichbar (IP/Port/WLAN prüfen).');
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
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.playerId = null;
    this.isHost = false;
    this.latestState = null;
    this.prevState = null;
  }
}
