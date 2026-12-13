const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('native', {
  platform: 'electron',
  pathFor: file => webUtils.getPathForFile(file),
  probe: p => ipcRenderer.invoke('probe', p),
  prepare: (p, opts) => ipcRenderer.invoke('prepare', p, opts),
  cancel: () => ipcRenderer.invoke('cancel'),
  extractSub: (p, n) => ipcRenderer.invoke('extractSub', p, n),
  sidecarSub: p => ipcRenderer.invoke('sidecarSub', p),
  clearCache: () => ipcRenderer.invoke('clearCache'),
  onProgress: fn => ipcRenderer.on('progress', (e, d) => fn(d))
});
