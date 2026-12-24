// Electron Main Process for HyperFlightWEB (Linux / Steam Deck & Windows).
// Embeds the VS WebSocket server AND serves the built web client on LAN so iPads can join via URL!

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain } from 'electron';
import {
  DEFAULT_VS_PORT,
  discoverLanServers,
  HyperFlightVSServer,
} from '../server/vsServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
const IS_DEV = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let mainWin = null;
let vsServer = null;
let staticServer = null;
let webPort = 0;

function startStaticLanServer() {
  return new Promise((resolve) => {
    if (staticServer) {
      resolve(webPort);
      return;
    }
    const srv = http.createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      let filePath = path.join(DIST_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    srv.on('error', () => resolve(0));
    srv.listen(3849, '0.0.0.0', () => {
      staticServer = srv;
      const a = srv.address();
      webPort = typeof a === 'object' && a ? a.port : 3849;
      resolve(webPort);
    });
  });
}

function stopStaticLanServer() {
  if (staticServer) {
    try { staticServer.close(); } catch {}
    staticServer = null;
    webPort = 0;
  }
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#0b3c75',
    autoHideMenuBar: true,
    title: 'HyperFlightWEB',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (IS_DEV) {
    mainWin.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWin.loadFile(path.join(DIST_DIR, 'index.html'));
  }

  mainWin.on('closed', () => {
    mainWin = null;
  });
}

// IPC handlers for embedded VS Server & LAN Auto-Discovery
ipcMain.handle('vs:start-server', async (_evt, opts = {}) => {
  if (!vsServer) {
    vsServer = new HyperFlightVSServer({
      port: opts.port || DEFAULT_VS_PORT,
      roomName: opts.roomName || 'HYPERFLIGHT VS',
    });
  }
  const info = await vsServer.start();
  const wPort = await startStaticLanServer();
  return {
    ...info,
    webUrl: wPort ? `http://${info.ip}:${wPort}/?join=${encodeURIComponent(info.joinCode)}` : '',
  };
});

ipcMain.handle('vs:stop-server', async () => {
  if (vsServer) {
    vsServer.stop();
    vsServer = null;
  }
  stopStaticLanServer();
  return { running: false };
});

ipcMain.handle('vs:get-server-info', async () => {
  if (!vsServer) return { running: false };
  const info = vsServer.getInfo();
  return {
    ...info,
    webUrl: webPort ? `http://${info.ip}:${webPort}/?join=${encodeURIComponent(info.joinCode)}` : '',
  };
});

ipcMain.handle('vs:discover-lan', async () => {
  return discoverLanServers(1100);
});

ipcMain.handle('app:toggle-fullscreen', () => {
  if (!mainWin) return false;
  const next = !mainWin.isFullScreen();
  mainWin.setFullScreen(next);
  return next;
});

ipcMain.handle('app:quit', () => {
  app.quit();
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (vsServer) {
    vsServer.stop();
    vsServer = null;
  }
  stopStaticLanServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
