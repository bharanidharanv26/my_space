import { createServer } from 'vite';
import { _electron as electron } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const directory = path.resolve('.test-data', `vite-${Date.now()}`); const desktop = path.join(directory, 'Desktop'); await mkdir(desktop, { recursive: true });
const server = await createServer(); await server.listen();
let app;
try {
  const env = { ...process.env, MY_SPACE_DATA_DIR: directory, MY_SPACE_DISABLE_WALLPAPER: '1', VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' }; delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ args: ['.'], cwd: process.cwd(), env });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.getByTestId('clock-time').waitFor();
  assert.equal(page.url(), 'http://127.0.0.1:5173/');
  await page.getByRole('textbox', { name: 'Add a task' }).fill('Vite development verification');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await page.getByRole('button', { name: 'Complete Vite development verification', exact: true }).waitFor();
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('PASS: Vite development server, React renderer, secure preload and real SQLite task entry.');
} finally { if (app) await app.close(); await server.close(); }
