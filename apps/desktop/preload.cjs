const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('reconnectionDesktop', {
  platform: 'windows',
  toggleFullscreen: () => ipcRenderer.invoke('reconnection:fullscreen'),
  close: () => ipcRenderer.invoke('reconnection:close'),
  saveFile: (name, contents) => ipcRenderer.invoke('reconnection:save', { name, contents }),
});
