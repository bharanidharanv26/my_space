import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { SpaceDatabase } from '../../electron/database';
import { taskSchema, settingsSchema, eventSchema } from '../../shared/validation';
import { defaultSettings } from '../../shared/defaults';
import { filterTasks, dateKey, monthCells } from '../../src/utils/dates';
import { clampBounds } from '../../electron/services/displays';
import type { Task } from '../../shared/types';
import Database from 'better-sqlite3';
import { portableDatabase } from '../../electron/database/portable';

let db: SpaceDatabase | undefined; let directory = '';
function open() { directory = mkdtempSync(path.join(os.tmpdir(), 'my-space-unit-')); db = new SpaceDatabase(directory, path.resolve('public')); return db; }
afterEach(() => { db?.close(); db = undefined; if (directory) rmSync(directory, { recursive: true, force: true }); directory = ''; });
const task = { title: 'A meaningful task', description: 'Some details', due_date: '2026-12-10', priority: 'High' as const, completed: false };
describe('SQLite storage', () => {
  it('migrates fresh databases and seeds only wallpaper assets, not personal content', () => { const d = open(); expect(d.db.pragma('user_version', { simple: true })).toBe(3); expect(d.snapshot().tasks).toEqual([]); expect(d.snapshot().notes).toEqual([]); expect(d.wallpapers()).toHaveLength(6); });
  it('persists tasks, changes and completion after closing and reopening', () => { let d = open(); const created = d.saveTask(task); d.saveTask({ ...task, id: created.id, title: 'Updated', completed: true }); d.close(); db = d = new SpaceDatabase(directory, path.resolve('public')); expect(d.snapshot().tasks[0]).toMatchObject({ id: created.id, title: 'Updated', completed: true }); d.deleteTask(created.id); expect(d.snapshot().tasks).toEqual([]); });
  it('uses bound parameters with SQL-looking user content', () => { const d = open(); d.saveTask({ ...task, title: "'); DROP TABLE tasks; --" }); d.saveTask(task); expect(d.snapshot().tasks).toHaveLength(2); });
  it('edits and deletes events without changing their creation date', () => { const d = open(); const e = d.saveEvent({ title: 'Lunch', description: 'Outside', start_date: '2026-12-10T12:00', end_date: '2026-12-10T13:00' }); const edited = d.saveEvent({ id: e.id, title: 'Dinner', description: 'Inside', start_date: '2026-12-10T18:00', end_date: '2026-12-10T19:00' }); expect(edited.created_at).toBe(e.created_at); expect(d.snapshot().events[0].title).toBe('Dinner'); d.deleteEvent(e.id); expect(d.snapshot().events).toHaveLength(0); });
  it('preserves unicode notes and autosave updates', () => { const d = open(); const n = d.saveNote({ title: '想法 🌱', content: 'First thought' }); d.saveNote({ id: n.id, title: n.title, content: 'Updated\nSecond line' }); expect(d.snapshot().notes[0].content).toBe('Updated\nSecond line'); d.deleteNote(n.id); expect(d.snapshot().notes).toHaveLength(0); });
  it('upserts named layouts and persists preferences', () => { const d = open(); const first = d.saveLayout('Focus', defaultSettings.layouts); const second = d.saveLayout('Focus', defaultSettings.layouts); expect(first.id).toBe(second.id); d.saveSettings({ ...defaultSettings, clock24: true, theme: 'Nature' }); d.close(); db = new SpaceDatabase(directory, path.resolve('public')); expect(db.settings().clock24).toBe(true); expect(db.snapshot().layouts).toHaveLength(1); });
  it('retains favorites across asset-path refresh on restart', () => { const d = open(); d.favoriteWallpaper('bundled-alpine', true); d.close(); db = new SpaceDatabase(directory, path.resolve('public')); expect(db.wallpaper('bundled-alpine').is_favorite).toBe(true); });
  it('exports a WAL database to a self-contained, read-only SQLite buffer', async () => { const d = open(); d.saveTask(task); const buffer = await portableDatabase(d.db, directory); const backup = new Database(buffer, { readonly: true }); try { expect(backup.pragma('integrity_check', { simple: true })).toBe('ok'); expect((backup.prepare('SELECT title FROM tasks').get() as { title: string }).title).toBe(task.title); } finally { backup.close(); } });
  it('falls back to defaults for malformed preferences without removing data', () => { const d = open(); d.saveTask(task); d.setSetting('preferences', { opacity: 9000 }); expect(d.settings()).toEqual(defaultSettings); expect(d.snapshot().tasks).toHaveLength(1); });
});
describe('input boundaries', () => {
  it('rejects empty task titles and unexpected properties', () => { expect(taskSchema.safeParse({ ...task, title: ' ' }).success).toBe(false); expect(taskSchema.safeParse({ ...task, query: 'DROP TABLE tasks' }).success).toBe(false); });
  it('rejects non-calendar dates', () => { expect(taskSchema.safeParse({ ...task, due_date: '2026-02-30' }).success).toBe(false); });
  it('rejects an event ending before it starts', () => { expect(eventSchema.safeParse({ title: 'Test', description: '', start_date: '2026-12-10T15:00', end_date: '2026-12-10T14:00' }).success).toBe(false); });
  it('accepts defaults and rejects CSS injection and impossible settings', () => { expect(settingsSchema.safeParse(defaultSettings).success).toBe(true); expect(settingsSchema.safeParse({ ...defaultSettings, accent: 'url(https://example.com)' }).success).toBe(false); expect(settingsSchema.safeParse({ ...defaultSettings, blur: 500 }).success).toBe(false); });
});
describe('date and task views', () => {
  const make = (id: string, due_date: string | null, priority: Task['priority'], completed = false): Task => ({ ...task, id, due_date, priority, completed, completed_at:null,reminder_at:null,created_at: id, updated_at: id });
  const tasks = [make('a', '2026-12-09', 'Low'), make('b', '2026-12-10', 'High'), make('c', '2026-12-12', 'Medium'), make('d', null, 'High'), make('e', '2026-12-09', 'High', true)];
  it('separates overdue, today, upcoming, and completed tasks', () => { for (const [view, ids] of [['Overdue', ['a']], ['Today', ['b']], ['Upcoming', ['c']], ['Completed', ['e']]] as const) expect(filterTasks(tasks, view, '', 'due', '2026-12-10').map(t => t.id)).toEqual(ids); });
  it('sorts by priority and leaves undated tasks after dated tasks', () => { expect(filterTasks(tasks, 'Active', '', 'priority')[0].id).toBe('b'); expect(filterTasks(tasks, 'Active', '', 'due').at(-1)?.id).toBe('d'); expect(filterTasks(tasks, 'All', 'missing', 'due')).toEqual([]); });
  it('builds Monday-first month grids spanning year boundaries', () => { const cells = monthCells(new Date(2027, 0, 15)); expect(cells).toHaveLength(42); expect(cells[0].getDay()).toBe(1); expect(dateKey(cells[0])).toBe('2026-12-28'); expect(dateKey(cells.at(-1)!)).toBe('2027-02-07'); });
  it('clamps windows after a monitor is disconnected, including negative-coordinate screens', () => { expect(clampBounds({ x: 4000, y: 2000, width: 1440, height: 900 }, { x: 0, y: 0, width: 1280, height: 720 })).toEqual({ x: 0, y: 0, width: 1280, height: 720 }); expect(clampBounds({ x: -3000, y: -200, width: 900, height: 700 }, { x: -1920, y: 0, width: 1920, height: 1080 })).toEqual({ x: -1920, y: 0, width: 900, height: 700 }); });
});
