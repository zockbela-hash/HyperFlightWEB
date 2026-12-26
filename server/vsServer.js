// Unified HyperFlightWEB VS Server: HTTP (serves web client + /api/vs-info) + WebSocket + UDP LAN Discovery
// all bound to the SAME single port (default 3847) so Steam Deck, iPad, Android & Windows connect cleanly!

import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  buildLanInviteUrl,
  encodeJoinCode,
  generateSessionPin,
} from '../src/net/joinCode.js';
import { DEFAULT_VS_RULES, JET_PALETTE, VSSimulation } from '../src/sim/vsSimulation.js';

export const DEFAULT_VS_PORT = 3847;
export const DISCOVERY_PORT = 3848;
const TICK_HZ = 60;
const SNAPSHOT_HZ = 30;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.join(__dirname, '..', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

function scoreInterface(name, address) {
  const n = name.toLowerCase();
  let score = 0;

  // Strongly deprioritize virtual / container / VPN adapters that phones on Wi-Fi cannot reach
  if (/(docker|veth|virbr|^br-|cni|flannel|podman|tun|tap|wg|tailscale|zerotier|ham|vmnet|vboxnet|hyper-v|wsl|dummy)/.test(n)) {
    score -= 100;
  }
  // Prefer real Wi-Fi / Ethernet adapters (Linux, Steam Deck, macOS, Windows)
  if (/(wlan|wlp|wifi|wi-fi|airport)/.test(n)) score += 60;
  else if (/(eth|enp|eno|ens|^en\d|ethernet)/.test(n)) score += 45;

  // Prefer standard home LAN IPv4 subnets
  if (address.startsWith('192.168.')) score += 40;
  else if (address.startsWith('10.')) score += 25;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 10;
  else if (address.startsWith('169.254.')) score -= 80; // link-local fallback

  return score;
}

export function getLocalIPv4Addresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      const fam = ni.family === 'IPv4' || ni.family === 4;
      if (fam && !ni.internal) {
        out.push({ name, address: ni.address, score: scoreInterface(name, ni.address) });
      }
    }
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return out.map(({ name, address }) => ({ name, address }));
}

export class HyperFlightVSServer {
  constructor({ port = DEFAULT_VS_PORT, roomName = 'HYPERFLIGHT VS', staticDir = DEFAULT_DIST_DIR } = {}) {
    this.port = port;
    this.roomName = roomName;
    this.staticDir = staticDir;
    this.httpServer = null;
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
    this.sessionPin = 0;
    this.joinCode = '';
  }

  setPrimaryIp(ip) {
    const valid = getLocalIPv4Addresses().some((entry) => entry.address === ip) || ip === '127.0.0.1';
    if (!valid) return this.getInfo();
    this.primaryIp = ip;
    this.joinCode = encodeJoinCode(this.primaryIp, this.port, this.sessionPin) || '';
    this.broadcastLobby();
    return this.getInfo();
  }

