import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

// Push notifications need the Firebase config file. When it is missing the app
// must not touch the push plugin, so the build flag stays false.
const fcmReady = fs.existsSync(path.resolve(__dirname, 'android/app/google-services.json'));

// Extra hostnames the dev/preview server may answer to (comma separated).
// Used by the hosted preview, which serves the app through its own domain.
const allowedHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  define: { __SG_FCM__: JSON.stringify(fcmReady) },
  server: { port: 5173, host: true, allowedHosts },
  preview: { allowedHosts },
  build: { target: 'es2020', sourcemap: false }
});
