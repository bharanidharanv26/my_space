import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: { outDir: 'dist-renderer', emptyOutDir: true, rollupOptions: { input: { main: 'index.html', wallpaper: 'wallpaper.html' } } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});
