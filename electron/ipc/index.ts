import { app, ipcMain, screen, Notification, shell, type BrowserWindow } from 'electron';
import { z } from 'zod';
import { promises as fs } from 'node:fs';
import { desktopItemIdSchema, idSchema, taskSchema, eventSchema, noteSchema, settingsSchema, layoutsSchema } from '../../shared/validation';
import type { SpaceDatabase } from '../database';
import { importWallpaper, importWallpapers, wallpaperFile } from '../services/files';
import { backup, restore } from '../services/backup';
import { notify, openPersonalization, personalize, setStartup } from '../services/windows';
import { weather } from '../services/weather';
import { listDesktopItems, openDesktopItem } from '../services/desktop';

export function registerIPC(db: SpaceDatabase, getWindow: () => BrowserWindow, trustedURL: (url: string) => boolean, globalShortcutRegistered: () => boolean, moveDisplay: (id: number) => void) {
  let fileOperation = false;
  const exclusive = async <T>(fn: () => Promise<T>) => { if (fileOperation) throw new Error('Please finish the current file operation first.'); fileOperation = true; try { return await fn(); } finally { fileOperation = false; } };
  function handle(channel: string, handler: (...args: any[]) => unknown) {
    ipcMain.handle(`space:${channel}`, async (event, ...args: unknown[]) => {
      try {
        const window = getWindow();
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || !trustedURL(event.senderFrame.url)) throw new Error('This request is not allowed.');
        return { ok: true, value: await handler(...args) };
      } catch (error) {
        console.error(`[IPC:${channel}]`, error);
        const message = error instanceof z.ZodError ? error.issues[0]?.message || 'Invalid input.' : error instanceof Error ? error.message : 'Something went wrong. Please try again.';
        return { ok: false, error: message };
      }
    });
  }
  handle('load', () => db.snapshot());
  handle('task-save', input => db.saveTask(taskSchema.parse(input)));
  handle('task-delete', id => db.deleteTask(idSchema.parse(id)));
  handle('event-save', input => db.saveEvent(eventSchema.parse(input)));
  handle('event-delete', id => db.deleteEvent(idSchema.parse(id)));
  handle('note-save', input => db.saveNote(noteSchema.parse(input)));
  handle('note-delete', id => db.deleteNote(idSchema.parse(id)));
  handle('settings-save', input => {
    const settings = settingsSchema.parse(input);
    db.wallpaper(settings.wallpaperId);
    // Only the dedicated startup IPC may change OS startup registration.
    settings.startup = db.settings().startup;
    return db.saveSettings(settings);
  });
  handle('layout-save', (name, layouts) => db.saveLayout(z.string().trim().min(1).max(80).parse(name), layoutsSchema.parse(layouts)));
  handle('layout-delete', id => db.deleteLayout(idSchema.parse(id)));
  handle('wallpaper-import', () => exclusive(() => importWallpapers(db, getWindow())));
  handle('desktop-items', () => listDesktopItems());
  handle('desktop-open', id => openDesktopItem(desktopItemIdSchema.parse(id)));
  handle('wallpaper-choose', () => exclusive(async () => {
    const wallpaper = await importWallpaper(db, getWindow());
    if (!wallpaper) return null;
    db.saveSettings({ ...db.settings(), wallpaperId: wallpaper.id });
    const desktop = await personalize(db, wallpaper.id, 'desktop');
    const lockscreen = await personalize(db, wallpaper.id, 'lockscreen');
    return { wallpaper, desktop, lockscreen };
  }));
  handle('wallpaper-favorite', (id, favorite) => db.favoriteWallpaper(idSchema.parse(id), z.boolean().parse(favorite)));
  handle('wallpaper-remove', async id => {
    const key = idSchema.parse(id); const item = db.wallpaper(key); if (item.bundled) throw new Error('Bundled wallpapers cannot be removed.');
    const file = wallpaperFile(db, key); db.removeWallpaper(key); await fs.unlink(file).catch(error => console.error('Could not remove unused photo:', error));
  });
  handle('backup', () => exclusive(() => backup(db, getWindow())));
  handle('restore', () => exclusive(() => restore(db, getWindow())));
  handle('system-info', () => ({ version: app.getVersion(), platform: process.platform, dataPath: db.directory, packaged: app.isPackaged, startup: app.getLoginItemSettings({ path: process.execPath, args: [] }).openAtLogin, notifications: Notification.isSupported(), shortcutRegistered: globalShortcutRegistered(), displays: screen.getAllDisplays().map(d => ({ id: d.id, label: d.label, width: d.size.width, height: d.size.height, primary: d.id === screen.getPrimaryDisplay().id })) }));
  handle('window', input => {
    const command = z.enum(['minimize', 'maximize', 'fullscreen', 'escape', 'hide', 'quit']).parse(input); const w = getWindow();
    if (command === 'quit') { app.quit(); return; }
    if (command === 'minimize') w.minimize();
    if (command === 'hide') w.hide();
    if (command === 'fullscreen') w.setFullScreen(!w.isFullScreen());
    if (command === 'escape') { w.setFullScreen(false); w.show(); }
    if (command === 'maximize') { if (w.isFullScreen()) w.setFullScreen(false); if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
  });
  handle('display', input => moveDisplay(z.number().int().parse(input)));
  handle('startup', input => { const enabled = setStartup(z.boolean().parse(input)); db.saveSettings({ ...db.settings(), startup: enabled }); return enabled; });
  handle('notify', () => { if (!db.settings().notifications) return { ok: false, message: 'Enable Windows notifications in Settings first.' }; return notify(); });
  handle('personalize', (id, target) => exclusive(() => personalize(db, idSchema.parse(id), z.enum(['desktop', 'lockscreen']).parse(target))));
  handle('personalization-open', () => openPersonalization());
  handle('wallpaper-reveal', id => shell.showItemInFolder(wallpaperFile(db, idSchema.parse(id))));
  handle('weather', () => weather(db));
}