  handleHttpRequest(req, res) {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const cleanPath = decodeURIComponent(reqUrl.pathname || '/');

    if (cleanPath === '/api/vs-info') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ ok: true, ...this.getInfo() }));
      return;
    }

    if (!this.staticDir || !fs.existsSync(this.staticDir)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`HyperFlightWEB VS Server aktiv (${this.joinCode}). Baue dist/ mit "npm run build" für den Web-Client.`);
      return;
    }

    const safeRel = path.normalize(cleanPath === '/' ? 'index.html' : cleanPath).replace(/^(\.\.(\/|\\|$))+/, '');
    let filePath = path.join(this.staticDir, safeRel);
    if (!filePath.startsWith(this.staticDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(this.staticDir, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(filePath).pipe(res);
  }

  start() {
    return new Promise((resolve, reject) => {
      if (this.wss && this.httpServer) {
        resolve(this.getInfo());
        return;
      }

      const ips = getLocalIPv4Addresses();
      this.primaryIp = ips[0]?.address || '127.0.0.1';
      this.sessionPin = generateSessionPin();

      const httpServer = http.createServer((req, res) => this.handleHttpRequest(req, res));

      const onListenError = (err) => {
        if (err.code === 'EADDRINUSE' && this.port !== 0) {
          this.port = 0; // fallback to free ephemeral port
          httpServer.close();
          this.start().then(resolve, reject);
        } else {
          reject(err);
        }
      };

      httpServer.once('error', onListenError);
      httpServer.listen(this.port, '0.0.0.0', () => {
        httpServer.removeListener('error', onListenError);
        this.httpServer = httpServer;
        const addr = httpServer.address();
        this.port = typeof addr === 'object' && addr ? addr.port : this.port;
        this.joinCode = encodeJoinCode(this.primaryIp, this.port, this.sessionPin) || '';

        const wss = new WebSocketServer({ server: httpServer, perMessageDeflate: false });
        this.wss = wss;

        wss.on('connection', (ws, req) => this.handleConnection(ws, req));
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
      try { this.udp.close(); } catch {}
      this.udp = null;
    }
    if (this.wss) {
      for (const c of this.clients.values()) {
        try { c.ws.close(); } catch {}
      }
      this.clients.clear();
      try { this.wss.close(); } catch {}
      this.wss = null;
    }
    if (this.httpServer) {
      try { this.httpServer.close(); } catch {}
      this.httpServer = null;
    }
    this.phase = 'lobby';
    this.sessionPin = 0;
    this.joinCode = '';
  }

  startDiscoveryResponder() {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => {});
      sock.on('message', (msg, rinfo) => {
        if (msg.toString('utf8').trim() !== 'HFWEB_DISCOVER') return;
        const payload = JSON.stringify({
          type: 'HFWEB_OFFER',
          roomName: this.roomName,
          ip: this.primaryIp,
          port: this.port,
          joinCode: this.joinCode,
          webUrl: buildLanInviteUrl(this.primaryIp, this.port, this.joinCode),
          players: this.clients.size,
          maxPlayers: this.rules.maxPlayers,
          phase: this.phase,
          teamMode: this.rules.teamMode,
        });
        sock.send(payload, rinfo.port, rinfo.address);
      });
      sock.bind(DISCOVERY_PORT);
      this.udp = sock;
    } catch {}
  }

  getInfo() {
    const ips = getLocalIPv4Addresses();
    const webUrl = this.joinCode ? buildLanInviteUrl(this.primaryIp, this.port, this.joinCode) : '';
    return {
      running: Boolean(this.wss && this.httpServer),
      ip: this.primaryIp,
      ips,
      port: this.port,
      sessionPin: this.sessionPin,
      joinCode: this.joinCode,
      webUrl,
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
      webUrl: this.joinCode ? buildLanInviteUrl(this.primaryIp, this.port, this.joinCode) : '',
      rules: this.rules,
      players: this.getLobbyPlayers(),
    });
  }

  handleConnection(ws, req) {
    // Reject stale join codes whose embedded session PIN does not match the current server run
    try {
      const reqUrl = new URL(req?.url || '/', 'http://localhost');
      const pinParam = reqUrl.searchParams.get('pin');
      if (pinParam !== null && Number(pinParam) !== this.sessionPin) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'Beitrittscode ist veraltet oder ungültig — bitte den aktuellen Code vom Host verwenden!',
        }));
        ws.close();
        return;
      }
    } catch {}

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
      loadoutConfig: null,
    };
    this.clients.set(id, client);

    ws.send(JSON.stringify({
      type: 'welcome',
      playerId: id,
      isHost,
      joinCode: this.joinCode,
      ip: this.primaryIp,
      port: this.port,
      webUrl: this.joinCode ? buildLanInviteUrl(this.primaryIp, this.port, this.joinCode) : '',
      phase: this.phase,
      rules: this.rules,
    }));

    if (this.phase === 'playing') {
      this.sim.addPlayer(id, client.name, client.team, client.color, client.loadoutConfig);
      ws.send(JSON.stringify({ type: 'match_started', rules: this.rules }));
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
      if (this.phase === 'playing') {
        const ps = this.sim.players.get(client.id);
        if (ps) {
          ps.name = client.name;
          ps.team = client.team;
          ps.color = client.color;
        }
      }
      this.broadcastLobby();
      return;
    }

    if (msg.type === 'loadout' && msg.config && typeof msg.config === 'object') {
      client.loadoutConfig = msg.config;
      if (this.phase === 'playing') {
        this.sim.setPlayerLoadout(client.id, client.loadoutConfig);
      }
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
      this.sim.addPlayer(c.id, c.name, c.team, c.color, c.loadoutConfig);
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
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || DEFAULT_VS_PORT;
  const srv = new HyperFlightVSServer({ port });
  srv.start().then((info) => {
    console.log(`[HyperFlightWEB VS] Server aktiv auf http://${info.ip}:${info.port}/`);
    console.log(`[HyperFlightWEB VS] WebSocket: ws://${info.ip}:${info.port}`);
    console.log(`[HyperFlightWEB VS] Beitrittscode: ${info.joinCode}`);
  }).catch((err) => {
    console.error('[HyperFlightWEB VS] Fehler beim Start:', err);
    process.exit(1);
  });
}
