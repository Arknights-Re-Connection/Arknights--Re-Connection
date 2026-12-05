const { app, BrowserWindow, Menu, protocol, net, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([{ scheme: 'reconnection', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (process.env.RECONNECTION_USER_DATA) app.setPath('userData', process.env.RECONNECTION_USER_DATA);
let window;
app.whenReady().then(() => {
  const root = path.resolve(__dirname, '../../dist');
  protocol.handle('reconnection', request => {
    const url = new URL(request.url);
    const destination = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.host !== 'game' || !destination.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(destination).href);
  });
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600, title: '明日方舟 — 再连接',
    backgroundColor: '#171c19', show: !process.env.RECONNECTION_SMOKE,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('reconnection://game/')) event.preventDefault(); });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.loadURL('reconnection://game/index.html' + (process.env.RECONNECTION_SMOKE ? '?demo' : ''));
  window.on('closed', () => { window = null; });
  const isGame = event => event.sender === window?.webContents && event.senderFrame?.url.startsWith('reconnection://game/');
  ipcMain.handle('reconnection:fullscreen', event => { if (!isGame(event)) return false; window.setFullScreen(!window.isFullScreen()); return window.isFullScreen(); });
  ipcMain.handle('reconnection:close', event => { if (isGame(event)) window.close(); });
  ipcMain.handle('reconnection:save', async (event, { name, contents }) => {
    if (!isGame(event) || typeof name !== 'string' || !name.endsWith('.json') || name.length > 180 || typeof contents !== 'string' || contents.length > 2000000) throw new Error('Invalid export');
    JSON.parse(contents);
    const result = await dialog.showSaveDialog(window, { title: '导出私有对局存档', defaultPath: path.join(app.getPath('documents'), path.basename(name)), filters: [{ name: '对局存档', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return false;
    await fs.writeFile(result.filePath, contents, 'utf8'); return true;
  });
  app.on('activate', () => window?.show());
});
app.on('window-all-closed', () => app.quit());
