import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The demo on GitHub Pages: server and screens together in the browser. Built to ../demo-site, which is published, not committed on main.
const node = fileURLToPath(new URL('./demo/node.js', import.meta.url));
export default defineConfig({
  root: 'demo', base: '/electronics/', plugins: [react()], publicDir: '../static',
  resolve: { alias: Object.fromEntries(['sqlite', 'crypto', 'fs', 'path'].map((m) => ['node:' + m, node])) },
  build: { outDir: '../../demo-site', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 2500, target: 'esnext' },
});
