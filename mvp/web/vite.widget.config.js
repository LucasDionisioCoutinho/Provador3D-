// Gera dist-widget/provador-widget.js: um arquivo só, para a loja colar no site.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  publicDir: false,
  build: {
    outDir: 'dist/widget',
    lib: { entry: 'src/embed.jsx', name: 'ProvadorWidget', formats: ['iife'], fileName: () => 'provador-widget.js' },
    cssCodeSplit: false,
  },
});
