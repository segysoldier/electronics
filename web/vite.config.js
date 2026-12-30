import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The built files are committed in ../public, so the shop PC only needs Node to run the app.
export default defineConfig({
  plugins: [react()],
  publicDir: 'static',
  build: { outDir: '../public', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/api': 'http://127.0.0.1:4000' } },
});
