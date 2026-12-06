import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.VITE_API_PROXY ?? `http://localhost:${process.env.API_PORT ?? 4000}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Same-origin API in dev: the OAuth callback and session cookie live on :5173.
      '/api': { target: API_TARGET, changeOrigin: false, xfwd: true },
    },
  },
  build: { sourcemap: true, target: 'es2022' },
});
