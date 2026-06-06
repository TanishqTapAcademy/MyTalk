import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative paths so Electron can load the built files from disk (file://).
  base: './',
  // Fixed port so the backend always knows where to find the dev UI.
  server: { port: 5173, strictPort: true },
})
