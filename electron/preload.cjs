const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  isElectron: true,
  appInfo: () => ipcRenderer.invoke('app:info'),
  saveImage: (defaultName, data) => ipcRenderer.invoke('dialog:save-image', { defaultName, data }),
  chooseDir: () => ipcRenderer.invoke('dialog:choose-dir'),
  writeFile: (dir, name, data) => ipcRenderer.invoke('fs:write-file', { dir, name, data }),
  loadExternalDevices: () => ipcRenderer.invoke('devices:load-external'),
  openDevicesDir: () => ipcRenderer.invoke('shell:open-devices-dir'),
  showItem: (p) => ipcRenderer.invoke('shell:show-item', p),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
});
