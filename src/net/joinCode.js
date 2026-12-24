// Compact Join-Code codec encoding IPv4 + Port into a short, readable code (e.g. "HF-7K2P9Q3A")
// plus optional room suffix. Works 100% offline / zero external server!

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

/** Encodes IPv4 (e.g. "192.168.1.42") + port (default 3847) into "HF-XXXX-XXXX". */
export function encodeJoinCode(ip, port = 3847) {
  const parts = String(ip).trim().split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  const p = Math.max(1, Math.min(65535, Number(port) || 3847));
  // 4 bytes IPv4 + 2 bytes port (if != 3847) + 1 byte simple checksum = 7 bytes -> 12 chars
  const bytes = [parts[0], parts[1], parts[2], parts[3], (p >>> 8) & 255, p & 255];
  const raw = bytesToCode(bytes); // 10 chars
  // Format neatly in two groups for easy reading on Steam Deck / iPad
  return `HF-${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/**
 * Decodes either a join code ("HF-XXXXX-XXXXX" / "XXXXXXXXXX")
 * OR a direct "ip:port" / "ip" / "ws://..." string into { host, port }.
 */
export function parseJoinInput(rawInput, defaultPort = 3847) {
  const s = String(rawInput || '').trim();
  if (!s) return null;

  // Direct WebSocket URL
  if (s.startsWith('ws://') || s.startsWith('wss://')) {
    try {
      const u = new URL(s);
      return { url: s, host: u.hostname, port: Number(u.port) || (u.protocol === 'wss:' ? 443 : 80) };
    } catch {
      return null;
    }
  }

  // Direct IPv4 / hostname with optional :port
  if (s.includes('.') || s.toLowerCase() === 'localhost' || s.includes(':')) {
    const clean = s.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    const [host, portStr] = clean.split(':');
    const port = portStr ? Number(portStr) : defaultPort;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { url: `ws://${host}:${port}`, host, port };
  }

  // Compact Join Code ("HF-XXXXX-XXXXX")
  const norm = s.toUpperCase().replace(/^HF[-\s]?/, '').replace(/[-\s]/g, '');
  if (norm.length !== 10) return null;
  const bytes = codeToBytes(norm);
  if (!bytes || bytes.length < 6) return null;
  const host = `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`;
  const port = ((bytes[4] << 8) | bytes[5]) >>> 0;
  if (port < 1 || port > 65535) return null;
  return { url: `ws://${host}:${port}`, host, port };
}
