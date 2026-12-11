import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { app, screen, type BrowserWindow } from 'electron';

export type HostStatus = { attached: boolean; hostClass: string; parentClass: string; visible: boolean; iconsVisible: boolean; taskbarVisible: boolean; topmost: boolean; x: number; y: number; width: number; height: number };
export class DesktopHost {
  private process: ChildProcessWithoutNullStreams;
  private sequence = 0;
  private pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: NodeJS.Timeout }>();
  private heartbeat?: NodeJS.Timeout;
  constructor() {
    const file = app.isPackaged ? path.join(process.resourcesPath, 'DesktopHost.exe') : path.join(app.getAppPath(), 'dist-electron', 'DesktopHost.exe');
    this.process = spawn(file, [], { windowsHide: true, detached:true, stdio: 'pipe' });
    createInterface({ input: this.process.stdout }).on('line', line => {
      try { const result = JSON.parse(line); const p = this.pending.get(result.id); if (!p) return; clearTimeout(p.timer); this.pending.delete(result.id); if (result.ok) p.resolve(result.value); else p.reject(new Error(result.error)); } catch (error) { console.error('Desktop host response:', error); }
    });
    const failed = (error: Error) => { for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error); } this.pending.clear(); };
    this.process.on('error', failed);
    this.process.on('exit', () => failed(new Error('Native desktop host stopped.')));
    this.process.stderr.on('data', chunk => console.error('[desktop]', String(chunk)));
  }
  request<T = unknown>(action: string, data: Record<string, unknown> = {}): Promise<T> {
    if (this.process.exitCode !== null || this.process.killed) return Promise.reject(new Error('Native desktop host is unavailable.'));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Windows desktop request timed out.')); }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.process.stdin.write(`${JSON.stringify({ ...data, id, action })}\n`);
    });
  }
  attach(w: BrowserWindow, bounds: Electron.Rectangle) {
    const hwnd = w.getNativeWindowHandle().readBigUInt64LE().toString();
    const restartArgs = app.isPackaged ? [] : [app.getAppPath()];
    const port=Number(process.env.MY_SPACE_RECOVERY_DEBUG_PORT);
    if(process.env.MY_SPACE_DATA_DIR&&Number.isInteger(port)&&port>1024&&port<65536)restartArgs.push(`--remote-debugging-port=${port}`);
    return this.request<HostStatus>('attach', { hwnd, pid: process.pid, restartArgs, logFile:path.join(app.getPath('userData'),'desktop-host.log'), ...screen.dipToScreenRect(null, bounds) });
  }
  position(bounds: Electron.Rectangle) { return this.request<HostStatus>('position', { ...screen.dipToScreenRect(null, bounds) }); }
  watch(recover: () => Promise<void>) {
    let checking = false;
    this.heartbeat = setInterval(async () => {
      if (checking) return; checking = true;
      try { if (!(await this.request<HostStatus>('probe')).attached) await recover(); } catch (error) { console.error('[desktop recovery]', error); } finally { checking = false; }
    }, 2500);
    this.heartbeat.unref();
  }
  stop() { if (this.heartbeat) clearInterval(this.heartbeat); if(!this.process.stdin.destroyed)this.process.stdin.end(`${JSON.stringify({id:++this.sequence,action:'shutdown'})}\n`); }
}
