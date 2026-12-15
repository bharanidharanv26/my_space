const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const { createDatabase } = require('./widget-db.cjs');

app.setName('Simple Calendar');
app.setPath('userData', path.join(app.getPath('appData'), 'Simple Calendar'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let win = null;
let host = null;
let quitting = false;
let db = null;

function openDatabase() {
  db = createDatabase(path.join(app.getPath('userData'), 'calendar.sqlite'));
  console.log('Database file:', db.file);
}

class DesktopHost {
  constructor() {
    const file = path.join(app.getAppPath(), 'dist-electron', 'DesktopHost.exe');
    this.process = spawn(file, [], { windowsHide: true, detached: true, stdio: 'pipe' });
    this.sequence = 0;
    this.pending = new Map();
    readline.createInterface({ input: this.process.stdout }).on('line', line => {
      try {
        const result = JSON.parse(line);
        const p = this.pending.get(result.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(result.id);
        if (result.ok) p.resolve(result.value);
        else p.reject(new Error(result.error));
      } catch (error) {
        console.error('[desktop] bad response:', error.message);
      }
    });
    const failed = error => {
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(error);
      }
      this.pending.clear();
    };
    this.process.on('error', failed);
    this.process.on('exit', () => failed(new Error('Desktop helper stopped.')));
    this.process.stderr.on('data', chunk => console.error('[desktop]', String(chunk)));
  }
  request(action, data = {}) {
    if (this.process.exitCode !== null || this.process.killed) {
      return Promise.reject(new Error('Desktop helper is not running.'));
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Desktop request timed out.'));
      }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.process.stdin.write(JSON.stringify({ ...data, id, action }) + '\n');
    });
  }
  attach(w, bounds) {
    const hwnd = w.getNativeWindowHandle().readBigUInt64LE().toString();
    return this.request('attach', {
      hwnd,
      pid: process.pid,
      restartArgs: [app.getAppPath(), '--recovered'],
      logFile: path.join(app.getPath('userData'), 'desktop-host.log'),
      ...screen.dipToScreenRect(null, bounds),
    });
  }
  position(bounds) {
    return this.request('position', { ...screen.dipToScreenRect(null, bounds) });
  }
  focus() {
    return this.request('focus');
  }
  stop() {
    try {
      if (!this.process.stdin.destroyed) {
        this.process.stdin.end(JSON.stringify({ id: ++this.sequence, action: 'shutdown' }) + '\n');
      }
    } catch { /* ignore */ }
  }
}

function widgetBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(372, Math.max(300, area.width - 24));
  const height = Math.max(420, area.height - 24);
  return {
    x: area.x + Math.max(12, area.width - width - 12),
    y: area.y + 12,
    width,
    height,
  };
}

async function createWidget() {
  const bounds = widgetBounds();
  win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#ffffff',
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'Simple Calendar',
    webPreferences: {
      preload: path.join(__dirname, 'widget-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  await win.loadFile(path.join(app.getAppPath(), 'index.html'));
  win.setFocusable(true);
  win.showInactive();
  await new Promise(resolve => setTimeout(resolve, 300));

  try {
    host = new DesktopHost();
    const status = await host.attach(win, bounds);
    await host.request('visible', { value: true });
    console.log('Widget attached to desktop:', JSON.stringify(status));
  } catch (error) {
    console.error('Desktop attach failed, using a normal window:', error.message);
    win.setBounds(bounds);
    win.setSkipTaskbar(false);
    win.showInactive();
  }
}

function reposition() {
  if (!win || win.isDestroyed()) return;
  const bounds = widgetBounds();
  if (host) host.position(bounds).catch(error => console.error('[position]', error.message));
  else win.setBounds(bounds);
}

ipcMain.on('widget:quit', () => app.quit());
ipcMain.on('widget:focus', () => {
  if (!win || win.isDestroyed()) return;
  if (host) host.focus().catch(error => console.error('[focus]', error.message));
  else win.focus();
  win.webContents.focus();
});
ipcMain.handle('calendar:load', () => db.loadData());
ipcMain.handle('calendar:save', (_event, data) => db.saveData(data));

app.on('second-instance', () => reposition());
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => {
  host?.stop();
  try { db?.close(); } catch { /* ignore */ }
});

if (gotLock) {
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    openDatabase();
    await createWidget();
    screen.on('display-metrics-changed', reposition);
    screen.on('display-added', reposition);
    screen.on('display-removed', reposition);
  }).catch(error => {
    console.error('Could not start widget:', error);
    app.quit();
  });
}

module.exports = { quitRequested: () => quitting };
