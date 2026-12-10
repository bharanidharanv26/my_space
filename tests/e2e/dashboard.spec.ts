import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

test.describe.configure({ mode: 'serial' });
let app: ElectronApplication;
let page: Page;
let profile: string;
let desktopDirectory: string;
let packaged = false;
let executable: string | undefined;
let chosenWallpaperId = '';
const runtimeErrors: string[] = [];
const execute = promisify(execFile);

async function windowsCheck(action: string, wallpaper?: string) {
  return execute(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tests/integration/windows-check.ps1'), '-Action', action, ...(wallpaper !== undefined ? ['-Wallpaper', wallpaper] : [])], { windowsHide: true, timeout: 15000 });
}

async function launch() {
  const env = { ...process.env, MY_SPACE_DATA_DIR: profile, MY_SPACE_DESKTOP_DIRS: desktopDirectory } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  app = await electron.launch({ args: packaged ? [] : ['.'], executablePath: executable, cwd: process.cwd(), env, timeout: 30000 });
  page = await app.firstWindow();
  app.process().stderr?.on('data', chunk => { const text = chunk.toString(); if (text.includes('[IPC:') || text.includes('Startup failed')) console.error(text); });
  page.on('pageerror', error => runtimeErrors.push(error.message));
  await expect(page.getByTestId('clock-time')).toBeVisible();
}

async function chooseFile(file: string) {
  await app.evaluate(({ dialog }, selected) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] }); }, file);
}

test.beforeAll(async ({}, info) => {
  packaged = !!info.config.metadata.packaged;
  executable = packaged ? process.env.MY_SPACE_EXE || path.resolve('dist/win-unpacked/My Space.exe') : undefined;
  profile = path.resolve('.test-data', `${packaged ? 'installed' : 'development'}-${Date.now()}`);
  desktopDirectory = path.join(profile, 'Desktop');
  await mkdir(desktopDirectory, { recursive: true });
  await mkdir(path.join(desktopDirectory, 'Creative Space'));
  await writeFile(path.join(desktopDirectory, 'OpenAI.url'), '[InternetShortcut]\r\nURL=https://example.com/\r\n');
  await launch();
});

test.afterAll(async () => { if (app) await app.close().catch(() => {}); });

test('starts as a secure full-screen desktop with live time, apps and a to-do list', async ({}, info) => {
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(true);
  await expect(page.getByRole('button', { name: 'Open Creative Space', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open OpenAI', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To do', exact: true })).toBeVisible();
  await expect(page.locator('[role="gridcell"][aria-current="date"]')).toHaveCount(1);
  const security = await app.evaluate(({ BrowserWindow }) => { const contents = BrowserWindow.getAllWindows()[0].webContents as Electron.WebContents & { getLastWebPreferences(): Electron.WebPreferences }; const p = contents.getLastWebPreferences(); return { isolated: p.contextIsolation, node: p.nodeIntegration, sandbox: p.sandbox }; });
  expect(security).toEqual({ isolated: true, node: false, sandbox: true });
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
  expect(await page.evaluate(() => (window as any).space.ipcRenderer)).toBeUndefined();
  const items = await page.evaluate(() => window.space.desktopItems());
  expect(items).toHaveLength(2);
  expect(items.find(item => item.name === 'Creative Space')).toMatchObject({ kind: 'folder' });
  const icon = items.find(item => item.name === 'Creative Space')?.icon;
  expect(icon).toMatch(/^data:image\/png;base64,/);
  const second = await page.getByTestId('clock-seconds').textContent();
  await expect(page.getByTestId('clock-seconds')).not.toHaveText(second!);
  const image = await page.evaluate(async () => { const data = await window.space.load(); const picture = new Image(); picture.src = data.wallpapers[0].url; await picture.decode(); return picture.naturalWidth; });
  expect(image).toBeGreaterThan(1000);
  await page.screenshot({ path: info.outputPath('desktop.png') });
});

