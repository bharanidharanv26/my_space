import path from 'node:path';
import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dialog, type BrowserWindow } from 'electron';
import sharp from 'sharp';
import type { SpaceDatabase } from '../database';

export function contained(file: string, roots: string[]) {
  const real = fs.realpathSync(file);
  if (!roots.some(root => { const relative = path.relative(fs.realpathSync(root), real); return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative); })) throw new Error('File is outside the managed wallpaper directories.');
  return real;
}
export function wallpaperFile(db: SpaceDatabase, id: string) {
  return contained(db.wallpaper(id).file_path, [path.join(db.assets, 'wallpapers'), path.join(db.directory, 'wallpapers')]);
}
export async function decodeImage(buffer: Buffer) {
  if (buffer.length > 30 * 1024 * 1024) throw new Error('Please choose an image smaller than 30 MB.');
  try {
    const image = sharp(buffer, { limitInputPixels: 80000000, failOn: 'error' });
    const metadata = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(metadata.format || '')) throw new Error('Unsupported format');
    return await image.rotate().flatten({ background: '#172b34' }).resize({ width: 5120, height: 5120, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  } catch { throw new Error('This image could not be decoded. Choose a valid JPG, PNG or WebP image under 80 megapixels.'); }
}
async function imageFromFile(file: string) {
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file).toLowerCase())) throw new Error('Choose a JPG, JPEG, PNG or WebP image.');
  const stat = await fsp.stat(file);
  if (!stat.isFile() || stat.size > 30 * 1024 * 1024) throw new Error('Choose an image smaller than 30 MB.');
  return {
    name: path.basename(file, path.extname(file)).slice(0, 250),
    content: await decodeImage(await fsp.readFile(file)),
  };
}

async function storeWallpaper(db: SpaceDatabase, image: { name: string; content: Buffer }) {
  const target = path.join(db.directory, 'wallpapers', `${randomUUID()}.jpg`);
  await fsp.writeFile(target, image.content, { flag: 'wx' });
  try {
    return db.addWallpaper(image.name, target);
  } catch (error) {
    await fsp.unlink(target).catch(() => {});
    throw error;
  }
}

export async function importWallpaper(db: SpaceDatabase, window: BrowserWindow) {
  const result = await dialog.showOpenDialog(window, { title: 'Choose your wallpaper', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (result.canceled || !result.filePaths[0]) return null;
  return storeWallpaper(db, await imageFromFile(result.filePaths[0]));
}

export async function importWallpapers(db: SpaceDatabase, window: BrowserWindow) {
  const result = await dialog.showOpenDialog(window, { title: 'Add photos to your space', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (result.canceled) return [];
  if (result.filePaths.length > 30) throw new Error('Please import up to 30 photos at a time.');
  // Validate the full selection before making changes.
  const images = [];
  for (const file of result.filePaths) images.push(await imageFromFile(file));
  const added = [];
  for (const image of images) added.push(await storeWallpaper(db, image));
  return added;
}
