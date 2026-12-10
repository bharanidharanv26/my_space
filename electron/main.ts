import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, protocol, screen, session, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { SpaceDatabase } from './database';
import { registerIPC } from './ipc';
import { wallpaperFile } from './services/files';
import { clampBounds, type Rectangle } from './services/displays';
import { idSchema } from '../shared/validation';

app.setName('My Space');
// A dedicated profile also lets automated tests avoid touching personal data.
app.setPath('userData', process.env.MY_SPACE_DATA_DIR || path.join(app.getPath('appData'), 'My Space'));
app.setAppUserModelId('com.myspace.desktop');
protocol.registerSchemesAsPrivileged([{ scheme: 'space', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let database: SpaceDatabase | null = null;
let shortcutRegistered = false;
let boundsTimer: ReturnType<typeof setTimeout> | undefined;
type WindowState = { bounds: Rectangle; displayId: number; maximized: boolean };

function show(page?: string) {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
  if (page) window.webContents.send('space:navigate', page);
}
function saveWindow() {
  if (!window || window.isDestroyed() || !database?.db.open) return;
  database.setSetting('window', { bounds: window.getNormalBounds(), displayId: screen.getDisplayMatching(window.getBounds()).id, maximized: window.isMaximized() });
}
function moveToDisplay(id: number) {
  if (!window) return;
  const display = screen.getAllDisplays().find(d => d.id === id);
  if (!display) throw new Error('This display is no longer connected.');
  const fullscreen = window.isFullScreen();
  if (fullscreen) window.setFullScreen(false);
  if (window.isMaximized()) window.unmaximize();
  const area = display.workArea; const bounds = window.getNormalBounds();
  window.setBounds(clampBounds({ ...bounds, x: area.x + Math.max(0, (area.width - bounds.width) / 2), y: area.y + Math.max(0, (area.height - bounds.height) / 2) }, area));
  if (fullscreen) window.setFullScreen(true);
  show(); saveWindow();
}
app.on('second-instance', () => show());
app.on('activate', () => show());
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { saveWindow(); });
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
    const primary = screen.getPrimaryDisplay();
    const previous = db.setting<WindowState | null>('window', null);
    const display = screen.getAllDisplays().find(d => d.id === previous?.displayId) || primary;
    const bounds = clampBounds(previous?.bounds || { x: display.workArea.x + 60, y: display.workArea.y + 40, width: 1440, height: 920 }, display.workArea);
    window = new BrowserWindow({ ...bounds, minWidth: 760, minHeight: 620, show: false, frame: false, backgroundColor: '#172b34', title: 'My Space', icon: path.join(assets, 'icons', 'app.ico'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, spellcheck: true, backgroundThrottling: true } });
    const w = window;
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', event => event.preventDefault());
    w.webContents.on('will-attach-webview', event => event.preventDefault());
    w.webContents.on('render-process-gone', (_event, details) => { console.error('Renderer stopped:', details); dialog.showErrorBox('My Space stopped responding', 'Please reopen My Space. Your saved data is kept on this computer.'); });
    const scheduleBounds = () => { if (boundsTimer) clearTimeout(boundsTimer); boundsTimer = setTimeout(saveWindow, 250); };
    w.on('move', scheduleBounds).on('resize', scheduleBounds).on('maximize', scheduleBounds).on('unmaximize', scheduleBounds).on('enter-full-screen', scheduleBounds).on('leave-full-screen', scheduleBounds);
    let closeApproved = false; let closePending = false;
    w.on('close', event => {
      saveWindow();
      if (closeApproved || w.webContents.isDestroyed() || w.webContents.isCrashed()) return;
      event.preventDefault();
      if (!closePending) { closePending = true; w.webContents.send('space:prepare-close'); }
    });
    ipcMain.on('space:close-ready', (event, success: unknown) => {
      if (event.sender !== w.webContents || event.senderFrame !== w.webContents.mainFrame || !trustedURL(event.senderFrame.url) || !closePending) return;
      closePending = false;
      if (success === true) { closeApproved = true; w.close(); }
      else show();
    });
    w.once('ready-to-show', () => { w.setFullScreen(true); w.show(); });
    shortcutRegistered = globalShortcut.register('Control+Shift+Space', () => { if (w.isVisible() && !w.isMinimized()) w.hide(); else show(); });
    registerIPC(db, () => w, trustedURL, () => shortcutRegistered, moveToDisplay);
    tray = new Tray(nativeImage.createFromPath(path.join(assets, 'icons', 'app.png')).resize({ width: 24, height: 24 }));
    tray.setToolTip('My Space');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show My Space', click: () => show() }, { label: 'Hide', click: () => w.hide() }, { type: 'separator' }, { label: 'Exit My Space', click: () => app.quit() }]));
    tray.on('double-click', () => show()); tray.on('click', () => show());
    screen.on('display-removed', () => { if (window) moveToDisplay(screen.getDisplayMatching(window.getBounds()).id); });
    screen.on('display-metrics-changed', () => { if (window && !window.isFullScreen()) window.setBounds(clampBounds(window.getNormalBounds(), screen.getDisplayMatching(window.getBounds()).workArea)); });
    if (devURL) await w.loadURL(devURL); else await w.loadFile(path.join(assets, 'index.html'));
  } catch (error) {
    console.error('Startup failed:', error);
    dialog.showErrorBox('My Space could not start', `${error instanceof Error ? error.message : error}\n\nYour existing data has not been removed. Close other instances and try again.`);
    app.quit();
  }
});
