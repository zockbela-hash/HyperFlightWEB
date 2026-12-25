// Fresh, checksummed Join-Code codec encoding IPv4 + Port + random 16-bit session PIN.
// Every server start generates a completely different code (all characters scrambled by salt).
// Works 100% offline with zero external signaling server!

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Base32 without ambiguous 0/O/1/I

function bytesToCode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function codeToBytes(str) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const idx = ALPHABET.indexOf(str[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return out;
}

function calcChecksum(s0, s1, ip0, ip1, ip2, ip3, pHi, pLo) {
  return (s0 * 3 + s1 * 7 + ip0 + ip1 * 3 + ip2 * 5 + ip3 * 7 + pHi * 11 + pLo * 13) & 0xff;
}

function randomByte() {
  if (globalThis.crypto?.getRandomValues) {
    const arr = new Uint8Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0];
  }
  return Math.floor(Math.random() * 256);
}

/** Generates a fresh random 16-bit session PIN (0..65535). */
export function generateSessionPin() {
  const s0 = randomByte();
  const s1 = randomByte();
  return (((s0 << 8) | s1) >>> 0) || 1;
}

/** Returns true for loopback / RFC1918 private LAN IPv4 addresses and .local/localhost hosts. */
export function isPrivateLanHost(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.local')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/** True if current HTTPS page cannot open an unencrypted ws:// LAN socket due to browser Mixed Content rules. */
export function isMixedContentBlocked(parsed, pageProtocol = (typeof location !== 'undefined' ? location.protocol : 'http:')) {
  return pageProtocol === 'https:' && parsed?.url?.startsWith('ws://');
}

/** Builds a direct single-port HTTP invite URL that opens the host's built-in web client and auto-joins. */
export function buildLanInviteUrl(host, port = 3847, joinCode = '') {
  const base = `http://${host}:${port}/`;
  return joinCode ? `${base}?join=${encodeURIComponent(joinCode)}` : base;
}

/**
 * Encodes IPv4 + port + 16-bit sessionPin + checksum into "HF-XXXXX-XXXXX-XXXXX".
 * Every character changes when sessionPin changes (new random code per server start!).
 */
export function encodeJoinCode(ip, port = 3847, sessionPin = generateSessionPin()) {
  const parts = String(ip).trim().split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  const p = Math.max(1, Math.min(65535, Number(port) || 3847));
  const pin = (Number(sessionPin) >>> 0) & 0xffff;
  const s0 = (pin >>> 8) & 0xff;
  const s1 = pin & 0xff;
  const pHi = (p >>> 8) & 0xff;
  const pLo = p & 0xff;
  const csum = calcChecksum(s0, s1, parts[0], parts[1], parts[2], parts[3], pHi, pLo);

  const bytes = [
    s0,
    s1,
    parts[0] ^ s0,
    parts[1] ^ s1,
    parts[2] ^ s0,
    parts[3] ^ s1,
    pHi ^ s0,
    pLo ^ s1,
    csum,
  ];
  const raw = bytesToCode(bytes); // 15 Base32 chars
  return `HF-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}`;
}

/**
 * Decodes:
 *  - New salted+checksummed Join Code ("HF-XXXXX-XXXXX-XXXXX") -> includes `pin`
 *  - Legacy 10-char Join Code ("HF-XXXXX-XXXXX") -> `pin: null`
 *  - Direct "ip:port", "ip", "localhost:3847", "http://ip:port/...", "ws://...", "wss://..."
 */
export function parseJoinInput(rawInput, defaultPort = 3847) {
  const s = String(rawInput || '').trim();
  if (!s) return null;

  // Direct WebSocket URL
  if (/^wss?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const port = Number(u.port) || (u.protocol === 'wss:' ? 443 : 80);
      const pinParam = u.searchParams.get('pin');
      return {
        url: u.toString(),
        host: u.hostname,
        port,
        pin: pinParam !== null ? Number(pinParam) : null,
        isPrivateLan: isPrivateLanHost(u.hostname),
        rawCode: null,
        error: null,
      };
    } catch {
      return null;
    }
  }

  // Extract ?join=... if someone pasted the full http://ip:port/?join=HF-... URL
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const embeddedJoin = u.searchParams.get('join');
      if (embeddedJoin) {
        const inner = parseJoinInput(embeddedJoin, defaultPort);
        if (inner && !inner.error) return inner;
      }
      const port = Number(u.port) || defaultPort;
      const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      return {
        url: `${proto}//${u.hostname}:${port}`,
        host: u.hostname,
        port,
        pin: null,
        isPrivateLan: isPrivateLanHost(u.hostname),
        rawCode: null,
        error: null,
      };
    } catch {
      return null;
    }
  }

  // Direct IPv4 / hostname with optional :port
  if (s.includes('.') || s.toLowerCase().startsWith('localhost') || s.includes(':')) {
    const clean = s.replace(/\/.*$/, '');
    const m = clean.match(/^([a-zA-Z0-9.-]+)(?::(\d+))?$/);
    if (!m) return null;
    const host = m[1];
    const port = m[2] ? Number(m[2]) : defaultPort;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return {
      url: `ws://${host}:${port}`,
      host,
      port,
      pin: null,
      isPrivateLan: isPrivateLanHost(host),
      rawCode: null,
      error: null,
    };
  }

  // Compact Join Code
  const norm = s.toUpperCase().replace(/^HF[-\s]?/, '').replace(/[-\s]/g, '');

  // New 15-char salted + checksummed code
  if (norm.length === 15) {
    const bytes = codeToBytes(norm);
    if (!bytes || bytes.length < 9) return null;
    const s0 = bytes[0];
    const s1 = bytes[1];
    const ip0 = bytes[2] ^ s0;
    const ip1 = bytes[3] ^ s1;
    const ip2 = bytes[4] ^ s0;
    const ip3 = bytes[5] ^ s1;
    const pHi = bytes[6] ^ s0;
    const pLo = bytes[7] ^ s1;
    const csum = bytes[8];
    const expected = calcChecksum(s0, s1, ip0, ip1, ip2, ip3, pHi, pLo);
    if (csum !== expected) {
      return { error: 'Tippfehler im Beitrittscode (Prüfsumme stimmt nicht).' };
    }
    const host = `${ip0}.${ip1}.${ip2}.${ip3}`;
    const port = ((pHi << 8) | pLo) >>> 0;
    const pin = ((s0 << 8) | s1) >>> 0;
    if (port < 1 || port > 65535) return null;
    return {
      url: `ws://${host}:${port}/?pin=${pin}`,
      host,
      port,
      pin,
      isPrivateLan: isPrivateLanHost(host),
      rawCode: `HF-${norm.slice(0, 5)}-${norm.slice(5, 10)}-${norm.slice(10, 15)}`,
      error: null,
    };
  }

  // Legacy 10-char code (backwards compatibility)
  if (norm.length === 10) {
    const bytes = codeToBytes(norm);
    if (!bytes || bytes.length < 6) return null;
    const host = `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`;
    const port = ((bytes[4] << 8) | bytes[5]) >>> 0;
    if (port < 1 || port > 65535) return null;
    return {
      url: `ws://${host}:${port}`,
      host,
      port,
      pin: null,
      isPrivateLan: isPrivateLanHost(host),
      rawCode: `HF-${norm.slice(0, 5)}-${norm.slice(5, 10)}`,
      error: null,
    };
  }

  return null;
}
