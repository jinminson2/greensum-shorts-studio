import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base keeps the build working on GitHub Pages project sites,
// on a plain static host, or opened from a sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: false,
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
  },
})
