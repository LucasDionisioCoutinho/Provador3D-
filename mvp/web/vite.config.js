import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const servidor = process.env.API_URL || 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': servidor, '/roupas': servidor } },
});
