import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';

test.describe.configure({ mode: 'serial' });
let app: ElectronApplication;
let page: Page;
let profile: string;
let packaged = false;
let executable: string | undefined;
let chosenWallpaperId = '';
let originalWallpaper = { path: '', style: '', tile: '' };
const runtimeErrors: string[] = [];
const seenPages = new Set<Page>();
const execute = promisify(execFile);

async function windowsCheck(action: string, options: { wallpaper?: string; style?: string; tile?: string } = {}) {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tests/integration/windows-check.ps1'), '-Action', action];
  if (options.wallpaper !== undefined) args.push('-Wallpaper', options.wallpaper);
  if (options.style !== undefined) args.push('-Style', options.style);
  if (options.tile !== undefined) args.push('-Tile', options.tile);
  return execute(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), args, { windowsHide: true, timeout: 20000 });
}

function watch(pageToWatch: Page) {
  if (seenPages.has(pageToWatch)) return;
  seenPages.add(pageToWatch);
  pageToWatch.on('pageerror', error => runtimeErrors.push(error.message));
}

async function launch(hidden = false) {
  const env = { ...process.env, MY_SPACE_DATA_DIR: profile } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  delete env.MY_SPACE_DISABLE_WALLPAPER;
  const args = packaged ? (hidden ? ['--hidden'] : []) : (hidden ? ['.', '--hidden'] : ['.']);
  app = await electron.launch({ args, executablePath: executable, cwd: process.cwd(), env, timeout: 30000 });
  for (const candidate of app.windows()) watch(candidate);
  app.on('window', watch);
  page = await app.firstWindow();
  app.process().stderr?.on('data', chunk => { const text = chunk.toString(); if (text.includes('[IPC:') || text.includes('Startup failed') || text.includes('[wallpaper]')) console.error(text); });
  if (hidden) await expect(page.getByTestId('clock-time')).toBeAttached();
  else await expect(page.getByTestId('clock-time')).toBeVisible();
}

async function chooseFile(file: string) {
  await app.evaluate(({ dialog }, selected) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] }); }, file);
}

async function generatedFiles() {
  const directory = path.join(profile, 'personalization');
  const names = await readdir(directory).catch(() => [] as string[]);
  const results = [];
  for (const name of names.filter(name => /^desktop-[12]\.jpg$/.test(name))) {
    const file = path.join(directory, name);
    const info = await stat(file);
    const hash = createHash('sha256').update(await readFile(file)).digest('hex');
    results.push({ file, name, mtime: info.mtimeMs, size: info.size, hash });
  }
  return results.sort((a, b) => b.mtime - a.mtime);
}

async function latestWallpaper() {
  const [latest] = await generatedFiles();
  if (!latest) throw new Error('The wallpaper has not been generated yet.');
  return latest;
}

async function wallpaperPage() {
  return app.windows().find(candidate => candidate.url().includes('wallpaper.html'));
}

async function wallpaperText() {
  const hidden = await wallpaperPage();
  if (!hidden) return '';
  return hidden.evaluate(() => document.body.innerText).catch(() => '');
}

async function editorState() {
  return app.evaluate(({ BrowserWindow }) => {
    const browserWindow = BrowserWindow.getAllWindows().find(item => item.getTitle() === 'My Space');
    return browserWindow ? { visible: browserWindow.isVisible(), fullScreen: browserWindow.isFullScreen(), size: browserWindow.getSize() } : null;
  });
}

test.beforeAll(async ({}, info) => {
  packaged = !!info.config.metadata.packaged;
  executable = packaged ? process.env.MY_SPACE_EXE || path.resolve('dist/win-unpacked/My Space.exe') : undefined;
  profile = path.resolve('.test-data', `${packaged ? 'installed' : 'development'}-${Date.now()}`);
  await mkdir(profile, { recursive: true });
  originalWallpaper = JSON.parse((await windowsCheck('get-wallpaper')).stdout);
  await launch();
});

test.afterAll(async () => {
  if (app) await app.close().catch(() => {});
  if (originalWallpaper.path) await windowsCheck('restore-wallpaper', { wallpaper: originalWallpaper.path, style: originalWallpaper.style, tile: originalWallpaper.tile }).catch(() => {});
});