test('adds, completes and removes real to-do items from the home screen', async () => {
  const input = page.getByRole('textbox', { name: 'Add a task' });
  await input.fill('Buy milk');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Complete Buy milk', exact: true })).toBeVisible();
  await input.fill('Call mom');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Complete Call mom', exact: true })).toBeVisible();
  await expect(page.getByText('2 left', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Complete Buy milk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Complete Buy milk', exact: true })).toHaveCount(0);
  await expect(page.getByText('1 left', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Call mom', exact: true }).click();
  await expect(page.getByText('All clear', { exact: true })).toBeVisible();
  await expect(page.getByText('Nothing on your list.', { exact: true })).toBeVisible();
  const tasks = await page.evaluate(() => window.space.load().then(data => data.tasks));
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ title: 'Buy milk', completed: true });
});

test('chooses one image and applies it to the dashboard and Windows desktop', async () => {
  test.setTimeout(120000);
  const photo = path.resolve('public/wallpapers/alpine.jpg');
  const original = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
  try {
    await chooseFile(photo);
    await page.getByRole('button', { name: 'Change wallpaper', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Wallpaper updated here' })).toBeVisible();
    const snapshot = await page.evaluate(() => window.space.load());
    const wallpaper = snapshot.wallpapers.find(item => !item.bundled);
    expect(wallpaper).toBeTruthy();
    expect(snapshot.settings.wallpaperId).toBe(wallpaper!.id);
    chosenWallpaperId = wallpaper!.id;
    const decoded = await page.evaluate(async id => { const item = (await window.space.load()).wallpapers.find(w => w.id === id)!; const image = new Image(); image.src = item.url; await image.decode(); return image.naturalWidth; }, wallpaper!.id);
    expect(decoded).toBeGreaterThan(1000);
    const background = await page.getByTestId('wallpaper').evaluate(element => getComputedStyle(element).backgroundImage);
    expect(background).toContain(wallpaper!.url);
    const current = JSON.parse((await windowsCheck('get-wallpaper')).stdout).path as string;
    expect(current.toLowerCase()).toBe(path.join(profile, 'personalization', 'desktop.jpg').toLowerCase());
  } finally {
    await windowsCheck('restore-wallpaper', original);
  }
});

test('keeps tasks and the chosen wallpaper after a restart', async () => {
  const input = page.getByRole('textbox', { name: 'Add a task' });
  await input.fill('Plan the weekend');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Complete Plan the weekend', exact: true })).toBeVisible();
  await app.close(); await launch();
  await expect(page.getByRole('button', { name: 'Complete Plan the weekend', exact: true })).toBeVisible();
  const snapshot = await page.evaluate(() => window.space.load());
  expect(snapshot.settings.wallpaperId).toBe(chosenWallpaperId);
  expect(snapshot.tasks.find(task => task.title === 'Buy milk')?.completed).toBe(true);
  const background = await page.getByTestId('wallpaper').evaluate(element => getComputedStyle(element).backgroundImage);
  expect(background).toContain('/wallpaper/');
});

test('moves through months in the right-side calendar', async () => {
  const month = await page.getByTestId('calendar-month').textContent();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByTestId('calendar-month')).not.toHaveText(month!);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('calendar-month')).toHaveText(month!);
  await expect(page.locator('[role="gridcell"][aria-current="date"]')).toHaveCount(1);
});

test('mirrors new desktop shortcuts after a refresh', async () => {
  await mkdir(path.join(desktopDirectory, 'Later Project'));
  await page.getByRole('button', { name: 'Refresh desktop apps' }).click();
  await expect(page.getByRole('button', { name: 'Open Later Project', exact: true })).toBeVisible();
});

test('opens a desktop item and steps out of the way', async () => {
  await app.evaluate(({ shell }) => {
    (shell as unknown as { openPath: (file: string) => Promise<string> }).openPath = async file => {
      (globalThis as { __openedPath?: string }).__openedPath = file;
      return '';
    };
  });
  await page.getByRole('button', { name: 'Open Creative Space', exact: true }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as { __openedPath?: string }).__openedPath)).toContain('Creative Space');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await app.evaluate(({ BrowserWindow }) => { const browserWindow = BrowserWindow.getAllWindows()[0]; browserWindow.restore(); browserWindow.show(); browserWindow.focus(); });
});

test('rejects invalid IPC and unknown desktop entries without breaking data', async () => {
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

test('minimizes, restores and toggles the dashboard from Windows', async () => {
  await page.getByRole('button', { name: 'Minimize', exact: true }).click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await app.evaluate(({ BrowserWindow }) => { const browserWindow = BrowserWindow.getAllWindows()[0]; browserWindow.restore(); browserWindow.show(); browserWindow.focus(); });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
  const registered = await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Shift+Space'));
  expect(registered).toBe(true);
  await windowsCheck('toggle-dashboard');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
  await windowsCheck('toggle-dashboard');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
});

test('finishes without renderer exceptions', async ({}, info) => {
  await page.screenshot({ path: info.outputPath('final-desktop.png') });
  expect(runtimeErrors).toEqual([]);
});
