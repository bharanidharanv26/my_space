import { _electron as electron } from '@playwright/test';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const mode = process.argv[2];
const executablePath = process.argv[3];
const manifestPath = path.resolve('.test-data/installer-lifecycle.json');
const exists = file => access(file).then(() => true, () => false);
if (mode === 'after-uninstall') {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(await exists(manifest.executablePath), false, 'Application executable must be removed');
  for (const shortcut of manifest.shortcuts) assert.equal(await exists(shortcut), false, 'Shortcut must be removed');
  assert.equal(await exists(manifest.databasePath), true, 'Personal database must be retained');
  const database = new Database(manifest.databasePath, { readonly: true });
  try { assert.equal(database.prepare('SELECT title FROM tasks WHERE id = ?').get(manifest.taskId).title, 'Installer lifecycle verification'); assert.equal(database.pragma('integrity_check', { simple: true }), 'ok'); } finally { database.close(); }
  console.log('PASS: Uninstaller removed the application and both shortcuts; the real userData SQLite database and task survived.');
  process.exit(0);
}
assert.ok(['prepare', 'verify-reinstall'].includes(mode), 'Use prepare, after-uninstall or verify-reinstall');
assert.ok(executablePath, 'Supply the installed executable path');
const env = { ...process.env, MY_SPACE_DISABLE_WALLPAPER: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.MY_SPACE_DATA_DIR; delete env.VITE_DEV_SERVER_URL;
const app = await electron.launch({ executablePath, args: [], env });
try {
  const page = await app.firstWindow();
  await page.getByTestId('clock-time').waitFor();
  if (mode === 'prepare') {
    const snapshot = await page.evaluate(() => window.space.load());
    const info = await page.evaluate(() => window.space.systemInfo());
    assert.equal(info.packaged, true);
    const task = await page.evaluate(() => window.space.saveTask({ title: 'Installer lifecycle verification', description: 'Temporary QA record, removed after reinstall verification.', due_date: null, completed: true, priority: 'Low' }));
    const note = await page.evaluate(() => window.space.saveNote({ title: 'Installer QA note', content: 'Must survive uninstall and reinstall.' }));
    await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, path.resolve('public/wallpapers/forest.jpg'));
    const imported = await page.evaluate(() => window.space.importWallpapers());
    await page.evaluate(async id => { const s = (await window.space.load()).settings; await window.space.saveSettings({ ...s, theme: 'Nature', wallpaperId: id, clock24: true }); }, imported[0].id);
    const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-Command', "[Environment]::GetFolderPath('Desktop')"]);
    const shortcuts = [path.join(stdout.trim(), 'My Space.lnk'), path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/My Space.lnk')];
    for (const shortcut of shortcuts) assert.equal(await exists(shortcut), true, 'Installer must create its shortcuts');
    await mkdir(path.dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, JSON.stringify({ executablePath, dataPath: info.dataPath, databasePath: path.join(info.dataPath, 'my-space.sqlite'), taskId: task.id, noteId: note.id, wallpaperId: imported[0].id, originalSettings: snapshot.settings, shortcuts }, null, 2));
    console.log(`PASS: Installed app uses ${info.dataPath}; real SQLite content and a managed photo prepared for uninstall verification.`);
  } else {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const snapshot = await page.evaluate(() => window.space.load());
    assert.equal(snapshot.tasks.find(t => t.id === manifest.taskId)?.completed, true);
    assert.equal(snapshot.notes.find(n => n.id === manifest.noteId)?.content, 'Must survive uninstall and reinstall.');
    assert.equal(snapshot.settings.theme, 'Nature'); assert.equal(snapshot.settings.clock24, true);
    assert.equal(snapshot.settings.wallpaperId, manifest.wallpaperId);
    const width = await page.evaluate(async id => { const w = (await window.space.load()).wallpapers.find(w => w.id === id); const image = new Image(); image.src = w.url; await image.decode(); return image.naturalWidth; }, manifest.wallpaperId);
    assert.ok(width > 1000);
    for (const wallpaper of snapshot.wallpapers.filter(w => w.bundled)) assert.ok(wallpaper.file_path.startsWith(path.dirname(executablePath)), 'Bundled paths must follow the new installation');
    await page.evaluate(async manifest => { await window.space.deleteTask(manifest.taskId); await window.space.deleteNote(manifest.noteId); await window.space.removeWallpaper(manifest.wallpaperId); await window.space.saveSettings(manifest.originalSettings); }, manifest);
    console.log('PASS: Reinstalled app retained tasks, notes, settings and imported photos; bundled wallpaper paths migrated to the new installation. Temporary QA records removed.');
  }
} finally { await app.close(); }
