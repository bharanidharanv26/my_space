import { app, shell } from 'electron';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import type { DesktopItem } from '../../shared/types';

type Candidate = { id: string; name: string; filePath: string; kind: DesktopItem['kind'] };
type IconCacheEntry = { key: string; icon: string | null };

const iconCache = new Map<string, IconCacheEntry>();
const launchableExtensions = new Set(['.lnk', '.url', '.exe', '.appref-ms']);
const MAX_ITEMS = 64;

function roots() {
  const override = process.env.MY_SPACE_DESKTOP_DIRS;
  if (override) return override.split(path.delimiter).filter(Boolean);
  const publicRoot = process.env.PUBLIC ? path.join(process.env.PUBLIC, 'Desktop') : 'C:\\Users\\Public\\Desktop';
  return [app.getPath('desktop'), publicRoot];
}

function itemId(filePath: string) {
  return createHash('sha256').update(filePath.toLowerCase()).digest('hex').slice(0, 32);
}

function displayName(fileName: string, extension: string) {
  return extension ? path.basename(fileName, extension) : fileName;
}

async function ownShortcut(filePath: string) {
  if (path.extname(filePath).toLowerCase() !== '.lnk') return false;
  try {
    const target = shell.readShortcutLink(filePath).target;
    return target.toLowerCase() === process.execPath.toLowerCase();
  } catch {
    return false;
  }
}

async function candidates(): Promise<Candidate[]> {
  const found: Candidate[] = [];
  const names = new Set<string>();
  for (const root of roots()) {
    let entries: Dirent[] = [];
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'desktop.ini' || entry.name.startsWith('~$')) continue;
      const extension = entry.isDirectory() ? '' : path.extname(entry.name).toLowerCase();
      if (!entry.isDirectory() && !launchableExtensions.has(extension)) continue;
      const key = entry.name.toLowerCase();
      if (names.has(key)) continue;
      const filePath = path.join(root, entry.name);
      if (await ownShortcut(filePath)) continue;
      names.add(key);
      found.push({
        id: itemId(filePath),
        name: displayName(entry.name, extension) || entry.name,
        filePath,
        kind: entry.isDirectory() ? 'folder' : 'app',
      });
      if (found.length >= MAX_ITEMS) return found;
    }
  }
  return found.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

async function iconFor(candidate: Candidate) {
  let target = candidate.filePath;
  if (path.extname(target).toLowerCase() === '.lnk') {
    try {
      const shortcut = shell.readShortcutLink(target);
      if (shortcut.target) target = shortcut.target;
    } catch { /* Fall back to the shortcut file's icon. */ }
  }
  let key = '';
  try {
    const file = await fs.stat(target).catch(() => fs.stat(candidate.filePath));
    key = `${target.toLowerCase()}|${file.mtimeMs}|${file.size}`;
    const cached = iconCache.get(candidate.filePath);
    if (cached?.key === key) return cached.icon;
    const image = await app.getFileIcon(target, { size: 'large' });
    const icon = image.isEmpty() ? null : image.toDataURL();
    iconCache.set(candidate.filePath, { key, icon });
    return icon;
  } catch {
    iconCache.set(candidate.filePath, { key, icon: null });
    return null;
  }
}

export async function listDesktopItems(): Promise<DesktopItem[]> {
  const items = await candidates();
  return Promise.all(items.map(async item => ({ id: item.id, name: item.name, kind: item.kind, icon: await iconFor(item) })));
}

export async function openDesktopItem(id: string) {
  const item = (await candidates()).find(entry => entry.id === id);
  if (!item) throw new Error('That desktop item is no longer available. Refresh your desktop and try again.');
  const problem = await shell.openPath(item.filePath);
  if (problem) throw new Error(problem);
}
