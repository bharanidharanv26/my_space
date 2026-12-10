import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, protocol, screen, session, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { SpaceDatabase } from './database';
import { registerIPC } from './ipc';
import { wallpaperFile } from './services/files';
import { clampBounds, type Rectangle } from './services/displays';
import { idSchema } from '../shared/validation';
import { WallpaperService } from './services/wallpaper';
import { setStartup, startupEnabled } from './services/windows';

app.setName('My Space');
// A dedicated profile also lets automated tests avoid touching personal data.
app.setPath('userData', process.env.MY_SPACE_DATA_DIR || path.join(app.getPath('appData'), 'My Space'));
app.setAppUserModelId('com.myspace.desktop');
protocol.registerSchemesAsPrivileged([{ scheme: 'space', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
const startHidden = process.argv.includes('--hidden');
const testSession = Boolean(process.env.MY_SPACE_DATA_DIR) || process.env.MY_SPACE_DISABLE_WALLPAPER === '1';
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let database: SpaceDatabase | null = null;
let wallpaper: WallpaperService | null = null;
let shortcutRegistered = false;
let quitting = false;
let boundsTimer: ReturnType<typeof setTimeout> | undefined;
type WindowState = { bounds: Rectangle; displayId: number };

function show() {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
}
function saveWindow() {
  if (!window || window.isDestroyed() || !database?.db.open) return;
  database.setSetting('editorWindow', { bounds: window.getNormalBounds(), displayId: screen.getDisplayMatching(window.getBounds()).id });
}
function moveToDisplay(id: number) {
  if (!window) return;
  const display = screen.getAllDisplays().find(d => d.id === id);
  if (!display) throw new Error('This display is no longer connected.');
  const area = display.workArea; const bounds = window.getBounds();
  window.setBounds(clampBounds({ ...bounds, x: area.x + Math.max(0, (area.width - bounds.width) / 2), y: area.y + Math.max(0, (area.height - bounds.height) / 2) }, area));
  show(); saveWindow();
}

function editorBounds(): Rectangle {
  const display = screen.getPrimaryDisplay();
  const previous = database?.setting<WindowState | null>('editorWindow', null);
  const target = screen.getAllDisplays().find(item => item.id === previous?.displayId) || display;
  if (previous) return clampBounds(previous.bounds, target.workArea);
  const width = Math.min(430, target.workArea.width - 32);
  const height = Math.min(820, target.workArea.height - 32);
  return {
    x: target.workArea.x + target.workArea.width - width - 24,
    y: target.workArea.y + Math.round((target.workArea.height - height) / 2),
    width,
    height,
  };
}

function syncStartup() {
  if (!app.isPackaged || testSession || !database) return;
  const choice = database.setting<boolean | null>('startupChoice', null);
  if (choice === null) database.setSetting('startupChoice', true);
  const enabled = database.setting('startupChoice', true);
  try {
    setStartup(enabled);
    database.saveSettings({ ...database.settings(), startup: enabled });
  } catch (error) {
    console.error('Could not update startup registration:', error);
  }
}

function trayMenu() {
  const startup = app.isPackaged && !testSession ? startupEnabled() : false;
  return Menu.buildFromTemplate([
    { label: 'Open My Space', click: show },
    { label: 'Apply wallpaper now', click: () => { void wallpaper?.refresh(); } },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: startup,
      enabled: app.isPackaged && !testSession,
      click: item => {
        if (!app.isPackaged || testSession) return;
        try {
          const enabled = setStartup(item.checked);
          database?.setSetting('startupChoice', enabled);
          if (database) database.saveSettings({ ...database.settings(), startup: enabled });
        } catch (error) {
          dialog.showErrorBox('Startup was not changed', error instanceof Error ? error.message : String(error));
        }
        if (tray) tray.setContextMenu(trayMenu());
      },
    },
    { type: 'separator' },
    { label: 'Exit My Space', click: () => { quitting = true; app.quit(); } },
  ]);
}

app.on('second-instance', () => show());
app.on('activate', () => show());
app.on('window-all-closed', () => { /* The wallpaper service keeps running in the tray. */ });
app.on('before-quit', () => { quitting = true; saveWindow(); wallpaper?.stop(); });
app.on('will-quit', () => { if (boundsTimer) clearTimeout(boundsTimer); globalShortcut.unregisterAll(); tray?.destroy(); database?.close(); });

if (gotLock) app.whenReady().then(async () => {
  try {
    Menu.setApplicationMenu(null);
    const assets = path.join(app.getAppPath(), 'dist-renderer');
    const directory = app.getPath('userData');
    fs.mkdirSync(path.join(directory, 'wallpapers'), { recursive: true });
    database = new SpaceDatabase(directory, assets);
    const db = database;
    const devURL = !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;
    const indexURL = pathToFileURL(path.join(assets, 'index.html')).href;
    const trustedURL = (url: string) => devURL ? url === `${devURL}/` || url === devURL : url === indexURL;
    protocol.handle('space', async request => {
      try {
        const url = new URL(request.url);
        if (url.hostname !== 'wallpaper' || request.method !== 'GET') return new Response('Not allowed', { status: 403 });
        const id = idSchema.parse(decodeURIComponent(url.pathname.slice(1)));
        return new Response(new Uint8Array(await fs.promises.readFile(wallpaperFile(db, id))), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
      } catch { return new Response('Image not found', { status: 404 }); }
    });
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      try {
        const url = new URL(details.url); let allowed = ['space:', 'data:'].includes(url.protocol);
        if (url.protocol === 'file:') { const relative = path.relative(assets, fileURLToPath(url)); allowed = !relative.startsWith('..') && !path.isAbsolute(relative); }
        if (devURL && (url.origin === devURL || (url.protocol === 'ws:' && url.host === '127.0.0.1:5173'))) allowed = true;
        callback({ cancel: !allowed });
      } catch { callback({ cancel: true }); }
    });
    window = new BrowserWindow({
      ...editorBounds(),
      minWidth: 360,
      minHeight: 560,
      maxWidth: 540,
      maxHeight: 1000,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: true,
      roundedCorners: true,
      maximizable: false,
      fullscreenable: false,
      title: 'My Space',
      icon: path.join(assets, 'icons', 'app.ico'),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, spellcheck: true, backgroundThrottling: true },
    });
    const w = window;
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', event => event.preventDefault());
    w.webContents.on('will-attach-webview', event => event.preventDefault());
    w.webContents.on('render-process-gone', (_event, details) => { console.error('Renderer stopped:', details); dialog.showErrorBox('My Space stopped responding', 'Please reopen My Space. Your saved data is kept on this computer.'); });
    w.on('move', () => { if (boundsTimer) clearTimeout(boundsTimer); boundsTimer = setTimeout(saveWindow, 250); }).on('resize', () => { if (boundsTimer) clearTimeout(boundsTimer); boundsTimer = setTimeout(saveWindow, 250); });
    w.on('close', event => { if (quitting) return; event.preventDefault(); w.hide(); saveWindow(); });
    shortcutRegistered = globalShortcut.register('Control+Shift+Space', () => { if (w.isVisible()) w.hide(); else show(); });
    wallpaper = new WallpaperService(db, assets, devURL);
    registerIPC(db, () => w, trustedURL, () => shortcutRegistered, moveToDisplay, () => wallpaper!.refresh());
    tray = new Tray(nativeImage.createFromPath(path.join(assets, 'icons', 'app.png')).resize({ width: 24, height: 24 }));
    tray.setToolTip('My Space wallpaper');
    tray.setContextMenu(trayMenu());
    tray.on('double-click', show); tray.on('click', show);
    screen.on('display-removed', () => { if (window) moveToDisplay(screen.getDisplayMatching(window.getBounds()).id); });
    screen.on('display-metrics-changed', () => { if (window) window.setBounds(clampBounds(window.getNormalBounds(), screen.getDisplayMatching(window.getBounds()).workArea)); void wallpaper?.refresh(); });
    powerMonitor.on('resume', () => { void wallpaper?.refresh(); });
    syncStartup();
    if (devURL) await w.loadURL(devURL); else await w.loadFile(path.join(assets, 'index.html'));
    if (!startHidden) show();
    wallpaper.start();
  } catch (error) {
    console.error('Startup failed:', error);
    dialog.showErrorBox('My Space could not start', `${error instanceof Error ? error.message : error}\n\nYour existing data has not been removed. Close other instances and try again.`);
    app.quit();
  }
});
