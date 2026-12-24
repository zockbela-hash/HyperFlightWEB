// Integrated HyperFlightWEB VS WebSocket Server + LAN UDP Auto-Discovery.
// Runs embedded inside Electron's main process OR standalone via: node server/vsServer.js

import dgram from 'node:dgram';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { encodeJoinCode } from '../src/net/joinCode.js';
import { DEFAULT_VS_RULES, JET_PALETTE, VSSimulation } from '../src/sim/vsSimulation.js';

export const DEFAULT_VS_PORT = 3847;
export const DISCOVERY_PORT = 3848;
const TICK_HZ = 30;
const SNAPSHOT_HZ = 20;

export function getLocalIPv4Addresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        out.push({ name, address: ni.address });
      }
    }
  }
  return out;
}

export class HyperFlightVSServer {
  constructor({ port = DEFAULT_VS_PORT, roomName = 'HYPERFLIGHT VS' } = {}) {
    this.port = port;
    this.roomName = roomName;
    this.wss = null;
    this.udp = null;
    this.clients = new Map(); // playerId -> { ws, id, name, team, color, isHost }
    this.phase = 'lobby';     // 'lobby' | 'playing' | 'ended'
    this.rules = { ...DEFAULT_VS_RULES };
    this.sim = new VSSimulation(this.rules);
    this.nextPlayerId = 1;
    this.tickTimer = null;
    this.snapAcc = 0;
    this.lastTick = Date.now();
    this.primaryIp = '127.0.0.1';
    this.joinCode = '';
  }

  start() {
    return new Promise((resolve, reject) => {
      if (this.wss) {
        resolve(this.getInfo());
        return;
      }

      const ips = getLocalIPv4Addresses();
      this.primaryIp = ips[0]?.address || '127.0.0.1';

      const wss = new WebSocketServer({ port: this.port, host: '0.0.0.0' });
      wss.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && this.port !== 0) {
          this.port = 0; // fallback to free ephemeral port
          this.start().then(resolve, reject);
        } else {
          reject(err);
        }
      });