test('renders a compact editor and a real Windows wallpaper with time, calendar and to-dos', async ({}, info) => {
  const state = await editorState();
  expect(state).not.toBeNull();
  expect(state!.visible).toBe(true);
  expect(state!.fullScreen).toBe(false);
  expect(state!.size[0]).toBeLessThan(600);
  await expect(page.getByRole('button', { name: 'Apply wallpaper now' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To do', exact: true })).toBeVisible();
  await expect(page.locator('[role="gridcell"][aria-current="date"]')).toHaveCount(1);
  const security = await app.evaluate(({ BrowserWindow }) => { const contents = BrowserWindow.getAllWindows().find(item => item.getTitle() === 'My Space')!.webContents as Electron.WebContents & { getLastWebPreferences(): Electron.WebPreferences }; const p = contents.getLastWebPreferences(); return { isolated: p.contextIsolation, node: p.nodeIntegration, sandbox: p.sandbox }; });
  expect(security).toEqual({ isolated: true, node: false, sandbox: true });
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
  expect(await page.evaluate(() => (window as any).space.ipcRenderer)).toBeUndefined();
  const result = await page.evaluate(() => window.space.refreshWallpaper());
  expect(result.ok).toBe(true);
  await expect.poll(async () => (await generatedFiles()).length, { timeout: 30000 }).toBeGreaterThan(0);
  await expect.poll(async () => !!await wallpaperPage(), { timeout: 15000 }).toBe(true);
  await expect.poll(wallpaperText, { timeout: 15000 }).toContain('To do');
  const hidden = (await wallpaperPage())!;
  expect(await hidden.evaluate(() => typeof (window as any).space)).toBe('undefined');
  const generated = await latestWallpaper();
  expect(generated.size).toBeGreaterThan(30000);
  const metadata = await sharp(generated.file).metadata();
  expect(metadata.width).toBeGreaterThanOrEqual(1500);
  expect(metadata.height).toBeGreaterThanOrEqual(800);
  const current = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
  expect(current.toLowerCase()).toContain(path.join(profile, 'personalization').toLowerCase());
  expect(current).toMatch(/desktop-[12]\.jpg$/i);
  const second = await page.getByTestId('clock-seconds').textContent();
  await expect(page.getByTestId('clock-seconds')).not.toHaveText(second!);
  await copyFile(generated.file, info.outputPath('wallpaper.jpg'));
  await page.screenshot({ path: info.outputPath('editor.png') });
});

test('adds and removes to-dos and refreshes the wallpaper automatically', async () => {
  const before = (await latestWallpaper()).mtime;
  const input = page.getByRole('textbox', { name: 'Add a task' });
  await input.fill('Buy milk');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Complete Buy milk', exact: true })).toBeVisible();
  await input.fill('Call mom');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Complete Call mom', exact: true })).toBeVisible();
  await expect(page.getByText('2 left', { exact: true })).toBeVisible();
  await expect.poll(async () => (await latestWallpaper()).mtime, { timeout: 30000 }).toBeGreaterThan(before);
  await expect.poll(wallpaperText, { timeout: 30000 }).toContain('Buy milk');
  await expect.poll(wallpaperText, { timeout: 30000 }).toContain('Call mom');
  await page.getByRole('button', { name: 'Complete Buy milk', exact: true }).click();
  await expect(page.getByText('1 left', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Call mom', exact: true }).click();
  await expect(page.getByText('All clear', { exact: true })).toBeVisible();
  await expect(page.getByText('Nothing on your list.', { exact: true })).toBeVisible();
  await expect.poll(wallpaperText, { timeout: 30000 }).not.toContain('Buy milk');
  const tasks = await page.evaluate(() => window.space.load().then(data => data.tasks));
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ title: 'Buy milk', completed: true });
});

test('chooses one image and bakes it into the Windows wallpaper', async () => {
  test.setTimeout(120000);
  const before = (await latestWallpaper()).mtime;
  await chooseFile(path.resolve('public/wallpapers/forest.jpg'));
  await page.getByRole('button', { name: 'Change wallpaper', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('desktop');
  const snapshot = await page.evaluate(() => window.space.load());
  const wallpaper = snapshot.wallpapers.find(item => !item.bundled);
  expect(wallpaper).toBeTruthy();
  expect(snapshot.settings.wallpaperId).toBe(wallpaper!.id);
  chosenWallpaperId = wallpaper!.id;
  await expect.poll(async () => (await latestWallpaper()).mtime, { timeout: 45000 }).toBeGreaterThan(before);
  await expect.poll(async () => {
    const hidden = await wallpaperPage();
    return hidden ? hidden.evaluate(() => (document.querySelector('.wallpaper-image') as HTMLImageElement | null)?.src || '').catch(() => '') : '';
  }, { timeout: 15000 }).toContain(wallpaper!.id);
  const current = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
  expect(current.toLowerCase()).toContain(path.join(profile, 'personalization').toLowerCase());
  expect(current).toMatch(/desktop-[12]\.jpg$/i);
});

test('keeps to-dos and the chosen wallpaper after a restart', async () => {
  const input = page.getByRole('textbox', { name: 'Add a task' });
  await input.fill('Plan the weekend');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Complete Plan the weekend', exact: true })).toBeVisible();
  await app.close();
  await new Promise(resolve => setTimeout(resolve, 800));
  await launch();
  await expect(page.getByRole('button', { name: 'Complete Plan the weekend', exact: true })).toBeVisible();
  const snapshot = await page.evaluate(() => window.space.load());
  expect(snapshot.settings.wallpaperId).toBe(chosenWallpaperId);
  expect(snapshot.tasks.find(task => task.title === 'Buy milk')?.completed).toBe(true);
  await expect.poll(async () => (await generatedFiles()).length, { timeout: 30000 }).toBeGreaterThan(0);
  await expect.poll(wallpaperText, { timeout: 30000 }).toContain('Plan the weekend');
  const current = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
  expect(current).toMatch(/desktop-[12]\.jpg$/i);
});

test('moves through months in the calendar', async () => {
  const month = await page.getByTestId('calendar-month').textContent();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByTestId('calendar-month')).not.toHaveText(month!);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('calendar-month')).toHaveText(month!);
});

test('hides the editor while the wallpaper keeps running, then restores it from Windows', async () => {
  await page.getByRole('button', { name: 'Hide My Space', exact: true }).click();
  await expect.poll(async () => (await editorState())!.visible).toBe(false);
  const info = await page.evaluate(() => window.space.systemInfo());
  expect(info.shortcutRegistered).toBe(true);
  await windowsCheck('toggle-dashboard');
  await expect.poll(async () => (await editorState())!.visible).toBe(true);
});

test('rejects invalid IPC and network access without breaking data', async () => {
  const results = await page.evaluate(async () => {
    const messages: string[] = [];
    const actions = [
      () => window.space.saveTask({ title: '', description: '', due_date: null, priority: 'High', completed: false }),
      () => window.space.removeWallpaper('bundled-alpine'),
      () => window.space.openDesktopItem('../../Windows/system.ini'),
      () => window.space.openDesktopItem('0'.repeat(32)),
    ];
    for (const action of actions) {
      try { await action(); messages.push('unexpected success'); } catch (error) { messages.push((error as Error).message); }
    }
    return messages;
  });
  expect(results).toHaveLength(4);
  expect(results).not.toContain('unexpected success');
  expect((await page.evaluate(() => window.space.load())).tasks.length).toBeGreaterThan(0);
  const denied = await page.evaluate(async () => { try { await fetch('https://example.com'); return false; } catch { return true; } });
  expect(denied).toBe(true);
});

test('starts hidden for Windows login and still applies the wallpaper', async () => {
  await app.close();
  await new Promise(resolve => setTimeout(resolve, 800));
  await launch(true);
  await expect.poll(async () => (await editorState())!.visible).toBe(false);
  await expect.poll(async () => (await generatedFiles()).length, { timeout: 30000 }).toBeGreaterThan(0);
  await expect.poll(wallpaperText, { timeout: 30000 }).toContain('Plan the weekend');
  const current = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
  expect(current).toMatch(/desktop-[12]\.jpg$/i);
  await windowsCheck('toggle-dashboard');
  await expect.poll(async () => (await editorState())!.visible).toBe(true);
});

test('finishes without renderer exceptions and captures the final wallpaper', async ({}, info) => {
  await expect.poll(wallpaperText, { timeout: 30000 }).toContain('Plan the weekend');
  const generated = await latestWallpaper();
  await copyFile(generated.file, info.outputPath('final-wallpaper.jpg'));
  await page.screenshot({ path: info.outputPath('final-panel.png') });
  expect(runtimeErrors).toEqual([]);
});
