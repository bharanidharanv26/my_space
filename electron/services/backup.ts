import { dialog, type BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { taskSchema, eventSchema, noteSchema, idSchema, settingsSchema, layoutsSchema } from '../../shared/validation';
import { SpaceDatabase } from '../database';
import { wallpaperFile, decodeImage } from './files';
import type { Settings } from '../../shared/types';
import { portableDatabase } from '../database/portable';

const archiveSchema = z.object({ format: z.literal('my-space-backup'), version: z.literal(1), database: z.string().max(200 * 1024 * 1024), images: z.array(z.object({ id: idSchema, data: z.string().max(42 * 1024 * 1024) }).strict()).max(2000) }).strict();
const stamp = z.string().datetime();
const taskBackup = taskSchema.extend({ id: idSchema, created_at: stamp, updated_at: stamp });
// eventSchema has a cross-field refinement, so validate its dates separately below.
const eventBackup = z.object({ id: idSchema, title: z.string(), description: z.string(), start_date: z.string(), end_date: z.string(), created_at: stamp });
const noteBackup = noteSchema.extend({ id: idSchema, created_at: stamp, updated_at: stamp });
const wallpaperBackup = z.object({ id: idSchema, name: z.string().max(250), file_path: z.string(), category: z.string().max(100), is_favorite: z.boolean(), created_at: stamp });
const layoutBackup = z.object({ id: idSchema, name: z.string().min(1).max(80), layout_json: z.string().max(100000), created_at: stamp, updated_at: stamp });

export async function writeBackup(db: SpaceDatabase, destination: string) {
  const images = [];
  for (const w of db.wallpapers().filter(w => !w.bundled)) images.push({ id: w.id, data: (await fs.readFile(wallpaperFile(db, w.id))).toString('base64') });
  const data = JSON.stringify({ format: 'my-space-backup', version: 1, database: (await portableDatabase(db.db, db.directory)).toString('base64'), images });
  if (Buffer.byteLength(data) > 300 * 1024 * 1024) throw new Error('This collection exceeds the 300 MB portable backup limit. Remove unused imported photos and try again.');
  const temporary = `${destination}.${randomUUID()}.partial`;
  try {
    await fs.writeFile(temporary, data, { flag: 'wx' });
    await fs.rm(destination, { force: true });
    await fs.rename(temporary, destination);
  } catch (e) { await fs.unlink(temporary).catch(() => {}); throw e; }
}
export async function backup(db: SpaceDatabase, window: BrowserWindow) {
  const result = await dialog.showSaveDialog(window, { title: 'Back up My Space', defaultPath: `My-Space-${new Date().toISOString().slice(0, 10)}.myspace`, filters: [{ name: 'My Space backup', extensions: ['myspace'] }] });
  if (result.canceled || !result.filePath) return null;
  await writeBackup(db, result.filePath); return result.filePath;
}
export async function restore(db: SpaceDatabase, window: BrowserWindow) {
  const result = await dialog.showOpenDialog(window, { title: 'Restore your space', properties: ['openFile'], filters: [{ name: 'My Space backup', extensions: ['myspace'] }] });
  if (result.canceled || !result.filePaths[0]) return false;
  const file = result.filePaths[0]; const stat = await fs.stat(file);
  if (stat.size > 300 * 1024 * 1024) throw new Error('Backup files must be smaller than 300 MB.');
  const archive = archiveSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  const source = new Database(Buffer.from(archive.database, 'base64'), { readonly: true });
  let data;
  try {
    if (source.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The backup database is damaged.');
    const version = source.pragma('user_version', { simple: true }) as number;
    if (version < 1 || version > 2) throw new Error('This backup uses an unsupported version.');
    const tasks = z.array(taskBackup).max(100000).parse((source.prepare('SELECT * FROM tasks').all() as Record<string, unknown>[]).map(t => ({ ...t, completed: !!t.completed })));
    const events = z.array(eventBackup).max(100000).parse(source.prepare('SELECT * FROM calendar_events').all());
    for (const e of events) eventSchema.parse({ id: e.id, title: e.title, description: e.description, start_date: e.start_date, end_date: e.end_date });
    const notes = z.array(noteBackup).max(10000).parse(source.prepare('SELECT * FROM notes').all());
    const wallpapers = z.array(wallpaperBackup).max(2006).parse((source.prepare('SELECT * FROM wallpapers').all() as Record<string, unknown>[]).map(w => ({ ...w, is_favorite: !!w.is_favorite })));
    const layouts = z.array(layoutBackup).max(1000).parse(source.prepare('SELECT * FROM layouts').all());
    for (const l of layouts) layoutsSchema.parse(JSON.parse(l.layout_json));
    const row = source.prepare('SELECT value FROM settings WHERE key = ?').get('preferences') as { value: string } | undefined;
    const settings: Settings = row ? settingsSchema.parse(JSON.parse(row.value)) : db.settings();
    data = { tasks, events, notes, wallpapers, layouts, settings };
  } finally { source.close(); }
  const imported = data.wallpapers.filter(w => !w.id.startsWith('bundled-'));
  const staged: { id: string; file: string; content: Buffer }[] = [];
  for (const w of imported) { const image = archive.images.find(i => i.id === w.id); if (!image) throw new Error(`Missing photo in backup: ${w.name}`); staged.push({ id: w.id, file: path.join(db.directory, 'wallpapers', `${randomUUID()}.jpg`), content: await decodeImage(Buffer.from(image.data, 'base64')) }); }
  const answer = await dialog.showMessageBox(window, { type: 'question', title: 'Restore My Space?', message: 'Replace your current tasks, events, notes, settings and wallpaper collection?', detail: 'A safety backup of your current space will be saved before restoring. Windows startup registration will stay as it is.', buttons: ['Cancel', 'Restore backup'], defaultId: 0, cancelId: 0, noLink: true });
  if (answer.response !== 1) return false;
  const safety = path.join(db.directory, 'backups'); await fs.mkdir(safety, { recursive: true });
  await writeBackup(db, path.join(safety, `before-restore-${Date.now()}.myspace`));
  try {
    for (const image of staged) await fs.writeFile(image.file, image.content, { flag: 'wx' });
    const startup = db.settings().startup;
    db.db.transaction(() => {
      db.db.exec('DELETE FROM tasks; DELETE FROM calendar_events; DELETE FROM notes; DELETE FROM wallpapers; DELETE FROM layouts;');
      const taskStmt = db.db.prepare('INSERT INTO tasks (id,title,description,due_date,priority,completed,created_at,updated_at) VALUES (@id,@title,@description,@due_date,@priority,@completed,@created_at,@updated_at)');
      for (const t of data.tasks) taskStmt.run({ ...t, completed: Number(t.completed) });
      const eventStmt = db.db.prepare('INSERT INTO calendar_events (id,title,description,start_date,end_date,created_at) VALUES (@id,@title,@description,@start_date,@end_date,@created_at)');
      for (const e of data.events) eventStmt.run(e);
      const noteStmt = db.db.prepare('INSERT INTO notes (id,title,content,created_at,updated_at) VALUES (@id,@title,@content,@created_at,@updated_at)');
      for (const n of data.notes) noteStmt.run(n);
      const wallpaperStmt = db.db.prepare('INSERT INTO wallpapers (id,name,file_path,category,is_favorite,created_at) VALUES (@id,@name,@file_path,@category,@is_favorite,@created_at)');
      for (const w of data.wallpapers) wallpaperStmt.run({ ...w, file_path: staged.find(i => i.id === w.id)?.file || w.file_path, is_favorite: Number(w.is_favorite) });
      const layoutStmt = db.db.prepare('INSERT INTO layouts (id,name,layout_json,created_at,updated_at) VALUES (@id,@name,@layout_json,@created_at,@updated_at)');
      for (const l of data.layouts) layoutStmt.run(l);
      db.seedWallpapers();
      const settings = { ...data.settings, startup };
      if (!db.wallpapers().some(w => w.id === settings.wallpaperId)) settings.wallpaperId = 'bundled-alpine';
      db.saveSettings(settings);
    })();
  } catch (error) { await Promise.all(staged.map(i => fs.unlink(i.file).catch(() => {}))); throw error; }
  return true;
}
