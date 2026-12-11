import { contextBridge, ipcRenderer } from 'electron';
import type { Result, SpaceAPI } from '../shared/types';
const closeHandlers = new Set<() => Promise<void>>();
ipcRenderer.on('space:prepare-close', () => {
  Promise.all([...closeHandlers].map(callback => callback())).then(() => ipcRenderer.send('space:close-ready', true), () => ipcRenderer.send('space:close-ready', false));
});
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = await ipcRenderer.invoke(`space:${channel}`, ...args) as Result<T>;
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
const api: SpaceAPI = {
  load: () => invoke('load'),
  saveTask: input => invoke('task-save', input), deleteTask: id => invoke('task-delete', id),
  clearCompleted: () => invoke('tasks-clear'),
  saveEvent: input => invoke('event-save', input), deleteEvent: id => invoke('event-delete', id),
  saveNote: input => invoke('note-save', input), deleteNote: id => invoke('note-delete', id),
  saveSettings: input => invoke('settings-save', input),
  saveLayout: (name, layouts) => invoke('layout-save', name, layouts), deleteLayout: id => invoke('layout-delete', id),
  importWallpapers: () => invoke('wallpaper-import'), favoriteWallpaper: (id, favorite) => invoke('wallpaper-favorite', id, favorite), removeWallpaper: id => invoke('wallpaper-remove', id),
  applyWallpaper: id => invoke('wallpaper-apply',id), categoryWallpaper: (id,category) => invoke('wallpaper-category',id,category),
  integrationStatus: () => invoke('integration-status'),
  onChanged: callback => { const listener = () => callback(); ipcRenderer.on('space:changed', listener); return () => ipcRenderer.removeListener('space:changed', listener); },
  desktopItems: () => invoke('desktop-items'), openDesktopItem: id => invoke('desktop-open', id), chooseWallpaper: () => invoke('wallpaper-choose'), refreshWallpaper: () => invoke('wallpaper-refresh'),
  backup: () => invoke('backup'), restore: () => invoke('restore'),
  systemInfo: () => invoke('system-info'), window: command => invoke('window', command), moveToDisplay: id => invoke('display', id),
  setStartup: enabled => invoke('startup', enabled), notify: () => invoke('notify'),
  personalize: (id, target) => invoke('personalize', id, target), openPersonalization: () => invoke('personalization-open'), revealWallpaper: id => invoke('wallpaper-reveal', id),
  weather: () => invoke('weather'),
  onNavigate: callback => { const listener = (_event: Electron.IpcRendererEvent, page: unknown) => { if (typeof page === 'string' && ['tasks', 'calendar', 'settings', 'gallery', 'home'].includes(page)) callback(page); }; ipcRenderer.on('space:navigate', listener); return () => ipcRenderer.removeListener('space:navigate', listener); },
  onBeforeClose: callback => { closeHandlers.add(callback); return () => { closeHandlers.delete(callback); }; },
};
contextBridge.exposeInMainWorld('space', Object.freeze(api));
