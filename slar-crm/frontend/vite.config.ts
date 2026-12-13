import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3005,
    proxy: {
      '/api/staticmap': {
        target: 'https://maps.googleapis.com/maps/api/staticmap',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/staticmap/, ''),
      },
    },
  },
  resolve: {
    alias: {
      '@slar-crm/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
});
