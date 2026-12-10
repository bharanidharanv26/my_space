import Database from 'better-sqlite3';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export async function portableDatabase(database: Database.Database, directory: string): Promise<Buffer> {
  const temporary = path.join(directory, `backup-${randomUUID()}.sqlite`);
  try {
    // SQLite's online backup API captures a consistent snapshot, including WAL.
    await database.backup(temporary);
    const copy = new Database(temporary);
    try { copy.pragma('journal_mode = DELETE'); } finally { copy.close(); }
    return await fs.readFile(temporary);
  } finally {
    await Promise.all(['', '-wal', '-shm'].map(suffix => fs.unlink(temporary + suffix).catch(() => {})));
  }
}
