import { app, Notification, shell } from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { SpaceDatabase } from '../database';
import { wallpaperFile } from './files';
import type { IntegrationResult } from '../../shared/types';

const startupArgs = ['--startup'];

export function setStartup(enabled: boolean) {
  if (process.platform !== 'win32') throw new Error('Startup integration is available on Windows.');
  if (!app.isPackaged && enabled) throw new Error('Install My Space to enable launch on startup. Development builds do not register a startup entry.');
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: startupArgs });
  const actual = app.getLoginItemSettings({ path: process.execPath, args: startupArgs }).openAtLogin;
  if (actual !== enabled) throw new Error('Windows could not update the startup entry. Check Startup apps in Windows Settings.');
  return actual;
}

export function startupEnabled() {
  if (process.platform !== 'win32' || !app.isPackaged) return false;
  return app.getLoginItemSettings({ path: process.execPath, args: startupArgs }).openAtLogin;
}

const notifications = new Set<Notification>();
export function notify(title = 'A little space for your day', body = 'My Space notifications are ready.'): IntegrationResult {
  if (!Notification.isSupported()) return { ok: false, message: 'Notifications are unavailable on this Windows session.' };
  const notification = new Notification({ title, body, icon: path.join(app.getAppPath(), 'dist-renderer', 'icons', 'app.png') });
  notifications.add(notification);
  notification.once('close',()=>notifications.delete(notification));
  notification.once('failed',(_event,error)=>{notifications.delete(notification);console.error('[notification]',error);});
  const cleanup=setTimeout(()=>notifications.delete(notification),60000);cleanup.unref();
  notification.show();
  return { ok: true, message: 'Notification submitted to Windows Notification Center.' };
}

async function runPersonalization(target: 'desktop' | 'lockscreen', file: string): Promise<IntegrationResult> {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows personalization is available only on Windows.' };
  const script = app.isPackaged ? path.join(process.resourcesPath, 'personalize.ps1') : path.join(app.getAppPath(), 'electron', 'services', 'personalize.ps1');
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise(resolve => {
    execFile(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Target', target, '-ImagePath', file], { windowsHide: true, timeout: 45000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (!error) {
        try {
          const result = JSON.parse(stdout.trim());
          if (typeof result.ok === 'boolean' && typeof result.message === 'string') return resolve(result);
        } catch { /* Use the fallback message below. */ }
      }
      resolve({
        ok: false,
        message: target === 'lockscreen'
          ? 'Windows did not allow an automatic lock-screen change. Open Settings > Personalization > Lock screen > Picture > Browse photos and choose the image there.'
          : 'Windows could not change the desktop wallpaper. Open Settings > Personalization > Background > Picture and choose the image there.',
      });
    });
  });
}

export async function applyDesktopImage(file: string): Promise<IntegrationResult> {
  return runPersonalization('desktop', file);
}

export async function personalize(db: SpaceDatabase, id: string, target: 'desktop' | 'lockscreen'): Promise<IntegrationResult> {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows personalization is available only on Windows.' };
  const source = wallpaperFile(db, id);
  const directory = path.join(db.directory, 'personalization');
  await fs.mkdir(directory, { recursive: true });
  // Keep a stable copy outside the installation for Windows to read.
  const file = path.join(directory, `${target}.jpg`);
  await fs.copyFile(source, file);
  return runPersonalization(target, file);
}

export function openPersonalization() { return shell.openExternal('ms-settings:lockscreen'); }
