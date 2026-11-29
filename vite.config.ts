import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Extra hostnames the dev/preview server may answer to (comma separated).
// Used by the hosted preview, which serves the app through its own domain.
const allowedHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { port: 5173, host: true, allowedHosts },
  preview: { allowedHosts },
  build: { target: 'es2020', sourcemap: false }
});
