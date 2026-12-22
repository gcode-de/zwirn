import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  root: 'src/web',
  // The demo must also run from a subfolder
  base: mode === 'demo' ? './' : '/',
  plugins: [react()],
  build: { outDir: mode === 'demo' ? '../../dist-demo' : '../../dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://127.0.0.1:4180', '/img': 'http://127.0.0.1:4180' } },
}));
