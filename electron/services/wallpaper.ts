import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { SpaceDatabase } from '../database';
import type { WallpaperData } from '../../shared/wallpaper';
import type { IntegrationResult } from '../../shared/types';
import { applyDesktopImage } from './windows';

const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

export class WallpaperService {
  private renderWindow: BrowserWindow | null = null;
  private renderSize = '';
  private sequence = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: Promise<IntegrationResult> | null = null;
  private queued = false;
  private stopped = false;
  private started = false;

  constructor(private readonly db: SpaceDatabase, private readonly assets: string, private readonly devURL?: string) {}

  start() {
    if (this.started) return;
    this.started = true;
    void this.refresh().catch(error => console.error('[wallpaper]', error));
    this.scheduleNextMinute();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.renderWindow?.destroy();
    this.renderWindow = null;
  }

  refresh(): Promise<IntegrationResult> {
    if (this.stopped) return Promise.resolve({ ok: false, message: 'Wallpaper updates have stopped.' });
    if (process.platform !== 'win32') return Promise.resolve({ ok: false, message: 'Wallpaper rendering is available only on Windows.' });
    if (process.env.MY_SPACE_DISABLE_WALLPAPER === '1') return Promise.resolve({ ok: true, message: 'Wallpaper updates are disabled in this test session.' });
    this.queued = true;
    if (!this.active) this.active = this.drain().finally(() => { this.active = null; });
    return this.active;
  }

  private async drain(): Promise<IntegrationResult> {
    let result: IntegrationResult = { ok: false, message: 'Wallpaper was not rendered.' };
    while (this.queued) {
      this.queued = false;
      try {
        result = await this.render();
      } catch (error) {
        console.error('[wallpaper]', error);
        result = { ok: false, message: error instanceof Error ? error.message : 'The desktop wallpaper could not be updated.' };
      }
    }
    return result;
  }

  private scheduleNextMinute() {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const delay = 60_000 - (Date.now() % 60_000) + 600;
    this.timer = setTimeout(() => {
      void this.refresh().catch(error => console.error('[wallpaper]', error));
      this.scheduleNextMinute();
    }, delay);
  }

  private async render(): Promise<IntegrationResult> {
    const display = screen.getPrimaryDisplay();
    const data = this.data(display.size.width, display.size.height);
    const scale = Math.max(1, display.scaleFactor || 1);
    const window = this.window(Math.round(display.bounds.width * scale), Math.round(display.bounds.height * scale), scale);
    const finished = () => this.stopped || window.isDestroyed();
    const cancelled = (): IntegrationResult => ({ ok: false, message: 'Wallpaper updates have stopped.' });
    try {
      const query = JSON.stringify(data);
      if (this.devURL) {
        await window.loadURL(`${this.devURL}/wallpaper.html?${new URLSearchParams({ data: query }).toString()}`);
      } else {
        await window.loadFile(path.join(this.assets, 'wallpaper.html'), { query: { data: query } });
      }
      if (finished()) return cancelled();
      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        if (finished()) return cancelled();
        const ready = await window.webContents.executeJavaScript('window.__wallpaperReady === true').catch(() => false);
        if (ready) break;
        await wait(80);
      }
      if (finished()) return cancelled();
      if (Date.now() >= deadline) throw new Error('The wallpaper view did not finish drawing.');
      await wait(120);
      if (finished()) return cancelled();
      window.webContents.invalidate();
      const image = await window.webContents.capturePage();
      if (finished()) return cancelled();
      if (image.isEmpty()) throw new Error('The wallpaper image was empty.');
      const jpeg = image.toJPEG(92);
      if (jpeg.length < 15_000) throw new Error('The wallpaper image was incomplete.');
      const directory = path.join(this.db.directory, 'personalization');
      await fs.mkdir(directory, { recursive: true });
      this.sequence = this.sequence === 1 ? 2 : 1;
      const file = path.join(directory, `desktop-${this.sequence}.jpg`);
      const temporary = `${file}.tmp`;
      await fs.writeFile(temporary, jpeg);
      await fs.rm(file, { force: true });
      await fs.rename(temporary, file);
      const result = await applyDesktopImage(file);
      return result.ok ? { ok: true, message: "Your Windows wallpaper now shows today's time, calendar and to-dos." } : result;
    } catch (error) {
      if (finished()) return cancelled();
      throw error;
    }
  }

  private data(width: number, height: number): WallpaperData {
    const settings = this.db.settings();
    const wallpaper = this.db.wallpaper(settings.wallpaperId);
    const tasks = this.db.snapshot().tasks.filter(task => !task.completed).slice(0, 20).map(task => ({ title: task.title, due_date: task.due_date }));
    return { now: new Date().toISOString(), width, height, wallpaperUrl: wallpaper.url, accent: settings.accent, clock24: settings.clock24, tasks };
  }

  private window(width: number, height: number, scale: number): BrowserWindow {
    const key = `${width}x${height}@${scale}`;
    if (this.renderWindow && !this.renderWindow.isDestroyed() && this.renderSize === key) return this.renderWindow;
    this.renderWindow?.destroy();
    this.renderSize = key;
    const window = new BrowserWindow({
      width,
      height,
      useContentSize: true,
      enableLargerThanScreen: true,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      backgroundColor: '#102022',
      title: 'My Space wallpaper',
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
      },
    });
    window.setContentSize(width, height);
    window.webContents.setZoomFactor(scale);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.webContents.on('render-process-gone', (_event, details) => { console.error('[wallpaper] renderer stopped:', details); window.destroy(); if (this.renderWindow === window) this.renderWindow = null; });
    this.renderWindow = window;
    return window;
  }
}