      wss.once('listening', () => {
        this.wss = wss;
        const addr = wss.address();
        this.port = typeof addr === 'object' && addr ? addr.port : this.port;
        this.joinCode = encodeJoinCode(this.primaryIp, this.port) || '';

        wss.on('connection', (ws) => this.handleConnection(ws));
        this.startLoop();
        this.startDiscoveryResponder();
        resolve(this.getInfo());
      });
    });
  }

  stop() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.udp) {
      try {
        this.udp.close();
      } catch {}
      this.udp = null;
    }
    if (this.wss) {
      for (const c of this.clients.values()) {
        try {
          c.ws.close();
        } catch {}
      }
      this.clients.clear();
      try {
        this.wss.close();
      } catch {}
      this.wss = null;
    }
    this.phase = 'lobby';
  }

  startDiscoveryResponder() {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => {
        // Non-fatal if UDP port unavailable
      });
      sock.on('message', (msg, rinfo) => {
        if (msg.toString('utf8').trim() !== 'HFWEB_DISCOVER') return;
        const payload = JSON.stringify({
          type: 'HFWEB_OFFER',
          roomName: this.roomName,
          ip: this.primaryIp,
          port: this.port,
          joinCode: this.joinCode,
          players: this.clients.size,
          maxPlayers: this.rules.maxPlayers,
          phase: this.phase,
          teamMode: this.rules.teamMode,
        });
        sock.send(payload, rinfo.port, rinfo.address);
      });
      sock.bind(DISCOVERY_PORT);
      this.udp = sock;
    } catch {
      // Ignore discovery errors
    }
  }

  getInfo() {
    return {
      running: Boolean(this.wss),
      ip: this.primaryIp,
      ips: getLocalIPv4Addresses(),
      port: this.port,
      joinCode: this.joinCode,
      roomName: this.roomName,
      phase: this.phase,
      rules: this.rules,
      players: this.getLobbyPlayers(),
    };
  }

  getLobbyPlayers() {
    return Array.from(this.clients.values()).map((c) => ({
      id: c.id,
      name: c.name,
      team: c.team,
      color: c.color,
      isHost: c.isHost,
    }));
  }

  broadcast(msgObj) {
    const raw = JSON.stringify(msgObj);
    for (const c of this.clients.values()) {
      if (c.ws.readyState === 1) c.ws.send(raw);
    }
  }

  broadcastLobby() {
    this.broadcast({
      type: 'lobby',
      phase: this.phase,
      joinCode: this.joinCode,
      port: this.port,
      ip: this.primaryIp,
      rules: this.rules,
      players: this.getLobbyPlayers(),
    });
  }

  handleConnection(ws) {
    if (this.clients.size >= this.rules.maxPlayers) {
      ws.send(JSON.stringify({ type: 'error', message: 'SERVER VOLL!' }));
      ws.close();
      return;
    }

    const id = this.nextPlayerId++;
    const isHost = this.clients.size === 0;
    const client = {
      id,
      ws,
      name: `PILOT-${id}`,
      team: this.pickBalancedTeam(),
      color: JET_PALETTE[(id - 1) % JET_PALETTE.length],
      isHost,
    };
    this.clients.set(id, client);

    ws.send(JSON.stringify({
      type: 'welcome',
      playerId: id,
      isHost,
      joinCode: this.joinCode,
      ip: this.primaryIp,
      port: this.port,
      phase: this.phase,
      rules: this.rules,
    }));

    if (this.phase === 'playing') {
      this.sim.addPlayer(id, client.name, client.team, client.color);
    }
    this.broadcastLobby();

    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      this.handleMessage(client, msg);
    });

    ws.on('close', () => {
      this.clients.delete(id);
      this.sim.removePlayer(id);
      // Promote next player to host if host left
      if (client.isHost && this.clients.size > 0) {
        const next = this.clients.values().next().value;
        next.isHost = true;
      }
      if (this.clients.size === 0) this.phase = 'lobby';
      this.broadcastLobby();
    });
  }

  pickBalancedTeam() {
    let blue = 0;
    let red = 0;
    for (const c of this.clients.values()) {
      if (c.team === 'blue') blue++;
      else red++;
    }
    return blue <= red ? 'blue' : 'red';
  }

  handleMessage(client, msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'profile') {
      if (typeof msg.name === 'string' && msg.name.trim()) {
        client.name = msg.name.trim().slice(0, 14).toUpperCase();
      }
      if (msg.team === 'blue' || msg.team === 'red') {
        client.team = msg.team;
      }
      if (typeof msg.color === 'string' && msg.color.startsWith('#')) {
        client.color = msg.color;
      }
      this.broadcastLobby();
      return;
    }

    if (msg.type === 'set_rules' && client.isHost) {
      this.rules = { ...this.rules, ...(msg.rules || {}) };
      this.sim.setRules(this.rules);
      this.rules = { ...this.sim.rules };
      this.broadcastLobby();
      return;
    }

    if (msg.type === 'start_match' && client.isHost) {
      this.startMatch();
      return;
    }

    if (msg.type === 'back_to_lobby' && client.isHost) {
      this.phase = 'lobby';
      this.broadcastLobby();
      return;
    }

    if (msg.type === 'input' && this.phase === 'playing') {
      this.sim.setInput(client.id, msg.input);
    }
  }

  startMatch() {
    this.sim = new VSSimulation(this.rules);
    for (const c of this.clients.values()) {
      this.sim.addPlayer(c.id, c.name, c.team, c.color);
    }
    this.sim.resetMatch();
    this.phase = 'playing';
    this.broadcast({ type: 'match_started', rules: this.rules });
    this.broadcastLobby();
  }

  startLoop() {
    this.lastTick = Date.now();
    this.tickTimer = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - this.lastTick) / 1000));
      this.lastTick = now;

      if (this.phase === 'playing') {
        this.sim.step(dt);
        this.snapAcc += dt;
        if (this.snapAcc >= 1 / SNAPSHOT_HZ) {
          this.snapAcc = 0;
          this.broadcast({ type: 'snapshot', state: this.sim.getSnapshot() });
        }
        if (this.sim.matchOver) {
          this.phase = 'ended';
          this.broadcast({ type: 'snapshot', state: this.sim.getSnapshot() });
          this.broadcastLobby();
        }
      }
    }, Math.round(1000 / TICK_HZ));
  }
}

/** Discovers running HyperFlightWEB VS servers on the local Wi-Fi/LAN via UDP broadcast. */
export function discoverLanServers(timeoutMs = 1100) {
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => {
      try { sock.close(); } catch {}
      resolve([]);
    });
    sock.on('message', (msg) => {
      try {
        const data = JSON.parse(msg.toString('utf8'));
        if (data.type === 'HFWEB_OFFER' && data.ip && data.port) {
          found.set(`${data.ip}:${data.port}`, data);
        }
      } catch {}
    });
    sock.bind(() => {
      try {
        sock.setBroadcast(true);
        const buf = Buffer.from('HFWEB_DISCOVER');
        sock.send(buf, 0, buf.length, DISCOVERY_PORT, '255.255.255.255');
      } catch {}
    });
    setTimeout(() => {
      try { sock.close(); } catch {}
      resolve(Array.from(found.values()));
    }, timeoutMs);
  });
}

// Standalone CLI execution: `node server/vsServer.js`
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT) || DEFAULT_VS_PORT;
  const srv = new HyperFlightVSServer({ port });
  srv.start().then((info) => {
    console.log(`[HyperFlightWEB VS] Server aktiv auf ws://${info.ip}:${info.port}`);
    console.log(`[HyperFlightWEB VS] Beitrittscode: ${info.joinCode}`);
  }).catch((err) => {
    console.error('[HyperFlightWEB VS] Fehler beim Start:', err);
    process.exit(1);
  });
}
