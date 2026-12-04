import { fileURLToPath, URL } from 'node:url';

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { env } from 'node:process';
import { tanstackRouter } from '@tanstack/router-plugin/vite';

const target = env.ASPNETCORE_URLS
  ? env.ASPNETCORE_URLS.split(';')[0]
  : 'http://localhost:5166';
const backendProxy = { secure: false, target, xfwd: true };

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    tanstackRouter({
      autoCodeSplitting: true,
      target: 'react',
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    open: true,
    port: 5174,
    proxy: {
      '/health': backendProxy,
      '/login': backendProxy,
      '/signin-oidc': backendProxy,
      '^/api': backendProxy,
    },
    strictPort: true,
  },
});
