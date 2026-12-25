// Electron Main Process for HyperFlightWEB (Linux / Steam Deck & Windows).
// Embeds the unified single-port HTTP + WebSocket VS Server so phones & iPads can join instantly!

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

let mainWin = null;
let vsServer = null;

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

// IPC handlers for embedded single-port VS Server & LAN Auto-Discovery
ipcMain.handle('vs:start-server', async (_evt, opts = {}) => {
  if (!vsServer) {
    vsServer = new HyperFlightVSServer({
      port: opts.port || DEFAULT_VS_PORT,
      roomName: opts.roomName || 'HYPERFLIGHT VS',
      staticDir: DIST_DIR,
    });
  }
  return vsServer.start();
});

ipcMain.handle('vs:stop-server', async () => {
  if (vsServer) {
    vsServer.stop();
    vsServer = null;
  }
  return { running: false };
});

ipcMain.handle('vs:switch-ip', async (_evt, ip) => {
  if (!vsServer) return { running: false };
  return vsServer.setPrimaryIp(String(ip || ''));
});

ipcMain.handle('vs:get-server-info', async () => {
  if (!vsServer) return { running: false };
  return vsServer.getInfo();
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
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
