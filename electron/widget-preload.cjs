const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  quit: () => ipcRenderer.send('widget:quit'),
  focus: () => ipcRenderer.send('widget:focus'),
  loadData: () => ipcRenderer.invoke('calendar:load'),
  saveData: data => ipcRenderer.invoke('calendar:save', data),
  setWallpaper: () => ipcRenderer.invoke('widget:set-wallpaper'),
  onAccent: callback => ipcRenderer.on('theme:accent', (_event, theme) => callback(theme)),
});
