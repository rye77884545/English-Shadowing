const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const media = require('./media');

// 打包后 ffmpeg 在 app.asar.unpacked 里
try {
  const p = require('ffmpeg-static');
  media.setFfmpeg(p && p.replace('app.asar', 'app.asar.unpacked'));
} catch (e) {}

const cacheDir = () => path.join(app.getPath('userData'), 'media-cache');
let win;

function create() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 500,
    title: '美剧跟读', backgroundColor: '#121417', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'www', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && (i.key === 'F12' || (i.control && i.shift && i.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools();
    if (i.type === 'keyDown' && i.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

ipcMain.handle('probe', (e, f) => media.probe(f));
ipcMain.handle('prepare', async (e, f, opts) => {
  const r = await media.prepare(f, cacheDir(), opts || {}, p => e.sender.send('progress', p));
  return { ...r, url: pathToFileURL(r.file).href };
});
ipcMain.handle('cancel', () => media.cancel());
ipcMain.handle('extractSub', (e, f, n) => media.extractSub(f, n));
ipcMain.handle('sidecarSub', (e, f) => media.sidecarSub(f));
ipcMain.handle('clearCache', () => media.clearCache(cacheDir()));

app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
