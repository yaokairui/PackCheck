import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  base: './',
  server: {
    port: 5173,
    // Server mode authenticates with a same-origin cookie, so the dev server has to serve /api from
    // its own origin instead of letting the browser call the API cross-origin.
    proxy: {
      '/api': {
        target: process.env.DEV_API_TARGET ?? 'http://localhost:4310',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist'
  }
})
