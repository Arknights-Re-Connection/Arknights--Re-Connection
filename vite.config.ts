import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'apps/client',
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
    outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks(id) { if (id.includes('node_modules/phaser')) return 'phaser'; },
      },
    },
  },
});
