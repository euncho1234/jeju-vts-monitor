import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const isOffline = mode === 'offline';

  return {
    plugins: isOffline ? [react(), viteSingleFile()] : [react()],
    build: {
      outDir: isOffline ? 'dist-offline' : 'dist',
      assetsInlineLimit: isOffline ? 100000000 : 4096,
      cssCodeSplit: !isOffline,
    },
    server: {
      port: 5173,
      proxy: {
        '/api/portmis': {
          target: 'http://localhost:8787',
          changeOrigin: true,
        },
        '/api/kma': {
          target: 'http://localhost:8787',
          changeOrigin: true,
        },
        '/api/health': {
          target: 'http://localhost:8787',
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
    },
  };
});
