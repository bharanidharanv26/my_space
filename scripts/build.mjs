import { build as bundle } from 'esbuild';
import { build } from 'vite';
await import('./build-native.mjs');
await build();
await bundle({ entryPoints: ['electron/main.ts', 'electron/preload.ts'], outdir: 'dist-electron', outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'better-sqlite3', 'sharp'], sourcemap: true });
