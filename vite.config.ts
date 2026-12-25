import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Frontend SPA (React). `@inertiajs/react` di-alias ke shim lokal agar halaman
// React lama tetap berfungsi tanpa dependensi server Laravel/Inertia.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@inertiajs/react': fileURLToPath(new URL('./resources/js/lib/inertia.tsx', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      // SPA mem-boot dengan fetch ke path saat ini + header `X-Inertia` dan
      // mengharapkan JSON dari backend Hono. Teruskan request tersebut (dan semua
      // mutasi) ke `npm start`; navigasi GET biasa tetap dilayani Vite (HTML + HMR).
      '/': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
        bypass(req) {
          const isRead = req.method === 'GET' || req.method === 'HEAD';
          if (isRead && req.headers['x-inertia'] !== 'true') return req.url;
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['resources/js/**/*.test.ts', 'worker/src/**/*.test.ts'],
  },
});
