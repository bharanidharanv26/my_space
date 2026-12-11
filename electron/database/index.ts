import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { bundledWallpapers, defaultSettings } from '../../shared/defaults';
import { settingsSchema } from '../../shared/validation';
import type { Task, TaskInput, CalendarEvent, EventInput, Note, NoteInput, Wallpaper, Settings, Snapshot, Layouts, SavedLayout } from '../../shared/types';

export class SpaceDatabase {
  readonly db: Database.Database;
  constructor(readonly directory: string, readonly assets: string) {
    fs.mkdirSync(directory, { recursive: true });
    this.db = new Database(path.join(directory, 'my-space.sqlite'));
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.migrate();
    this.seedWallpapers();
  }
  private migrate() {
    const migrations = [
      `CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', due_date TEXT, priority TEXT NOT NULL CHECK(priority IN ('Low','Medium','High')), completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
       CREATE TABLE calendar_events (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', start_date TEXT NOT NULL, end_date TEXT NOT NULL, created_at TEXT NOT NULL);
       CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
       CREATE TABLE wallpapers (id TEXT PRIMARY KEY, name TEXT NOT NULL, file_path TEXT NOT NULL, category TEXT NOT NULL, is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
       CREATE TABLE settings (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, value TEXT NOT NULL);
       CREATE TABLE layouts (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, layout_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`,
      `CREATE INDEX tasks_due_idx ON tasks(completed, due_date); CREATE INDEX calendar_start_idx ON calendar_events(start_date); CREATE INDEX notes_updated_idx ON notes(updated_at);`,
      `ALTER TABLE tasks ADD COLUMN completed_at TEXT;
       ALTER TABLE tasks ADD COLUMN reminder_at TEXT;
       UPDATE tasks SET completed_at=updated_at WHERE completed=1;
       ALTER TABLE calendar_events ADD COLUMN reminder_at TEXT;
       CREATE TABLE calendar_notes (id TEXT PRIMARY KEY, date TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
       CREATE TABLE quick_notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
       INSERT INTO quick_notes SELECT * FROM notes;
       CREATE TABLE reminder_deliveries (key TEXT PRIMARY KEY, delivered_at TEXT NOT NULL, title TEXT NOT NULL);
       CREATE INDEX calendar_notes_date ON calendar_notes(date);
       CREATE INDEX task_reminders ON tasks(reminder_at) WHERE completed=0;`,
    ];
    const version = this.db.pragma('user_version', { simple: true }) as number;
    if (version > migrations.length) throw new Error('This data was created by a newer My Space version. Please update the application.');
    for (let i = version; i < migrations.length; i++) this.db.transaction(() => { this.db.exec(migrations[i]); this.db.pragma(`user_version = ${i + 1}`); })();
    if(version>0&&version<3)this.setSetting('wallpaperApplied',true);
  }
  seedWallpapers() {
    const stmt = this.db.prepare('INSERT INTO wallpapers (id,name,file_path,category,is_favorite,created_at) VALUES (@id,@name,@file_path,@category,0,@created_at) ON CONFLICT(id) DO UPDATE SET file_path=excluded.file_path');
    this.db.transaction(() => { for (const w of bundledWallpapers) stmt.run({ id: w.id, name: w.name, file_path: path.join(this.assets, 'wallpapers', w.file), category: w.category, created_at: new Date().toISOString() }); })();
  }
  setting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (!row) return fallback;
    try { return JSON.parse(row.value) as T; } catch { return fallback; }
  }
  setSetting(key: string, value: unknown) { this.db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value)); }
  settings(): Settings {
    const saved = this.setting<Partial<Settings>>('preferences', {});
    const result = settingsSchema.safeParse({ ...defaultSettings, ...saved, visible:{...defaultSettings.visible,...saved.visible} });
    return result.success ? result.data : structuredClone(defaultSettings);
  }
  saveSettings(value: Settings) { this.setSetting('preferences', value); return value; }
  wallpapers(): Wallpaper[] {
    const rows = this.db.prepare('SELECT * FROM wallpapers ORDER BY created_at, name').all() as Omit<Wallpaper, 'url' | 'bundled'>[];
    return rows.map(w => ({ ...w, is_favorite: !!w.is_favorite, bundled: w.id.startsWith('bundled-'), url: `space://wallpaper/${w.id}` }));
  }
  wallpaper(id: string) { const item = this.wallpapers().find(w => w.id === id); if (!item) throw new Error('Wallpaper not found.'); return item; }
  snapshot(): Snapshot {
    return {
      tasks: (this.db.prepare('SELECT * FROM tasks ORDER BY created_at DESC').all() as Task[]).map(t => ({ ...t, completed: !!t.completed })),
      events: this.db.prepare('SELECT * FROM calendar_events ORDER BY start_date').all() as CalendarEvent[],
      notes: this.db.prepare('SELECT *, NULL AS date FROM quick_notes UNION ALL SELECT id,title,content,created_at,updated_at,date FROM calendar_notes ORDER BY updated_at DESC').all() as Note[],
      wallpapers: this.wallpapers(), settings: this.settings(), layouts: this.db.prepare('SELECT * FROM layouts ORDER BY updated_at DESC').all() as SavedLayout[],
    };
  }
  saveTask(input: TaskInput): Task {
    const now = new Date().toISOString(); const id = input.id || randomUUID();
    this.db.prepare('INSERT INTO tasks (id,title,description,due_date,priority,completed,completed_at,reminder_at,created_at,updated_at) VALUES (@id,@title,@description,@due_date,@priority,@completed,@completed_at,@reminder_at,@now,@now) ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, due_date=excluded.due_date, priority=excluded.priority, completed=excluded.completed, completed_at=CASE WHEN excluded.completed=0 THEN NULL ELSE COALESCE(tasks.completed_at,excluded.completed_at) END, reminder_at=excluded.reminder_at, updated_at=excluded.updated_at').run({ ...input, id, reminder_at: input.reminder_at ?? null, completed_at: input.completed ? now : null, completed: Number(input.completed), now });
    const task = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task; return { ...task, completed: !!task.completed };
  }
  deleteTask(id: string) { this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id); }
  clearCompleted() { this.db.prepare('DELETE FROM tasks WHERE completed=1').run(); }
  saveEvent(input: EventInput): CalendarEvent {
    const id = input.id || randomUUID(); const now = new Date().toISOString();
    this.db.prepare('INSERT INTO calendar_events (id,title,description,start_date,end_date,reminder_at,created_at) VALUES (@id,@title,@description,@start_date,@end_date,@reminder_at,@now) ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, start_date=excluded.start_date, end_date=excluded.end_date, reminder_at=excluded.reminder_at').run({ ...input, id, reminder_at: input.reminder_at ?? null, now });
    return this.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as CalendarEvent;
  }
  deleteEvent(id: string) { this.db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id); }
  saveNote(input: NoteInput): Note {
    const id = input.id || randomUUID(); const now = new Date().toISOString();
    const table = input.date ? 'calendar_notes' : 'quick_notes';
    this.db.transaction(() => {
      this.db.prepare(`DELETE FROM ${input.date ? 'quick_notes' : 'calendar_notes'} WHERE id=?`).run(id);
      this.db.prepare(`INSERT INTO ${table} (id,title,content,created_at,updated_at${input.date ? ',date' : ''}) VALUES (@id,@title,@content,@now,@now${input.date ? ',@date' : ''}) ON CONFLICT(id) DO UPDATE SET title=excluded.title, content=excluded.content, updated_at=excluded.updated_at${input.date ? ',date=excluded.date' : ''}`).run({ ...input, id, now });
    })();
    return { ...(this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Note), date: input.date ?? null };
  }
  deleteNote(id: string) { this.db.transaction(() => { this.db.prepare('DELETE FROM quick_notes WHERE id = ?').run(id); this.db.prepare('DELETE FROM calendar_notes WHERE id = ?').run(id); })(); }
  saveLayout(name: string, layout: Layouts): SavedLayout {
    const now = new Date().toISOString();
    const s = this.settings();
    this.db.prepare('INSERT INTO layouts (id,name,layout_json,created_at,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET layout_json=excluded.layout_json, updated_at=excluded.updated_at').run(randomUUID(), name, JSON.stringify({ layouts: layout, widgetOrder: s.widgetOrder, visible: s.visible, sidebarWidth: s.sidebarWidth, sidebarHeight: s.sidebarHeight, offsetX: s.offsetX, offsetY: s.offsetY, monitorId: s.monitorId }), now, now);
    return this.db.prepare('SELECT * FROM layouts WHERE name = ?').get(name) as SavedLayout;
  }
  deleteLayout(id: string) { this.db.prepare('DELETE FROM layouts WHERE id = ?').run(id); }
  addWallpaper(name: string, file: string) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO wallpapers (id,name,file_path,category,is_favorite,created_at) VALUES (?,?,?,?,0,?)').run(id, name, file, 'My photos', new Date().toISOString());
    return this.wallpaper(id);
  }
  favoriteWallpaper(id: string, favorite: boolean) { this.db.prepare('UPDATE wallpapers SET is_favorite = ? WHERE id = ?').run(Number(favorite), id); }
  categoryWallpaper(id: string, category: string) { this.db.prepare('UPDATE wallpapers SET category=? WHERE id=?').run(category, id); }
  removeWallpaper(id: string) {
    const wallpaper = this.wallpaper(id); if (wallpaper.bundled) throw new Error('Bundled wallpapers are part of the app.');
    this.db.transaction(() => { this.db.prepare('DELETE FROM wallpapers WHERE id = ?').run(id); const s = this.settings(); if (s.wallpaperId === id) this.saveSettings({ ...s, wallpaperId: defaultSettings.wallpaperId }); })();
  }
  close() { if (this.db.open) { this.db.pragma('wal_checkpoint(TRUNCATE)'); this.db.close(); } }
}
