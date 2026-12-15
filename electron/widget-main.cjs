const { app, BrowserWindow, ipcMain, Menu, screen, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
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
  probe() {
    return this.request('probe');
  }
  wallpaper() {
    return this.request('wallpaper');
  }
  setWallpaper(file) {
    return this.request('setwallpaper', { path: file });
  }
  stop() {
    try {
      if (!this.process.stdin.destroyed) {
        this.process.stdin.end(JSON.stringify({ id: ++this.sequence, action: 'shutdown' }) + '\n');
      }
    } catch { /* ignore */ }
  }
}

function hex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function wallpaperTheme(file) {
  try {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    if (!width || !height) return null;
    const scaled = image.resize({ width: 40, height: Math.max(1, Math.round(40 * height / width)), quality: 'good' });
    const bmp = scaled.toBitmap();
    const buckets = new Map();
    for (let i = 0; i + 3 < bmp.length; i += 4) {
      const b = bmp[i], g = bmp[i + 1], r = bmp[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max < 30 || min > 235 || max - min < 20) continue;
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      const bucket = buckets.get(key) || { score: 0, r: 0, g: 0, b: 0, n: 0 };
      bucket.score += (max - min) / 255 + 0.15;
      bucket.r += r; bucket.g += g; bucket.b += b; bucket.n++;
      buckets.set(key, bucket);
    }
    const top = [...buckets.values()].sort((a, b) => b.score - a.score)[0];
    if (!top) return null;
    const raw = [top.r, top.g, top.b].map(v => v / top.n);
    const peak = Math.max(...raw, 1);
    const accent = raw.map(v => v / peak * 220);
    const luminance = accent.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const scale = luminance > 0.32 ? 0.32 / luminance : 1;
    const base = accent.map(v => v * scale);
    const deep = base.map(v => v * 0.68);
    const light = base.map(v => v + (255 - v) * 0.45);
    const rgbText = base.map(v => Math.round(v)).join(', ');
    return {
      accent: hex(base),
      accentDeep: hex(deep),
      accentLight: hex(light),
      accentSoft: `rgba(${rgbText}, .12)`,
      accentLine: `rgba(${rgbText}, .35)`,
    };
  } catch (error) {
    console.error('Could not read wallpaper colours:', error.message);
    return null;
  }
}

function wallpaperImage(file) {
  try {
    const data = fs.readFileSync(file);
    let mime = 'image/jpeg';
    if (data.length > 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) mime = 'image/png';
    else if (data.length > 3 && data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) mime = 'image/gif';
    else if (data.length > 12 && data.toString('ascii', 8, 12) === 'WEBP') mime = 'image/webp';
    else if (data.length > 2 && data[0] === 0x42 && data[1] === 0x4d) mime = 'image/bmp';
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch (error) {
    console.error('Could not read wallpaper image:', error.message);
    return null;
  }
}

function wallpaperLayout(info) {
  try {
    if (!win || win.isDestroyed() || !info || !info.image || !info.image.width) return null;
    const display = screen.getPrimaryDisplay();
    const dipBounds = display.bounds;
    const area = screen.dipToScreenRect(null, dipBounds);
    const viewport = info.viewport && info.viewport.viewportWidth > 0
      ? { x: info.viewport.viewportX, y: info.viewport.viewportY, width: info.viewport.viewportWidth, height: info.viewport.viewportHeight }
      : screen.dipToScreenRect(null, win.getBounds());
    const dpr = area.width / dipBounds.width || 1;
    const iw = info.image.width, ih = info.image.height;
    const style = String(info.style || '10');
    const tile = String(info.tile || '0') === '1';
    let scaleX = 1, scaleY = 1, offsetX = 0, offsetY = 0;
    if (tile) {
      offsetX = 0; offsetY = 0;
    } else if (style === '6') {
      const scale = Math.min(area.width / iw, area.height / ih);
      scaleX = scaleY = scale;
      offsetX = (area.width - iw * scale) / 2;
      offsetY = (area.height - ih * scale) / 2;
    } else if (style === '2') {
      scaleX = area.width / iw;
      scaleY = area.height / ih;
    } else if (style === '0') {
      offsetX = (area.width - iw) / 2;
      offsetY = (area.height - ih) / 2;
    } else {
      const scale = Math.max(area.width / iw, area.height / ih);
      scaleX = scaleY = scale;
      offsetX = (area.width - iw * scale) / 2;
      offsetY = (area.height - ih * scale) / 2;
    }
    const left = area.x + offsetX;
    const top = area.y + offsetY;
    return {
      size: `${(iw * scaleX) / dpr}px ${(ih * scaleY) / dpr}px`,
      position: `${(left - viewport.x) / dpr}px ${(top - viewport.y) / dpr}px`,
      repeat: tile ? 'repeat' : 'no-repeat',
    };
  } catch (error) {
    console.error('Could not align wallpaper:', error.message);
    return null;
  }
}

let wallpaperSignature = '';

async function checkWallpaper(force = false) {
  if (!host) return;
  try {
    const result = await host.wallpaper();
    const file = result && result.path ? result.path : '';
    const style = result && result.style ? String(result.style) : '10';
    const tile = result && result.tile ? String(result.tile) : '0';
    let signature = `${file}|${style}|${tile}`;
    if (file) {
      try {
        const info = fs.statSync(file);
        signature += `|${info.mtimeMs}|${info.size}`;
      } catch { /* file can be missing */ }
    }
    if (!force && signature === wallpaperSignature) return;
    wallpaperSignature = signature;
    if (!file || !fs.existsSync(file)) return;
    const theme = wallpaperTheme(file);
    if (!theme) return;
    const picture = wallpaperImage(file);
    if (picture) theme.wallpaper = picture;
    const image = nativeImage.createFromPath(file);
    if (!image.isEmpty()) {
      let viewport = null;
      try { viewport = await host.probe(); } catch { /* use window bounds */ }
      const layout = wallpaperLayout({ image: image.getSize(), style, tile, viewport });
      if (layout) {
        theme.wallpaperSize = layout.size;
        theme.wallpaperPosition = layout.position;
        theme.wallpaperRepeat = layout.repeat;
      }
    }
    console.log('Theme from wallpaper:', file, 'style', style, tile, theme.accent, picture ? 'with background picture' : 'without background picture');
    if (win && !win.isDestroyed()) win.webContents.send('theme:accent', theme);
  } catch (error) {
    console.error('[wallpaper]', error.message);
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
    thickFrame: false,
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
    await checkWallpaper(true);
    setInterval(() => checkWallpaper(), 3000);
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
  checkWallpaper(true);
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
ipcMain.handle('widget:set-wallpaper', async () => {
  if (!host) throw new Error('Desktop helper is not running.');
  const file = path.join(app.getAppPath(), 'assets', 'spider-man.png');
  await host.setWallpaper(file);
  await new Promise(resolve => setTimeout(resolve, 800));
  await checkWallpaper(true);
  return true;
});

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
