// Preload bridge exposing safe IPC methods for the embedded VS server & LAN discovery.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hyperflightDesktop', {
  isDesktop: true,
  startServer: (opts) => ipcRenderer.invoke('vs:start-server', opts),
  stopServer: () => ipcRenderer.invoke('vs:stop-server'),
  switchIp: (ip) => ipcRenderer.invoke('vs:switch-ip', ip),
  getServerInfo: () => ipcRenderer.invoke('vs:get-server-info'),
  discoverLan: () => ipcRenderer.invoke('vs:discover-lan'),
  toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
  quit: () => ipcRenderer.invoke('app:quit'),
});
